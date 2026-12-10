-- Assistant conversations are saved so people can come back to them, and answers can be rated.
--
-- A conversation belongs to the person who had it: nobody else in the workspace (owners and admins
-- included) can read it, and it stops being readable to them if they leave the workspace. It holds
-- what the page shows (turns), the model's own message list (history, sent back with each question)
-- and what happened in the app since the last answer (notes).
--
-- Feedback on an answer records the rating, a reason and the person's own comment: never the
-- question or the answer, which stay in the conversation only its owner can read.

create table public.assistant_conversation (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organization(id) on delete cascade,
  user_id     text not null default auth.uid() references auth."user"(id) on delete cascade,
  title       text not null default '' check (char_length(title) <= 200),
  pinned      boolean not null default false,
  turns       jsonb not null default '[]' check (jsonb_typeof(turns) = 'array'),
  history     jsonb not null default '[]' check (jsonb_typeof(history) = 'array'),
  notes       jsonb not null default '[]' check (jsonb_typeof(notes) = 'array'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- The page sends the history back with each question, capped at 1.5 MB; the turns repeat some of it
  constraint assistant_conversation_size check (octet_length(turns::text) + octet_length(history::text) <= 4000000)
);
create index assistant_conversation_owner_idx on public.assistant_conversation (user_id, org_id, updated_at desc);

-- updated_at is the server's clock, so the list orders the same on every device
create function private.touch_assistant_conversation() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.user_id := old.user_id;
  new.org_id := old.org_id;
  new.created_at := old.created_at;
  return new;
end
$$;
revoke execute on function private.touch_assistant_conversation() from public;
create trigger assistant_conversation_touch before update on public.assistant_conversation
  for each row execute function private.touch_assistant_conversation();

alter table public.assistant_conversation enable row level security;
create policy assistant_conversation_select on public.assistant_conversation for select to authenticated
  using (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()));
create policy assistant_conversation_insert on public.assistant_conversation for insert to authenticated
  with check (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()));
create policy assistant_conversation_update on public.assistant_conversation for update to authenticated
  using (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()))
  with check (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()));
create policy assistant_conversation_delete on public.assistant_conversation for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.assistant_conversation to authenticated;
grant select, delete on public.assistant_conversation to service_role;

create table public.assistant_feedback (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references public.organization(id) on delete cascade,
  user_id          text not null default auth.uid() references auth."user"(id) on delete cascade,
  conversation_id  uuid references public.assistant_conversation(id) on delete set null,
  turn_id          text not null check (char_length(turn_id) <= 40),
  rating           smallint not null check (rating in (-1, 1)),
  reason           text check (reason in ('wrong', 'missing_source', 'incomplete', 'not_helpful', 'other')),
  comment          text check (char_length(comment) <= 2000),
  -- Which documents the answer cited and which lookups it ran: enough to find a retrieval problem
  -- without keeping what was asked
  sources          text[] not null default '{}' check (cardinality(sources) <= 40),
  tools            text[] not null default '{}' check (cardinality(tools) <= 60),
  at               timestamptz not null default now(),
  unique (user_id, turn_id)
);
create index assistant_feedback_org_at_idx on public.assistant_feedback (org_id, at desc);

alter table public.assistant_feedback enable row level security;
create policy assistant_feedback_select on public.assistant_feedback for select to authenticated
  using (user_id = (select auth.uid()));
create policy assistant_feedback_insert on public.assistant_feedback for insert to authenticated
  with check (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()));
create policy assistant_feedback_update on public.assistant_feedback for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and org_id in (select private.my_org_ids()));
create policy assistant_feedback_delete on public.assistant_feedback for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.assistant_feedback to authenticated;
grant usage, select on sequence public.assistant_feedback_id_seq to authenticated;
grant select on public.assistant_feedback to service_role;
