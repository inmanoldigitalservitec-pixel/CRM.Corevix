begin;

-- The binding is configured per deployment; the shared repository never embeds a tenant ID.
create table heylo.crm_company_binding (
  singleton boolean primary key default true check (singleton),
  company_id uuid not null references public.companies(id) on delete restrict,
  configured_at timestamptz not null default now()
);
alter table heylo.crm_company_binding enable row level security;
revoke all on heylo.crm_company_binding from public, anon, authenticated;

create table heylo.crm_conversation_links (
  heylo_conversation_id uuid primary key references heylo.conversations(id) on delete cascade,
  crm_conversation_id uuid not null unique references public.whatsapp_conversations(id) on delete restrict,
  company_id uuid not null references public.companies(id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table heylo.crm_conversation_links enable row level security;
revoke all on heylo.crm_conversation_links from public, anon, authenticated;

create table heylo.crm_message_links (
  heylo_message_id uuid primary key references heylo.messages(id) on delete cascade,
  crm_message_id uuid not null unique references public.whatsapp_messages(id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table heylo.crm_message_links enable row level security;
revoke all on heylo.crm_message_links from public, anon, authenticated;

create index if not exists whatsapp_contacts_heylo_lookup_idx
  on public.whatsapp_contacts (company_id, phone);

create function heylo.sync_crm_conversation(p_conversation_id uuid)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_company_id uuid;
  v_wa_id text;
  v_name text;
  v_contact_id uuid;
  v_crm_conversation_id uuid;
  v_status text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_conversation_id::text, 0));
  select company_id into v_company_id from heylo.crm_company_binding where singleton = true;
  if v_company_id is null then raise exception 'Heylo CRM company binding is missing'; end if;

  select wc.wa_id, l.display_name, c.status::text
    into v_wa_id, v_name, v_status
  from heylo.conversations c
  join heylo.learners l on l.id = c.learner_id
  join heylo.whatsapp_contacts wc on wc.learner_id = l.id
  where c.id = p_conversation_id;
  if v_wa_id is null then raise exception 'Heylo conversation or WhatsApp contact missing: %', p_conversation_id; end if;

  select crm_conversation_id into v_crm_conversation_id
  from heylo.crm_conversation_links where heylo_conversation_id = p_conversation_id;
  if v_crm_conversation_id is not null then return v_crm_conversation_id; end if;

  select id into v_contact_id from public.whatsapp_contacts
  where company_id = v_company_id and phone = v_wa_id order by created_at, id limit 1;
  if v_contact_id is null then
    insert into public.whatsapp_contacts (company_id, phone, whatsapp_id, name, metadata)
    values (v_company_id, v_wa_id, v_wa_id, v_name, pg_catalog.jsonb_build_object('source', 'heylo'))
    returning id into v_contact_id;
  end if;

  insert into public.whatsapp_conversations
    (company_id, contact_id, status, channel, bot_enabled, metadata)
  select v_company_id, v_contact_id,
    case when v_status = 'open' then 'open' else 'resolved' end,
    'whatsapp', true,
    pg_catalog.jsonb_build_object('source', 'heylo', 'heylo_conversation_id', p_conversation_id::text)
  from heylo.conversations c where c.id = p_conversation_id
  returning id into v_crm_conversation_id;

  insert into heylo.crm_conversation_links (heylo_conversation_id, crm_conversation_id, company_id)
  values (p_conversation_id, v_crm_conversation_id, v_company_id);
  return v_crm_conversation_id;
end;
$$;

create function heylo.sync_crm_message(p_message_id uuid, p_mark_unread boolean default false)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_message heylo.messages%rowtype;
  v_company_id uuid;
  v_crm_conversation_id uuid;
  v_crm_message_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_message_id::text, 1));
  select crm_message_id into v_crm_message_id from heylo.crm_message_links
  where heylo_message_id = p_message_id;
  if v_crm_message_id is not null then return v_crm_message_id; end if;

  select * into v_message from heylo.messages where id = p_message_id;
  if not found then raise exception 'Heylo message missing: %', p_message_id; end if;
  v_crm_conversation_id := heylo.sync_crm_conversation(v_message.conversation_id);
  select company_id into v_company_id from heylo.crm_conversation_links
  where heylo_conversation_id = v_message.conversation_id;

  insert into public.whatsapp_messages
    (company_id, conversation_id, direction, type, body, sender_type, status,
     external_message_id, whatsapp_message_id, metadata, created_at, sent_at)
  values
    (v_company_id, v_crm_conversation_id,
     case when v_message.role = 'user' then 'inbound' else 'outbound' end,
     'text', v_message.content,
     case when v_message.role = 'user' then 'contact' else 'bot' end,
     case when v_message.role = 'user' then 'received' else 'sent' end,
     v_message.provider_message_id, v_message.provider_message_id,
     pg_catalog.jsonb_build_object('source', 'heylo', 'heylo_message_id', p_message_id::text),
     v_message.created_at, v_message.created_at)
  returning id into v_crm_message_id;

  insert into heylo.crm_message_links (heylo_message_id, crm_message_id)
  values (p_message_id, v_crm_message_id);

  update public.whatsapp_conversations
  set last_message = v_message.content,
      last_message_at = v_message.created_at,
      unread_count = coalesce(unread_count, 0) +
        case when p_mark_unread and v_message.role = 'user' then 1 else 0 end
  where id = v_crm_conversation_id
    and (last_message_at is null or last_message_at <= v_message.created_at);

  return v_crm_message_id;
end;
$$;

create function heylo.mirror_new_conversation_to_crm()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform heylo.sync_crm_conversation(new.id);
  return new;
end;
$$;

create function heylo.mirror_new_message_to_crm()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform heylo.sync_crm_message(new.id, true);
  return new;
end;
$$;

create trigger mirror_new_conversation_to_crm after insert on heylo.conversations
for each row execute function heylo.mirror_new_conversation_to_crm();
create trigger mirror_new_message_to_crm after insert on heylo.messages
for each row execute function heylo.mirror_new_message_to_crm();

revoke all on function heylo.sync_crm_conversation(uuid) from public, anon, authenticated;
revoke all on function heylo.sync_crm_message(uuid, boolean) from public, anon, authenticated;
revoke all on function heylo.mirror_new_conversation_to_crm() from public, anon, authenticated;
revoke all on function heylo.mirror_new_message_to_crm() from public, anon, authenticated;
grant execute on function heylo.sync_crm_conversation(uuid) to service_role;
grant execute on function heylo.sync_crm_message(uuid, boolean) to service_role;

commit;
