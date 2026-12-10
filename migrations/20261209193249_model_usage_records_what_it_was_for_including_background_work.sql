-- Model usage now covers background work too (reading conversations for decisions, finding what a
-- decision affects), which nobody in particular asked for: user_id is empty for those, and the
-- hourly limit per person counts only what that person asked for.
alter table public.assistant_usage alter column user_id drop not null;
alter table public.assistant_usage add column purpose text not null default 'assistant'
  check (purpose in ('assistant', 'suggest', 'detect', 'impact', 'draft'));
create index assistant_usage_org_purpose_at_idx on public.assistant_usage (org_id, purpose, at desc);
