-- Document numbers: skip any number already in use in the workspace (a document keeps its number
-- when it moves department, so a department whose code is reused could otherwise hand out a
-- number that exists), and stop truncating past 999 (lpad cuts longer text to the width).

create or replace function private.number_document() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  dep public.department;
  n integer;
  candidate text;
begin
  if new.department_id is null then
    select * into dep from public.department
     where org_id = new.org_id and (code = 'GEN' or lower(btrim(name)) = 'general')
     order by (code = 'GEN') desc limit 1 for update;
    if not found then
      insert into public.department (org_id, name, code) values (new.org_id, 'General', 'GEN') returning * into dep;
    end if;
    new.department_id := dep.id;
  else
    select * into dep from public.department where id = new.department_id for update;
    if not found or dep.org_id <> new.org_id then
      raise exception 'that department is not in this workspace' using errcode = '22023';
    end if;
  end if;
  n := dep.next_number;
  loop
    candidate := dep.code || '-' || case when n < 1000 then lpad(n::text, 3, '0') else n::text end;
    exit when not exists (select 1 from public.document d where d.org_id = new.org_id and d.number = candidate);
    n := n + 1;
  end loop;
  new.number := candidate;
  update public.department set next_number = n + 1 where id = dep.id;
  return new;
end
$$;
revoke execute on function private.number_document() from public;
