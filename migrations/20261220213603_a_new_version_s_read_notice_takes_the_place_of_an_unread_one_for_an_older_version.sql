-- A new version's read notice takes the place of an unread one for an older version.
--
-- A change request that changes two sections of one document publishes two versions in a row; each
-- asked everyone to read it, so people were left with a notice for a version nobody reads any more.
-- Reading the newest is what counts, so its notice replaces any unread notice for an older version
-- of the same document. Notices already read stay in the history.

create or replace function private.notify_on_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  if new.status <> 'published' or not new.requires_acknowledgment or new.current_version < 1 then
    return null;
  end if;
  if tg_op = 'UPDATE' and old.status = 'published' and old.requires_acknowledgment and old.current_version = new.current_version then
    return null;
  end if;
  delete from public.notification n
   where n.org_id = new.org_id and n.kind = 'acknowledge' and n.subject_type = 'document' and n.subject_id = new.id
     and n.read_at is null and n.dedupe_key <> 'acknowledge:' || new.id || ':' || new.current_version;
  for m in
    select o.user_id from public.org_member o
     where o.org_id = new.org_id
       and not exists (select 1 from public.document_acknowledgment k
                        where k.document_id = new.id and k.version = new.current_version and k.user_id = o.user_id)
  loop
    perform private.notify(new.org_id, m.user_id, 'acknowledge', '', 'document', new.id, coalesce(new.number, ''), new.title,
      private.acting_user(), jsonb_build_object('version', new.current_version), '/library/' || new.id,
      'acknowledge:' || new.id || ':' || new.current_version, false);
  end loop;
  return null;
end $$;
