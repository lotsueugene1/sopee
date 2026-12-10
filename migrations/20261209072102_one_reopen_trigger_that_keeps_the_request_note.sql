-- 20261209072026 added a reopen trigger next to the original one (revision_reopen_on_edit). Keep a
-- single trigger: it reopens on edits to the text, title or reason, and keeps the approver's note
-- so they can see what they asked for.
drop trigger revision_reopen_on_edit on public.revision;
drop function private.reopen_revision_on_edit();

create or replace function private.resubmit_after_edit() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'changes_requested'
     and (new.after is distinct from old.after or new.title is distinct from old.title or new.rationale is distinct from old.rationale) then
    update public.approval set action = 'pending', acted_by = null, acted_at = null
      where revision_id = new.id and action = 'changes_requested';
    new.status := 'pending';
  end if;
  return new;
end
$$;
