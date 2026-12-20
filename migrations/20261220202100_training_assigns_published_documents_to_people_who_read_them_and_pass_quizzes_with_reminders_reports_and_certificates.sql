-- training assigns published documents to people who read them and pass quizzes, with reminders, reports and certificates

-- A training is an ordered list of published documents. It is assigned to groups that keep themselves
-- up to date (everyone, a role, a team, a person); each person reached gets one assignment, dated when
-- they were reached, and completes each document with the read receipt the document page already
-- signs, and its quiz when it has one. Writes go through server code; members read what their role
-- allows. Owners, admins and approvers see every training; viewers see the published ones assigned
-- to them.

-- ── Trainings, their documents, who they're for and who has them ───────────────────────────────

create table public.training (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references public.organization (id) on delete cascade,
  title                 text not null check (char_length(btrim(title)) between 1 and 200),
  description           text not null default '' check (char_length(description) <= 2000),
  owner_user_id         text references auth."user" (id) on delete set null,
  status                text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  in_order              boolean not null default false,
  due_days              integer check (due_days between 1 and 365),
  -- Everyone who finishes it from when this is on gets a certificate of completion
  certificate           boolean not null default false,
  -- Anyone given a certificate's number can check it is genuine, without signing in
  certificate_checkable boolean not null default false,
  published_at          timestamptz,
  archived_at           timestamptz,
  created_by            text default auth.uid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index training_org_idx on public.training (org_id);
create index training_owner_idx on public.training (owner_user_id);

create table public.training_step (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organization (id) on delete cascade,
  training_id uuid not null references public.training (id) on delete cascade,
  position    integer not null check (position between 0 and 39),
  document_id uuid not null references public.document (id) on delete cascade,
  unique (training_id, document_id)
);
create index training_step_training_idx on public.training_step (training_id, position);
create index training_step_document_idx on public.training_step (document_id);
create index training_step_org_idx on public.training_step (org_id);

create table public.training_audience (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organization (id) on delete cascade,
  training_id   uuid not null references public.training (id) on delete cascade,
  kind          text not null check (kind in ('everyone', 'role', 'team', 'person')),
  role          text check (role in ('owner', 'admin', 'approver', 'viewer')),
  department_id uuid references public.department (id) on delete cascade,
  user_id       text,
  required      boolean not null default true,
  created_by    text default auth.uid(),
  created_at    timestamptz not null default now(),
  check (
    (kind = 'everyone' and role is null and department_id is null and user_id is null)
    or (kind = 'role' and role is not null and department_id is null and user_id is null)
    or (kind = 'team' and department_id is not null and role is null and user_id is null)
    or (kind = 'person' and user_id is not null and role is null and department_id is null)
  ),
  -- Someone assigned by name who leaves takes that line with them
  foreign key (org_id, user_id) references public.org_member (org_id, user_id) on delete cascade
);
create unique index training_audience_once on public.training_audience
  (training_id, kind, coalesce(role, ''), coalesce(department_id::text, ''), coalesce(user_id, ''));
create index training_audience_org_idx on public.training_audience (org_id);
create index training_audience_department_idx on public.training_audience (department_id);
create index training_audience_member_idx on public.training_audience (org_id, user_id);

-- No foreign key to the member: a finished assignment stays on record after they leave
create table public.training_enrollment (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organization (id) on delete cascade,
  training_id uuid not null references public.training (id) on delete cascade,
  user_id     text not null,
  required    boolean not null default true,
  assigned_at timestamptz not null default now(),
  unique (training_id, user_id)
);
create index training_enrollment_user_idx on public.training_enrollment (user_id);
create index training_enrollment_org_idx on public.training_enrollment (org_id);

-- ── Quizzes ────────────────────────────────────────────────────────────────────────────────────
-- A quiz on one document in one training: read it, then pass the quiz, and only then is the document
-- done there. Questions and answer sheets hold the right answers, so only those who manage the
-- training read them; trainees take quizzes through the server, which marks them, and read their
-- own scores.

create table public.training_quiz (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organization (id) on delete cascade,
  training_id    uuid not null references public.training (id) on delete cascade,
  document_id    uuid not null references public.document (id) on delete cascade,
  status         text not null default 'draft' check (status in ('draft', 'published')),
  pass_mark      integer not null default 80 check (pass_mark between 1 and 100),
  draw_count     integer check (draw_count between 1 and 50),
  shuffle        boolean not null default false,
  show_answers   boolean not null default true,
  max_attempts   integer check (max_attempts between 1 and 10),
  question_count integer not null default 0 check (question_count between 0 and 50),
  ready_count    integer not null default 0 check (ready_count between 0 and 50),
  published_at   timestamptz,
  created_by     text default auth.uid() references auth."user" (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (training_id, document_id)
);
create index training_quiz_org_idx on public.training_quiz (org_id);
create index training_quiz_document_idx on public.training_quiz (document_id);

create table public.training_question (
  id          uuid primary key,
  org_id      uuid not null references public.organization (id) on delete cascade,
  quiz_id     uuid not null references public.training_quiz (id) on delete cascade,
  position    integer not null check (position between 0 and 49),
  kind        text not null check (kind in ('single', 'multiple', 'true_false', 'order')),
  prompt      text not null default '' check (char_length(prompt) <= 1000),
  options     jsonb not null default '[]' check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 10),
  explanation text not null default '' check (char_length(explanation) <= 2000),
  section_id  uuid references public.document_section (id) on delete set null,
  drafted     boolean not null default false,
  -- Checked at the end of the save, so questions can swap places in one
  unique (quiz_id, position) deferrable initially deferred
);
create index training_question_org_idx on public.training_question (org_id);

create table public.training_quiz_attempt (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organization (id) on delete cascade,
  quiz_id          uuid not null references public.training_quiz (id) on delete cascade,
  training_id      uuid not null references public.training (id) on delete cascade,
  document_id      uuid not null references public.document (id) on delete cascade,
  user_id          text not null,
  document_version integer not null check (document_version >= 1),
  started_at       timestamptz not null default now(),
  submitted_at     timestamptz,
  score            integer check (score between 0 and 100),
  passed           boolean,
  check ((submitted_at is null) = (score is null) and (score is null) = (passed is null))
);
create index training_quiz_attempt_org_idx on public.training_quiz_attempt (org_id);
create index training_quiz_attempt_quiz_user_idx on public.training_quiz_attempt (quiz_id, user_id);
-- One attempt open at a time for each person
create unique index training_quiz_attempt_open on public.training_quiz_attempt (quiz_id, user_id) where submitted_at is null;

-- The questions as that attempt showed them, right answers included, and the answers given
create table public.training_quiz_sheet (
  attempt_id uuid primary key references public.training_quiz_attempt (id) on delete cascade,
  org_id     uuid not null references public.organization (id) on delete cascade,
  questions  jsonb not null check (jsonb_typeof(questions) = 'array'),
  answers    jsonb
);
create index training_quiz_sheet_org_idx on public.training_quiz_sheet (org_id);

-- More attempts for one person, given by whoever manages the training
create table public.training_quiz_allowance (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organization (id) on delete cascade,
  quiz_id    uuid not null references public.training_quiz (id) on delete cascade,
  user_id    text not null,
  attempts   integer not null check (attempts between 1 and 10),
  granted_by text default auth.uid() references auth."user" (id) on delete set null,
  granted_at timestamptz not null default now()
);
create index training_quiz_allowance_org_idx on public.training_quiz_allowance (org_id);
create index training_quiz_allowance_quiz_user_idx on public.training_quiz_allowance (quiz_id, user_id);

-- A quiz question stays in the quiz and workspace it was written in. Questions are saved by the id
-- the builder gives them, so an id from another quiz must never move that question across.
create function private.keep_question_in_its_quiz() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.quiz_id is distinct from old.quiz_id or new.org_id is distinct from old.org_id then
    raise exception 'a question stays in its own quiz' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function private.keep_question_in_its_quiz() from public;
create trigger training_question_stays before update of quiz_id, org_id on public.training_question
  for each row execute function private.keep_question_in_its_quiz();

-- Drafting a quiz is AI work of its own
alter table public.assistant_usage drop constraint assistant_usage_purpose_check;
alter table public.assistant_usage add constraint assistant_usage_purpose_check
  check (purpose = any (array['assistant', 'suggest', 'detect', 'impact', 'draft', 'quiz']));

-- ── Certificates ───────────────────────────────────────────────────────────────────────────────
-- What it says is kept as it was when awarded, so renaming the training or the person later doesn't
-- change it. One for each person and training.
create table public.training_certificate (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organization (id) on delete cascade,
  training_id    uuid not null references public.training (id) on delete cascade,
  user_id        text not null,
  number         text not null unique check (number ~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}$'),
  person_name    text not null,
  training_title text not null,
  org_name       text not null,
  completed_at   timestamptz not null,
  issued_at      timestamptz not null default now(),
  unique (training_id, user_id)
);
create index training_certificate_org_idx on public.training_certificate (org_id);
create index training_certificate_user_idx on public.training_certificate (org_id, user_id);

-- ── Progress ───────────────────────────────────────────────────────────────────────────────────

-- When someone's reading of a document counts: the version in force for a document that asks everyone
-- to read each version, any version for one that doesn't. Null until then, or while it isn't published.
create function private.training_step_done_at(p_document uuid, p_user text) returns timestamptz
language sql stable set search_path = '' as $$
  select case when d.requires_acknowledgment
    then (select a.acknowledged_at from public.document_acknowledgment a
          where a.document_id = d.id and a.user_id = p_user and a.version = d.current_version)
    else (select min(a.acknowledged_at) from public.document_acknowledgment a
          where a.document_id = d.id and a.user_id = p_user)
  end
  from public.document d where d.id = p_document and d.status = 'published'
$$;

-- Done in a training: read, and passed when the document has a published quiz there
create function private.training_step_done_at(p_training uuid, p_document uuid, p_user text) returns timestamptz
language sql stable set search_path = '' as $$
  with r as (select private.training_step_done_at(p_document, p_user) as read_at),
  q as (select id from public.training_quiz where training_id = p_training and document_id = p_document and status = 'published')
  select case
    when not exists (select 1 from q) then r.read_at
    else greatest(r.read_at, (select min(a.submitted_at) from public.training_quiz_attempt a, q
                              where a.quiz_id = q.id and a.user_id = p_user and a.passed))
  end
  from r
  where r.read_at is not null
    and (not exists (select 1 from q)
         or exists (select 1 from public.training_quiz_attempt a, q where a.quiz_id = q.id and a.user_id = p_user and a.passed))
$$;

-- One person's progress through a training. Documents no longer published can't be read, so they
-- don't count. A document read but its quiz not yet passed isn't done, but its reader has started.
-- Due and overdue are days in the workspace's time zone, counted from their own assignment.
create function private.training_state(p_training uuid, p_user text, p_assigned timestamptz, p_due_days integer, p_tz text)
returns table (total integer, done integer, completed_at timestamptz, due_on date, status text)
language sql stable set search_path = '' as $$
  with s as (
    select private.training_step_done_at(p_training, ts.document_id, p_user) as at,
      private.training_step_done_at(ts.document_id, p_user) as read_at
    from public.training_step ts
    join public.document d on d.id = ts.document_id and d.status = 'published'
    where ts.training_id = p_training
  ), c as (
    select count(*)::integer as total, count(s.at)::integer as done, count(s.read_at)::integer as read, max(s.at) as last from s
  ), due as (
    select case when p_due_days is null then null::date
      else (p_assigned at time zone coalesce(p_tz, 'UTC'))::date + p_due_days end as on_day
  )
  select c.total, c.done,
    case when c.total > 0 and c.done = c.total then c.last end,
    due.on_day,
    case
      when c.total > 0 and c.done = c.total then 'completed'
      when due.on_day < (now() at time zone coalesce(p_tz, 'UTC'))::date then 'overdue'
      when c.done > 0 or c.read > 0 then 'in_progress'
      else 'not_started'
    end
  from c, due
$$;
grant execute on function private.training_step_done_at(uuid, text) to authenticated, service_role;
grant execute on function private.training_step_done_at(uuid, uuid, text) to authenticated, service_role;
grant execute on function private.training_state(uuid, text, timestamptz, integer, text) to authenticated, service_role;

-- ── Assignments kept in line with who a training is for ────────────────────────────────────────

-- Who a training's audiences reach now: required if any line that reaches them is
create function private.training_reach(p_training uuid) returns table (user_id text, required boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, bool_or(a.required)
  from public.training_audience a
  join public.org_member m on m.org_id = a.org_id
  left join public.department dep on dep.id = a.department_id
  where a.training_id = p_training
    and (a.kind = 'everyone'
      or (a.kind = 'role' and m.role = a.role)
      or (a.kind = 'team' and lower(btrim(m.team)) = lower(btrim(dep.name)))
      or (a.kind = 'person' and m.user_id = a.user_id))
  group by m.user_id
$$;

-- Brings a published training's assignments in line with its audiences. An unfinished assignment goes
-- when its group no longer reaches the person; a finished one stays on record. Archived trainings are
-- left as they are.
create function private.sync_training(p_training uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t  public.training;
  tz text;
begin
  select * into t from public.training where id = p_training;
  if t.id is null or t.status <> 'published' then return; end if;
  select o.time_zone into tz from public.organization o where o.id = t.org_id;

  insert into public.training_enrollment (org_id, training_id, user_id, required)
  select t.org_id, t.id, r.user_id, r.required from private.training_reach(t.id) r
  on conflict (training_id, user_id) do update set required = excluded.required
    where public.training_enrollment.required is distinct from excluded.required;

  delete from public.training_enrollment e
  where e.training_id = t.id
    and not exists (select 1 from private.training_reach(t.id) r where r.user_id = e.user_id)
    and (select s.completed_at from private.training_state(t.id, e.user_id, e.assigned_at, t.due_days, tz) s) is null;
end $$;

revoke execute on function private.training_reach(uuid) from public;
revoke execute on function private.sync_training(uuid) from public;
grant execute on function private.training_reach(uuid) to service_role;
grant execute on function private.sync_training(uuid) to service_role;

-- Run at commit, so a change made in several steps (renaming a team renames it on each member) is seen whole
create function private.sync_trainings_of_audience() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.sync_training(coalesce(new.training_id, old.training_id));
  return null;
end $$;
create constraint trigger training_audience_sync after insert or update or delete on public.training_audience
  deferrable initially deferred for each row execute function private.sync_trainings_of_audience();

create function private.sync_published_training() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.sync_training(new.id);
  return null;
end $$;
create constraint trigger training_status_sync after update of status on public.training
  deferrable initially deferred for each row execute function private.sync_published_training();

create function private.sync_trainings_of_org() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  t uuid;
begin
  for t in select id from public.training where org_id = coalesce(new.org_id, old.org_id) and status = 'published' loop
    perform private.sync_training(t);
  end loop;
  return null;
end $$;
create constraint trigger org_member_training_sync after insert or update of role, team or delete on public.org_member
  deferrable initially deferred for each row execute function private.sync_trainings_of_org();
create constraint trigger department_training_sync after update of name on public.department
  deferrable initially deferred for each row execute function private.sync_trainings_of_org();

revoke execute on function private.sync_trainings_of_audience() from public;
revoke execute on function private.sync_published_training() from public;
revoke execute on function private.sync_trainings_of_org() from public;

-- ── Who reads what ─────────────────────────────────────────────────────────────────────────────

-- A person's name as the workspace knows it, for a reader in that workspace only, so the training
-- lists can name people without letting anyone look names up elsewhere
create function private.training_name(p_org uuid, p_user text) returns text
language sql stable security definer set search_path = '' as $$
  select case when p_org in (select private.my_org_ids()) then private.member_label(p_org, p_user) end
$$;
revoke execute on function private.training_name(uuid, text) from public;
grant execute on function private.training_name(uuid, text) to authenticated, service_role;

-- Owners and admins manage every training; an approver manages the ones they own
create function private.manages_training(p_training uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.training t
    where t.id = p_training
      and (t.org_id in (select private.my_org_ids_with(array['owner', 'admin']))
           or (t.owner_user_id = (select auth.uid()) and t.org_id in (select private.my_org_ids_with(array['owner', 'admin', 'approver']))))
  )
$$;
revoke execute on function private.manages_training(uuid) from public;
grant execute on function private.manages_training(uuid) to authenticated, service_role;

alter table public.training enable row level security;
alter table public.training_step enable row level security;
alter table public.training_audience enable row level security;
alter table public.training_enrollment enable row level security;
alter table public.training_quiz enable row level security;
alter table public.training_question enable row level security;
alter table public.training_quiz_attempt enable row level security;
alter table public.training_quiz_sheet enable row level security;
alter table public.training_quiz_allowance enable row level security;
alter table public.training_certificate enable row level security;

create policy training_select on public.training for select to authenticated using (
  org_id in (select private.my_org_ids_with(array['owner', 'admin', 'approver']))
  or (status = 'published' and org_id in (select private.my_org_ids())
      and id in (select e.training_id from public.training_enrollment e where e.user_id = (select auth.uid())))
);
create policy training_step_select on public.training_step for select to authenticated using (
  exists (select 1 from public.training t where t.id = training_id)
);
create policy training_audience_select on public.training_audience for select to authenticated using (
  org_id in (select private.my_org_ids_with(array['owner', 'admin', 'approver']))
);
create policy training_enrollment_select on public.training_enrollment for select to authenticated using (
  (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()))
  or org_id in (select private.my_org_ids_with(array['owner', 'admin', 'approver']))
);
create policy training_quiz_select on public.training_quiz for select to authenticated using (
  exists (select 1 from public.training t where t.id = training_id)
);
create policy training_question_select on public.training_question for select to authenticated using (
  exists (select 1 from public.training_quiz q where q.id = quiz_id and private.manages_training(q.training_id))
);
-- Scores are seen by whoever sees the progress; the questions and the answers given stay with whoever manages the training
create policy training_quiz_attempt_select on public.training_quiz_attempt for select to authenticated using (
  (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()))
  or org_id in (select private.my_org_ids_with(array['owner', 'admin', 'approver']))
);
create policy training_quiz_sheet_select on public.training_quiz_sheet for select to authenticated using (
  exists (select 1 from public.training_quiz_attempt a where a.id = attempt_id and private.manages_training(a.training_id))
);
create policy training_quiz_allowance_select on public.training_quiz_allowance for select to authenticated using (
  (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()))
  or org_id in (select private.my_org_ids_with(array['owner', 'admin', 'approver']))
);
create policy training_certificate_select on public.training_certificate for select to authenticated using (
  (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()))
  or org_id in (select private.my_org_ids_with(array['owner', 'admin', 'approver']))
);
grant select on public.training, public.training_step, public.training_audience, public.training_enrollment,
  public.training_quiz, public.training_question, public.training_quiz_attempt, public.training_quiz_sheet,
  public.training_quiz_allowance, public.training_certificate to authenticated;
