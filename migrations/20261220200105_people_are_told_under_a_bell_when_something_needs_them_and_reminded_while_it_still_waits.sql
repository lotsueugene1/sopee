-- people are told under a bell when something needs them and reminded while it still waits

-- Notifications. Each goes to the person who has to act, never to whoever caused it, and the
-- database writes them as the work happens, so no way of approving, publishing or rejecting can
-- skip one. People read and mark their own; nobody else sees them. They are kept 30 days.

create table public.notification (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organization(id) on delete cascade,
  user_id       text not null references auth."user"(id) on delete cascade,
  kind          text not null check (kind in ('approval', 'changes_requested', 'outcome', 'decision', 'acknowledge', 'review_due')),
  -- outcome: published, rejected or stale; review_due: overdue when it was already past
  event         text not null default '' check (event in ('', 'published', 'rejected', 'stale', 'overdue')),
  subject_type  text not null check (subject_type in ('revision', 'change_set', 'decision', 'document')),
  subject_id    uuid not null,
  -- The item as it was when they were told: REV-4012, CS-12, DEC-7 or the document's number
  ref           text not null default '' check (char_length(ref) <= 40),
  title         text not null check (char_length(title) <= 500),
  actor_user_id text references auth."user"(id) on delete set null,
  actor_label   text not null default '' check (char_length(actor_label) <= 320),
  detail        jsonb not null default '{}' check (jsonb_typeof(detail) = 'object'),
  link          text not null check (link ~ '^/[^\s?#]*$' and char_length(link) <= 500),
  -- One notification per person for each thing they are told; a turn that comes round again, or a
  -- reminder, brings the same one back to the top as unread
  dedupe_key    text not null check (char_length(dedupe_key) <= 200),
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  unique (user_id, dedupe_key)
);
create index notification_mine_idx on public.notification (user_id, org_id, created_at desc);
create index notification_created_idx on public.notification (created_at);

alter table public.notification enable row level security;
create policy notification_select on public.notification for select to authenticated
  using (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()));
create policy notification_update on public.notification for update to authenticated
  using (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()))
  with check (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()));
-- Marking read and unread is all anyone does to their own
grant select, update (read_at) on public.notification to authenticated;
grant all on public.notification to service_role;

-- A member's name as the workspace shows it
create function private.member_label(p_org uuid, p_user text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select coalesce(nullif(btrim(m.display_name), ''), nullif(btrim(m.email), '')) from public.org_member m where m.org_id = p_org and m.user_id = p_user),
    (select nullif(btrim(u.name), '') from auth."user" u where u.id = p_user),
    '')
$$;

-- The signed-in person doing something. The server's own access has an id of its own that is
-- nobody's account, so a change the server saves counts as nobody's here.
create function private.acting_user() returns text
language sql stable security definer set search_path = '' as $$
  select u.id from auth."user" u where u.id = (select auth.uid())
$$;

