-- A department is a team. Its name is what members' teams, decisions' affected teams, the decision
-- authority rules and the approval rules match on, so renaming it renames the team in all of them,
-- in one transaction: a rename never leaves some of them on the old name, which would quietly stop
-- rules from matching. Names match the way the app matches them: trimmed, case-insensitive.
-- Approval rule names are the workspace's own words and stay as written; the audit log keeps the
-- old name.

-- A JSON array of team names with one renamed; a repeat the rename creates is dropped.
create function private.rename_team_in(list jsonb, old_name text, new_name text) returns jsonb
  language plpgsql immutable set search_path = ''
as $$
declare
  result jsonb := '[]'::jsonb;
  seen   text[] := '{}';
  e      jsonb;
  v      text;
begin
  if list is null or jsonb_typeof(list) <> 'array' then
    return list;
  end if;
  for e in select value from jsonb_array_elements(list) loop
    if jsonb_typeof(e) <> 'string' then
      result := result || jsonb_build_array(e);
      continue;
    end if;
    v := e #>> '{}';
    if lower(btrim(v)) = lower(btrim(old_name)) then
      v := new_name;
    end if;
    if lower(btrim(v)) = any(seen) then
      continue;
    end if;
    seen := seen || lower(btrim(v));
    result := result || jsonb_build_array(to_jsonb(v));
  end loop;
  return result;
end
$$;

create function private.rename_team_in_array(list text[], old_name text, new_name text) returns text[]
  language sql immutable set search_path = ''
as $$
  select coalesce(array_agg(t.v order by t.ord), '{}')
  from jsonb_array_elements_text(private.rename_team_in(to_jsonb(coalesce(list, '{}')), old_name, new_name)) with ordinality as t(v, ord)
$$;

revoke execute on function private.rename_team_in(jsonb, text, text) from public;
revoke execute on function private.rename_team_in_array(text[], text, text) from public;
grant execute on function private.rename_team_in(jsonb, text, text) to service_role;
grant execute on function private.rename_team_in_array(text[], text, text) to service_role;

-- Renames a department and its team everywhere. Server code checks who may (owners and admins)
-- before calling it; only service_role can.
create function public.rename_department(p_department uuid, p_name text) returns jsonb
  language plpgsql set search_path = ''
as $$
declare
  dep         public.department;
  new_name    text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  old_key     text;
  n_members   integer := 0;
  n_decisions integer := 0;
  n_authority integer := 0;
  n_approval  integer := 0;
