-- What each message did on the way to a decision, so the conversation can show it: someone
-- suggested it, proposed it for a limited scope, agreed, or settled it.
alter table public.decision_evidence
  add column role text not null default 'context' check (role in ('suggested', 'proposed', 'agreed', 'decided', 'context'));
