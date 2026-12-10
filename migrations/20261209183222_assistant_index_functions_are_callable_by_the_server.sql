-- The Data API serves only the public schema, so the indexer's two functions move there. They
-- stay server-only: nobody but service_role may execute them (functions are executable by PUBLIC
-- unless revoked). section_source_md5 stays private; these call it as service_role.

alter function private.stale_sections(uuid, int) set schema public;
alter function private.replace_section_chunks(uuid, text, text, jsonb) set schema public;

revoke all on function public.stale_sections(uuid, int) from public, anon, authenticated;
revoke all on function public.replace_section_chunks(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.stale_sections(uuid, int) to service_role;
grant execute on function public.replace_section_chunks(uuid, text, text, jsonb) to service_role;