grant all on public.training, public.training_step, public.training_audience, public.training_enrollment,
  public.training_quiz, public.training_question, public.training_quiz_attempt, public.training_quiz_sheet,
  public.training_quiz_allowance, public.training_certificate to service_role;

-- ── What the pages read ────────────────────────────────────────────────────────────────────────

-- The reader's own assignments in published trainings, with their progress
create function public.my_trainings(p_org uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'title', t.title, 'description', t.description, 'inOrder', t.in_order,
    'owner', case when t.owner_user_id is null then null else jsonb_build_object('id', t.owner_user_id, 'name', private.training_name(t.org_id, t.owner_user_id)) end,
    'required', e.required, 'assignedAt', e.assigned_at,
    'dueOn', s.due_on, 'status', s.status, 'total', s.total, 'done', s.done, 'completedAt', s.completed_at,
    'certificateId', case when s.status = 'completed' then (select c.id from public.training_certificate c
      where c.training_id = t.id and c.user_id = e.user_id) end
  )), '[]'::jsonb)
  from public.training_enrollment e
  join public.training t on t.id = e.training_id and t.status = 'published'
  join public.organization o on o.id = t.org_id
  cross join lateral private.training_state(t.id, e.user_id, e.assigned_at, t.due_days, o.time_zone) s
  where e.org_id = p_org and e.user_id = (select auth.uid())
