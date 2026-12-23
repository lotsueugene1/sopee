-- Each demo visitor gets a private copy of the demo workspace (server/api/demo/enter.post.ts), so
-- they can add a transcript, confirm a held decision and watch a procedure change without
-- changing what the next visitor sees. A copy is an ordinary workspace owned by the visitor's own
-- guest account, made in one call by public.copy_demo_workspace and deleted when it expires.
--
--   demo_copy        it is a visitor's copy: the shared demo's locks don't apply to it
--   demo_expires_at  when the background run deletes it, with its guest account
--   sample_before    what is older than this was written for the demo: the app labels it Sample
--
-- None of them can be changed from the browser (organization updates are granted column by column).
alter table public.organization
  add column demo_copy boolean not null default false,
  add column demo_expires_at timestamptz,
  add column sample_before timestamptz;
create index organization_demo_expiry_idx on public.organization (demo_expires_at) where demo_copy;

-- A copy carries the workspace's rows over as they are: the numbers, labels, dates, read notices
-- and certificates the demo already has. The triggers that would stamp, number, notify or enrol
-- on insert stand aside while public.copy_demo_workspace runs: it sets sopee.copying for its own
-- transaction only, and nothing a browser or the server's Data API calls can set it.
drop trigger approval_notifies on public.approval;
create constraint trigger approval_notifies after insert or update of action on public.approval
  deferrable initially deferred for each row
  when (current_setting('sopee.copying', true) is distinct from 'on')
  execute function private.notify_on_approval();

drop trigger document_notifies on public.document;
create trigger document_notifies after insert or update of status, current_version, requires_acknowledgment on public.document
  for each row when (current_setting('sopee.copying', true) is distinct from 'on')
  execute function private.notify_on_document();

drop trigger document_number on public.document;
create trigger document_number before insert on public.document
  for each row when (current_setting('sopee.copying', true) is distinct from 'on')
  execute function private.number_document();

drop trigger training_certificate_on_read on public.document_acknowledgment;
create trigger training_certificate_on_read after insert on public.document_acknowledgment
  for each row when (current_setting('sopee.copying', true) is distinct from 'on')
  execute function private.award_certificates_on_read();

drop trigger document_version_stamp on public.document_version;
create trigger document_version_stamp before insert on public.document_version
  for each row when (current_setting('sopee.copying', true) is distinct from 'on')
  execute function private.stamp_document_version();

drop trigger message_expiry on public.message;
create trigger message_expiry before insert or update of sent_at, expires_at, conversation_id on public.message
  for each row when (current_setting('sopee.copying', true) is distinct from 'on')
  execute function private.stamp_message_expiry();

drop trigger org_member_remember_former on public.org_member;
create trigger org_member_remember_former after insert or delete on public.org_member
  for each row when (current_setting('sopee.copying', true) is distinct from 'on')
  execute function private.remember_former_member();

drop trigger org_member_training_sync on public.org_member;
create constraint trigger org_member_training_sync after insert or delete or update of role, team on public.org_member
  deferrable initially deferred for each row
  when (current_setting('sopee.copying', true) is distinct from 'on')
  execute function private.sync_trainings_of_org();

drop trigger training_audience_sync on public.training_audience;
create constraint trigger training_audience_sync after insert or delete or update on public.training_audience
  deferrable initially deferred for each row
  when (current_setting('sopee.copying', true) is distinct from 'on')
  execute function private.sync_trainings_of_audience();

drop trigger training_enrollment_notify on public.training_enrollment;
create trigger training_enrollment_notify after insert on public.training_enrollment
  for each row when (current_setting('sopee.copying', true) is distinct from 'on')
  execute function private.notify_on_enrollment();

-- The copy's new id for an old one, in a value that is an id or holds ids ("approval:<uuid>",
-- a JSON list of approvers). Reads the maps public.copy_demo_workspace builds for its transaction:
-- the owner's account and email (workspace_copy_anywhere) are replaced wherever they appear.
create function private.copy_remap(p text) returns text
language plpgsql stable set search_path = '' as $$
declare
  result text := p;
  found_id text;
  hit text;
  r record;