begin
  if char_length(new_name) not between 1 and 80 then
    raise exception 'name the department in 1 to 80 characters' using errcode = '22023';
  end if;
  select * into dep from public.department where id = p_department for update;
  if not found then
    raise exception 'no such department' using errcode = 'P0002';
  end if;
  if new_name = dep.name then
    return jsonb_build_object('old', dep.name, 'new', new_name, 'members', 0, 'decisions', 0, 'authority_rules', 0, 'approval_rules', 0);
  end if;
  if exists (select 1 from public.department d where d.org_id = dep.org_id and d.id <> dep.id and lower(btrim(d.name)) = lower(new_name)) then
    raise exception 'a department with that name already exists' using errcode = '23505';
  end if;
  old_key := lower(btrim(dep.name));

  -- What refers to the old name, counted before anything changes
  select count(*) into n_authority
    from public.decision_authority da, jsonb_array_elements(case when jsonb_typeof(da.rules) = 'array' then da.rules else '[]' end) r
   where da.org_id = dep.org_id and jsonb_typeof(r) = 'object'
     and exists (select 1 from jsonb_array_elements_text(
                   (case when jsonb_typeof(r #> '{who,teams}') = 'array' then r #> '{who,teams}' else '[]' end)
                   || (case when jsonb_typeof(r #> '{scope,teams}') = 'array' then r #> '{scope,teams}' else '[]' end)) t
                 where lower(btrim(t)) = old_key);
  select count(*) into n_approval
    from public.approval_workflow w, jsonb_array_elements(case when jsonb_typeof(w.graph -> 'rules') = 'array' then w.graph -> 'rules' else '[]' end) r
   where w.org_id = dep.org_id and jsonb_typeof(r -> 'conditions') = 'array'
     and exists (select 1 from jsonb_array_elements(r -> 'conditions') c
                 where c ->> 'field' = 'team' and jsonb_typeof(c -> 'values') = 'array'
                   and exists (select 1 from jsonb_array_elements_text(c -> 'values') v where lower(btrim(v)) = old_key));

  update public.department set name = new_name where id = dep.id;

  update public.org_member set team = new_name
   where org_id = dep.org_id and lower(btrim(team)) = old_key and team <> new_name;
  get diagnostics n_members = row_count;

  update public.decision set impacted_teams = private.rename_team_in_array(impacted_teams, dep.name, new_name)
   where org_id = dep.org_id and exists (select 1 from unnest(impacted_teams) t where lower(btrim(t)) = old_key);
  get diagnostics n_decisions = row_count;

  -- Decision authority: who.teams and scope.teams of each rule
  update public.decision_authority da
     set rules = (
       select coalesce(jsonb_agg(
                case when jsonb_typeof(r) <> 'object' then r
                     else (
                       select case when jsonb_typeof(x #> '{scope,teams}') = 'array'
                                   then jsonb_set(x, '{scope,teams}', private.rename_team_in(x #> '{scope,teams}', dep.name, new_name))
                                   else x end
                       from (select case when jsonb_typeof(r #> '{who,teams}') = 'array'
                                         then jsonb_set(r, '{who,teams}', private.rename_team_in(r #> '{who,teams}', dep.name, new_name))
                                         else r end as x) s)
                end order by ord), '[]'::jsonb)
       from jsonb_array_elements(da.rules) with ordinality as e(r, ord))
   where da.org_id = dep.org_id and jsonb_typeof(da.rules) = 'array' and n_authority > 0;

  -- Approval rules: "Team affected" conditions
  update public.approval_workflow w
     set graph = jsonb_set(w.graph, '{rules}', (
       select coalesce(jsonb_agg(
                case when jsonb_typeof(r -> 'conditions') <> 'array' then r
                     else jsonb_set(r, '{conditions}', (
                       select coalesce(jsonb_agg(
                                case when c ->> 'field' = 'team' and jsonb_typeof(c -> 'values') = 'array'
                                     then jsonb_set(c, '{values}', private.rename_team_in(c -> 'values', dep.name, new_name))
                                     else c end order by co), '[]'::jsonb)
                       from jsonb_array_elements(r -> 'conditions') with ordinality as cc(c, co)))
                end order by ro), '[]'::jsonb)
       from jsonb_array_elements(w.graph -> 'rules') with ordinality as rr(r, ro)))
   where w.org_id = dep.org_id and jsonb_typeof(w.graph -> 'rules') = 'array' and n_approval > 0;

  -- Approval rules saved in the earlier canvas format: a condition node whose field is a team
  -- (or unknown, which that format read as a team)
  update public.approval_workflow w
     set graph = jsonb_set(w.graph, '{nodes}', (
       select coalesce(jsonb_agg(
                case when n ->> 'type' = 'condition'
                       and coalesce(n #>> '{data,field}', '') not in ('document', 'change_type', 'keyword', 'source', 'confidence_below')
                       and lower(btrim(coalesce(n #>> '{data,value}', ''))) = old_key
                     then jsonb_set(n, '{data,value}', to_jsonb(new_name))
                     else n end order by no), '[]'::jsonb)
       from jsonb_array_elements(w.graph -> 'nodes') with ordinality as nn(n, no)))
   where w.org_id = dep.org_id and jsonb_typeof(w.graph -> 'nodes') = 'array'
     and exists (select 1 from jsonb_array_elements(w.graph -> 'nodes') n
                 where n ->> 'type' = 'condition'
                   and coalesce(n #>> '{data,field}', '') not in ('document', 'change_type', 'keyword', 'source', 'confidence_below')
                   and lower(btrim(coalesce(n #>> '{data,value}', ''))) = old_key);
  if found then
    n_approval := n_approval + 1;
  end if;

  return jsonb_build_object('old', dep.name, 'new', new_name, 'members', n_members, 'decisions', n_decisions,
                            'authority_rules', n_authority, 'approval_rules', n_approval);
end
$$;

revoke execute on function public.rename_department(uuid, text) from public, anon, authenticated;
grant execute on function public.rename_department(uuid, text) to service_role;

-- Renames go through the server now (so the team is renamed everywhere at once)
revoke update (name) on public.department from authenticated;
drop policy department_update on public.department;
