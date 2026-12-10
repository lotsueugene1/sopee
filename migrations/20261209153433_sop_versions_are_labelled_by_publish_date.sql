-- SOP versions are labelled by the day they were published, in the workspace's time zone
-- (2026-12-09; a second publish of the same SOP that day is 2026-12-09.2), instead of a counter
-- that only grows. The integer `version` stays: it orders history, and the stale-draft check and
-- job keys still use it. A change can say when it takes effect; each version records that day
-- (by default the day it was published), so "what was in force on date X" has a direct answer.

-- 1. The workspace's time zone, which decides what "the day it was published" means

create function private.is_time_zone(zone text) returns boolean
  language plpgsql immutable set search_path = ''
as $$
begin
  perform now() at time zone zone;
  return true;
exception when others then
  return false;
end
$$;
grant execute on function private.is_time_zone(text) to authenticated;

alter table public.organization
  add column time_zone text not null default 'UTC' check (private.is_time_zone(time_zone));
comment on column public.organization.time_zone is
  'IANA time zone. SOP version labels use the publish date in this zone; changing it does not relabel versions already published.';
grant update (time_zone) on public.organization to authenticated;

-- 2. When a change takes effect, if not on the day it is published

alter table public.revision
  add column effective_on date check (effective_on between date '2000-01-01' and date '2099-12-31');
comment on column public.revision.effective_on is
  'The day the change takes effect when that differs from the day it is published. Null: it takes effect when published.';
grant update (effective_on) on public.revision to authenticated;

-- Changing the effective date is an edit like changing the text: it answers a request for changes too
create or replace function private.resubmit_after_edit() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'changes_requested'
     and (new.after is distinct from old.after or new.title is distinct from old.title or new.rationale is distinct from old.rationale
          or new.effective_on is distinct from old.effective_on) then
    update public.approval set action = 'pending', acted_by = null, acted_at = null
      where revision_id = new.id and action = 'changes_requested';
    new.status := 'pending';
  end if;
  return new;
end
$$;
drop trigger revision_resubmit_after_edit on public.revision;
create trigger revision_resubmit_after_edit
  before update of after, title, rationale, effective_on on public.revision
  for each row execute function private.resubmit_after_edit();

-- 3. Version labels

alter table public.document_version
  add column label text,
  add column effective_on date;

-- Existing versions: every workspace was on UTC until now, so they are labelled with their UTC date,
-- numbered within a day in the order they were published
with numbered as (
  select v.id,
         (v.created_at at time zone 'UTC')::date as day,
         row_number() over (partition by v.document_id, (v.created_at at time zone 'UTC')::date order by v.version) as n
    from public.document_version v
)
update public.document_version v
   set label = to_char(numbered.day, 'YYYY-MM-DD') || case when numbered.n > 1 then '.' || numbered.n else '' end,
       effective_on = coalesce((select r.effective_on from public.revision r where r.id = v.revision_id), numbered.day)
  from numbered
 where numbered.id = v.id;

alter table public.document_version
  alter column label set not null,
  alter column effective_on set not null,
  add constraint document_version_label_unique unique (document_id, label);
comment on column public.document_version.label is
  'Publish date in the workspace time zone (YYYY-MM-DD, then .2, .3 for later publishes that day). Set by the database, never by the client.';
comment on column public.document_version.effective_on is
  'The day this version takes effect: the revision''s effective date, else the publish date.';

-- The database sets both on every insert, whoever inserts the row, so a label can't be chosen or forged
create function private.stamp_document_version() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  zone    text;
  day     date;
  stem    text;
  taken   integer;
  rev_day date;
begin
  -- one label at a time per SOP, so two publishes in the same second can't both take the same suffix
  perform pg_advisory_xact_lock(hashtextextended('document_version:' || new.document_id::text, 0));
  select o.time_zone into zone from public.organization o where o.id = new.org_id;
  day  := (coalesce(new.created_at, now()) at time zone coalesce(zone, 'UTC'))::date;
  stem := to_char(day, 'YYYY-MM-DD');
  select count(*) into taken from public.document_version v
   where v.document_id = new.document_id and (v.label = stem or v.label like stem || '.%');
  new.label := stem || case when taken > 0 then '.' || (taken + 1) else '' end;

  if new.revision_id is not null then
    select r.effective_on into rev_day from public.revision r where r.id = new.revision_id;
    new.effective_on := coalesce(rev_day, day);
  else
    new.effective_on := coalesce(new.effective_on, day);
  end if;
  return new;
end
$$;
revoke execute on function private.stamp_document_version() from public;

create trigger document_version_stamp
  before insert on public.document_version
  for each row execute function private.stamp_document_version();
