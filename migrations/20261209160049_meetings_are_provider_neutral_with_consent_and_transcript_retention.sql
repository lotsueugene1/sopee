-- Meetings: the recording service behind the notetaker is swappable, the requester's consent
-- confirmation is kept, and meeting transcripts follow the workspace's retention policy.

-- ---------------------------------------------------------------------------------------------
-- The workspace switch is "the notetaker", not the vendor that runs it
-- ---------------------------------------------------------------------------------------------
alter table public.integration drop constraint integration_provider_check;
update public.integration set provider = 'notetaker', account_label = '' where provider = 'recall';
alter table public.integration add constraint integration_provider_check check (provider in (
  'slack', 'teams', 'notetaker', 'google_docs', 'notion', 'confluence', 'sharepoint', 'google_calendar', 'outlook_calendar'));

-- ---------------------------------------------------------------------------------------------
-- meeting: which recording provider has it and under what id; consent and deletion records
-- ---------------------------------------------------------------------------------------------
alter table public.meeting rename column bot_id to external_id;
alter table public.meeting drop constraint meeting_bot_id_key;
alter table public.meeting
  add column provider              text check (provider ~ '^[a-z][a-z0-9_]{1,39}$'),
  -- the requester confirmed that everyone in the meeting had been told it would be recorded
  add column consent_attested_at   timestamptz,
  -- the provider's copy of the recording (audio, video, its transcript) has been deleted
  add column media_deleted_at      timestamptz,
  -- Sopee's copy of the transcript has been deleted (by retention or by an admin)
  add column transcript_deleted_at timestamptz;
update public.meeting set provider = 'recall' where external_id is not null;
alter table public.meeting
  add constraint meeting_provider_ref_key unique (provider, external_id),
  add constraint meeting_external_id_has_provider check (external_id is null or provider is not null);
-- Rows from before this migration predate the confirmation; every new request needs one
alter table public.meeting add constraint meeting_consent_attested check (consent_attested_at is not null) not valid;
create index meeting_media_pending_idx on public.meeting (org_id) where media_deleted_at is null and external_id is not null;

-- Meetings, conversations and messages are written by Sopee's server only (the notetaker, the
-- importers). Members keep read access; nobody can edit a consent record or a transcript from the browser.
revoke insert, update, delete on public.meeting, public.conversation, public.message from authenticated;
drop policy meeting_insert on public.meeting;
drop policy meeting_update on public.meeting;
drop policy meeting_delete on public.meeting;
drop policy conversation_insert on public.conversation;
drop policy conversation_update on public.conversation;
drop policy conversation_delete on public.conversation;
drop policy message_insert on public.message;
drop policy message_update on public.message;
drop policy message_delete on public.message;

-- ---------------------------------------------------------------------------------------------
-- Workspace settings: protected health information, and how long meeting transcripts are kept
-- ---------------------------------------------------------------------------------------------
alter table public.organization
  add column handles_phi            boolean not null default false,
  -- null: kept until someone deletes them
  add column meeting_retention_days integer check (meeting_retention_days between 1 and 3650);
grant update (handles_phi, meeting_retention_days) on public.organization to authenticated;

-- A conversation whose transcript was deleted keeps its decisions; this says why the text is gone
alter table public.conversation
  add column content_deleted_at   timestamptz,
  add column content_deleted_note text check (char_length(content_deleted_note) <= 200);

-- ---------------------------------------------------------------------------------------------
-- Message expiry. Meeting transcript lines expire `meeting_retention_days` after they were said.
-- Expired lines are hidden at once (the select policy) and deleted by
-- public.purge_expired_transcripts(), which Sopee's server runs.
-- ---------------------------------------------------------------------------------------------
alter table public.message add column expires_at timestamptz;
create index message_expires_idx on public.message (expires_at) where expires_at is not null;

create function private.is_transcript_source(source text) returns boolean
  language sql immutable set search_path = ''
as $$ select source in ('meeting', 'zoom', 'google_meet', 'transcript') $$;

-- Always computed here, whatever the writer sent
create function private.stamp_message_expiry() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare days integer;
begin
  select o.meeting_retention_days into days
    from public.conversation c join public.organization o on o.id = c.org_id
   where c.id = new.conversation_id and private.is_transcript_source(c.source);
  new.expires_at := case when days is null then null else new.sent_at + make_interval(days => days) end;
  return new;
end $$;
create trigger message_expiry before insert or update of sent_at, expires_at, conversation_id on public.message
  for each row execute function private.stamp_message_expiry();

-- A changed policy applies to transcripts already kept. Lines that have already expired stay expired.
create function private.restamp_transcript_expiry() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  update public.message m
     set expires_at = case when new.meeting_retention_days is null then null
                           else m.sent_at + make_interval(days => new.meeting_retention_days) end
    from public.conversation c
   where c.id = m.conversation_id and c.org_id = new.id and private.is_transcript_source(c.source)
     and (m.expires_at is null or m.expires_at > now());
  return new;
end $$;
create trigger organization_transcript_retention after update of meeting_retention_days on public.organization
  for each row when (old.meeting_retention_days is distinct from new.meeting_retention_days)
  execute function private.restamp_transcript_expiry();

drop policy message_select on public.message;
create policy message_select on public.message for select to authenticated
  using (org_id in (select private.my_org_ids()) and (expires_at is null or expires_at > now()));

-- Deletes expired transcript lines, records it on the conversation, the meeting and the audit
-- log, and forgets webhook ids older than a week (they only exist to drop replays).
create function public.purge_expired_transcripts() returns integer
  language plpgsql set search_path = ''
as $$
declare
  r record;
  total integer := 0;
begin
  for r in
    select m.conversation_id, m.org_id, count(*)::integer as n
      from public.message m where m.expires_at <= now() group by 1, 2
  loop
    delete from public.message where conversation_id = r.conversation_id and expires_at <= now();
    total := total + r.n;
    if not exists (select 1 from public.message where conversation_id = r.conversation_id) then
      update public.conversation
         set content_deleted_at = now(), content_deleted_note = 'Deleted under the workspace’s retention policy'
       where id = r.conversation_id;
      update public.meeting set transcript_deleted_at = now()
       where conversation_id = r.conversation_id and transcript_deleted_at is null;
    end if;
    insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
    select r.org_id, null, 'Sopee', 'transcript.expired', 'conversation', r.conversation_id::text, c.title, jsonb_build_object('lines', r.n)
      from public.conversation c where c.id = r.conversation_id;
  end loop;
  delete from public.webhook_event where received_at < now() - interval '7 days';
  return total;
end $$;
revoke all on function public.purge_expired_transcripts() from public, anon, authenticated;
grant execute on function public.purge_expired_transcripts() to service_role;