begin
  if p is null or p = '' then
    return p;
  end if;
  if length(p) <= 320 then
    select m.new into hit from pg_temp.workspace_copy_map m where m.old = p;
    if found then
      return hit;
    end if;
  end if;
  if p ~ '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' then
    for found_id in
      select distinct (regexp_matches(p, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g'))[1]
    loop
      select m.new into hit from pg_temp.workspace_copy_map m where m.old = found_id;
      if found then
        result := replace(result, found_id, hit);
      end if;
    end loop;
  end if;
  for r in select a.old, a.new from pg_temp.workspace_copy_anywhere a loop
    if strpos(result, r.old) > 0 then
      result := replace(result, r.old, r.new);
    end if;
  end loop;
  return result;
end $$;
revoke execute on function private.copy_remap(text) from public;

/*
 * Copies a workspace for one person: every row it holds, with new ids that still point at each
 * other, owned by p_owner in place of the source's creator (whose email becomes p_owner_email).
 * Other members stay the same accounts. Left out: background jobs, pending invitations, unsubscribe
 * keys, assistant chats, feedback and usage, which belong to the people who had them.
 *
 * Refuses a table it doesn't know, so a new table must be added to one of the lists below before a
 * copy can be made: that keeps a copy from quietly missing rows. Server only.
 */
create function public.copy_demo_workspace(p_source uuid, p_owner text, p_owner_email text, p_expires_at timestamptz)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  copied constant text[] := array[
    'org_member', 'former_member', 'department', 'document', 'document_section', 'approval_workflow',
    'decision_authority', 'conversation', 'message', 'message_embedding', 'meeting', 'decision',
    'decision_evidence', 'change_set', 'revision', 'approval', 'document_version', 'document_chunk',
    'document_review', 'document_acknowledgment', 'integration', 'integration_credential',
    'monitored_channel', 'external_identity', 'notification', 'notification_setting', 'audit_event',
    'training', 'training_step', 'training_audience', 'training_quiz', 'training_question',
    'training_enrollment', 'training_quiz_allowance', 'training_quiz_attempt', 'training_quiz_sheet',
    'training_certificate'
  ];
  skipped constant text[] := array[
    'job', 'invitation', 'notification_email_key', 'assistant_conversation', 'assistant_feedback', 'assistant_usage'
  ];
  src public.organization;
  old_owner_email text;
  new_org uuid := gen_random_uuid();
  t text;
  unknown text;
  cols text;
  vals text;
begin
  select * into src from public.organization where id = p_source;
  if not found then
    raise exception 'no workspace %', p_source using errcode = 'P0002';
  end if;
  if p_owner is null or not exists (select 1 from auth."user" u where u.id = p_owner) then
    raise exception 'no account %', p_owner using errcode = 'P0002';
  end if;

  select string_agg(c.table_name::text, ', ') into unknown
    from information_schema.columns c
    join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name
   where c.table_schema = 'public' and c.column_name = 'org_id' and tb.table_type = 'BASE TABLE'
     and not (c.table_name::text = any (copied || skipped));
  if unknown is not null then
    raise exception 'copy_demo_workspace doesn''t know what to do with %', unknown using errcode = '0A000';
  end if;

  perform set_config('sopee.copying', 'on', true);

  if to_regclass('pg_temp.workspace_copy_map') is not null then
    drop table pg_temp.workspace_copy_map;
  end if;
  if to_regclass('pg_temp.workspace_copy_anywhere') is not null then
    drop table pg_temp.workspace_copy_anywhere;
  end if;
  create temp table workspace_copy_map (old text primary key, new text not null) on commit drop;
  create temp table workspace_copy_anywhere (old text primary key, new text not null) on commit drop;
  insert into pg_temp.workspace_copy_map values (p_source::text, new_org::text);
  if src.created_by is not null and src.created_by <> p_owner then
    insert into pg_temp.workspace_copy_map values (src.created_by, p_owner);
    insert into pg_temp.workspace_copy_anywhere values (src.created_by, p_owner);
    select nullif(m.email, '') into old_owner_email from public.org_member m where m.org_id = p_source and m.user_id = src.created_by;
    if old_owner_email is not null and p_owner_email is not null and old_owner_email <> p_owner_email then
      insert into pg_temp.workspace_copy_map values (old_owner_email, p_owner_email) on conflict do nothing;
      insert into pg_temp.workspace_copy_anywhere values (old_owner_email, p_owner_email) on conflict do nothing;
    end if;
  end if;

  -- New ids for every row that has one, so references between rows can be pointed at the copies
  foreach t in array copied loop
    if exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name::text = t and c.column_name::text = 'id' and c.udt_name::text = 'uuid') then
      execute format('insert into pg_temp.workspace_copy_map (old, new) select s.id::text, gen_random_uuid()::text from public.%I s where s.org_id = $1', t) using p_source;
    end if;
  end loop;

  -- The workspace itself
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position),
         string_agg(case c.column_name::text
             when 'id' then '$2'
             when 'created_by' then '$3'
             when 'created_at' then 'now()'
             when 'members_locked' then 'false'
             when 'demo_copy' then 'true'
             when 'demo_expires_at' then '$4'
             when 'sample_before' then 'now()'
             else 's.' || quote_ident(c.column_name) end, ', ' order by c.ordinal_position)
    into cols, vals
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'organization' and c.is_generated = 'NEVER' and c.identity_generation is null;
  execute format('insert into public.organization (%s) select %s from public.organization s where s.id = $1', cols, vals)
    using p_source, new_org, p_owner, p_expires_at;

  -- Its rows, in an order that keeps every reference valid. The two references that loop back
  -- (a section's last change, a decision that replaced another) are filled in afterwards.
  foreach t in array copied loop
    select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position),
           string_agg(case
               when c.column_name::text = 'org_id' then '$2'
               when (t, c.column_name::text) in (('document_section', 'last_revision_id'), ('decision', 'superseded_by')) then 'null'
               when (t, c.column_name::text) = ('training_certificate', 'number') then 'private.new_certificate_number()'
               -- A meeting's provider id is unique everywhere: one that holds no id of ours is told apart
               when (t, c.column_name::text) = ('meeting', 'external_id')
                 then 'case when private.copy_remap(s.external_id) = s.external_id then s.external_id || ''#'' || left($2::text, 8) else private.copy_remap(s.external_id) end'
               when c.udt_name = 'uuid' then format('private.copy_remap(s.%I::text)::uuid', c.column_name)
               when c.udt_name = 'text' then format('private.copy_remap(s.%I)', c.column_name)
               when c.udt_name in ('jsonb', 'json') then format('private.copy_remap(s.%I::text)::%s', c.column_name, c.udt_name)
               else format('s.%I', c.column_name) end, ', ' order by c.ordinal_position)
      into cols, vals
      from information_schema.columns c
     where c.table_schema = 'public' and c.table_name::text = t and c.is_generated = 'NEVER' and c.identity_generation is null;
    execute format('insert into public.%I (%s) select %s from public.%I s where s.org_id = $1%s',
                   t, cols, vals, t, case when t = 'notification' then ' on conflict do nothing' else '' end)
      using p_source, new_org;
  end loop;

  update public.document_section d set last_revision_id = (select m.new::uuid from pg_temp.workspace_copy_map m where m.old = s.last_revision_id::text)
    from public.document_section s
   where s.org_id = p_source and s.last_revision_id is not null
     and d.id = (select m.new::uuid from pg_temp.workspace_copy_map m where m.old = s.id::text);
  update public.decision d set superseded_by = (select m.new::uuid from pg_temp.workspace_copy_map m where m.old = s.superseded_by::text)
    from public.decision s
   where s.org_id = p_source and s.superseded_by is not null
     and d.id = (select m.new::uuid from pg_temp.workspace_copy_map m where m.old = s.id::text);
  perform set_config('sopee.copying', '', true);
  drop table pg_temp.workspace_copy_map;
  drop table pg_temp.workspace_copy_anywhere;
  return new_org;
end $$;
revoke all on function public.copy_demo_workspace(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.copy_demo_workspace(uuid, text, text, timestamptz) to service_role;
