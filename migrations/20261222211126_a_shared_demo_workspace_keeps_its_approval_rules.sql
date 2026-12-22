-- A shared demo workspace keeps its approval rules. Approval rules are saved straight from the
-- browser, so the lock lives here: in a workspace whose people are locked (the shared demo),
-- browsers can't add, change or remove its approval rules, and every visitor sees the same
-- routing. The rule tester still works, because it only reads. Server-side work is unaffected.
create function private.refuse_locked_workflow_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated'
     and exists (
       select 1 from public.organization o
       where o.id = (case when tg_op = 'DELETE' then old.org_id else new.org_id end)
         and o.members_locked
     ) then
    raise exception 'In this shared demo, approval rules stay as they are for the next visitor'
      using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger approval_workflow_locked before insert or update or delete on public.approval_workflow
  for each row execute function private.refuse_locked_workflow_change();
