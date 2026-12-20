-- When someone can no longer approve (they leave the workspace, are removed, or become a viewer),
-- the changes waiting on them used to wait for ever. Now each step they still had to approve goes
-- on without them, and a step left with nobody else who can approve it is handed to the owners and
-- admins: a new step right after it, which any one of them can approve. That is what the approval
-- rules do when a change is sent and nobody on a step can approve it, except that a departure never
-- skips a step outright: it never approves or publishes a change by itself. Approvals they already
-- gave stay in the history; a request for changes they made stays until the draft is edited.

-- Whether someone can approve changes in a workspace
create function private.can_approve(p_org uuid, p_user text) returns boolean
  language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.org_member m where m.org_id = p_org and m.user_id = p_user and m.role <> 'viewer') $$;
revoke execute on function private.can_approve(uuid, text) from public;

-- Hands on one pending approval whose approver can no longer approve. p_why is recorded on it
-- ("Aisha Bello is now a viewer"); without one it says what it can.
create function private.hand_on_approval(p_approval uuid, p_why text) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  a      public.approval;
  rev    public.revision;
  why    text := p_why;
  admins text[];
begin
  select * into a from public.approval where id = p_approval;
  if not found then
    return;
  end if;
  -- One change at a time, as approving it does (act_on_revision)
  select * into rev from public.revision where id = a.revision_id for update;
  select * into a from public.approval where id = p_approval for update;
  if a.action <> 'pending' or rev.status not in ('pending', 'changes_requested')
     or (a.approver_user_id is not null and private.can_approve(a.org_id, a.approver_user_id)) then
    return;
  end if;
  if why is null then
    select coalesce(nullif(btrim(m.display_name), ''), nullif(m.email, ''), 'Their approver') || ' is now a viewer' into why
      from public.org_member m where m.org_id = a.org_id and m.user_id = a.approver_user_id and m.role = 'viewer';
    why := coalesce(why, 'No longer in this workspace');
  end if;

  -- Someone else on the step can still approve it: the step goes on without them
  if exists (select 1 from public.approval b
              where b.revision_id = a.revision_id and b.stage = a.stage and b.id <> a.id
                and b.action in ('pending', 'changes_requested')
                and b.approver_user_id is not null and private.can_approve(b.org_id, b.approver_user_id)
                and (b.approver_user_id is distinct from rev.proposed_by or rev.self_approval)) then
    update public.approval set action = 'skipped', acted_at = now(), note = why where id = a.id;
    insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
      values (a.org_id, null, 'Sopee', 'revision.approvers_changed', 'revision', rev.ref, rev.title,
              jsonb_build_object('reason', why, 'step', a.stage_label, 'to_admins', false));
    return;
  end if;

  -- Nobody else on it can: the owners and admins are asked instead, any one of them
  select array_agg(m.user_id order by m.role desc, m.joined_at) into admins
    from public.org_member m
   where m.org_id = a.org_id and m.role in ('owner', 'admin')
     and (m.user_id is distinct from rev.proposed_by or rev.self_approval);
  if admins is null then
    -- Nobody at all can approve it in their place. It waits as it is; an admin added later can
    -- approve it on their behalf.
    return;
  end if;
  update public.approval set action = 'skipped', acted_at = now(), note = why where id = a.id;
  -- Make room for the new step. Two passes, so the (revision, stage, approver) key never sees a duplicate.
  update public.approval set stage = -(stage + 1) where revision_id = a.revision_id and stage > a.stage;
  update public.approval set stage = -stage where revision_id = a.revision_id and stage < 0;
  insert into public.approval (org_id, revision_id, stage, stage_label, mode, approver_user_id)
    select a.org_id, a.revision_id, a.stage + 1, 'Admin approval', 'any', unnest(admins);
  insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
    values (a.org_id, null, 'Sopee', 'revision.approvers_changed', 'revision', rev.ref, rev.title,
            jsonb_build_object('reason', why, 'step', a.stage_label, 'to_admins', true));
end
$$;
revoke execute on function private.hand_on_approval(uuid, text) from public;

-- Runs when a member leaves or is removed, or becomes a viewer
create function private.hand_on_approvals_of_member() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  m   public.org_member;
  why text;
  r   record;
begin
  if tg_op = 'UPDATE' then
    if new.role <> 'viewer' or old.role = 'viewer' then
      return null;
    end if;
    m := new;
    why := ' is now a viewer';
  else
    -- The whole workspace is being deleted: its changes go with it
    if not exists (select 1 from public.organization o where o.id = old.org_id) then
      return null;
    end if;
    m := old;
    why := ' is no longer in this workspace';
  end if;
  why := coalesce(nullif(btrim(m.display_name), ''), nullif(m.email, ''), 'Their approver') || why;
  for r in
    select ap.id from public.approval ap join public.revision rv on rv.id = ap.revision_id
     where ap.org_id = m.org_id and ap.approver_user_id = m.user_id and ap.action = 'pending'
       and rv.status in ('pending', 'changes_requested')
     order by ap.revision_id, ap.stage
  loop
    perform private.hand_on_approval(r.id, why);
  end loop;
  return null;
end
$$;
revoke execute on function private.hand_on_approvals_of_member() from public;

create trigger org_member_hand_on_approvals
  after delete or update of role on public.org_member
  for each row execute function private.hand_on_approvals_of_member();

-- Editing a change still answers a request for changes and withdraws the approvals already given,
-- but a step handed on stays handed on, and anyone it reopens for who can no longer approve is
-- handed on as well.
create or replace function private.resubmit_after_edit() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  r record;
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
        where revision_id = new.id
          and (action = 'approved' or (action = 'skipped' and approver_user_id is not null and private.can_approve(org_id, approver_user_id)));
      for r in
        select id from public.approval
         where revision_id = new.id and action = 'pending'
           and (approver_user_id is null or not private.can_approve(org_id, approver_user_id))
         order by stage
      loop
        perform private.hand_on_approval(r.id, null);
      end loop;
    end if;
  end if;
  return new;
end
$$;

-- Changes already waiting on someone who can no longer approve
do $$
declare
  r record;
begin
  for r in
    select ap.id from public.approval ap join public.revision rv on rv.id = ap.revision_id
     where ap.action = 'pending' and rv.status in ('pending', 'changes_requested')
       and (ap.approver_user_id is null or not private.can_approve(ap.org_id, ap.approver_user_id))
     order by ap.revision_id, ap.stage
  loop
    perform private.hand_on_approval(r.id, null);
  end loop;
end
$$;