$$;

-- Every training the reader may see, with how many are assigned, finished and overdue
create function public.workspace_trainings(p_org uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'title', t.title, 'description', t.description, 'status', t.status, 'inOrder', t.in_order, 'dueDays', t.due_days,
    'owner', case when t.owner_user_id is null then null else jsonb_build_object('id', t.owner_user_id, 'name', private.training_name(t.org_id, t.owner_user_id)) end,
    'steps', (select count(*) from public.training_step ts where ts.training_id = t.id),
    'assigned', p.assigned, 'completed', p.completed, 'overdue', p.overdue,
    'updatedAt', t.updated_at, 'publishedAt', t.published_at
  ) order by t.updated_at desc), '[]'::jsonb)
  from public.training t
  join public.organization o on o.id = t.org_id
  cross join lateral (
    select count(*)::integer as assigned,
      count(*) filter (where s.status = 'completed')::integer as completed,
      count(*) filter (where s.status = 'overdue')::integer as overdue
    from public.training_enrollment e
    cross join lateral private.training_state(t.id, e.user_id, e.assigned_at, t.due_days, o.time_zone) s
    where e.training_id = t.id
  ) p
  where t.org_id = p_org
$$;

-- One training as the reader may see it: its documents with the reader's own reading and quiz, their
-- assignment and certificate, and for those who see everyone's progress, who it is assigned to and
-- how each person is getting on
create function public.training_page(p_training uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id, 'orgId', t.org_id, 'title', t.title, 'description', t.description, 'status', t.status,
    'inOrder', t.in_order, 'dueDays', t.due_days, 'certificate', t.certificate, 'certificateCheckable', t.certificate_checkable,
    'publishedAt', t.published_at, 'archivedAt', t.archived_at, 'createdAt', t.created_at, 'updatedAt', t.updated_at,
    'owner', case when t.owner_user_id is null then null else jsonb_build_object('id', t.owner_user_id, 'name', private.training_name(t.org_id, t.owner_user_id)) end,
    'steps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ts.id, 'position', ts.position,
        'document', jsonb_build_object('id', d.id, 'number', d.number, 'title', d.title, 'status', d.status, 'version', d.current_version,
          'docType', d.doc_type, 'requiresAcknowledgment', d.requires_acknowledgment),
        'doneAt', private.training_step_done_at(t.id, d.id, (select auth.uid())),
        'readAt', private.training_step_done_at(d.id, (select auth.uid())),
        'quiz', (select jsonb_build_object('id', q.id, 'status', q.status, 'questions', q.question_count, 'ready', q.ready_count,
                   'passMark', q.pass_mark, 'drawCount', q.draw_count, 'maxAttempts', q.max_attempts)
                 from public.training_quiz q where q.training_id = t.id and q.document_id = d.id),
        'myQuiz', (select jsonb_build_object('attempts', count(a.id), 'best', max(a.score),
                     'passedAt', min(a.submitted_at) filter (where a.passed))
                   from public.training_quiz q join public.training_quiz_attempt a on a.quiz_id = q.id
                   where q.training_id = t.id and q.document_id = d.id and a.user_id = (select auth.uid()) and a.submitted_at is not null)
      ) order by ts.position)
      from public.training_step ts join public.document d on d.id = ts.document_id
      where ts.training_id = t.id
    ), '[]'::jsonb),
    'mine', (
      select jsonb_build_object('required', e.required, 'assignedAt', e.assigned_at, 'dueOn', s.due_on, 'status', s.status,
        'total', s.total, 'done', s.done, 'completedAt', s.completed_at)
      from public.training_enrollment e
      cross join lateral private.training_state(t.id, e.user_id, e.assigned_at, t.due_days, o.time_zone) s
      where e.training_id = t.id and e.user_id = (select auth.uid())
    ),
    'myCertificate', (
      select jsonb_build_object('id', c.id, 'number', c.number, 'completedAt', c.completed_at)
      from public.training_certificate c where c.training_id = t.id and c.user_id = (select auth.uid())
    ),
    'audiences', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'kind', a.kind, 'role', a.role, 'departmentId', a.department_id, 'department', dep.name,
        'userId', a.user_id, 'name', case when a.user_id is null then null else private.training_name(a.org_id, a.user_id) end,
        'required', a.required
      ) order by a.created_at, a.id)
      from public.training_audience a left join public.department dep on dep.id = a.department_id
      where a.training_id = t.id
    ), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'userId', e.user_id, 'name', private.training_name(e.org_id, e.user_id),
        'role', m.role, 'team', m.team, 'member', m.user_id is not null,
        'required', e.required, 'assignedAt', e.assigned_at,
        'dueOn', s.due_on, 'status', s.status, 'total', s.total, 'done', s.done, 'completedAt', s.completed_at
      ))
      from public.training_enrollment e
      left join public.org_member m on m.org_id = e.org_id and m.user_id = e.user_id
      cross join lateral private.training_state(t.id, e.user_id, e.assigned_at, t.due_days, o.time_zone) s
      where e.training_id = t.id
    ), '[]'::jsonb)
  )
  from public.training t
  join public.organization o on o.id = t.org_id
  where t.id = p_training
