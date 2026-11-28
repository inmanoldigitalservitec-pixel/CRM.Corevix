begin;

-- The CRM's message view reads this table, not public.whatsapp_messages.
alter table heylo.crm_message_links
  add column inbox_message_id uuid unique
  references public.whatsapp_conversation_messages(id) on delete restrict;

create function heylo.sync_crm_inbox_message(p_message_id uuid)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_message heylo.messages%rowtype;
  v_company_id uuid;
  v_conversation_id uuid;
  v_phone text;
  v_inbox_message_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_message_id::text, 2));
  select inbox_message_id into v_inbox_message_id
  from heylo.crm_message_links where heylo_message_id = p_message_id;
  if not found then raise exception 'Heylo message is not linked to CRM: %', p_message_id; end if;
  if v_inbox_message_id is not null then return v_inbox_message_id; end if;

  select * into v_message from heylo.messages where id = p_message_id;
  if not found then raise exception 'Heylo message missing: %', p_message_id; end if;
  select l.company_id, l.crm_conversation_id, contact.phone
    into v_company_id, v_conversation_id, v_phone
  from heylo.crm_conversation_links l
  join public.whatsapp_conversations conversation on conversation.id = l.crm_conversation_id
  join public.whatsapp_contacts contact on contact.id = conversation.contact_id
  where l.heylo_conversation_id = v_message.conversation_id;
  if v_phone is null then raise exception 'CRM conversation/contact missing for Heylo message: %', p_message_id; end if;

  insert into public.whatsapp_conversation_messages
    (company_id, conversation_id, phone, direction, message_type, content,
     whatsapp_message_id, created_at)
  values
    (v_company_id, v_conversation_id, v_phone,
     case when v_message.role = 'user' then 'inbound' else 'outbound' end,
     'text', v_message.content, v_message.provider_message_id, v_message.created_at)
  returning id into v_inbox_message_id;

  update heylo.crm_message_links set inbox_message_id = v_inbox_message_id
  where heylo_message_id = p_message_id;
  return v_inbox_message_id;
end;
$$;

create function heylo.mirror_linked_message_to_crm_inbox()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform heylo.sync_crm_inbox_message(new.heylo_message_id);
  return new;
end;
$$;

create trigger mirror_linked_message_to_crm_inbox
after insert on heylo.crm_message_links
for each row execute function heylo.mirror_linked_message_to_crm_inbox();

revoke all on function heylo.sync_crm_inbox_message(uuid) from public, anon, authenticated;
revoke all on function heylo.mirror_linked_message_to_crm_inbox() from public, anon, authenticated;
grant execute on function heylo.sync_crm_inbox_message(uuid) to service_role;

commit;
