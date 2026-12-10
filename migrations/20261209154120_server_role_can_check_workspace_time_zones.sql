-- organization.time_zone is checked by private.is_time_zone, and a CHECK runs with the privileges of
-- whoever writes the row. Server code (seeding, the worker) writes as service_role, which had no
-- access to the private schema, so creating a workspace there failed with 42501. Grant only what
-- the check needs: the schema, and this one function.
grant usage on schema private to service_role;
grant execute on function private.is_time_zone(text) to service_role;