$$;

-- Current members against published trainings, for those who see everyone's progress, with when each
-- last read a training document or took a quiz
create function public.training_matrix(p_org uuid) returns jsonb
language sql stable set search_path = '' as $$
  with t as (
    select t.id, t.title, t.due_days from public.training t where t.org_id = p_org and t.status = 'published'
  ), e as (
    select e.training_id, e.user_id, e.required, e.assigned_at, s.due_on, s.status, s.total, s.done, s.completed_at
    from public.training_enrollment e
    join t on t.id = e.training_id
    join public.organization o on o.id = e.org_id
    cross join lateral private.training_state(e.training_id, e.user_id, e.assigned_at, t.due_days, o.time_zone) s
    where e.org_id = p_org
  ), active as (
    select user_id, max(at) as at from (
      select a.user_id, a.acknowledged_at as at from public.document_acknowledgment a
      where a.org_id = p_org and a.document_id in (select s.document_id from public.training_step s where s.org_id = p_org)
      union all
      select q.user_id, q.submitted_at from public.training_quiz_attempt q where q.org_id = p_org and q.submitted_at is not null
    ) x group by user_id
  )
  select jsonb_build_object(
    'trainings', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title) order by lower(t.title), t.id) from t), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'userId', m.user_id, 'name', private.training_name(p_org, m.user_id), 'role', m.role, 'team', m.team, 'joinedAt', m.joined_at,
        'lastActiveAt', (select active.at from active where active.user_id = m.user_id),
        'cells', coalesce((
          select jsonb_object_agg(e.training_id, jsonb_build_object(
            'required', e.required, 'assignedAt', e.assigned_at, 'dueOn', e.due_on, 'status', e.status,
            'total', e.total, 'done', e.done, 'completedAt', e.completed_at))
          from e where e.user_id = m.user_id
        ), '{}'::jsonb)
      ) order by lower(private.training_name(p_org, m.user_id)), m.user_id)
      from public.org_member m where m.org_id = p_org
    ), '[]'::jsonb)
  )
  where p_org in (select private.my_org_ids_with(array['owner', 'admin', 'approver']))
