-- Someone who leaves a workspace, or is removed from it, keeps their name in its history: the
-- approvals they gave or were asked for, the changes they proposed, what they did. Only the name
-- is kept, only for the workspace they were in, and only while their account exists: deleting the
-- account deletes it.
create table public.former_member (
  org_id   uuid not null references public.organization(id) on delete cascade,
  user_id  text not null references auth."user"(id) on delete cascade,
  name     text not null,
  left_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index former_member_user_idx on public.former_member (user_id);

-- Members read their workspace's former members; only the trigger below writes
alter table public.former_member enable row level security;
create policy former_member_select on public.former_member for select to authenticated
  using (org_id in (select private.my_org_ids()));
grant select on public.former_member to authenticated;
grant select, insert, update, delete on public.former_member to service_role;

-- A membership that ends records the name the workspace knew them by (as the app shows it: the
-- display name, else the start of the email). One that starts again clears it.
create function private.remember_former_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    delete from public.former_member where org_id = new.org_id and user_id = new.user_id;
    return null;
  end if;
  -- The workspace is being deleted, or the account is: there is nothing to keep the name for
  if not exists (select 1 from public.organization o where o.id = old.org_id)
     or not exists (select 1 from auth."user" u where u.id = old.user_id) then
    return null;
  end if;
  insert into public.former_member (org_id, user_id, name)
  values (old.org_id, old.user_id, coalesce(nullif(old.display_name, ''), nullif(split_part(old.email, '@', 1), ''), 'Member'))
  on conflict (org_id, user_id) do update set name = excluded.name, left_at = excluded.left_at;
  return null;
end $$;
revoke execute on function private.remember_former_member() from public;

create trigger org_member_remember_former after insert or delete on public.org_member
  for each row execute function private.remember_former_member();

-- People who had already left: the name the audit log recorded when they were removed or left
insert into public.former_member (org_id, user_id, name, left_at)
select distinct on (e.org_id, e.target_id) e.org_id, e.target_id, e.target_label, e.at
from public.audit_event e
join auth."user" u on u.id = e.target_id
where e.action in ('member.removed', 'member.left') and e.target_type = 'member' and e.target_label <> ''
  and not exists (select 1 from public.org_member m where m.org_id = e.org_id and m.user_id = e.target_id)
order by e.org_id, e.target_id, e.at desc
on conflict (org_id, user_id) do nothing;
