-- Decisions are detected, checked against who may make them, and changed together.
--
-- 1. Messages know which member wrote them (when Sopee can tell), so a decision can be credited.
-- 2. A decision records what kind of statement it was (a settled decision, a proposal, or only a
--    suggestion), what it changes, from when, and whether the person who made it was allowed to:
--    the AI reads the conversation, but the workspace's decision authority rules decide that.
-- 3. A change request can span several documents (change_set); its documents publish together,
--    once every one is approved, on the same effective date.
-- 4. Background jobs are claimed atomically, so two runners never take the same one.

-- ---------------------------------------------------------------------------------------------
-- 1. Who wrote a message, and how chat accounts map to members
-- ---------------------------------------------------------------------------------------------

alter table public.message add column author_user_id text references auth."user"(id) on delete set null;
create index message_author_user_idx on public.message (author_user_id);
-- A chat message arrives once per conversation, however often the provider redelivers it
create unique index message_conversation_external_uidx on public.message (conversation_id, external_id) where external_id is not null;

create table public.external_identity (
  org_id       uuid not null references public.organization(id) on delete cascade,
  provider     text not null check (provider in ('slack', 'teams')),
  external_id  text not null check (char_length(external_id) <= 100),
  user_id      text references auth."user"(id) on delete set null,
  display_name text not null default '' check (char_length(display_name) <= 200),
  title        text not null default '' check (char_length(title) <= 200),
  email        text check (email is null or char_length(email) <= 320),
  updated_at   timestamptz not null default now(),
  primary key (org_id, provider, external_id)
);
create index external_identity_user_idx on public.external_identity (user_id);
alter table public.external_identity enable row level security; -- server only
grant select, insert, update, delete on public.external_identity to service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. Decisions: kind, scope, who decided, and authority
-- ---------------------------------------------------------------------------------------------

alter table public.decision
  add column kind               text not null default 'decision' check (kind in ('decision', 'proposal', 'suggestion')),
  add column change_type        text check (change_type in ('policy', 'procedure', 'contact', 'wording')),
  add column effective_on       date,
  add column scope_note         text not null default '' check (char_length(scope_note) <= 500),
  add column decided_by_user_id text references auth."user"(id) on delete set null,
  add column decided_by_name    text not null default '' check (char_length(decided_by_name) <= 200),
  add column decided_by_title   text not null default '' check (char_length(decided_by_title) <= 200),
  add column decided_message_id uuid references public.message(id) on delete set null,
  add column authority          text not null default 'unchecked' check (authority in ('authorized', 'unauthorized', 'unclear', 'unchecked')),
  add column authority_reason   text not null default '' check (char_length(authority_reason) <= 500),
  add column confirmed_by       text references auth."user"(id) on delete set null,
  add column confirmed_at       timestamptz,
  add column superseded_by      uuid references public.decision(id) on delete set null,
  add column detected_by        text not null default 'sopee' check (detected_by in ('sopee', 'person')),
  -- What it would change: the sections found and the edits drafted for them
  add column impact             jsonb check (impact is null or jsonb_typeof(impact) = 'object'),
  add column impact_at          timestamptz;
create index decision_decided_by_idx on public.decision (decided_by_user_id);
create index decision_confirmed_by_idx on public.decision (confirmed_by);
create index decision_decided_message_idx on public.decision (decided_message_id);
create index decision_superseded_by_idx on public.decision (superseded_by);

-- Decisions are written by Sopee's server only (detection, confirmation, dismissal), so nobody can
-- mark their own decision as authorized from the browser
revoke insert, update, delete on public.decision, public.decision_evidence from authenticated;