$$;

-- One person's published trainings with each document's read date and quiz attempts, and their certificates
create function public.training_person(p_org uuid, p_user text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'userId', p_user, 'name', private.training_name(p_org, p_user),
    'role', m.role, 'team', m.team, 'joinedAt', m.joined_at, 'member', m.user_id is not null,
    'trainings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'required', e.required, 'assignedAt', e.assigned_at,
        'dueOn', s.due_on, 'status', s.status, 'total', s.total, 'done', s.done, 'completedAt', s.completed_at,
        'manage', private.manages_training(t.id),
        'certificate', (select jsonb_build_object('id', c.id, 'number', c.number, 'completedAt', c.completed_at)
                        from public.training_certificate c where c.training_id = t.id and c.user_id = p_user),
        'steps', coalesce((
          select jsonb_agg(jsonb_build_object(
            'documentId', d.id, 'number', d.number, 'title', d.title,
            'readAt', private.training_step_done_at(d.id, p_user),
            'doneAt', private.training_step_done_at(t.id, d.id, p_user),
            'quiz', (
              select jsonb_build_object(
                'id', q.id, 'passMark', q.pass_mark, 'maxAttempts', q.max_attempts,
                'extra', (select coalesce(sum(g.attempts), 0) from public.training_quiz_allowance g where g.quiz_id = q.id and g.user_id = p_user),
                'attempts', coalesce((
                  select jsonb_agg(jsonb_build_object('id', a.id, 'score', a.score, 'passed', a.passed, 'startedAt', a.started_at,
                    'submittedAt', a.submitted_at, 'version', a.document_version) order by a.submitted_at)
                  from public.training_quiz_attempt a where a.quiz_id = q.id and a.user_id = p_user and a.submitted_at is not null
                ), '[]'::jsonb))
              from public.training_quiz q where q.training_id = t.id and q.document_id = d.id and q.status = 'published')
          ) order by ts.position)
          from public.training_step ts join public.document d on d.id = ts.document_id and d.status = 'published'
          where ts.training_id = t.id
        ), '[]'::jsonb)
      ) order by s.status = 'completed', s.due_on nulls last, lower(t.title))
      from public.training_enrollment e
      join public.training t on t.id = e.training_id and t.status = 'published'
      join public.organization o on o.id = t.org_id
      cross join lateral private.training_state(t.id, e.user_id, e.assigned_at, t.due_days, o.time_zone) s
      where e.org_id = p_org and e.user_id = p_user
    ), '[]'::jsonb)
  )
  from (select 1) one
  left join public.org_member m on m.org_id = p_org and m.user_id = p_user
  where (p_user = (select auth.uid()) and p_org in (select private.my_org_ids()))
    or p_org in (select private.my_org_ids_with(array['owner', 'admin', 'approver']))
