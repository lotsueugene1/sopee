-- Removing Sopee from a provider deletes the messages kept from it; decisions stay and their conversations say why the text is gone.
create function public.delete_provider_messages(p_org uuid, p_source text, p_label text, p_note text, p_reason text)
returns integer
language plpgsql set search_path = ''
as $$
declare
  v_messages integer := 0;
  v_conversations integer := 0;
begin
  with gone as (
    delete from public.message m
     using public.conversation c
     where c.id = m.conversation_id and c.org_id = p_org and c.source = p_source
    returning m.conversation_id
  )
  select count(*)::int, count(distinct conversation_id)::int into v_messages, v_conversations from gone;

  update public.conversation c set content_deleted_at = now(), content_deleted_note = left(p_note, 200)
   where c.org_id = p_org and c.source = p_source and c.content_deleted_at is null;

  if v_messages > 0 then
    insert into public.audit_event (org_id, actor_user_id, actor_label, action, target_type, target_id, target_label, detail)
    values (p_org, null, 'Sopee', 'messages.deleted', 'integration', p_source, left(p_label, 200),
            jsonb_build_object('messages', v_messages, 'conversations', v_conversations, 'reason', p_reason));
  end if;
  return v_messages;
end $$;
revoke all on function public.delete_provider_messages(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.delete_provider_messages(uuid, text, text, text, text) to service_role;
