-- library document control
--
-- The library becomes a controlled-document system (ISO 9001:2026 clause 7.5, ISO 10013):
--   1. Departments, and a permanent document number per document (OPS-001), set by the database.
--   2. Document type and status (draft, published, archived). Drafts and archived documents are
--      hidden from viewers, so staff only ever see documents that are in force.
--   3. Whole-document drafts: a revision of kind 'document' carries the full new text and its
--      sections, goes through the same approval rules, and publishes as a new version that keeps
--      the ids of sections whose heading didn't change.
--   4. Approval signatures: each approval records the signer's printed name and what the
--      signature means (review or approval), as 21 CFR 11.50 asks. Editing approved text sends it
--      back to the approvers, so a signature always applies to the text that publishes.
--   5. Periodic review: an interval per document, the next review date, and a record of each review.
--   6. Read acknowledgments per version.
--   7. Archive with retention: archived documents are kept until retain_until and can't be deleted
--      before then; published documents can't be deleted at all.
-- Content changes only through server code or act_on_revision: browsers lose direct writes to
-- documents, sections and versions (they could otherwise forge a version or a number).

-- ---------------------------------------------------------------------------------------------
-- 1. Departments
-- ---------------------------------------------------------------------------------------------

create table public.department (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organization(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  code        text not null check (code ~ '^[A-Z][A-Z0-9]{1,5}$'),
  next_number integer not null default 1 check (next_number >= 1),
  created_by  text default auth.uid() references auth."user"(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (org_id, code)
);
create unique index department_org_name_idx on public.department (org_id, lower(btrim(name)));
create index department_created_by_idx on public.department (created_by);
comment on column public.department.code is 'Prefix of the numbers of documents created in this department (OPS → OPS-001). Fixed once created.';
comment on column public.department.next_number is 'The number the next document created in this department gets. Set by the database.';

alter table public.department enable row level security;
create policy department_select on public.department for select to authenticated
  using (org_id in (select private.my_org_ids()));
create policy department_insert on public.department for insert to authenticated
  with check (org_id in (select private.my_org_ids_with(array['owner', 'admin'])));
create policy department_update on public.department for update to authenticated
  using (org_id in (select private.my_org_ids_with(array['owner', 'admin'])))
  with check (org_id in (select private.my_org_ids_with(array['owner', 'admin'])));
create policy department_delete on public.department for delete to authenticated
  using (org_id in (select private.my_org_ids_with(array['owner', 'admin'])));
grant select, delete on public.department to authenticated;
grant insert (org_id, name, code) on public.department to authenticated;
grant update (name) on public.department to authenticated;
grant select, insert, update, delete on public.department to service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. Document control fields
-- ---------------------------------------------------------------------------------------------

alter table public.organization
  add column document_retention_years smallint not null default 6 check (document_retention_years between 1 and 30),
  add column default_review_months smallint not null default 12 check (default_review_months between 1 and 60);
comment on column public.organization.document_retention_years is
  'How long an archived document (with all its versions) is kept, counted from the day it was archived. Workspaces that handle PHI keep at least 6 years (HIPAA 164.316).';
comment on column public.organization.default_review_months is 'Review interval new documents start with.';
grant update (document_retention_years, default_review_months) on public.organization to authenticated;

alter table public.document
  add column number                  text,
  add column department_id           uuid references public.department(id) on delete restrict,
  add column doc_type                text not null default 'sop' check (doc_type in ('sop', 'policy', 'work_instruction', 'checklist')),
  add column status                  text not null default 'published' check (status in ('draft', 'published', 'archived')),
  add column review_interval_months  smallint not null default 12 check (review_interval_months between 1 and 60),
  add column next_review_on          date,
  add column requires_acknowledgment boolean not null default false,
  add column archived_at             timestamptz,
  add column archived_by             text references auth."user"(id) on delete set null,
  add column archive_reason          text check (archive_reason is null or char_length(archive_reason) <= 500),
  add column retain_until            date;
create index document_department_idx on public.document (department_id);
create index document_archived_by_idx on public.document (archived_by);
-- A document that has never been published has no version yet
alter table public.document drop constraint document_current_version_check;
alter table public.document add constraint document_current_version_check check (current_version >= 0);
alter table public.document add constraint document_archived_shape
  check ((status = 'archived') = (archived_at is not null and retain_until is not null));

comment on column public.document.number is 'Permanent identifier, department code + sequence (OPS-001). Set by the database on insert and never changed.';
comment on column public.document.status is 'draft: never published, only a working draft exists. published: a version is in force or scheduled. archived: retired, kept until retain_until.';
comment on column public.document.next_review_on is 'When the document is next due for periodic review: set on every publish and every review.';

-- Existing documents: one department per team name they used, numbered in the order they were created
do $$
declare
  r    record;
  base text;
  c    text;
  i    integer;
begin
  for r in select distinct d.org_id, coalesce(nullif(btrim(d.team), ''), 'General') as name from public.document d loop
    base := case lower(r.name)
      when 'operations' then 'OPS' when 'support' then 'SUP' when 'customer support' then 'SUP' when 'finance' then 'FIN'
      when 'legal' then 'LEG' when 'people' then 'PPL' when 'human resources' then 'HR' when 'engineering' then 'ENG'
      when 'it' then 'IT' when 'compliance' then 'CMP' when 'security' then 'SEC' when 'sales' then 'SAL'
      when 'marketing' then 'MKT' when 'quality' then 'QA' when 'general' then 'GEN'
      else upper(left(regexp_replace(r.name, '[^A-Za-z]', '', 'g'), 3)) end;
    if base !~ '^[A-Z][A-Z0-9]{1,5}$' then base := 'DOC'; end if;
    c := base;
    i := 1;
    while exists (select 1 from public.department x where x.org_id = r.org_id and x.code = c) loop
      i := i + 1;
      c := left(base, 5) || i;
    end loop;
    insert into public.department (org_id, name, code) values (r.org_id, r.name, c);
  end loop;
end
$$;

update public.document d
   set department_id = (select x.id from public.department x
                         where x.org_id = d.org_id and lower(btrim(x.name)) = lower(coalesce(nullif(btrim(d.team), ''), 'General')));

with numbered as (
  select d.id, x.code, row_number() over (partition by d.department_id order by d.created_at, d.title) as n
    from public.document d join public.department x on x.id = d.department_id
)
update public.document d set number = numbered.code || '-' || lpad(numbered.n::text, 3, '0')
  from numbered where numbered.id = d.id;
update public.department x set next_number = 1 + (select count(*) from public.document d where d.department_id = x.id);

update public.document d
   set next_review_on = (select (v.effective_on + make_interval(months => d.review_interval_months))::date
                           from public.document_version v where v.document_id = d.id order by v.version desc limit 1);

alter table public.document
  alter column number set not null,
  alter column department_id set not null,
  add constraint document_number_unique unique (org_id, number);
-- The department replaces the free-text team
alter table public.document drop column team;

-- Numbers come from the department, under a row lock so two documents never get the same one.
-- A document created without a department goes in General (created on first use).
create function private.number_document() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  dep public.department;
begin
  if new.department_id is null then
    select * into dep from public.department
     where org_id = new.org_id and (code = 'GEN' or lower(btrim(name)) = 'general')
     order by (code = 'GEN') desc limit 1 for update;
    if not found then
      insert into public.department (org_id, name, code) values (new.org_id, 'General', 'GEN') returning * into dep;
    end if;
    new.department_id := dep.id;
  else
    select * into dep from public.department where id = new.department_id for update;
    if not found or dep.org_id <> new.org_id then
      raise exception 'that department is not in this workspace' using errcode = '22023';
    end if;
  end if;
  new.number := dep.code || '-' || lpad(dep.next_number::text, 3, '0');
  update public.department set next_number = next_number + 1 where id = dep.id;
  return new;
end
$$;
revoke execute on function private.number_document() from public;
create trigger document_number before insert on public.document
  for each row execute function private.number_document();

-- A document keeps its number for life, and can only move to a department of its own workspace
create function private.guard_document_update() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  new.number := old.number;
  if new.department_id is distinct from old.department_id
     and not exists (select 1 from public.department x where x.id = new.department_id and x.org_id = new.org_id) then
    raise exception 'that department is not in this workspace' using errcode = '22023';
  end if;
  return new;
end
$$;
revoke execute on function private.guard_document_update() from public;
create trigger document_guard_update before update on public.document
  for each row execute function private.guard_document_update();

-- Retention: a published document is archived, not deleted; an archived one is kept until
-- retain_until. A draft that was never published can be discarded. Deleting the whole workspace
-- still takes its documents with it.
create function private.guard_document_delete() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if not exists (select 1 from public.organization o where o.id = old.org_id) then
    return old;
  end if;
  if old.status = 'published' or (old.status = 'draft' and old.current_version > 0) then
    raise exception 'document % is in use: archive it first', old.number using errcode = '55000';
  end if;
  if old.status = 'archived' and old.retain_until > current_date then
    raise exception 'document % is kept until %', old.number, to_char(old.retain_until, 'YYYY-MM-DD') using errcode = '55000';
  end if;
  return old;
end
$$;
revoke execute on function private.guard_document_delete() from public;
create trigger document_guard_delete before delete on public.document
  for each row execute function private.guard_document_delete();

-- Viewers see documents in force; editors also see drafts and the archive. Sections and versions
-- follow their document (the subquery is itself filtered by document_select).
drop policy document_select on public.document;
create policy document_select on public.document for select to authenticated
  using (
    org_id in (select private.my_org_ids_with(array['owner', 'admin', 'approver']))
    or (status = 'published' and org_id in (select private.my_org_ids()))
  );
drop policy document_section_select on public.document_section;
create policy document_section_select on public.document_section for select to authenticated
  using (exists (select 1 from public.document d where d.id = document_id));
drop policy document_version_select on public.document_version;
create policy document_version_select on public.document_version for select to authenticated
  using (exists (select 1 from public.document d where d.id = document_id));

-- Content changes go through server code (which checks the caller) or act_on_revision
drop policy document_insert on public.document;
drop policy document_update on public.document;
drop policy document_delete on public.document;
drop policy document_section_insert on public.document_section;
drop policy document_section_update on public.document_section;
drop policy document_section_delete on public.document_section;
drop policy document_version_insert on public.document_version;
revoke insert, update, delete on public.document, public.document_section from authenticated;
revoke insert on public.document_version from authenticated;

-- The introduction before a document's first heading is a section of depth 0
alter table public.document_section drop constraint document_section_depth_check;
alter table public.document_section add constraint document_section_depth_check check (depth between 0 and 6);

-- ---------------------------------------------------------------------------------------------
-- 3. Whole-document drafts
-- ---------------------------------------------------------------------------------------------

alter table public.revision
  add column kind     text not null default 'section' check (kind in ('section', 'document')),
  add column sections jsonb check (sections is null or jsonb_typeof(sections) = 'array');
comment on column public.revision.kind is 'section: a change to one section (before/after are its text). document: a whole new version (before/after are the full Markdown, sections its parsed sections).';
comment on column public.revision.sections is 'For document drafts: [{ number, heading, depth, body }], parsed by the server from after.';

-- A section can disappear in a new version; changes made to it stay in the history
alter table public.revision alter column section_id drop not null;
alter table public.revision drop constraint revision_section_id_fkey;
alter table public.revision add constraint revision_section_id_fkey
  foreign key (section_id) references public.document_section(id) on delete set null;
alter table public.revision add constraint revision_kind_shape
  check (kind = 'section' or (section_id is null and sections is not null));

-- draft: a whole-document draft its author is still writing (no approvers yet)
alter table public.revision drop constraint revision_status_check;
alter table public.revision add constraint revision_status_check
  check (status in ('draft', 'pending', 'changes_requested', 'approved', 'published', 'rejected', 'stale'));

-- A whole-document draft is saved by the server, which parses its sections at the same time
create function private.guard_document_draft() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if new.kind = 'document' and current_user = 'authenticated'
     and (new.after is distinct from old.after or new.sections is distinct from old.sections) then
    raise exception 'save whole-document drafts in the editor' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke execute on function private.guard_document_draft() from public;
create trigger revision_guard_document_draft before update on public.revision
  for each row execute function private.guard_document_draft();

-- ---------------------------------------------------------------------------------------------
-- 4. Approval signatures
-- ---------------------------------------------------------------------------------------------

alter table public.approval
  add column signed_name text check (signed_name is null or char_length(signed_name) <= 200),
  add column meaning     text check (meaning in ('review', 'approval'));
comment on column public.approval.signed_name is 'The printed name of whoever acted, as it was when they signed.';
comment on column public.approval.meaning is 'What an approval signature means: review (an earlier step) or approval (the last step).';

update public.approval a
   set signed_name = coalesce((select nullif(btrim(m.display_name), '') from public.org_member m where m.org_id = a.org_id and m.user_id = a.acted_by), 'Former member'),
       meaning = case when a.action = 'approved' then
                   case when a.stage = (select max(b.stage) from public.approval b where b.revision_id = a.revision_id) then 'approval' else 'review' end
                 end
 where a.acted_by is not null and a.action in ('approved', 'changes_requested', 'rejected');

-- Editing the text, title, reason or effective date of a change answers a request for changes,
-- and also withdraws approvals already given: they applied to the earlier text.
create or replace function private.resubmit_after_edit() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if (new.after is distinct from old.after or new.title is distinct from old.title or new.rationale is distinct from old.rationale
      or new.effective_on is distinct from old.effective_on) then
    if old.status = 'changes_requested' then
      update public.approval set action = 'pending', acted_by = null, acted_at = null, signed_name = null, meaning = null
        where revision_id = new.id and action = 'changes_requested';
      new.status := 'pending';
    end if;
    if old.status in ('pending', 'changes_requested') then
      update public.approval set action = 'pending', acted_by = null, acted_at = null, signed_name = null, meaning = null
        where revision_id = new.id and action in ('approved', 'skipped');
    end if;
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Periodic reviews and 6. read acknowledgments
-- ---------------------------------------------------------------------------------------------

create table public.document_review (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organization(id) on delete cascade,
  document_id    uuid not null references public.document(id) on delete cascade,
  version        integer not null check (version >= 1),
  outcome        text not null check (outcome in ('current', 'needs_revision')),
  note           text check (note is null or char_length(note) <= 2000),
  reviewed_by    text references auth."user"(id) on delete set null,
  signed_name    text not null check (char_length(signed_name) between 1 and 200),
  reviewed_at    timestamptz not null default now(),
  next_review_on date
);
create index document_review_org_idx on public.document_review (org_id);
create index document_review_document_idx on public.document_review (document_id, reviewed_at desc);
create index document_review_reviewed_by_idx on public.document_review (reviewed_by);
comment on table public.document_review is 'Each periodic review: who confirmed which version was still current, or found it needed revising.';

create table public.document_acknowledgment (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organization(id) on delete cascade,
  document_id     uuid not null references public.document(id) on delete cascade,
  version         integer not null check (version >= 1),
  user_id         text references auth."user"(id) on delete set null,
  signed_name     text not null check (char_length(signed_name) between 1 and 200),
  acknowledged_at timestamptz not null default now(),
  unique (document_id, version, user_id)
);
create index document_acknowledgment_org_idx on public.document_acknowledgment (org_id);
create index document_acknowledgment_user_idx on public.document_acknowledgment (user_id);
comment on table public.document_acknowledgment is 'A member confirming they read and understood one version of a document.';

alter table public.document_review enable row level security;
alter table public.document_acknowledgment enable row level security;
create policy document_review_select on public.document_review for select to authenticated
  using (exists (select 1 from public.document d where d.id = document_id));
create policy document_acknowledgment_select on public.document_acknowledgment for select to authenticated
  using (exists (select 1 from public.document d where d.id = document_id));
-- Written by server code only, after it checks the caller
grant select on public.document_review, public.document_acknowledgment to authenticated;
grant select, insert, update, delete on public.document_review, public.document_acknowledgment to service_role;

-- ---------------------------------------------------------------------------------------------
-- The approval state machine, now with signatures, whole-document publishing and review dates
-- ---------------------------------------------------------------------------------------------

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
  item       record;
  kept       uuid[] := '{}';
  changed    uuid[] := '{}';
  new_id     uuid;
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

  -- Every approval is in: publish.
  select * into doc from public.document where id = rev.document_id for update;
  if doc.status = 'archived' then
    raise exception 'document % is archived, so nothing can be published to it', doc.number using errcode = '55000';
  end if;

  if rev.kind = 'document' then
    -- A whole new version: written against the version it started from
    if doc.current_version <> rev.base_version then
      update public.revision set status = 'stale' where id = rev.id;
      insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label)
        values (rev.org_id, uid, signer, 'revision.stale', 'revision', rev.ref, rev.title);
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
        values (rev.org_id, uid, signer, 'revision.stale', 'revision', rev.ref, rev.title);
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
    values (doc.org_id, doc.id, new_ver, coalesce(md, ''), rev.title, rev.id, uid)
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
    values (rev.org_id, uid, signer, 'revision.published', 'document', doc.id::text, doc.title,
            jsonb_build_object('version', new_ver, 'revision', rev.ref, 'kind', rev.kind, 'first', new_ver = 1));
  return 'published';
end
$$;
