create or replace function public.record_whatsapp_manual_reply(
  p_company_id uuid,
  p_conversation_id uuid,
  p_staff_user_id uuid,
  p_content text,
  p_provider_message_id text
) returns uuid language plpgsql security definer
set search_path = pg_catalog, pg_temp as $$
declare
  v_phone text;
  v_message_id uuid;
  v_now timestamptz := now();
begin
  if p_content is null or char_length(btrim(p_content)) not between 1 and 4000 then
    raise exception 'Invalid WhatsApp message content';
  end if;
  if p_provider_message_id is null or btrim(p_provider_message_id) = '' then
    raise exception 'Meta message ID is required';
  end if;
  select contact.phone into v_phone
  from public.whatsapp_conversations conversation
  join public.whatsapp_contacts contact on contact.id = conversation.contact_id
  where conversation.id = p_conversation_id
    and conversation.company_id = p_company_id
    and contact.company_id = p_company_id;
  if v_phone is null then raise exception 'Conversation does not belong to this company'; end if;

  select id into v_message_id from public.whatsapp_conversation_messages
  where company_id = p_company_id and whatsapp_message_id = p_provider_message_id
  order by created_at limit 1;
  if v_message_id is not null then return v_message_id; end if;

  insert into public.whatsapp_conversation_messages
    (company_id, conversation_id, phone, direction, message_type, content,
     whatsapp_message_id, created_at)
  values (p_company_id, p_conversation_id, v_phone, 'outbound', 'text', p_content,
          p_provider_message_id, v_now)
  returning id into v_message_id;

  insert into public.whatsapp_messages
    (company_id, conversation_id, direction, type, body, sender_type, status,
     external_message_id, whatsapp_message_id, metadata, created_at, sent_at)
  values (p_company_id, p_conversation_id, 'outbound', 'text', p_content, 'staff', 'sent',
          p_provider_message_id, p_provider_message_id,
          pg_catalog.jsonb_build_object('source', 'crm_manual', 'staff_user_id', p_staff_user_id),
          v_now, v_now);

  update public.whatsapp_conversations
  set bot_enabled = false, needs_human = true,
      last_message = p_content, last_message_at = v_now
  where id = p_conversation_id and company_id = p_company_id;

  return v_message_id;
end;
$$;

revoke all on function public.record_whatsapp_manual_reply(uuid, uuid, uuid, text, text)
from public, anon, authenticated;
grant execute on function public.record_whatsapp_manual_reply(uuid, uuid, uuid, text, text)
to service_role;
