-- people choose which notifications also come by email and each email turns its kind off in one click

-- ── Which notifications also come by email, for each person in each workspace ─────────────────
-- The list under the bell is always on. Email is on for every kind until the person turns it off,
-- and the choice is made per workspace. No row means the default.
create table public.notification_setting (
  org_id     uuid not null references public.organization(id) on delete cascade,
  user_id    text not null references auth."user"(id) on delete cascade,
  kind       text not null check (kind in ('approval', 'changes_requested', 'outcome', 'decision', 'acknowledge', 'review_due', 'training')),
  email      boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (user_id, org_id, kind)
);
alter table public.notification_setting enable row level security;
create policy notification_setting_select on public.notification_setting for select to authenticated
  using (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()));
create policy notification_setting_insert on public.notification_setting for insert to authenticated
  with check (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()));
create policy notification_setting_update on public.notification_setting for update to authenticated
  using (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()))
  with check (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()));
grant select, insert, update on public.notification_setting to authenticated;
grant all on public.notification_setting to service_role;

-- ── The secret part of each person's unsubscribe links ────────────────────────────────────────
-- One per person in each workspace: a hard-to-guess token, so a link can turn off one kind of
-- email for that person without a sign-in, as one-click unsubscribe (RFC 8058) needs. Server only.
create table public.notification_email_key (
  org_id  uuid not null references public.organization(id) on delete cascade,
  user_id text not null references auth."user"(id) on delete cascade,
  token   text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  primary key (org_id, user_id)
);
alter table public.notification_email_key enable row level security;
grant all on public.notification_email_key to service_role;

-- ── An email five minutes later, unless it's read in Sopee by then ────────────────────────────
-- Each notification queues one, and one told again queues another. The background work sends it,
-- or skips it once it's been read, turned off, or told again since.
alter table public.notification add column emailed_at timestamptz;

create or replace function private.notify(
  p_org uuid, p_user text, p_kind text, p_event text, p_subject_type text, p_subject_id uuid, p_ref text,
  p_title text, p_actor text, p_detail jsonb, p_link text, p_key text, p_again boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor text := (select u.id from auth."user" u where u.id = p_actor);
  saved public.notification;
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
    set created_at = now(), read_at = null, emailed_at = null, event = excluded.event, title = excluded.title,
        actor_user_id = excluded.actor_user_id, actor_label = excluded.actor_label, detail = excluded.detail, link = excluded.link
    where p_again
  returning * into saved;
  if saved.id is null then
    return;
  end if;
  if not coalesce((select s.email from public.notification_setting s where s.user_id = p_user and s.org_id = p_org and s.kind = p_kind), true) then
    return;
  end if;
  insert into public.job (org_id, kind, payload, run_after, idempotency_key)
    values (p_org, 'notification_email', jsonb_build_object('notification_id', saved.id, 'at', saved.created_at),
            now() + interval '5 minutes', 'notification_email:' || saved.id || ':' || extract(epoch from saved.created_at))
    on conflict (idempotency_key) do nothing;
end $$;

-- ── Unsubscribing from one kind, from the email ───────────────────────────────────────────────
-- What the unsubscribe page shows before the visitor confirms: only for a real token and kind.
create function public.email_unsubscribe_preview(p_token text, p_kind text)
  returns table (org_name text, email boolean)
language sql stable security definer set search_path = '' as $$
  select o.name, coalesce((select s.email from public.notification_setting s
                            where s.user_id = k.user_id and s.org_id = k.org_id and s.kind = p_kind), true)
    from public.notification_email_key k
    join public.organization o on o.id = k.org_id
   where k.token = p_token and char_length(p_token) = 64
     and p_kind in ('approval', 'changes_requested', 'outcome', 'decision', 'acknowledge', 'review_due', 'training')
$$;
revoke all on function public.email_unsubscribe_preview(text, text) from public;
grant execute on function public.email_unsubscribe_preview(text, text) to anon, authenticated;

-- Turns the kind's email off for the person the token belongs to. The server calls it for the mail
-- app's one-click POST, which comes without cookies or a sign-in, and for the page's button.
create function public.email_unsubscribe(p_token text, p_kind text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  k public.notification_email_key;
begin
  if p_kind not in ('approval', 'changes_requested', 'outcome', 'decision', 'acknowledge', 'review_due', 'training') or char_length(p_token) <> 64 then
    return null;
  end if;
  select * into k from public.notification_email_key where token = p_token;
  if not found then
    return null;
  end if;
  insert into public.notification_setting (org_id, user_id, kind, email) values (k.org_id, k.user_id, p_kind, false)
    on conflict (user_id, org_id, kind) do update set email = false, updated_at = now();
  return (select o.name from public.organization o where o.id = k.org_id);
end $$;
revoke all on function public.email_unsubscribe(text, text) from public, anon, authenticated;
grant execute on function public.email_unsubscribe(text, text) to service_role;
