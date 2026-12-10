-- Asking for changes used to drop the asker out of the chain: their row stopped being "pending",
-- so the change could publish without them ever approving. Now an open request holds the chain at
-- that step, and editing the draft sends it back to whoever asked.

create function private.resubmit_after_edit() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'changes_requested'
     and (new.after is distinct from old.after or new.title is distinct from old.title or new.rationale is distinct from old.rationale) then
    update public.approval set action = 'pending', note = null, acted_by = null, acted_at = null
      where revision_id = new.id and action = 'changes_requested';
    new.status := 'pending';
  end if;
  return new;
end
$$;
revoke execute on function private.resubmit_after_edit() from public;

create trigger revision_resubmit_after_edit
  before update of after, title, rationale on public.revision
  for each row execute function private.resubmit_after_edit();

-- Same as before, except requested changes block later steps and publishing.
create or replace function public.act_on_revision(p_revision uuid, p_action text, p_note text default null) returns text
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

  -- Someone who proposed a change can't approve it (for themselves or on behalf of others)
  -- unless the approval rules allowed it when the change was sent. Withdrawing it is still fine.
  if p_action in ('approve', 'approve_all') and rev.proposed_by = uid and not rev.self_approval then
    raise exception 'you proposed this change, so someone else has to approve it' using errcode = '42501';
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
      where revision_id = rev.id and action in ('pending', 'changes_requested');
  else
    select min(stage) into cur from public.approval where revision_id = rev.id and action in ('pending', 'changes_requested');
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
    values (rev.org_id, uid, actor, 'revision.approved', 'revision', rev.ref, rev.title, jsonb_build_object('note', p_note, 'on_behalf', p_action = 'approve_all'));

  if rev.status = 'changes_requested' and not exists (select 1 from public.approval where revision_id = rev.id and action = 'changes_requested') then
    update public.revision set status = 'pending' where id = rev.id;
  end if;
  -- An open request for changes holds the change until the draft is edited (see resubmit_after_edit)
  if exists (select 1 from public.approval where revision_id = rev.id and action in ('pending', 'changes_requested')) then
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
