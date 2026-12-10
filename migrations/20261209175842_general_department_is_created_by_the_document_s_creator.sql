-- The General department that the numbering trigger creates on first use is attributed to the
-- person creating the document. Its default (auth.uid()) is the service role when Sopee's server
-- creates the document, which isn't a user, so the insert failed.

create or replace function private.number_document() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  dep public.department;
  n integer;
  candidate text;
begin
  if new.department_id is null then
    select * into dep from public.department
     where org_id = new.org_id and (code = 'GEN' or lower(btrim(name)) = 'general')
     order by (code = 'GEN') desc limit 1 for update;
    if not found then
      insert into public.department (org_id, name, code, created_by) values (new.org_id, 'General', 'GEN', new.created_by) returning * into dep;
    end if;
    new.department_id := dep.id;
  else
    select * into dep from public.department where id = new.department_id for update;
    if not found or dep.org_id <> new.org_id then
      raise exception 'that department is not in this workspace' using errcode = '22023';
    end if;
  end if;
  n := dep.next_number;
  loop
    candidate := dep.code || '-' || case when n < 1000 then lpad(n::text, 3, '0') else n::text end;
    exit when not exists (select 1 from public.document d where d.org_id = new.org_id and d.number = candidate);
    n := n + 1;
  end loop;
  new.number := candidate;
  update public.department set next_number = n + 1 where id = dep.id;
  return new;
end
$$;
revoke execute on function private.number_document() from public;
