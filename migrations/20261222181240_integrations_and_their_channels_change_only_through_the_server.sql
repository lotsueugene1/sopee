-- Connecting, disconnecting and choosing which channels are read go through the server
-- (server/api/integrations/*), which checks who is asking and can refuse changes, for example in the
-- shared demo. Browsers keep reading both tables; they no longer write them directly.
drop policy if exists integration_insert on public.integration;
drop policy if exists integration_update on public.integration;
drop policy if exists integration_delete on public.integration;
drop policy if exists monitored_channel_insert on public.monitored_channel;
drop policy if exists monitored_channel_update on public.monitored_channel;
drop policy if exists monitored_channel_delete on public.monitored_channel;
revoke insert, update, delete on public.integration, public.monitored_channel from authenticated;