$$;

grant execute on function public.my_trainings(uuid) to authenticated;
grant execute on function public.workspace_trainings(uuid) to authenticated;
grant execute on function public.training_page(uuid) to authenticated;
grant execute on function public.training_matrix(uuid) to authenticated;
grant execute on function public.training_person(uuid, text) to authenticated;

-- ── Certificates awarded on finishing ──────────────────────────────────────────────────────────

create function private.new_certificate_number() returns text
language plpgsql volatile set search_path = '' as $$
declare
  n text;
begin
  loop
    n := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))::bit(48)::bigint) % 1000000000000)::text, 12, '0');
    n := substr(n, 1, 4) || '-' || substr(n, 5, 4) || '-' || substr(n, 9, 4);
    exit when not exists (select 1 from public.training_certificate c where c.number = n);
  end loop;
  return n;
end $$;
revoke execute on function private.new_certificate_number() from public;

-- Awards a certificate to one person for each published training that gives one and that they have
-- just finished. Called when they confirm reading a document or pass a quiz; one already awarded stays.
create function private.award_certificates(p_org uuid, p_user text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.training_certificate (org_id, training_id, user_id, number, person_name, training_title, org_name, completed_at)
  select t.org_id, t.id, p_user, private.new_certificate_number(),
    coalesce(nullif(btrim(m.display_name), ''), nullif(btrim(u.name), ''), nullif(btrim(m.email), ''), ''),
    t.title, o.name, s.completed_at
  from public.training_enrollment e
  join public.training t on t.id = e.training_id and t.status = 'published' and t.certificate
  join public.organization o on o.id = t.org_id
  left join public.org_member m on m.org_id = t.org_id and m.user_id = p_user
  left join auth."user" u on u.id = p_user
  cross join lateral private.training_state(t.id, p_user, e.assigned_at, t.due_days, o.time_zone) s
  where e.org_id = p_org and e.user_id = p_user and s.completed_at is not null
    and not exists (select 1 from public.training_certificate c where c.training_id = t.id and c.user_id = p_user)
  on conflict (training_id, user_id) do nothing;
end $$;
revoke execute on function private.award_certificates(uuid, text) from public;

create function private.award_certificates_on_read() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.award_certificates(new.org_id, new.user_id);
  return null;
end $$;
revoke execute on function private.award_certificates_on_read() from public;
create trigger training_certificate_on_read after insert on public.document_acknowledgment
  for each row execute function private.award_certificates_on_read();

create function private.award_certificates_on_pass() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.passed and old.passed is distinct from true then
    perform private.award_certificates(new.org_id, new.user_id);
  end if;
  return null;
end $$;
revoke execute on function private.award_certificates_on_pass() from public;
create trigger training_certificate_on_pass after update of passed on public.training_quiz_attempt
  for each row execute function private.award_certificates_on_pass();

-- Opens without signing in, and only for a training that lets anyone check; an email address is never shown
create function public.verify_certificate(p_number text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'number', c.number,
    'name', case when c.person_name = '' or c.person_name like '%@%' then null else c.person_name end,
    'training', c.training_title, 'workspace', c.org_name,
    'completedOn', (c.completed_at at time zone o.time_zone)::date)
  from public.training_certificate c
  join public.training t on t.id = c.training_id
  join public.organization o on o.id = c.org_id
  where c.number = btrim(p_number) and t.certificate_checkable
$$;
revoke all on function public.verify_certificate(text) from public;
grant execute on function public.verify_certificate(text) to anon, authenticated;

-- ── Notifications ──────────────────────────────────────────────────────────────────────────────
-- Training tells people when it's assigned, reminds required training due within 3 days or overdue
-- on the workspace's reminder days, and whoever manages a training can remind those who haven't
-- finished.

alter table public.notification drop constraint notification_kind_check;
alter table public.notification add constraint notification_kind_check
  check (kind in ('approval', 'changes_requested', 'outcome', 'decision', 'acknowledge', 'review_due', 'training'));
alter table public.notification drop constraint notification_event_check;
alter table public.notification add constraint notification_event_check
  check (event in ('', 'published', 'rejected', 'stale', 'overdue', 'assigned', 'due', 'nudge'));
alter table public.notification drop constraint notification_subject_type_check;
alter table public.notification add constraint notification_subject_type_check
  check (subject_type in ('revision', 'change_set', 'decision', 'document', 'training'));

-- Told once when assigned, unless every document is done already
create function private.notify_on_enrollment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  t  public.training;
  tz text;
  s  record;
begin
  select * into t from public.training where id = new.training_id;
  if t.id is null or t.status <> 'published' then
    return null;
  end if;
  select o.time_zone into tz from public.organization o where o.id = new.org_id;
  select * into s from private.training_state(t.id, new.user_id, new.assigned_at, t.due_days, tz);
  if s.completed_at is not null or s.total = 0 then
    return null;
  end if;
  -- The server assigns with its own key, so the training's owner stands in for whoever assigned it;
  -- someone assigned it as they join is still told
  perform private.notify(new.org_id, new.user_id, 'training', 'assigned', 'training', t.id, '', t.title,
    case when private.acting_user() = new.user_id then t.owner_user_id else coalesce(private.acting_user(), t.owner_user_id) end,
    jsonb_strip_nulls(jsonb_build_object('due', s.due_on, 'optional', case when new.required then null else true end)),
    '/training/' || t.id, 'training:' || t.id, true);
  return null;
end $$;
revoke execute on function private.notify_on_enrollment() from public;
create trigger training_enrollment_notify after insert on public.training_enrollment
  for each row execute function private.notify_on_enrollment();

-- Whoever manages a training reminds people who haven't finished it, at most once a day each
create function public.remind_training(p_training uuid, p_users text[], p_note text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  t     public.training;
  tz    text;
  today date;
  note  text := nullif(btrim(coalesce(p_note, '')), '');
  r     record;
  n     integer := 0;
begin
  select * into t from public.training where id = p_training;
  if t.id is null or not private.manages_training(t.id) then
    raise exception 'Only whoever manages this training can remind people of it' using errcode = '42501';
  end if;
  if char_length(coalesce(note, '')) > 500 then
    raise exception 'A message is at most 500 characters' using errcode = '22001';
  end if;
  if t.status <> 'published' then
    return 0;
  end if;
  select o.time_zone into tz from public.organization o where o.id = t.org_id;
  today := (now() at time zone tz)::date;
  for r in
    select e.user_id, s.due_on
      from public.training_enrollment e
      cross join lateral private.training_state(t.id, e.user_id, e.assigned_at, t.due_days, tz) s
      left join public.notification nt on nt.user_id = e.user_id and nt.dedupe_key = 'training:' || t.id
     where e.training_id = t.id and e.user_id = any (p_users) and e.user_id <> (select auth.uid())
       and s.completed_at is null and s.total > 0
       and not coalesce(nt.event = 'nudge' and (nt.created_at at time zone tz)::date = today, false)
  loop
    perform private.notify(t.org_id, r.user_id, 'training', 'nudge', 'training', t.id, '', t.title, (select auth.uid()),
      jsonb_strip_nulls(jsonb_build_object('due', r.due_on, 'note', note)), '/training/' || t.id, 'training:' || t.id, true);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.remind_training(uuid, text[], text) from public, anon;
grant execute on function public.remind_training(uuid, text[], text) to authenticated;

-- Reminders now also tell people of required training not finished that's due within 3 days or overdue
create or replace function public.send_reminders(p_org uuid default null, p_at timestamptz default now(), p_force boolean default false) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  o     record;
  r     record;
  today date;
  n     integer := 0;
  force boolean := p_force and p_org is not null;
begin
  for o in
    select org.id, org.time_zone, org.reminder_days
      from public.organization org
     where org.reminder_days > 0 and (p_org is null or org.id = p_org)
       and (force or (
             extract(isodow from p_at at time zone org.time_zone) between 1 and 5
         and (p_at at time zone org.time_zone)::time >= time '09:00'
         and org.reminded_on is distinct from (p_at at time zone org.time_zone)::date))
     for update of org skip locked
  loop
    today := (p_at at time zone o.time_zone)::date;
    update public.organization set reminded_on = today where id = o.id;

    -- Approvers whose turn it is and who haven't acted, on a change still waiting for approval (not
    -- one sent back for changes, which waits on its proposer, nor one decided). Last told: their
    -- notification, or when the turn was announced if the list no longer has it.
    for r in
      select a.id, a.approver_user_id, a.stage_label, rev.id as rev_id, rev.ref, rev.title, rev.proposed_by
        from public.approval a
        join public.revision rev on rev.id = a.revision_id
        left join public.notification nt on nt.user_id = a.approver_user_id and nt.dedupe_key = 'approval:' || a.id
       where a.org_id = o.id and a.action = 'pending' and a.notified_at is not null and rev.status = 'pending'
         and a.stage = (select min(x.stage) from public.approval x where x.revision_id = rev.id and x.action in ('pending', 'changes_requested'))
         and today - (coalesce(nt.created_at, a.notified_at) at time zone o.time_zone)::date >= o.reminder_days
       order by rev.created_at, a.id
    loop
      if private.remind(o.id, r.approver_user_id, 'approval', '', 'revision', r.rev_id, r.ref, r.title, r.proposed_by,
                        jsonb_build_object('step', r.stage_label), '/review/' || r.ref, 'approval:' || r.id, p_at) then
        n := n + 1;
      end if;
    end loop;

    -- Members yet to confirm reading a document's current version. Last told: their notification of
    -- that version, or, if the list no longer has it, when the version came out or when they
    -- joined, whichever is later.
    for r in
      select d.id, d.number, d.title, d.current_version, m.user_id
        from public.document d
        join public.org_member m on m.org_id = d.org_id
        left join public.notification nt on nt.user_id = m.user_id and nt.dedupe_key = 'acknowledge:' || d.id || ':' || d.current_version
       where d.org_id = o.id and d.status = 'published' and d.requires_acknowledgment and d.current_version > 0
         and not exists (select 1 from public.document_acknowledgment k
                          where k.document_id = d.id and k.version = d.current_version and k.user_id = m.user_id)
         and today - (coalesce(nt.created_at, greatest(
               (select v.created_at from public.document_version v where v.document_id = d.id and v.version = d.current_version),
               m.joined_at)) at time zone o.time_zone)::date >= o.reminder_days
       order by d.number, m.user_id
    loop
      if private.remind(o.id, r.user_id, 'acknowledge', '', 'document', r.id, coalesce(r.number, ''), r.title, null,
                        jsonb_build_object('version', r.current_version), '/library/' || r.id,
                        'acknowledge:' || r.id || ':' || r.current_version, p_at) then
        n := n + 1;
      end if;
    end loop;

    -- Owners of published documents past their review date. They were told 30 days before;
    -- reminders start once it's overdue.
    for r in
      select d.id, d.number, d.title, d.owner_user_id, d.next_review_on
        from public.document d
        left join public.notification nt on nt.user_id = d.owner_user_id and nt.dedupe_key = 'review_due:' || d.id || ':' || d.next_review_on
       where d.org_id = o.id and d.status = 'published' and d.owner_user_id is not null and d.next_review_on is not null
         and d.next_review_on < today
         and today - coalesce((nt.created_at at time zone o.time_zone)::date, d.next_review_on - 30) >= o.reminder_days
       order by d.next_review_on, d.number
    loop
      if private.remind(o.id, r.owner_user_id, 'review_due', 'overdue', 'document', r.id, coalesce(r.number, ''), r.title, null,
                        jsonb_build_object('due', r.next_review_on), '/library/' || r.id,
                        'review_due:' || r.id || ':' || r.next_review_on, p_at) then
        n := n + 1;
      end if;
    end loop;

    -- Required training not finished that's due within 3 days or overdue, as private.notify_on_enrollment
    -- told them of it
    for r in
      select t.id, t.title, e.user_id, s.due_on, s.done, s.total
        from public.training_enrollment e
        join public.training t on t.id = e.training_id and t.status = 'published'
        cross join lateral private.training_state(t.id, e.user_id, e.assigned_at, t.due_days, o.time_zone) s
        left join public.notification nt on nt.user_id = e.user_id and nt.dedupe_key = 'training:' || t.id
       where e.org_id = o.id and e.required and s.completed_at is null and s.total > 0 and s.due_on is not null
         and s.due_on - today <= 3
         and today - (coalesce(nt.created_at, e.assigned_at) at time zone o.time_zone)::date >= o.reminder_days
       order by s.due_on, t.title, e.user_id
    loop
      if private.remind(o.id, r.user_id, 'training', case when r.due_on < today then 'overdue' else 'due' end, 'training', r.id, '', r.title, null,
                        jsonb_build_object('due', r.due_on, 'done', r.done, 'total', r.total), '/training/' || r.id,
                        'training:' || r.id, p_at) then
        n := n + 1;
      end if;
    end loop;
  end loop;
  return n;
end $$;
