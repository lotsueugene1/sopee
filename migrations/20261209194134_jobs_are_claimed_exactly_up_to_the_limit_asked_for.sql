-- claim_jobs picked its jobs in an `id in (subquery … limit … for update skip locked)` filter, which
-- the planner may run more than once, so one call could claim more jobs than asked for (and leave
-- the extras marked running until they were reclaimed). Picking them in a materialized CTE runs
-- the selection exactly once.
create or replace function public.claim_jobs(p_kinds text[], p_org uuid default null, p_limit integer default 5) returns setof public.job
  language sql set search_path = ''
as $$
  with picked as materialized (
    select x.id from public.job x
     where x.kind = any (p_kinds)
       and (p_org is null or x.org_id = p_org)
       and ((x.status = 'queued' and x.run_after <= now()) or (x.status = 'running' and x.locked_at < now() - interval '5 minutes'))
     order by x.run_after
     limit greatest(1, least(p_limit, 50))
     for update skip locked
  )
  update public.job j
     set status = 'running', locked_at = now(), attempts = j.attempts + 1
    from picked
   where j.id = picked.id
  returning j.*;
$$;
revoke execute on function public.claim_jobs(text[], uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_jobs(text[], uuid, integer) to service_role;
