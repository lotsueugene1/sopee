-- Approving on behalf of other approvers (the "Admin override", or an admin approving a stage that
-- isn't theirs) needs a reason. It is written on every step it signs ("Admin override by …: …")
-- and recorded in the audit log as revision.override with the reason. Everything else is as before.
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
  override   boolean := false;
  reason     text := nullif(btrim(coalesce(p_note, '')), '');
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
    if reason is null then
      raise exception 'an admin override needs a reason' using errcode = '22023';
    end if;
    override := true;
    update public.approval set action = 'approved', note = 'Admin override by ' || signer || ': ' || reason,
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
        if reason is null then
          raise exception 'an admin override needs a reason' using errcode = '22023';
        end if;
        override := true;
        update public.approval set action = 'approved', note = 'Admin override by ' || signer || ': ' || reason,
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
    values (rev.org_id, uid, signer, case when override then 'revision.override' else 'revision.approved' end, 'revision', rev.ref, rev.title,
            case when override then jsonb_build_object('reason', reason, 'on_behalf', true, 'all_steps', p_action = 'approve_all')
                 else jsonb_build_object('note', p_note, 'on_behalf', false) end);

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