-- Who may decide what: rules each workspace sets (validated by shared/authority in app code)
create table public.decision_authority (
  org_id     uuid primary key references public.organization(id) on delete cascade,
  rules      jsonb not null default '[]' check (jsonb_typeof(rules) = 'array'),
  updated_by text references auth."user"(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index decision_authority_updated_by_idx on public.decision_authority (updated_by);
alter table public.decision_authority enable row level security;
create policy decision_authority_select on public.decision_authority for select to authenticated
  using (org_id in (select private.my_org_ids()));
-- Saved through the server, which validates the rules, re-checks open decisions and audits it
grant select on public.decision_authority to authenticated;
grant select, insert, update, delete on public.decision_authority to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Change requests across several documents
-- ---------------------------------------------------------------------------------------------

create table public.change_set (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organization(id) on delete cascade,
  ref          text not null,
  title        text not null check (char_length(btrim(title)) between 3 and 140),
  rationale    text not null default '' check (char_length(rationale) <= 2000),
  decision_id  uuid references public.decision(id) on delete set null,
  effective_on date,
  status       text not null default 'open' check (status in ('open', 'published', 'rejected', 'stale')),
  created_by   text references auth."user"(id) on delete set null,
  created_at   timestamptz not null default now(),
  closed_at    timestamptz,
  unique (org_id, ref)
);
create index change_set_decision_idx on public.change_set (decision_id);
create index change_set_created_by_idx on public.change_set (created_by);
alter table public.change_set enable row level security;
create policy change_set_select on public.change_set for select to authenticated
  using (org_id in (select private.my_org_ids()));
grant select on public.change_set to authenticated;
grant select, insert, update, delete on public.change_set to service_role;

alter table public.revision add column change_set_id uuid references public.change_set(id) on delete set null;
create index revision_change_set_idx on public.revision (change_set_id);

-- ---------------------------------------------------------------------------------------------
-- 4. Claiming background jobs
-- ---------------------------------------------------------------------------------------------

-- Takes up to p_limit due jobs of the given kinds (for one workspace, or all) and marks them
-- running. A job left running for 5 minutes (its runner was stopped) can be taken again.
create function public.claim_jobs(p_kinds text[], p_org uuid default null, p_limit integer default 5) returns setof public.job
  language sql set search_path = ''
as $$
  update public.job j
     set status = 'running', locked_at = now(), attempts = j.attempts + 1
   where j.id in (
     select x.id from public.job x
      where x.kind = any (p_kinds)
        and (p_org is null or x.org_id = p_org)
        and ((x.status = 'queued' and x.run_after <= now()) or (x.status = 'running' and x.locked_at < now() - interval '5 minutes'))
      order by x.run_after
      limit greatest(1, least(p_limit, 50))
      for update skip locked)
  returning j.*;
$$;
revoke execute on function public.claim_jobs(text[], uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_jobs(text[], uuid, integer) to service_role;
grant select, insert, update, delete on public.job to service_role;

-- ---------------------------------------------------------------------------------------------
-- 5. Approvals: publishing, now shared by single changes and change requests
-- ---------------------------------------------------------------------------------------------

create function private.publish_revision(p_rev uuid, p_uid text, p_signer text) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  rev        public.revision;
  doc        public.document;
  sec        public.document_section;
  new_ver    integer;
  md         text;
  eff        date;
  item       record;
  kept       uuid[] := '{}';
  changed    uuid[] := '{}';
  new_id     uuid;
begin
  select * into rev from public.revision where id = p_rev for update;
  select * into doc from public.document where id = rev.document_id for update;
  if doc.status = 'archived' then
    raise exception 'document % is archived, so nothing can be published to it', doc.number using errcode = '55000';
  end if;

  if rev.kind = 'document' then
    -- A whole new version: written against the version it started from
    if doc.current_version <> rev.base_version then
      update public.revision set status = 'stale' where id = rev.id;
      insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label)
        values (rev.org_id, p_uid, p_signer, 'revision.stale', 'revision', rev.ref, rev.title);
      return 'stale';
    end if;
    new_ver := doc.current_version + 1;

    -- Sections keep their id when their heading survives, so links, matching and history stay attached
    update public.document_section set ordinal = -1 - ordinal where document_id = doc.id;
    for item in select value as s, ordinality::integer - 1 as n from jsonb_array_elements(rev.sections) with ordinality loop
      select * into sec from public.document_section x
       where x.document_id = doc.id and x.ordinal < 0 and lower(btrim(x.heading)) = lower(btrim(item.s ->> 'heading')) and not (x.id = any (kept))
       order by (x.number = item.s ->> 'number') desc, x.ordinal desc
       limit 1;
      if found then
        if sec.body is distinct from (item.s ->> 'body') then
          changed := changed || sec.id;
          -- changes written against the old text of this section can no longer apply
          update public.revision set status = 'stale'
            where section_id = sec.id and kind = 'section' and status in ('pending', 'changes_requested');
        end if;
        update public.document_section
           set ordinal = item.n, number = item.s ->> 'number', heading = item.s ->> 'heading', depth = (item.s ->> 'depth')::smallint,
               body = item.s ->> 'body', updated_at = now(),
               last_revision_id = case when sec.body is distinct from (item.s ->> 'body') then rev.id else last_revision_id end,
               embedding = case when sec.body is distinct from (item.s ->> 'body') then null else embedding end
         where id = sec.id;
        kept := kept || sec.id;
      else
        insert into public.document_section (org_id, document_id, ordinal, number, heading, depth, body, last_revision_id)
          values (doc.org_id, doc.id, item.n, item.s ->> 'number', item.s ->> 'heading', (item.s ->> 'depth')::smallint, item.s ->> 'body', rev.id)
          returning id into new_id;
        changed := changed || new_id;
        kept := kept || new_id;
      end if;
    end loop;
    -- Sections the new version no longer has
    update public.revision set status = 'stale'
      where kind = 'section' and status in ('pending', 'changes_requested')
        and section_id in (select x.id from public.document_section x where x.document_id = doc.id and x.ordinal < 0);
    delete from public.document_section where document_id = doc.id and ordinal < 0;
    md := rev.after;
  else
    select * into sec from public.document_section where id = rev.section_id for update;
    if not found or sec.body is distinct from rev.before then
      update public.revision set status = 'stale' where id = rev.id;
      insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label)
        values (rev.org_id, p_uid, p_signer, 'revision.stale', 'revision', rev.ref, rev.title);
      return 'stale';
    end if;
    new_ver := doc.current_version + 1;
    update public.document_section set body = rev.after, last_revision_id = rev.id, updated_at = now(), embedding = null where id = sec.id;
    changed := array[sec.id];
    select string_agg(case when s.depth = 0 then s.body
                           else repeat('#', s.depth) || ' ' || btrim(s.number || ' ' || s.heading) || E'\n\n' || s.body end,
                      E'\n\n' order by s.ordinal)
      into md from public.document_section s where s.document_id = doc.id;
  end if;

  insert into public.document_version (org_id, document_id, version, markdown, summary, revision_id, created_by)
    values (doc.org_id, doc.id, new_ver, coalesce(md, ''), rev.title, rev.id, p_uid)
    returning effective_on into eff;
  update public.document set current_version = new_ver, status = 'published', updated_at = now(),
                             next_review_on = (eff + make_interval(months => doc.review_interval_months))::date,
                             sync_status = case when doc.sync_mode = 'linked' then 'pending_publish' else doc.sync_status end
    where id = doc.id;
  update public.revision set status = 'published', published_at = now(), published_version = new_ver where id = rev.id;
  update public.decision set status = 'approved' where id = rev.decision_id;
  if doc.sync_mode = 'linked' then
    insert into public.job (org_id, kind, payload, idempotency_key)
      values (doc.org_id, 'publish_revision', jsonb_build_object('revision_id', rev.id, 'document_id', doc.id), 'publish_revision:' || rev.id);
  end if;
  insert into public.job (org_id, kind, payload, idempotency_key)
    select doc.org_id, 'embed_section', jsonb_build_object('section_id', x), 'embed_section:' || x || ':' || new_ver from unnest(changed) as x;
  insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
    values (rev.org_id, p_uid, p_signer, 'revision.published', 'document', doc.id::text, doc.title,
            jsonb_build_object('version', new_ver, 'revision', rev.ref, 'kind', rev.kind, 'first', new_ver = 1));
  return 'published';
end
$$;
revoke execute on function private.publish_revision(uuid, text, text) from public;

create or replace function public.act_on_revision(p_revision uuid, p_action text, p_note text default null) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  uid        text := (select auth.uid());
  actor      text := coalesce(auth.jwt() ->> 'name', '');
  signer     text;
  rev        public.revision;
  doc        public.document;
  sec        public.document_section;
  my_role    text;
  is_admin   boolean;
  cur        smallint;
  last_stage smallint;
  cur_mode   text;
  touched    integer;
  new_ver    integer;
  md         text;
  eff        date;
  r          record;
  stale_refs text[] := '{}';
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_action not in ('approve', 'approve_all', 'request_changes', 'reject') then
    raise exception 'unknown action %', p_action using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 2000 then
    raise exception 'note is too long' using errcode = '22023';
  end if;

  select * into rev from public.revision where id = p_revision for update;
  if not found then
    raise exception 'revision not found' using errcode = 'P0002';
  end if;
  select m.role, coalesce(nullif(btrim(m.display_name), ''), nullif(btrim(actor), ''), nullif(m.email, ''), 'Member')
    into my_role, signer
    from public.org_member m where m.org_id = rev.org_id and m.user_id = uid;
  if my_role is null or my_role = 'viewer' then
    raise exception 'you cannot act on revisions in this organization' using errcode = '42501';
  end if;
  is_admin := my_role in ('owner', 'admin');
  if rev.status not in ('pending', 'changes_requested') then
    raise exception 'this revision is %', case when rev.status = 'draft' then 'still a draft' else 'already ' || rev.status end using errcode = '55000';
  end if;

  -- Someone who proposed a change can't approve it (for themselves or on behalf of others)
  -- unless the approval rules allowed it when the change was sent. Withdrawing it is still fine.
  if p_action in ('approve', 'approve_all') and rev.proposed_by = uid and not rev.self_approval then
    raise exception 'you proposed this change, so someone else has to approve it' using errcode = '42501';
  end if;

  select max(stage) into last_stage from public.approval where revision_id = rev.id;

  if p_action = 'reject' or p_action = 'request_changes' then
    if not is_admin and not exists (select 1 from public.approval where revision_id = rev.id and approver_user_id = uid) then
      raise exception 'only an approver of this revision or an admin can do that' using errcode = '42501';
    end if;
    update public.approval set action = case when p_action = 'reject' then 'rejected' else 'changes_requested' end,
                               note = p_note, acted_by = uid, acted_at = now(), signed_name = signer, meaning = null
      where revision_id = rev.id and approver_user_id = uid and action = 'pending';
    update public.revision set status = case when p_action = 'reject' then 'rejected' else 'changes_requested' end where id = rev.id;
    if p_action = 'reject' then
      update public.decision set status = 'rejected' where id = rev.decision_id;
      -- A change request is approved or rejected as a whole: its other documents go with it
      if rev.change_set_id is not null then
        update public.approval set action = 'skipped', acted_at = now(), note = 'Rejected with ' || rev.ref
          where revision_id in (select x.id from public.revision x where x.change_set_id = rev.change_set_id and x.id <> rev.id)
            and action in ('pending', 'changes_requested');
        update public.revision set status = 'rejected'
          where change_set_id = rev.change_set_id and id <> rev.id and status in ('pending', 'changes_requested', 'approved');
        update public.change_set set status = 'rejected', closed_at = now() where id = rev.change_set_id;
      end if;
    end if;
    insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
      values (rev.org_id, uid, signer, 'revision.' || p_action, 'revision', rev.ref, rev.title, jsonb_build_object('note', p_note));
    return case when p_action = 'reject' then 'rejected' else 'changes_requested' end;
  end if;

  if p_action = 'approve_all' then
    if not is_admin then
      raise exception 'only admins can approve on behalf of others' using errcode = '42501';
    end if;
    update public.approval set action = 'approved', note = coalesce(p_note, 'Approved by ' || signer || ' on behalf of the approver'),
                               acted_by = uid, acted_at = now(), signed_name = signer,
                               meaning = case when stage = last_stage then 'approval' else 'review' end
      where revision_id = rev.id and action in ('pending', 'changes_requested');
  else
    select min(stage) into cur from public.approval where revision_id = rev.id and action in ('pending', 'changes_requested');
    if cur is not null then
      update public.approval set action = 'approved', note = p_note, acted_by = uid, acted_at = now(), signed_name = signer,
                                 meaning = case when stage = last_stage then 'approval' else 'review' end
        where revision_id = rev.id and stage = cur and approver_user_id = uid and action = 'pending';
      get diagnostics touched = row_count;
      if touched = 0 then
        if not is_admin then
          raise exception 'it is not your turn to approve this revision' using errcode = '42501';
        end if;
        update public.approval set action = 'approved', note = coalesce(p_note, 'Approved by ' || signer || ' on behalf of the approver'),
                                   acted_by = uid, acted_at = now(), signed_name = signer,
                                   meaning = case when stage = last_stage then 'approval' else 'review' end
          where revision_id = rev.id and stage = cur and action in ('pending', 'changes_requested');
      end if;
      -- an "any one" stage is done after the first approval
      select mode into cur_mode from public.approval where revision_id = rev.id and stage = cur limit 1;
      if cur_mode = 'any' then
        update public.approval set action = 'skipped', acted_at = now() where revision_id = rev.id and stage = cur and action in ('pending', 'changes_requested');
      end if;
    end if;
  end if;

  insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
    values (rev.org_id, uid, signer, 'revision.approved', 'revision', rev.ref, rev.title, jsonb_build_object('note', p_note, 'on_behalf', p_action = 'approve_all'));

  if rev.status = 'changes_requested' and not exists (select 1 from public.approval where revision_id = rev.id and action = 'changes_requested') then
    update public.revision set status = 'pending' where id = rev.id;
  end if;
  -- An open request for changes holds the change until the draft is edited (see resubmit_after_edit)
  if exists (select 1 from public.approval where revision_id = rev.id and action in ('pending', 'changes_requested')) then
    return 'pending';
  end if;

  -- Every approval is in. A change to several documents publishes them together, once every one
  -- of them is approved, so no team works from the new rule while another still has the old one.
  if rev.change_set_id is not null then
    update public.revision set status = 'approved' where id = rev.id;
    if exists (select 1 from public.revision where change_set_id = rev.change_set_id and status in ('pending', 'changes_requested')) then
      return 'approved';
    end if;
    -- Nothing publishes if any of them was written against text that has changed since
    for r in select * from public.revision where change_set_id = rev.change_set_id and status = 'approved' order by created_at loop
      if (r.kind = 'section' and not exists (select 1 from public.document_section s where s.id = r.section_id and s.body = r.before))
         or (r.kind = 'document' and not exists (select 1 from public.document d where d.id = r.document_id and d.current_version = r.base_version)) then
        update public.revision set status = 'stale' where id = r.id;
        stale_refs := stale_refs || r.ref;
        insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label)
          values (r.org_id, uid, signer, 'revision.stale', 'revision', r.ref, r.title);
      end if;
    end loop;
    if cardinality(stale_refs) > 0 then
      update public.change_set set status = 'stale' where id = rev.change_set_id;
      return 'stale';
    end if;
    for r in select * from public.revision where change_set_id = rev.change_set_id and status = 'approved' order by created_at loop
      perform private.publish_revision(r.id, uid, signer);
    end loop;
    update public.change_set set status = 'published', closed_at = now() where id = rev.change_set_id;
    insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
      select rev.org_id, uid, signer, 'change_set.published', 'change_set', c.ref, c.title,
             jsonb_build_object('documents', (select count(distinct x.document_id) from public.revision x where x.change_set_id = c.id))
        from public.change_set c where c.id = rev.change_set_id;
    return 'published';
  end if;

  return private.publish_revision(rev.id, uid, signer);
end
$$;
