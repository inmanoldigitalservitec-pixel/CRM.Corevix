begin;

-- The CRM's public API exposes one service-only entry point. Internal Heylo tables
-- and functions stay in their private schema.
create or replace function public.heylo_worker_rpc(p_name text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp as $$
declare v_result jsonb;
begin
  if auth.role() <> 'service_role' then raise exception 'Forbidden'; end if;
  p_args := coalesce(p_args, '{}'::jsonb);
  case p_name
    when 'ensure_whatsapp_conversation' then
      v_result := to_jsonb(heylo.ensure_whatsapp_conversation(p_args->>'p_wa_id'));
    when 'claim_whatsapp_message' then
      v_result := to_jsonb(heylo.claim_whatsapp_message(p_args->>'p_message_id', (p_args->>'p_conversation_id')::uuid));
    when 'record_heylo_message' then
      v_result := to_jsonb(heylo.record_heylo_message((p_args->>'p_conversation_id')::uuid, (p_args->>'p_role')::heylo.message_role,
        p_args->>'p_content', p_args->>'p_provider_message_id', p_args->>'p_model',
        coalesce((p_args->>'p_input_tokens')::integer, 0), coalesce((p_args->>'p_output_tokens')::integer, 0)));
    when 'set_whatsapp_job_state' then
      perform heylo.set_whatsapp_job_state(p_args->>'p_message_id', p_args->>'p_state', p_args->>'p_response_text', p_args->>'p_outbound_message_id');
    when 'record_whatsapp_delivery' then
      perform heylo.record_whatsapp_delivery(p_args->>'p_message_id', p_args->>'p_status', (p_args->>'p_timestamp')::bigint, p_args->>'p_error_code');
    when 'get_heylo_context' then
      v_result := heylo.get_heylo_context((p_args->>'p_conversation_id')::uuid);
    when 'get_heylo_memory_context' then
      v_result := heylo.get_heylo_memory_context((p_args->>'p_conversation_id')::uuid, p_args->>'p_current_provider_message_id');
    when 'get_heylo_latest_summary' then
      v_result := to_jsonb(heylo.get_heylo_latest_summary((p_args->>'p_conversation_id')::uuid));
    when 'get_heylo_summary_work' then
      v_result := heylo.get_heylo_summary_work((p_args->>'p_conversation_id')::uuid);
    when 'record_heylo_conversation_summary' then
      v_result := to_jsonb(heylo.record_heylo_conversation_summary((p_args->>'p_conversation_id')::uuid,
        (p_args->>'p_through_message_id')::uuid, p_args->>'p_content',
        (p_args->>'p_input_tokens')::integer, (p_args->>'p_output_tokens')::integer));
    when 'apply_heylo_memory_action' then
      v_result := to_jsonb(heylo.apply_heylo_memory_action((p_args->>'p_conversation_id')::uuid,
        p_args->>'p_provider_message_id', p_args->>'p_action', p_args->>'p_content', (p_args->>'p_index')::integer));
    when 'search_heylo_personal_memories' then
      v_result := heylo.search_heylo_personal_memories((p_args->>'p_conversation_id')::uuid,
        p_args->>'p_query', (p_args->>'p_limit')::integer);
    when 'purge_expired_messages' then
      v_result := to_jsonb(heylo.purge_expired_messages());
    when 'purge_expired_heylo_context' then
      v_result := heylo.purge_expired_heylo_context();
    when 'bot_enabled' then
      select to_jsonb(coalesce(c.bot_enabled, true)) into v_result
      from heylo.crm_conversation_links l
      join public.whatsapp_conversations c on c.id = l.crm_conversation_id and c.company_id = l.company_id
      where l.heylo_conversation_id = (p_args->>'p_conversation_id')::uuid;
      if v_result is null then raise exception 'CRM conversation binding missing'; end if;
    else raise exception 'Unknown Heylo operation';
  end case;
  return v_result;
end;
$$;

revoke all on function public.heylo_worker_rpc(text, jsonb) from public, anon, authenticated;
grant execute on function public.heylo_worker_rpc(text, jsonb) to service_role;

alter table heylo.whatsapp_processing_jobs drop constraint whatsapp_processing_jobs_state_check;
alter table heylo.whatsapp_processing_jobs add constraint whatsapp_processing_jobs_state_check
  check (state in ('new','processing','ready','sending','sent','failed','uncertain','human_paused'));

create or replace function heylo.claim_whatsapp_message(p_message_id text, p_conversation_id uuid)
returns text language plpgsql security definer set search_path = heylo, pg_temp as $$
declare v_state text; v_lease_until timestamptz;
begin
  if p_message_id is null or length(p_message_id) < 5 or p_conversation_id is null then
    raise exception 'Invalid message claim';
  end if;
  insert into heylo.whatsapp_processing_jobs(inbound_message_id, conversation_id)
  values (p_message_id, p_conversation_id) on conflict do nothing;
  select state, lease_until into v_state, v_lease_until from heylo.whatsapp_processing_jobs
    where inbound_message_id = p_message_id for update;
  if v_state in ('sent','human_paused') then return 'done'; end if;
  if v_state in ('sending','uncertain') then
    update heylo.whatsapp_processing_jobs set state = 'uncertain', updated_at = now()
    where inbound_message_id = p_message_id;
    return 'uncertain';
  end if;
  if v_state = 'processing' and v_lease_until > now() then return 'wait'; end if;
  update heylo.whatsapp_processing_jobs
    set state = 'processing', lease_until = now() + interval '2 minutes', updated_at = now()
  where inbound_message_id = p_message_id;
  return 'process';
end;
$$;

create or replace function heylo.set_whatsapp_job_state(
  p_message_id text, p_state text, p_response_text text default null, p_outbound_message_id text default null
) returns void language plpgsql security definer set search_path = heylo, pg_temp as $$
declare v_current text;
begin
  select state into v_current from heylo.whatsapp_processing_jobs
  where inbound_message_id = p_message_id for update;
  if v_current is null then raise exception 'Job not found'; end if;
  if (p_state = 'ready' and v_current <> 'processing')
    or (p_state = 'sending' and v_current <> 'ready')
    or (p_state = 'sent' and v_current <> 'sending')
    or (p_state = 'human_paused' and v_current not in ('processing','ready'))
    or (p_state = 'failed' and v_current not in ('processing','ready','sending'))
    or p_state not in ('ready','sending','sent','human_paused','failed') then
    raise exception 'Invalid job state transition';
  end if;
  if p_state = 'sending' and exists (
    select 1 from heylo.crm_conversation_links l
    join public.whatsapp_conversations c on c.id = l.crm_conversation_id
    join heylo.whatsapp_processing_jobs j on j.conversation_id = l.heylo_conversation_id
    where j.inbound_message_id = p_message_id and c.bot_enabled = false
  ) then
    raise exception 'Conversation is handled by staff';
  end if;
  update heylo.whatsapp_processing_jobs
  set state = p_state,
      response_text = coalesce(p_response_text, response_text),
      outbound_message_id = coalesce(p_outbound_message_id, outbound_message_id),
      lease_until = case when p_state in ('sent','failed','human_paused') then null else lease_until end,
      updated_at = now()
  where inbound_message_id = p_message_id;
end;
$$;

commit;