-- Tells one member about one thing. Nobody is told about their own action, and only current
-- members of the workspace are told anything. p_again: when it was already told, bring it back as new.
create function private.notify(
  p_org uuid, p_user text, p_kind text, p_event text, p_subject_type text, p_subject_id uuid, p_ref text,
  p_title text, p_actor text, p_detail jsonb, p_link text, p_key text, p_again boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor text := (select u.id from auth."user" u where u.id = p_actor);
begin
  if p_user is null or p_user = actor then
    return;
  end if;
  if not exists (select 1 from public.org_member m where m.org_id = p_org and m.user_id = p_user) then
    return;
  end if;
  insert into public.notification (org_id, user_id, kind, event, subject_type, subject_id, ref, title, actor_user_id, actor_label, detail, link, dedupe_key)
    values (p_org, p_user, p_kind, coalesce(p_event, ''), p_subject_type, p_subject_id, left(coalesce(p_ref, ''), 40), left(p_title, 500), actor,
            left(case when actor is null then 'Sopee' else coalesce(nullif(private.member_label(p_org, actor), ''), 'A member') end, 320),
            coalesce(p_detail, '{}'), p_link, p_key)
  on conflict (user_id, dedupe_key) do update
    set created_at = now(), read_at = null, event = excluded.event, title = excluded.title, actor_user_id = excluded.actor_user_id,
        actor_label = excluded.actor_label, detail = excluded.detail, link = excluded.link
    where p_again;
end $$;

-- ── Waiting for your approval ──────────────────────────────────────────────────────────────────
-- The approvers of a change's current step are told once per turn. A turn starts when the change
-- is sent, when the step before finishes, when a step is handed on to them, and again when the
-- draft is edited after they asked for changes (resubmit_after_edit puts their approval back to
-- pending).
alter table public.approval add column notified_at timestamptz;
-- Work already waiting when this arrived isn't announced all at once
update public.approval set notified_at = now() where action = 'pending';

create function private.notify_approval_turns(p_revision uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  rev public.revision;
  cur smallint;
  a   record;
begin
  select * into rev from public.revision where id = p_revision;
  -- Drafts aren't sent yet, and a change waits while changes are requested
  if not found or rev.status <> 'pending' then
    return;
  end if;
  select min(stage) into cur from public.approval where revision_id = rev.id and action in ('pending', 'changes_requested');
  if cur is null then
    return;
  end if;
  for a in
    select id, approver_user_id, stage_label from public.approval
     where revision_id = rev.id and stage = cur and action = 'pending' and notified_at is null
     order by id for update
  loop
    -- From whoever brought it to them: the approver of the step before, or the proposer
    perform private.notify(rev.org_id, a.approver_user_id, 'approval', '', 'revision', rev.id, rev.ref, rev.title,
      coalesce(private.acting_user(), rev.proposed_by), jsonb_build_object('step', a.stage_label), '/review/' || rev.ref,
      'approval:' || a.id, true);
    update public.approval set notified_at = now() where id = a.id;
  end loop;
end $$;

create function private.approval_turn_again() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.action = 'pending' and old.action <> 'pending' then
    new.notified_at := null;
  end if;
  return new;
end $$;
create trigger approval_turn_again before update of action on public.approval
  for each row execute function private.approval_turn_again();

-- ── Changes requested ──────────────────────────────────────────────────────────────────────────
create function private.notify_on_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  rev public.revision;
begin
  if tg_op = 'UPDATE' and new.action = 'changes_requested' and old.action is distinct from 'changes_requested' then
    select * into rev from public.revision where id = new.revision_id;
    perform private.notify(new.org_id, rev.proposed_by, 'changes_requested', '', 'revision', rev.id, rev.ref, rev.title,
      new.acted_by, jsonb_strip_nulls(jsonb_build_object('note', new.note)), '/review/' || rev.ref,
      'changes_requested:' || new.id, true);
  end if;
  perform private.notify_approval_turns(new.revision_id);
  return null;
end $$;
-- Worked out once the whole action is saved. Rejecting saves the approver's answer first and the
-- change's status after it (act_on_revision): worked out at once, a rejection by the last approver
-- on a step would look like the step finishing and tell the next step it was their turn.
create constraint trigger approval_notifies after insert or update of action on public.approval
  deferrable initially deferred
  for each row execute function private.notify_on_approval();

-- ── Your change was published, rejected or can no longer be published ─────────────────────────
-- To the proposer, once for a change request that covers several documents: they are published
-- or rejected together. There's no separate "approved": the last approval publishes.
create function private.notify_on_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  cs        public.change_set;
  subj_type text := 'revision';
  subj      uuid := new.id;
  subj_ref  text := new.ref;
  subj_name text := new.title;
  why       text;
begin
  if new.status = 'pending' then
    perform private.notify_approval_turns(new.id);
    return null;
  end if;
  if new.status not in ('published', 'rejected', 'stale') then
    return null;
  end if;
  if new.change_set_id is not null then
    select * into cs from public.change_set where id = new.change_set_id;
    if found then
      subj_type := 'change_set'; subj := cs.id; subj_ref := cs.ref; subj_name := cs.title;
    end if;
  end if;
  if new.status = 'rejected' then
    select a.note into why from public.approval a
     where a.revision_id = new.id and a.action = 'rejected' order by a.acted_at desc nulls last limit 1;
  end if;
  perform private.notify(new.org_id, new.proposed_by, 'outcome', new.status, subj_type, subj, subj_ref, subj_name,
    private.acting_user(), jsonb_strip_nulls(jsonb_build_object('note', why)), '/review/' || subj_ref,
    'outcome:' || subj || ':' || new.status, false);
  return null;
end $$;
create trigger revision_notifies after update on public.revision
  for each row when (old.status is distinct from new.status) execute function private.notify_on_revision();

-- ── A new version needs your read confirmation ─────────────────────────────────────────────────
-- Every member who hasn't confirmed it, when a document that requires it publishes a version, or
-- starts requiring it (the Library's own rule, needsAcknowledgment)
create function private.notify_on_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  if new.status <> 'published' or not new.requires_acknowledgment or new.current_version < 1 then
    return null;
  end if;
  if tg_op = 'UPDATE' and old.status = 'published' and old.requires_acknowledgment and old.current_version = new.current_version then
    return null;
  end if;
  for m in
    select o.user_id from public.org_member o
     where o.org_id = new.org_id
       and not exists (select 1 from public.document_acknowledgment k
                        where k.document_id = new.id and k.version = new.current_version and k.user_id = o.user_id)
  loop
    perform private.notify(new.org_id, m.user_id, 'acknowledge', '', 'document', new.id, coalesce(new.number, ''), new.title,
      private.acting_user(), jsonb_build_object('version', new.current_version), '/library/' || new.id,
      'acknowledge:' || new.id || ':' || new.current_version, false);
  end loop;
  return null;
end $$;
create trigger document_notifies after insert or update of status, current_version, requires_acknowledgment on public.document
  for each row execute function private.notify_on_document();

-- ── A document you own is due for review ───────────────────────────────────────────────────────
-- Its owner, once per due date, when it enters the Library's "Review due" window (30 days, in the
-- workspace's time zone). The background work asks on every run.
alter table public.document add column review_notified_for date;
-- Reviews already due when this arrived aren't announced all at once
update public.document d set review_notified_for = d.next_review_on
  from public.organization o
 where o.id = d.org_id and d.next_review_on is not null
   and d.next_review_on <= (now() at time zone o.time_zone)::date + 30;

create function public.notify_reviews_due(p_org uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  d record;
  n integer := 0;
begin
  for d in
    select doc.id, doc.org_id, doc.number, doc.title, doc.owner_user_id, doc.next_review_on,
           (now() at time zone o.time_zone)::date as today
      from public.document doc
      join public.organization o on o.id = doc.org_id
     where doc.status = 'published' and doc.owner_user_id is not null and doc.next_review_on is not null
       and doc.review_notified_for is distinct from doc.next_review_on
       and (p_org is null or doc.org_id = p_org)
       and doc.next_review_on <= (now() at time zone o.time_zone)::date + 30
     for update of doc skip locked
  loop
    perform private.notify(d.org_id, d.owner_user_id, 'review_due', case when d.next_review_on < d.today then 'overdue' else '' end,
      'document', d.id, coalesce(d.number, ''), d.title, null, jsonb_build_object('due', d.next_review_on), '/library/' || d.id,
      'review_due:' || d.id || ':' || d.next_review_on, false);
    update public.document set review_notified_for = d.next_review_on where id = d.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.notify_reviews_due(uuid) from public, anon, authenticated;
grant execute on function public.notify_reviews_due(uuid) to service_role;

-- ── A decision needs confirming ────────────────────────────────────────────────────────────────
-- The server works out who the decision authority rules let confirm it (canConfirm) when Sopee
-- finds it, and tells them through here
create function public.notify_decision_review(p_decision uuid, p_people text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  dec public.decision;
  who text;
begin
  select * into dec from public.decision where id = p_decision;
  if not found then
    return;
  end if;
  foreach who in array coalesce(p_people, '{}') loop
    perform private.notify(dec.org_id, who, 'decision', '', 'decision', dec.id, dec.ref, dec.summary, dec.decided_by_user_id,
      jsonb_strip_nulls(jsonb_build_object('maker', nullif(btrim(dec.decided_by_name), ''))), '/decisions/' || dec.ref,
      'decision:' || dec.id, false);
  end loop;
end $$;
revoke all on function public.notify_decision_review(uuid, text[]) from public, anon, authenticated;
grant execute on function public.notify_decision_review(uuid, text[]) to service_role;

-- ── Kept 30 days ───────────────────────────────────────────────────────────────────────────────
create function public.clear_old_notifications() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  delete from public.notification where created_at < now() - interval '30 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.clear_old_notifications() from public, anon, authenticated;
grant execute on function public.clear_old_notifications() to service_role;

-- ── Reminders ──────────────────────────────────────────────────────────────────────────────────
-- Whoever still has to act is told again, until it's done: an approver whose turn it is, a member
-- yet to confirm reading the current version, and the owner of a document past its review date. A
-- reminder is the notification told again: back to unread at the top of the list, with "Reminder"
-- in its words, keeping who it came from.
--
-- How often is one setting for the workspace, chosen by its owners and admins: every day, 2 days,
-- 3 days (the default), a week, or never. The first reminder comes that long after the person was
-- last told, and again that long after each reminder, counted in the workspace's days. They go on
-- weekday mornings, from 9:00 in the workspace's time zone, at the first background run from then,
-- once a day. An admin can also send them at once; the same days are still counted, so nobody is
-- reminded twice inside the workspace's interval.

alter table public.organization
  add column reminder_days smallint not null default 3 check (reminder_days in (0, 1, 2, 3, 7)),
  -- The workspace's day its reminders last went: once a day
  add column reminded_on date;
-- Owners and admins change it as they change the other settings (organization_update)
grant update (reminder_days) on public.organization to authenticated;

-- Tells one member again about one thing they still have to do. The notification they have comes
-- back unread at the top, marked as a reminder, from whoever it came from; one they no longer have
-- (the list keeps 30 days) is written again. Only current members are reminded. p_at: the run's
-- moment, which the next run counts days from. True when it was told.
create function private.remind(
  p_org uuid, p_user text, p_kind text, p_event text, p_subject_type text, p_subject_id uuid, p_ref text,
  p_title text, p_actor text, p_detail jsonb, p_link text, p_key text, p_at timestamptz
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor text := (select u.id from auth."user" u where u.id = p_actor);
  said  jsonb := coalesce(p_detail, '{}') || jsonb_build_object('reminder', true);
begin
  if p_user is null or not exists (select 1 from public.org_member m where m.org_id = p_org and m.user_id = p_user) then
    return false;
  end if;
  update public.notification
     set created_at = p_at, read_at = null,
         event = coalesce(p_event, ''), ref = left(coalesce(p_ref, ''), 40), title = left(p_title, 500), detail = said, link = p_link
   where user_id = p_user and dedupe_key = p_key;
  if not found then
    insert into public.notification (org_id, user_id, kind, event, subject_type, subject_id, ref, title, actor_user_id, actor_label, detail, link, dedupe_key, created_at)
      values (p_org, p_user, p_kind, coalesce(p_event, ''), p_subject_type, p_subject_id, left(coalesce(p_ref, ''), 40), left(p_title, 500), actor,
              left(case when actor is null then 'Sopee' else coalesce(nullif(private.member_label(p_org, actor), ''), 'A member') end, 320),
              said, p_link, p_key, p_at);
  end if;
  return true;
end $$;
revoke all on function private.remind(uuid, text, text, text, text, uuid, text, text, text, jsonb, text, text, timestamptz) from public;

-- The background work asks on every run; each workspace's reminders go once a day, on a weekday
-- from 9:00 its time. p_at is the moment to judge that by: now, except in tests, which can't wait
-- for a weekday morning. p_force: an admin sending one workspace's reminders at once, whatever the
-- day and hour. Returns how many were told.
create function public.send_reminders(p_org uuid default null, p_at timestamptz default now(), p_force boolean default false) returns integer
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
    -- reminders start once it's overdue. Last told: that notification, or, if the list no longer
    -- has it, when it came within the 30 days.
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
  end loop;
  return n;
end $$;
revoke all on function public.send_reminders(uuid, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.send_reminders(uuid, timestamptz, boolean) to service_role;
