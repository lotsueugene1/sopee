-- core schema: organizations, members, invitations, SOP content, conversations, decisions,
-- revisions and approvals, approval workflows, integrations, meetings, audit, jobs.
--
-- Access model
--   * Every row belongs to one organization (org_id). Members read their organizations' rows.
--   * Roles: owner > admin > approver > viewer. "Editors" (owner, admin, approver) write content;
--     admins manage members, invitations, integrations and workflows.
--   * State changes that must stay consistent (accepting an invitation, approving and publishing
--     a revision) go through the functions at the end, never through direct column updates.
--   * OAuth credentials, jobs and webhook events are granted to no client role: server code only.

create extension if not exists vector;

create schema if not exists private;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Organizations and membership
-- ---------------------------------------------------------------------------------------------

create table public.organization (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  draft_threshold numeric(3, 2) not null default 0.70 check (draft_threshold between 0.50 and 0.99),
  created_by      text default auth.uid() references auth."user"(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index organization_created_by_idx on public.organization (created_by);

create table public.org_member (
  org_id       uuid not null references public.organization(id) on delete cascade,
  user_id      text not null references auth."user"(id) on delete cascade,
  role         text not null check (role in ('owner', 'admin', 'approver', 'viewer')),
  display_name text not null default '',
  email        text not null default '',
  title        text not null default '' check (char_length(title) <= 80),
  team         text not null default '' check (char_length(team) <= 80),
  joined_at    timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index org_member_user_idx on public.org_member (user_id);

-- Membership lookups for policies. SECURITY DEFINER so a policy on org_member can read
-- org_member without recursing; in `private`, which the Data API does not serve.
create function private.my_org_ids() returns setof uuid
  language sql stable security definer set search_path = ''
as $$ select org_id from public.org_member where user_id = (select auth.uid()) $$;

create function private.my_org_ids_with(roles text[]) returns setof uuid
  language sql stable security definer set search_path = ''
as $$ select org_id from public.org_member where user_id = (select auth.uid()) and role = any (roles) $$;

grant execute on function private.my_org_ids() to authenticated;
grant execute on function private.my_org_ids_with(text[]) to authenticated;

alter table public.organization enable row level security;
create policy organization_select on public.organization for select to authenticated
  using (id in (select private.my_org_ids()));
create policy organization_update on public.organization for update to authenticated
  using (id in (select private.my_org_ids_with(array['owner', 'admin'])))
  with check (id in (select private.my_org_ids_with(array['owner', 'admin'])));
grant select on public.organization to authenticated;
grant update (name, draft_threshold) on public.organization to authenticated;

alter table public.org_member enable row level security;
create policy org_member_select on public.org_member for select to authenticated
  using (org_id in (select private.my_org_ids()));
-- Admins change other members' role, title and team; nobody edits an owner or themselves here,
-- and nobody is promoted to owner (ownership transfer is not offered).
create policy org_member_update on public.org_member for update to authenticated
  using (org_id in (select private.my_org_ids_with(array['owner', 'admin'])) and role <> 'owner' and user_id <> (select auth.uid()))
  with check (org_id in (select private.my_org_ids_with(array['owner', 'admin'])) and role <> 'owner' and user_id <> (select auth.uid()));
-- Admins remove non-owners; anyone but an owner may leave.
create policy org_member_delete on public.org_member for delete to authenticated
  using (
    (org_id in (select private.my_org_ids_with(array['owner', 'admin'])) and role <> 'owner')
    or (user_id = (select auth.uid()) and role <> 'owner')
  );
grant select, delete on public.org_member to authenticated;
grant update (role, title, team) on public.org_member to authenticated;

create table public.invitation (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organization(id) on delete cascade,
  email       text not null check (char_length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  role        text not null default 'approver' check (role in ('admin', 'approver', 'viewer')),
  -- 244 random bits; the link is the credential, so only admins can read it
  token       text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by  text default auth.uid() references auth."user"(id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '14 days',
  accepted_by text references auth."user"(id) on delete set null,
  accepted_at timestamptz
);
create index invitation_org_idx on public.invitation (org_id);
create index invitation_invited_by_idx on public.invitation (invited_by);
create index invitation_accepted_by_idx on public.invitation (accepted_by);
create unique index invitation_one_pending_per_email on public.invitation (org_id, lower(email)) where status = 'pending';

alter table public.invitation enable row level security;
create policy invitation_select on public.invitation for select to authenticated
  using (org_id in (select private.my_org_ids_with(array['owner', 'admin'])));
create policy invitation_insert on public.invitation for insert to authenticated
  with check (org_id in (select private.my_org_ids_with(array['owner', 'admin'])) and status = 'pending');
create policy invitation_update on public.invitation for update to authenticated
  using (org_id in (select private.my_org_ids_with(array['owner', 'admin'])))
  with check (org_id in (select private.my_org_ids_with(array['owner', 'admin'])) and status in ('pending', 'revoked'));
grant select on public.invitation to authenticated;
grant insert (org_id, email, role) on public.invitation to authenticated;
grant update (status) on public.invitation to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Integrations (connection state is readable by members; credentials are server-only)
-- ---------------------------------------------------------------------------------------------

create table public.integration (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organization(id) on delete cascade,
  provider            text not null check (provider in ('slack', 'teams', 'recall', 'google_docs', 'notion', 'confluence', 'sharepoint', 'google_calendar', 'outlook_calendar')),
  status              text not null default 'connected' check (status in ('connected', 'error', 'reconnect')),
  account_label       text not null default '',
  external_account_id text,
  connected_by        text default auth.uid() references auth."user"(id) on delete set null,
  connected_at        timestamptz not null default now(),
  last_synced_at      timestamptz,
  last_error          text,
  unique (org_id, provider)
);
create index integration_connected_by_idx on public.integration (connected_by);

create table public.integration_credential (
  integration_id uuid primary key references public.integration(id) on delete cascade,
  org_id         uuid not null references public.organization(id) on delete cascade,
  access_token   text,
  refresh_token  text,
  expires_at     timestamptz,
  scopes         text[] not null default '{}',
  extra          jsonb not null default '{}',
  updated_at     timestamptz not null default now()
);
create index integration_credential_org_idx on public.integration_credential (org_id);
alter table public.integration_credential enable row level security; -- no policies, no grants: server code only

create table public.monitored_channel (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organization(id) on delete cascade,
  integration_id uuid references public.integration(id) on delete cascade,
  provider       text not null check (provider in ('slack', 'teams')),
  external_id    text not null,
  name           text not null,
  enabled        boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (org_id, provider, external_id)
);
create index monitored_channel_integration_idx on public.monitored_channel (integration_id);

-- ---------------------------------------------------------------------------------------------
-- SOP documents, versions and sections
-- ---------------------------------------------------------------------------------------------

create table public.document (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organization(id) on delete cascade,
  title           text not null check (char_length(btrim(title)) between 1 and 200),
  team            text not null default '',
  platform        text not null default 'sopee' check (platform in ('sopee', 'google_docs', 'notion', 'confluence', 'sharepoint', 'word')),
  sync_mode       text not null default 'hosted' check (sync_mode in ('hosted', 'linked')),
  external_id     text,
  external_url    text check (external_url is null or external_url ~* '^https://'),
  sync_status     text not null default 'ok' check (sync_status in ('ok', 'pending_publish', 'drift', 'error', 'reconnect')),
  last_synced_at  timestamptz,
  owner_user_id   text references auth."user"(id) on delete set null,
  current_version integer not null default 1 check (current_version >= 1),
  created_by      text default auth.uid() references auth."user"(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index document_org_idx on public.document (org_id);
create index document_owner_idx on public.document (owner_user_id);
create index document_created_by_idx on public.document (created_by);

create table public.document_version (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organization(id) on delete cascade,
  document_id uuid not null references public.document(id) on delete cascade,
  version     integer not null check (version >= 1),
  markdown    text not null,
  summary     text not null default '',
  revision_id uuid,
  created_by  text default auth.uid() references auth."user"(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (document_id, version)
);
create index document_version_org_idx on public.document_version (org_id);
create index document_version_created_by_idx on public.document_version (created_by);

create table public.document_section (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organization(id) on delete cascade,
  document_id      uuid not null references public.document(id) on delete cascade,
  ordinal          integer not null,
  number           text not null default '',
  heading          text not null,
  depth            smallint not null default 2 check (depth between 1 and 6),
  body             text not null default '',
  external_anchor  text,
  last_revision_id uuid,
  updated_at       timestamptz not null default now(),
  fts              tsvector generated always as (to_tsvector('english', coalesce(heading, '') || ' ' || coalesce(body, ''))) stored,
  embedding        vector(1024),
  unique (document_id, ordinal)
);
create index document_section_org_idx on public.document_section (org_id);
create index document_section_fts_idx on public.document_section using gin (fts);
create index document_section_embedding_idx on public.document_section using hnsw (embedding vector_cosine_ops);

-- ---------------------------------------------------------------------------------------------
-- Conversations, messages, decisions
-- ---------------------------------------------------------------------------------------------

create table public.conversation (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organization(id) on delete cascade,
  source       text not null check (source in ('slack', 'teams', 'meeting', 'zoom', 'google_meet', 'transcript')),
  channel      text not null default '',
  title        text not null default '',
  external_id  text,
  external_url text check (external_url is null or external_url ~* '^https://'),
  started_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  unique (org_id, source, external_id)
);

create table public.message (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organization(id) on delete cascade,
  conversation_id    uuid not null references public.conversation(id) on delete cascade,
  author_name        text not null,
  author_title       text not null default '',
  author_external_id text,
  body               text not null,
  sent_at            timestamptz not null,
  external_id        text
);
create index message_org_idx on public.message (org_id);
create index message_conversation_idx on public.message (conversation_id, sent_at);

create table public.decision (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organization(id) on delete cascade,
  ref             text not null,
  conversation_id uuid not null references public.conversation(id) on delete cascade,
  summary         text not null,
  detail          text not null default '',
  confidence      numeric(3, 2) not null check (confidence between 0 and 1),
  status          text not null default 'detected' check (status in ('detected', 'matched', 'drafted', 'approved', 'rejected', 'dismissed')),
  impacted_teams  text[] not null default '{}',
  detected_at     timestamptz not null default now(),
  unique (org_id, ref)
);
create index decision_conversation_idx on public.decision (conversation_id);

create table public.decision_evidence (
  decision_id uuid not null references public.decision(id) on delete cascade,
  message_id  uuid not null references public.message(id) on delete cascade,
  org_id      uuid not null references public.organization(id) on delete cascade,
  primary key (decision_id, message_id)
);
create index decision_evidence_message_idx on public.decision_evidence (message_id);
create index decision_evidence_org_idx on public.decision_evidence (org_id);

-- ---------------------------------------------------------------------------------------------
-- Approval workflows (graph built in the editor; validated by shared/workflow in app code)
-- ---------------------------------------------------------------------------------------------

create table public.approval_workflow (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organization(id) on delete cascade,
  document_id uuid references public.document(id) on delete cascade, -- null: the organization default
  name        text not null default 'Default workflow',
  graph       jsonb not null check (jsonb_typeof(graph) = 'object' and graph ? 'nodes' and graph ? 'edges'),
  updated_by  text default auth.uid() references auth."user"(id) on delete set null,
  updated_at  timestamptz not null default now(),
  unique nulls not distinct (org_id, document_id)
);
create index approval_workflow_document_idx on public.approval_workflow (document_id);
create index approval_workflow_updated_by_idx on public.approval_workflow (updated_by);

-- ---------------------------------------------------------------------------------------------
-- Revisions and approvals
-- ---------------------------------------------------------------------------------------------

create table public.revision (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organization(id) on delete cascade,
  ref               text not null,
  title             text not null,
  decision_id       uuid not null references public.decision(id) on delete cascade,
  document_id       uuid not null references public.document(id) on delete cascade,
  section_id        uuid not null references public.document_section(id) on delete cascade,
  base_version      integer not null,
  before            text not null,
  after             text not null,
  rationale         text not null default '',
  status            text not null default 'pending' check (status in ('pending', 'changes_requested', 'approved', 'published', 'rejected', 'stale')),
  workflow_id       uuid references public.approval_workflow(id) on delete set null,
  created_at        timestamptz not null default now(),
  published_at      timestamptz,
  published_version integer,
  unique (org_id, ref)
);
create index revision_decision_idx on public.revision (decision_id);
create index revision_document_idx on public.revision (document_id);
create index revision_section_idx on public.revision (section_id);
create index revision_workflow_idx on public.revision (workflow_id);
create index revision_org_status_idx on public.revision (org_id, status);

alter table public.document_version add constraint document_version_revision_fk foreign key (revision_id) references public.revision(id) on delete set null;
alter table public.document_section add constraint document_section_revision_fk foreign key (last_revision_id) references public.revision(id) on delete set null;
create index document_version_revision_idx on public.document_version (revision_id);
create index document_section_revision_idx on public.document_section (last_revision_id);

-- One row per approver per stage, instantiated from the workflow when the revision is drafted.
create table public.approval (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organization(id) on delete cascade,
  revision_id      uuid not null references public.revision(id) on delete cascade,
  stage            smallint not null,
  stage_label      text not null default '',
  mode             text not null default 'all' check (mode in ('all', 'any')),
  approver_user_id text not null references auth."user"(id) on delete cascade,
  action           text not null default 'pending' check (action in ('pending', 'approved', 'changes_requested', 'rejected', 'skipped')),
  note             text check (note is null or char_length(note) <= 2000),
  acted_by         text references auth."user"(id) on delete set null,
  acted_at         timestamptz,
  unique (revision_id, stage, approver_user_id)
);
create index approval_org_idx on public.approval (org_id);
create index approval_approver_idx on public.approval (approver_user_id, action);
create index approval_acted_by_idx on public.approval (acted_by);

-- ---------------------------------------------------------------------------------------------
-- Meetings (the notetaker bot), audit log, jobs and webhook events
-- ---------------------------------------------------------------------------------------------

create table public.meeting (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organization(id) on delete cascade,
  url             text not null check (url ~* '^https://' and char_length(url) <= 2048),
  platform        text not null default 'other' check (platform in ('zoom', 'google_meet', 'teams', 'other')),
  title           text not null default '',
  status          text not null default 'requested' check (status in ('requested', 'joining', 'waiting_room', 'recording', 'processing', 'done', 'failed', 'left', 'cancelled')),
  status_detail   text,
  bot_id          text unique,
  attendee_emails text[] not null default '{}',
  send_recap      boolean not null default true,
  requested_by    text default auth.uid() references auth."user"(id) on delete set null,
  conversation_id uuid references public.conversation(id) on delete set null,
  started_at      timestamptz,
  ended_at        timestamptz,
  recap_sent_at   timestamptz,
  created_at      timestamptz not null default now()
);
create index meeting_org_idx on public.meeting (org_id, created_at desc);
create index meeting_requested_by_idx on public.meeting (requested_by);
create index meeting_conversation_idx on public.meeting (conversation_id);

create table public.audit_event (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references public.organization(id) on delete cascade,
  actor_user_id text default auth.uid() references auth."user"(id) on delete set null,
  actor_label   text not null default coalesce(auth.jwt() ->> 'name', 'Sopee'),
  action        text not null check (char_length(action) between 1 and 64),
  target_type   text not null default '',
  target_id     text not null default '',
  target_label  text not null default '',
  detail        jsonb not null default '{}',
  at            timestamptz not null default now()
);
create index audit_event_org_idx on public.audit_event (org_id, at desc);
create index audit_event_actor_idx on public.audit_event (actor_user_id);

create table public.job (
  id              bigint generated always as identity primary key,
  org_id          uuid references public.organization(id) on delete cascade,
  kind            text not null,
  payload         jsonb not null default '{}',
  status          text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts        smallint not null default 0,
  run_after       timestamptz not null default now(),
  locked_at       timestamptz,
  last_error      text,
  idempotency_key text unique,
  created_at      timestamptz not null default now()
);
create index job_ready_idx on public.job (status, run_after) where status = 'queued';
create index job_org_idx on public.job (org_id);
alter table public.job enable row level security; -- server only

create table public.webhook_event (
  id          bigint generated always as identity primary key,
  provider    text not null,
  event_id    text not null,
  received_at timestamptz not null default now(),
  payload     jsonb not null,
  unique (provider, event_id)
);
alter table public.webhook_event enable row level security; -- server only

-- ---------------------------------------------------------------------------------------------
-- Standard policies: members read; editors or admins write
-- ---------------------------------------------------------------------------------------------

do $$
declare
  t text;
  editors constant text := 'org_id in (select private.my_org_ids_with(array[''owner'', ''admin'', ''approver'']))';
  admins  constant text := 'org_id in (select private.my_org_ids_with(array[''owner'', ''admin'']))';
begin
  foreach t in array array['integration', 'monitored_channel', 'document', 'document_version', 'document_section', 'conversation',
                           'message', 'decision', 'decision_evidence', 'approval_workflow', 'revision', 'approval', 'meeting', 'audit_event']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (org_id in (select private.my_org_ids()))', t || '_select', t);
  end loop;

  -- admin-managed configuration
  foreach t in array array['integration', 'monitored_channel', 'approval_workflow'] loop
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', t || '_insert', t, admins);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', t || '_update', t, admins, admins);
    execute format('create policy %I on public.%I for delete to authenticated using (%s)', t || '_delete', t, admins);
  end loop;

  -- editor-managed content
  foreach t in array array['document', 'document_section', 'conversation', 'message', 'decision', 'decision_evidence', 'meeting'] loop
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', t || '_insert', t, editors);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', t || '_update', t, editors, editors);
    execute format('create policy %I on public.%I for delete to authenticated using (%s)', t || '_delete', t, editors);
  end loop;

  -- insert-only for editors (versions are history; revisions and approvals change state through act_on_revision)
  foreach t in array array['document_version', 'revision', 'approval'] loop
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', t || '_insert', t, editors);
  end loop;
  -- editors may edit a revision's draft text while it is open
  execute format('create policy revision_update on public.revision for update to authenticated using (%s and status in (''pending'', ''changes_requested'')) with check (%s and status in (''pending'', ''changes_requested''))', editors, editors);
end $$;

-- Audit: any member records their own actions; history is never edited.
create policy audit_event_insert on public.audit_event for insert to authenticated
  with check (org_id in (select private.my_org_ids()) and actor_user_id = (select auth.uid()));

grant select, insert, update, delete on public.integration, public.monitored_channel, public.approval_workflow to authenticated;
grant select, insert, update, delete on public.document, public.document_section, public.conversation, public.message,
  public.decision, public.decision_evidence, public.meeting to authenticated;
grant select, insert on public.document_version to authenticated;
-- New revisions and approvals always start open: status and action are not insertable.
grant select on public.revision, public.approval to authenticated;
grant insert (org_id, ref, title, decision_id, document_id, section_id, base_version, before, after, rationale, workflow_id) on public.revision to authenticated;
grant insert (org_id, revision_id, stage, stage_label, mode, approver_user_id) on public.approval to authenticated;
grant update (title, after, rationale) on public.revision to authenticated;

-- Editing a draft after "request changes" reopens it: the revision goes back to pending and the
-- approvers who asked for changes are asked again.
create function private.reopen_revision_on_edit() returns trigger
  language plpgsql security definer set search_path = ''
as $fn$
begin
  if new.after is distinct from old.after and old.status = 'changes_requested' then
    new.status := 'pending';
    update public.approval set action = 'pending', acted_at = null, acted_by = null
      where revision_id = new.id and action = 'changes_requested';
  end if;
  return new;
end
$fn$;
create trigger revision_reopen_on_edit before update of after on public.revision
  for each row execute function private.reopen_revision_on_edit();
grant select on public.audit_event to authenticated;
grant insert (org_id, action, target_type, target_id, target_label, detail) on public.audit_event to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Functions the app calls (each checks the caller itself; definer only where a state change
-- must touch rows the caller cannot write directly)
-- ---------------------------------------------------------------------------------------------

-- The default workflow every new organization starts with: drafted -> owner approval -> publish.
create function private.default_workflow_graph(approver text) returns jsonb
  language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'nodes', jsonb_build_array(
      jsonb_build_object('id', 'start', 'type', 'trigger', 'position', jsonb_build_object('x', 0, 'y', 80)),
      jsonb_build_object('id', 'owner', 'type', 'approval', 'position', jsonb_build_object('x', 260, 'y', 64),
        'data', jsonb_build_object('label', 'SOP owner', 'mode', 'all', 'approvers', jsonb_build_array(approver))),
      jsonb_build_object('id', 'publish', 'type', 'publish', 'position', jsonb_build_object('x', 540, 'y', 80))),
    'edges', jsonb_build_array(
      jsonb_build_object('id', 'e1', 'source', 'start', 'target', 'owner'),
      jsonb_build_object('id', 'e2', 'source', 'owner', 'target', 'publish')))
$$;

create function public.create_organization(org_name text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  uid    text := (select auth.uid());
  new_id uuid;
begin
  if uid is null then
    raise exception 'sign in to create an organization' using errcode = '42501';
  end if;
  if org_name is null or char_length(btrim(org_name)) not between 1 and 120 then
    raise exception 'organization name must be 1 to 120 characters' using errcode = '22023';
  end if;
  insert into public.organization (name, created_by) values (btrim(org_name), uid) returning id into new_id;
  insert into public.org_member (org_id, user_id, role, display_name, email)
    values (new_id, uid, 'owner', coalesce(auth.jwt() ->> 'name', ''), coalesce(auth.jwt() ->> 'email', ''));
  insert into public.approval_workflow (org_id, name, graph, updated_by)
    values (new_id, 'Default workflow', private.default_workflow_graph(uid), uid);
  insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label)
    values (new_id, uid, coalesce(auth.jwt() ->> 'name', ''), 'organization.created', 'organization', new_id::text, btrim(org_name));
  return new_id;
end
$$;

-- What the invite page shows before the visitor accepts: only for a valid token.
create function public.invitation_preview(invite_token text)
  returns table (org_name text, email text, role text, invited_by_name text, status text, expired boolean)
  language sql stable security definer set search_path = ''
as $$
  select o.name, i.email, i.role, coalesce(m.display_name, ''), i.status, i.expires_at < now()
  from public.invitation i
  join public.organization o on o.id = i.org_id
  left join public.org_member m on m.org_id = i.org_id and m.user_id = i.invited_by
  where i.token = invite_token and char_length(invite_token) = 64
$$;

create function public.accept_invitation(invite_token text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  uid text := (select auth.uid());
  inv public.invitation;
begin
  if uid is null then
    raise exception 'sign in to accept the invitation' using errcode = '42501';
  end if;
  select * into inv from public.invitation where token = invite_token for update;
  if not found or inv.status <> 'pending' or inv.expires_at < now() then
    raise exception 'this invitation is no longer valid' using errcode = 'P0002';
  end if;
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> lower(inv.email) then
    raise exception 'this invitation was sent to a different email address' using errcode = '42501';
  end if;
  insert into public.org_member (org_id, user_id, role, display_name, email)
    values (inv.org_id, uid, inv.role, coalesce(auth.jwt() ->> 'name', ''), coalesce(auth.jwt() ->> 'email', ''))
    on conflict (org_id, user_id) do nothing;
  update public.invitation set status = 'accepted', accepted_by = uid, accepted_at = now() where id = inv.id;
  insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
    values (inv.org_id, uid, coalesce(auth.jwt() ->> 'name', ''), 'member.joined', 'member', uid, coalesce(auth.jwt() ->> 'name', inv.email),
            jsonb_build_object('role', inv.role));
  return inv.org_id;
end
$$;

-- The whole approval state machine. Actions:
--   approve          the caller's pending approvals in the current stage (admins with none approve the stage on behalf)
--   approve_all      admins only: every remaining approval, on behalf of the approvers
--   request_changes  the revision goes back to the drafter with the note
--   reject           the revision and its decision are closed
-- When no approval is pending the revision publishes: a new document version in Sopee, the
-- section's text replaced, and (for a linked SOP) a publish-back job for the source tool.
-- Publishing refuses if the section changed since the draft was written (status 'stale').
create function public.act_on_revision(p_revision uuid, p_action text, p_note text default null) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  uid      text := (select auth.uid());
  actor    text := coalesce(auth.jwt() ->> 'name', '');
  rev      public.revision;
  doc      public.document;
  sec      public.document_section;
  my_role  text;
  is_admin boolean;
  cur      smallint;
  cur_mode text;
  touched  integer;
  new_ver  integer;
  md       text;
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
  select role into my_role from public.org_member where org_id = rev.org_id and user_id = uid;
  if my_role is null or my_role = 'viewer' then
    raise exception 'you cannot act on revisions in this organization' using errcode = '42501';
  end if;
  is_admin := my_role in ('owner', 'admin');
  if rev.status not in ('pending', 'changes_requested') then
    raise exception 'this revision is already %', rev.status using errcode = '55000';
  end if;

  if p_action = 'reject' or p_action = 'request_changes' then
    if not is_admin and not exists (select 1 from public.approval where revision_id = rev.id and approver_user_id = uid) then
      raise exception 'only an approver of this revision or an admin can do that' using errcode = '42501';
    end if;
    update public.approval set action = case when p_action = 'reject' then 'rejected' else 'changes_requested' end,
                               note = p_note, acted_by = uid, acted_at = now()
      where revision_id = rev.id and approver_user_id = uid and action = 'pending';
    update public.revision set status = case when p_action = 'reject' then 'rejected' else 'changes_requested' end where id = rev.id;
    if p_action = 'reject' then
      update public.decision set status = 'rejected' where id = rev.decision_id;
    end if;
    insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
      values (rev.org_id, uid, actor, 'revision.' || p_action, 'revision', rev.ref, rev.title, jsonb_build_object('note', p_note));
    return case when p_action = 'reject' then 'rejected' else 'changes_requested' end;
  end if;

  if p_action = 'approve_all' then
    if not is_admin then
      raise exception 'only admins can approve on behalf of others' using errcode = '42501';
    end if;
    update public.approval set action = 'approved', note = coalesce(p_note, 'Approved by ' || actor || ' on behalf of the approver'),
                               acted_by = uid, acted_at = now()
      where revision_id = rev.id and action = 'pending';
  else
    select min(stage) into cur from public.approval where revision_id = rev.id and action = 'pending';
    if cur is not null then
      update public.approval set action = 'approved', note = p_note, acted_by = uid, acted_at = now()
        where revision_id = rev.id and stage = cur and approver_user_id = uid and action = 'pending';
      get diagnostics touched = row_count;
      if touched = 0 then
        if not is_admin then
          raise exception 'it is not your turn to approve this revision' using errcode = '42501';
        end if;
        update public.approval set action = 'approved', note = coalesce(p_note, 'Approved by ' || actor || ' on behalf of the approver'),
                                   acted_by = uid, acted_at = now()
          where revision_id = rev.id and stage = cur and action = 'pending';
      end if;
      -- an "any one" stage is done after the first approval
      select mode into cur_mode from public.approval where revision_id = rev.id and stage = cur limit 1;
      if cur_mode = 'any' then
        update public.approval set action = 'skipped', acted_at = now() where revision_id = rev.id and stage = cur and action = 'pending';
      end if;
    end if;
  end if;

  insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
    values (rev.org_id, uid, actor, 'revision.approved', 'revision', rev.ref, rev.title, jsonb_build_object('note', p_note, 'on_behalf', p_action = 'approve_all'));

  if exists (select 1 from public.approval where revision_id = rev.id and action = 'pending') then
    if rev.status = 'changes_requested' then
      update public.revision set status = 'pending' where id = rev.id;
    end if;
    return 'pending';
  end if;

  -- Every approval is in: publish.
  select * into sec from public.document_section where id = rev.section_id for update;
  if sec.body is distinct from rev.before then
    update public.revision set status = 'stale' where id = rev.id;
    insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label)
      values (rev.org_id, uid, actor, 'revision.stale', 'revision', rev.ref, rev.title);
    return 'stale';
  end if;

  select * into doc from public.document where id = rev.document_id for update;
  new_ver := doc.current_version + 1;
  update public.document_section set body = rev.after, last_revision_id = rev.id, updated_at = now(), embedding = null where id = sec.id;
  select string_agg(repeat('#', s.depth) || ' ' || btrim(s.number || ' ' || s.heading) || E'\n\n' || s.body, E'\n\n' order by s.ordinal)
    into md from public.document_section s where s.document_id = doc.id;
  insert into public.document_version (org_id, document_id, version, markdown, summary, revision_id, created_by)
    values (doc.org_id, doc.id, new_ver, coalesce(md, ''), rev.title, rev.id, uid);
  update public.document set current_version = new_ver, updated_at = now(),
                             sync_status = case when doc.sync_mode = 'linked' then 'pending_publish' else doc.sync_status end
    where id = doc.id;
  update public.revision set status = 'published', published_at = now(), published_version = new_ver where id = rev.id;
  update public.decision set status = 'approved' where id = rev.decision_id;
  if doc.sync_mode = 'linked' then
    insert into public.job (org_id, kind, payload, idempotency_key)
      values (doc.org_id, 'publish_revision', jsonb_build_object('revision_id', rev.id, 'document_id', doc.id), 'publish_revision:' || rev.id);
  end if;
  insert into public.job (org_id, kind, payload, idempotency_key)
    values (doc.org_id, 'embed_section', jsonb_build_object('section_id', sec.id), 'embed_section:' || sec.id || ':' || new_ver);
  insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
    values (rev.org_id, uid, actor, 'revision.published', 'document', doc.id::text, doc.title, jsonb_build_object('version', new_ver, 'revision', rev.ref));
  return 'published';
end
$$;

revoke execute on function public.create_organization(text) from public, anon;
revoke execute on function public.invitation_preview(text) from public;
revoke execute on function public.accept_invitation(text) from public, anon;
revoke execute on function public.act_on_revision(uuid, text, text) from public, anon;
revoke execute on function private.default_workflow_graph(text) from public;
grant execute on function public.create_organization(text) to authenticated;
grant execute on function public.invitation_preview(text) to anon, authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.act_on_revision(uuid, text, text) to authenticated;

-- Server code (the worker, webhooks, seeding) runs as service_role, which bypasses RLS.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
