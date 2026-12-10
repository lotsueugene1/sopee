-- revisions proposed by people
--
-- A revision can now come from a person proposing a change to an SOP section, not only from
-- Sopee drafting one out of a detected decision. proposed_by records who proposed it (null
-- means Sopee drafted it from decision_id).
--
-- Routing a revision through its approval workflow now happens in server code (service_role),
-- which picks the approvers. So browsers lose direct insert on revision and approval: otherwise
-- a hand-made request could create a revision with approvers of its own choosing and skip the
-- workflow. Editing a draft (update of title, after, rationale) is unchanged.

alter table public.revision alter column decision_id drop not null;
alter table public.revision add column proposed_by text references auth."user"(id) on delete set null;
create index revision_proposed_by_idx on public.revision (proposed_by);

-- Revoking the table privilege also revokes the column-level insert grants from the first migration
revoke insert on public.revision from authenticated;
revoke insert on public.approval from authenticated;
