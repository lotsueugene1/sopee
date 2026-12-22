-- A shared demo workspace keeps its people as they are. Everyone who opens the demo signs in as
-- the same owner, so without this one visitor could remove members or change their roles and the
-- next visitor would find a different company. Browsers can't turn the lock off: only the
-- workspace's name and draft threshold are theirs to update. The server checks the same lock
-- before it changes a member's title, team or name.
alter table public.organization add column members_locked boolean not null default false;

create function private.refuse_locked_member_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated'
     and exists (select 1 from public.organization o where o.id = old.org_id and o.members_locked) then
    raise exception 'In this shared demo, people stay as they are for the next visitor'
      using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger org_member_locked before update or delete on public.org_member
  for each row execute function private.refuse_locked_member_change();
