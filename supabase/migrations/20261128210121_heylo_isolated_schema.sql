-- Heylo runtime isolated from the CRM public schema.
-- Source: the 12 versioned Heylo migrations from HiYork_English Tutor.
-- Existing CRM public.whatsapp_* tables are intentionally untouched.
begin;
create schema if not exists heylo;
revoke all on schema heylo from public, anon, authenticated;
grant usage on schema heylo to service_role;

-- From 20261121000100_heylo_foundation.sql
-- HEYLO foundational schema. Apply only to the dedicated HEYLO Supabase project.
create extension if not exists pgcrypto;

create type heylo.staff_role as enum (
  'owner', 'support', 'education_ops', 'commercial_ops', 'technical', 'privacy_compliance'
);
create type heylo.message_role as enum ('user', 'assistant', 'system');
create type heylo.conversation_status as enum ('open', 'paused', 'closed');

create table heylo.learners (
  id uuid primary key default gen_random_uuid(),
  display_name text,
  timezone text not null default 'America/Santo_Domingo',
  locale text not null default 'es',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table heylo.whatsapp_contacts (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references heylo.learners(id) on delete cascade,
  wa_id text not null unique,
  created_at timestamptz not null default now(),
  unique (learner_id, wa_id)
);

create table heylo.learner_consents (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references heylo.learners(id) on delete cascade,
  consent_type text not null check (consent_type in (
    'adult_confirmation', 'terms', 'privacy_notice', 'personal_memory', 'proactive_messages'
  )),
  granted boolean not null,
  captured_via text not null default 'whatsapp',
  policy_version text,
  created_at timestamptz not null default now()
);
create index learner_consents_latest_idx on heylo.learner_consents (learner_id, consent_type, created_at desc);

create table heylo.conversations (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references heylo.learners(id) on delete cascade,
  channel text not null default 'whatsapp' check (channel in ('whatsapp')),
  status heylo.conversation_status not null default 'open',
  started_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index conversations_one_open_whatsapp_per_learner
  on heylo.conversations (learner_id, channel) where status = 'open';

create table heylo.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references heylo.conversations(id) on delete cascade,
  role heylo.message_role not null check (role in ('user', 'assistant')),
  content text not null,
  provider text not null default 'whatsapp',
  provider_message_id text unique,
  model text,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  created_at timestamptz not null default now()
);
create index messages_conversation_created_idx on heylo.messages (conversation_id, created_at desc);

create table heylo.courses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  description text,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table heylo.levels (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references heylo.courses(id) on delete cascade,
  code text not null,
  title text not null,
  cefr_level text check (cefr_level is null or cefr_level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  position integer not null check (position > 0),
  unique (course_id, code),
  unique (course_id, position)
);

create table heylo.lessons (
  id uuid primary key default gen_random_uuid(),
  level_id uuid not null references heylo.levels(id) on delete cascade,
  slug text not null,
  title text not null,
  objectives jsonb not null default '[]'::jsonb,
  content jsonb not null default '{}'::jsonb,
  position integer not null check (position > 0),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (level_id, slug),
  unique (level_id, position)
);

create table heylo.learner_lesson_progress (
  learner_id uuid not null references heylo.learners(id) on delete cascade,
  lesson_id uuid not null references heylo.lessons(id) on delete cascade,
  status text not null default 'not_started' check (status in ('not_started', 'in_progress', 'completed')),
  score numeric(5,2) check (score is null or score between 0 and 100),
  attempts integer not null default 0 check (attempts >= 0),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (learner_id, lesson_id)
);

create table heylo.course_enrollments (
  learner_id uuid not null references heylo.learners(id) on delete cascade,
  course_id uuid not null references heylo.courses(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'paused', 'completed', 'withdrawn')),
  enrolled_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (learner_id, course_id)
);

create table heylo.daily_token_usage (
  learner_id uuid not null references heylo.learners(id) on delete cascade,
  usage_date date not null,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  closing_tokens_reserved integer not null default 1000 check (closing_tokens_reserved >= 0),
  updated_at timestamptz not null default now(),
  primary key (learner_id, usage_date)
);

create table heylo.staff_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role heylo.staff_role not null default 'education_ops',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function heylo.ensure_whatsapp_conversation(p_wa_id text)
returns uuid
language plpgsql
security definer
set search_path = heylo, pg_temp
as $$
declare
  v_learner_id uuid;
  v_conversation_id uuid;
begin
  if p_wa_id is null or p_wa_id !~ '^[0-9]{7,16}$' then
    raise exception 'Invalid WhatsApp identifier';
  end if;

  select learner_id into v_learner_id
  from heylo.whatsapp_contacts where wa_id = p_wa_id;

  if v_learner_id is null then
    insert into heylo.learners default values returning id into v_learner_id;
    insert into heylo.whatsapp_contacts (learner_id, wa_id)
    values (v_learner_id, p_wa_id)
    on conflict (wa_id) do nothing;
    select learner_id into v_learner_id
    from heylo.whatsapp_contacts where wa_id = p_wa_id;
  end if;

  insert into heylo.conversations (learner_id)
  values (v_learner_id)
  on conflict (learner_id, channel) where status = 'open' do update
    set last_message_at = now()
  returning id into v_conversation_id;

  return v_conversation_id;
end;
$$;

create or replace function heylo.record_heylo_message(
  p_conversation_id uuid,
  p_role heylo.message_role,
  p_content text,
  p_provider_message_id text default null,
  p_model text default null,
  p_input_tokens integer default 0,
  p_output_tokens integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = heylo, pg_temp
as $$
declare
  v_message_id uuid;
  v_learner_id uuid;
  v_timezone text;
  v_usage_date date;
begin
  insert into heylo.messages (
    conversation_id, role, content, provider_message_id, model, input_tokens, output_tokens
  ) values (
    p_conversation_id, p_role, p_content, p_provider_message_id, p_model,
    greatest(coalesce(p_input_tokens, 0), 0), greatest(coalesce(p_output_tokens, 0), 0)
  )
  on conflict (provider_message_id) do nothing
  returning id into v_message_id;

  update heylo.conversations set last_message_at = now()
  where id = p_conversation_id;

  if v_message_id is not null and p_role = 'assistant' then
    select c.learner_id, l.timezone into v_learner_id, v_timezone
    from heylo.conversations c join heylo.learners l on l.id = c.learner_id
    where c.id = p_conversation_id;
    v_usage_date := (now() at time zone coalesce(v_timezone, 'America/Santo_Domingo'))::date;
    insert into heylo.daily_token_usage as current_usage (learner_id, usage_date, input_tokens, output_tokens)
    values (v_learner_id, v_usage_date, greatest(coalesce(p_input_tokens, 0), 0), greatest(coalesce(p_output_tokens, 0), 0))
    on conflict (learner_id, usage_date) do update
      set input_tokens = current_usage.input_tokens + excluded.input_tokens,
          output_tokens = current_usage.output_tokens + excluded.output_tokens,
          updated_at = now();
  end if;

  return v_message_id;
end;
$$;

create or replace function heylo.has_active_staff_role(p_roles heylo.staff_role[] default null)
returns boolean
language sql
stable
security definer
set search_path = heylo, pg_temp
as $$
  select exists (
    select 1 from heylo.staff_memberships
    where user_id = auth.uid()
      and active
      and (p_roles is null or role = any(p_roles))
  );
$$;

create or replace function heylo.purge_expired_messages()
returns integer
language plpgsql
security definer
set search_path = heylo, pg_temp
as $$
declare
  v_deleted integer;
begin
  delete from heylo.messages where created_at < now() - interval '90 days';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

alter table heylo.learners enable row level security;
alter table heylo.whatsapp_contacts enable row level security;
alter table heylo.learner_consents enable row level security;
alter table heylo.conversations enable row level security;
alter table heylo.messages enable row level security;
alter table heylo.courses enable row level security;
alter table heylo.levels enable row level security;
alter table heylo.lessons enable row level security;
alter table heylo.learner_lesson_progress enable row level security;
alter table heylo.course_enrollments enable row level security;
alter table heylo.daily_token_usage enable row level security;
alter table heylo.staff_memberships enable row level security;

-- Conversations, contacts, consents, and message bodies stay server-only until an audited staff inbox exists.
create policy "education staff read learner profiles" on heylo.learners for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "owner manage learners" on heylo.learners for all to authenticated
  using (heylo.has_active_staff_role(array['owner']::heylo.staff_role[]))
  with check (heylo.has_active_staff_role(array['owner']::heylo.staff_role[]));

create policy "staff read courses" on heylo.courses for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff manage courses" on heylo.courses for all to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]))
  with check (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));

create policy "staff read levels" on heylo.levels for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff manage levels" on heylo.levels for all to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]))
  with check (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));

create policy "staff read lessons" on heylo.lessons for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff manage lessons" on heylo.lessons for all to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]))
  with check (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));

create policy "staff read progress" on heylo.learner_lesson_progress for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff manage progress" on heylo.learner_lesson_progress for all to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]))
  with check (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));

create policy "staff read enrollments" on heylo.course_enrollments for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff manage enrollments" on heylo.course_enrollments for all to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]))
  with check (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));

create policy "staff read daily usage" on heylo.daily_token_usage for select to authenticated
  using (heylo.has_active_staff_role(array['owner','privacy_compliance']::heylo.staff_role[]));
create policy "owner manage daily usage" on heylo.daily_token_usage for all to authenticated
  using (heylo.has_active_staff_role(array['owner']::heylo.staff_role[]))
  with check (heylo.has_active_staff_role(array['owner']::heylo.staff_role[]));

create policy "staff read own membership" on heylo.staff_memberships for select to authenticated
  using (user_id = auth.uid() or heylo.has_active_staff_role(array['owner']::heylo.staff_role[]));
create policy "owner manage staff memberships" on heylo.staff_memberships for all to authenticated
  using (heylo.has_active_staff_role(array['owner']::heylo.staff_role[]))
  with check (heylo.has_active_staff_role(array['owner']::heylo.staff_role[]));

revoke all on function heylo.ensure_whatsapp_conversation(text) from public, anon, authenticated;
revoke all on function heylo.record_heylo_message(uuid, heylo.message_role, text, text, text, integer, integer) from public, anon, authenticated;
revoke all on function heylo.has_active_staff_role(heylo.staff_role[]) from public, anon;
revoke all on function heylo.purge_expired_messages() from public, anon, authenticated;
grant execute on function heylo.ensure_whatsapp_conversation(text) to service_role;
grant execute on function heylo.record_heylo_message(uuid, heylo.message_role, text, text, text, integer, integer) to service_role;
grant execute on function heylo.has_active_staff_role(heylo.staff_role[]) to authenticated, service_role;
grant execute on function heylo.purge_expired_messages() to service_role;

-- No learner-facing policies are defined. The Worker uses service_role; authenticated staff access is policy-controlled.
revoke all on heylo.learners, heylo.whatsapp_contacts, heylo.conversations, heylo.messages,
  heylo.learner_consents, heylo.courses, heylo.levels, heylo.lessons,
  heylo.learner_lesson_progress, heylo.course_enrollments, heylo.daily_token_usage,
  heylo.staff_memberships from anon;



-- From 20261121000200_heylo_learning_memory_audit.sql
-- HEYLO Phase 2: educational evidence, controlled memory, and staff audit.
-- This migration extends the existing Heylo foundation without changing current records.
create table heylo.skills (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  domain text not null check (domain in (
    'reading', 'listening', 'writing', 'speaking', 'vocabulary', 'grammar', 'fluency'
  )),
  cefr_level text check (cefr_level is null or cefr_level in ('A1','A2','B1','B2','C1','C2')),
  created_at timestamptz not null default now()
);

create table heylo.lesson_steps (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references heylo.lessons(id) on delete cascade,
  position integer not null check (position > 0),
  kind text not null check (kind in ('instruction','example','practice','assessment','reflection')),
  content jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (lesson_id, position),
  unique (id, lesson_id)
);

create table heylo.lesson_skills (
  lesson_id uuid not null references heylo.lessons(id) on delete cascade,
  skill_id uuid not null references heylo.skills(id) on delete cascade,
  is_primary boolean not null default false,
  primary key (lesson_id, skill_id)
);

create table heylo.exercise_attempts (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references heylo.learners(id) on delete cascade,
  lesson_id uuid not null references heylo.lessons(id) on delete cascade,
  step_id uuid,
  source text not null check (source in ('whatsapp','web')),
  source_event_id text,
  result text not null check (result in ('completed','incomplete','skipped','ungraded')),
  score numeric(5,2) check (score is null or score between 0 and 100),
  evidence jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (step_id, lesson_id) references heylo.lesson_steps(id, lesson_id),
  unique (source, source_event_id)
);
create index exercise_attempts_learner_occurred_idx on heylo.exercise_attempts (learner_id, occurred_at desc);

create table heylo.learner_skill_evidence (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references heylo.learners(id) on delete cascade,
  skill_id uuid not null references heylo.skills(id) on delete cascade,
  attempt_id uuid references heylo.exercise_attempts(id) on delete set null,
  observation text not null check (observation in ('practiced','demonstrated','consistent','mastered')),
  confidence numeric(4,3) check (confidence is null or confidence between 0 and 1),
  source text not null check (source in ('whatsapp','web','staff')),
  recorded_at timestamptz not null default now()
);
create index learner_skill_evidence_lookup_idx on heylo.learner_skill_evidence (learner_id, skill_id, recorded_at desc);

create table heylo.personal_memories (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references heylo.learners(id) on delete cascade,
  category text not null check (category in ('relationship','preference')),
  content text not null,
  source_message_id uuid references heylo.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index personal_memories_active_idx on heylo.personal_memories (learner_id, created_at desc) where deleted_at is null;

create function heylo.require_personal_memory_consent()
returns trigger language plpgsql set search_path = heylo, pg_temp as $$
declare
  v_granted boolean;
begin
  select granted into v_granted from heylo.learner_consents
  where learner_id = new.learner_id and consent_type = 'personal_memory'
  order by created_at desc, id desc limit 1;
  if v_granted is distinct from true then
    raise exception 'Personal memory consent is required';
  end if;
  return new;
end;
$$;
create trigger personal_memory_requires_consent
before insert on heylo.personal_memories
for each row execute function heylo.require_personal_memory_consent();
revoke all on function heylo.require_personal_memory_consent() from public, anon, authenticated;

create table heylo.conversation_summaries (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references heylo.conversations(id) on delete cascade,
  content text not null,
  through_message_id uuid references heylo.messages(id) on delete set null,
  created_at timestamptz not null default now()
);

create table heylo.staff_audit_events (
  id uuid primary key default gen_random_uuid(),
  staff_user_id uuid,
  action text not null,
  resource_type text not null,
  resource_id text,
  purpose text,
  outcome text not null check (outcome in ('allowed','denied','failed')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index staff_audit_events_actor_time_idx on heylo.staff_audit_events (staff_user_id, created_at desc);

-- Staff roles can edit curriculum. Student evidence, memories, and conversation
-- summaries remain server-owned until the corresponding flows have authorization.
alter table heylo.skills enable row level security;
alter table heylo.lesson_steps enable row level security;
alter table heylo.lesson_skills enable row level security;
alter table heylo.exercise_attempts enable row level security;
alter table heylo.learner_skill_evidence enable row level security;
alter table heylo.personal_memories enable row level security;
alter table heylo.conversation_summaries enable row level security;
alter table heylo.staff_audit_events enable row level security;

create policy "education staff read skills" on heylo.skills for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff insert skills" on heylo.skills for insert to authenticated
  with check (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff update skills" on heylo.skills for update to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]))
  with check (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "owner delete skills" on heylo.skills for delete to authenticated
  using (heylo.has_active_staff_role(array['owner']::heylo.staff_role[]));

create policy "education staff read steps" on heylo.lesson_steps for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff insert steps" on heylo.lesson_steps for insert to authenticated
  with check (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff update steps" on heylo.lesson_steps for update to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]))
  with check (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "owner delete steps" on heylo.lesson_steps for delete to authenticated
  using (heylo.has_active_staff_role(array['owner']::heylo.staff_role[]));

create policy "education staff read lesson skills" on heylo.lesson_skills for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff insert lesson skills" on heylo.lesson_skills for insert to authenticated
  with check (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff delete lesson skills" on heylo.lesson_skills for delete to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));

create policy "education staff read attempts" on heylo.exercise_attempts for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "education staff read skill evidence" on heylo.learner_skill_evidence for select to authenticated
  using (heylo.has_active_staff_role(array['owner','education_ops']::heylo.staff_role[]));
create policy "owner privacy read audit" on heylo.staff_audit_events for select to authenticated
  using (heylo.has_active_staff_role(array['owner','privacy_compliance']::heylo.staff_role[]));

revoke all on heylo.skills, heylo.lesson_steps, heylo.lesson_skills,
  heylo.exercise_attempts, heylo.learner_skill_evidence, heylo.personal_memories,
  heylo.conversation_summaries, heylo.staff_audit_events from anon;
revoke insert, update, delete on heylo.exercise_attempts, heylo.learner_skill_evidence,
  heylo.personal_memories, heylo.conversation_summaries, heylo.staff_audit_events from authenticated;

-- Prevent changes to existing audit entries even from an elevated application role.
create function heylo.reject_staff_audit_mutation()
returns trigger language plpgsql set search_path = heylo, pg_temp as $$
begin
  raise exception 'Staff audit events are append-only';
end;
$$;
create trigger staff_audit_append_only
before update or delete on heylo.staff_audit_events
for each row execute function heylo.reject_staff_audit_mutation();
revoke all on function heylo.reject_staff_audit_mutation() from public, anon, authenticated;



-- From 20261121000300_heylo_conversation_inbox.sql
-- Phase 3: durable message processing, delivery receipts, and audited staff inbox.
alter table heylo.messages
  add column delivery_status text check (delivery_status is null or delivery_status in ('accepted','sent','delivered','read','failed')),
  add column delivery_status_at timestamptz;

create table heylo.whatsapp_processing_jobs (
  inbound_message_id text primary key,
  conversation_id uuid not null references heylo.conversations(id) on delete cascade,
  state text not null default 'new' check (state in ('new','processing','ready','sending','sent','failed','uncertain')),
  response_text text,
  outbound_message_id text,
  lease_until timestamptz,
  updated_at timestamptz not null default now()
);
create index whatsapp_processing_jobs_state_idx on heylo.whatsapp_processing_jobs (state, updated_at);
alter table heylo.whatsapp_processing_jobs enable row level security;
revoke all on heylo.whatsapp_processing_jobs from anon, authenticated;

create table heylo.whatsapp_delivery_events (
  id uuid primary key default gen_random_uuid(),
  provider_message_id text not null,
  status text not null check (status in ('sent','delivered','read','failed')),
  provider_timestamp timestamptz,
  error_code text,
  received_at timestamptz not null default now(),
  unique (provider_message_id, status, provider_timestamp)
);
create index whatsapp_delivery_events_message_idx on heylo.whatsapp_delivery_events (provider_message_id, received_at desc);
alter table heylo.whatsapp_delivery_events enable row level security;
revoke all on heylo.whatsapp_delivery_events from anon, authenticated;

create function heylo.apply_existing_delivery_event()
returns trigger language plpgsql set search_path = heylo, pg_temp as $$
declare v_event heylo.whatsapp_delivery_events%rowtype;
begin
  select * into v_event from heylo.whatsapp_delivery_events
  where provider_message_id = new.provider_message_id
  order by coalesce(provider_timestamp, received_at) desc limit 1;
  if found then
    update heylo.messages set delivery_status = v_event.status,
      delivery_status_at = coalesce(v_event.provider_timestamp, v_event.received_at)
    where id = new.id;
  end if;
  return new;
end;
$$;
create trigger message_apply_delivery_event
after insert on heylo.messages
for each row when (new.role = 'assistant') execute function heylo.apply_existing_delivery_event();
revoke all on function heylo.apply_existing_delivery_event() from public, anon, authenticated;

create or replace function heylo.claim_whatsapp_message(p_message_id text, p_conversation_id uuid)
returns text language plpgsql security definer set search_path = heylo, pg_temp as $$
declare v_state text;
begin
  if p_message_id is null or length(p_message_id) < 5 or p_conversation_id is null then
    raise exception 'Invalid message claim';
  end if;
  insert into heylo.whatsapp_processing_jobs(inbound_message_id, conversation_id)
  values (p_message_id, p_conversation_id) on conflict do nothing;
  select state into v_state from heylo.whatsapp_processing_jobs
  where inbound_message_id = p_message_id for update;
  if v_state = 'sent' then return 'done'; end if;
  if v_state in ('sending','uncertain') then
    update heylo.whatsapp_processing_jobs set state = 'uncertain', updated_at = now()
    where inbound_message_id = p_message_id;
    return 'uncertain';
  end if;
  if v_state = 'processing' and lease_until > now() then return 'wait'; end if;
  update heylo.whatsapp_processing_jobs
    set state = 'processing', lease_until = now() + interval '2 minutes', updated_at = now()
    where inbound_message_id = p_message_id;
  return 'process';
end;
$$;

create or replace function heylo.set_whatsapp_job_state(
  p_message_id text, p_state text, p_response_text text default null, p_outbound_message_id text default null
)
returns void language plpgsql security definer set search_path = heylo, pg_temp as $$
declare v_current text;
begin
  select state into v_current from heylo.whatsapp_processing_jobs
  where inbound_message_id = p_message_id for update;
  if v_current is null then raise exception 'Job not found'; end if;
  if (p_state = 'ready' and v_current <> 'processing')
    or (p_state = 'sending' and v_current <> 'ready')
    or (p_state = 'sent' and v_current <> 'sending')
    or (p_state = 'failed' and v_current not in ('processing','ready','sending')) then
    raise exception 'Invalid job state transition';
  end if;
  update heylo.whatsapp_processing_jobs
  set state = p_state,
      response_text = coalesce(p_response_text, response_text),
      outbound_message_id = coalesce(p_outbound_message_id, outbound_message_id),
      lease_until = case when p_state in ('sent','failed') then null else lease_until end,
      updated_at = now()
  where inbound_message_id = p_message_id;
end;
$$;

create or replace function heylo.record_whatsapp_delivery(
  p_message_id text, p_status text, p_timestamp bigint default null, p_error_code text default null
)
returns void language plpgsql security definer set search_path = heylo, pg_temp as $$
declare v_time timestamptz;
begin
  if p_message_id is null or p_status not in ('sent','delivered','read','failed') then
    raise exception 'Invalid delivery event';
  end if;
  v_time := case when p_timestamp is null then null else to_timestamp(p_timestamp) end;
  insert into heylo.whatsapp_delivery_events
    (provider_message_id, status, provider_timestamp, error_code)
  values (p_message_id, p_status, v_time, p_error_code)
  on conflict (provider_message_id, status, provider_timestamp) do nothing;
  update heylo.messages
  set delivery_status = p_status,
      delivery_status_at = coalesce(v_time, now())
  where provider_message_id = p_message_id
    and (delivery_status_at is null or delivery_status_at <= coalesce(v_time, now()));
end;
$$;

create table heylo.staff_conversation_assignments (
  conversation_id uuid not null references heylo.conversations(id) on delete cascade,
  staff_user_id uuid not null references auth.users(id) on delete cascade,
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (conversation_id, staff_user_id)
);
alter table heylo.staff_conversation_assignments enable row level security;
revoke all on heylo.staff_conversation_assignments from anon, authenticated;

create or replace function heylo.staff_search_conversations(p_query text, p_purpose text)
returns table (
  conversation_id uuid, learner_id uuid, display_name text, wa_id text,
  last_message_at timestamptz
)
language plpgsql security definer set search_path = heylo, pg_temp as $$
declare v_role heylo.staff_role;
begin
  select role into v_role from heylo.staff_memberships
  where user_id = auth.uid() and active;
  if v_role not in ('owner','support','privacy_compliance')
    or length(trim(coalesce(p_purpose,''))) < 5 then
    insert into heylo.staff_audit_events(staff_user_id, action, resource_type, purpose, outcome)
    values (auth.uid(), 'search_conversations', 'conversation', p_purpose, 'denied');
    return;
  end if;
  insert into heylo.staff_audit_events(staff_user_id, action, resource_type, purpose, outcome)
  values (auth.uid(), 'search_conversations', 'conversation', p_purpose, 'allowed');
  return query
    select c.id, c.learner_id, l.display_name, wc.wa_id, c.last_message_at
    from heylo.conversations c
    join heylo.learners l on l.id = c.learner_id
    join heylo.whatsapp_contacts wc on wc.learner_id = l.id
    where (v_role in ('owner','privacy_compliance')
      or exists (select 1 from heylo.staff_conversation_assignments a
        where a.conversation_id = c.id and a.staff_user_id = auth.uid()))
      and (coalesce(p_query,'') = '' or wc.wa_id like '%' || p_query || '%'
        or coalesce(l.display_name,'') ilike '%' || p_query || '%')
    order by c.last_message_at desc limit 50;
end;
$$;

create or replace function heylo.staff_get_conversation_messages(p_conversation_id uuid, p_purpose text)
returns table (
  message_id uuid, role heylo.message_role, content text, created_at timestamptz,
  delivery_status text, delivery_status_at timestamptz
)
language plpgsql security definer set search_path = heylo, pg_temp as $$
declare v_role heylo.staff_role;
begin
  select sm.role into v_role from heylo.staff_memberships sm
  where sm.user_id = auth.uid() and sm.active;
  if length(trim(coalesce(p_purpose,''))) < 5
    or not exists (select 1 from heylo.conversations c where c.id = p_conversation_id)
    or not (v_role in ('owner','privacy_compliance')
      or (v_role = 'support' and exists
        (select 1 from heylo.staff_conversation_assignments a
         where a.conversation_id = p_conversation_id and a.staff_user_id = auth.uid())))
  then
    insert into heylo.staff_audit_events(staff_user_id, action, resource_type, resource_id, purpose, outcome)
    values (auth.uid(), 'read_conversation', 'conversation', p_conversation_id::text, p_purpose, 'denied');
    return;
  end if;
  insert into heylo.staff_audit_events(staff_user_id, action, resource_type, resource_id, purpose, outcome)
  values (auth.uid(), 'read_conversation', 'conversation', p_conversation_id::text, p_purpose, 'allowed');
  return query select m.id, m.role, m.content, m.created_at, m.delivery_status, m.delivery_status_at
    from heylo.messages m where m.conversation_id = p_conversation_id
    order by m.created_at desc limit 100;
end;
$$;

create or replace function heylo.staff_assign_conversation(p_conversation_id uuid, p_staff_user_id uuid, p_purpose text)
returns void language plpgsql security definer set search_path = heylo, pg_temp as $$
begin
  if not heylo.has_active_staff_role(array['owner']::heylo.staff_role[])
    or length(trim(coalesce(p_purpose,''))) < 5
    or not exists (select 1 from heylo.staff_memberships
      where user_id = p_staff_user_id and role = 'support' and active) then
    raise exception 'Assignment denied';
  end if;
  insert into heylo.staff_conversation_assignments(conversation_id, staff_user_id, assigned_by)
  values (p_conversation_id, p_staff_user_id, auth.uid())
  on conflict do nothing;
  insert into heylo.staff_audit_events(staff_user_id, action, resource_type, resource_id, purpose, outcome)
  values (auth.uid(), 'assign_conversation', 'conversation', p_conversation_id::text, p_purpose, 'allowed');
end;
$$;

revoke all on function heylo.claim_whatsapp_message(text,uuid) from public, anon, authenticated;
revoke all on function heylo.set_whatsapp_job_state(text,text,text,text) from public, anon, authenticated;
revoke all on function heylo.record_whatsapp_delivery(text,text,bigint,text) from public, anon, authenticated;
grant execute on function heylo.claim_whatsapp_message(text,uuid) to service_role;
grant execute on function heylo.set_whatsapp_job_state(text,text,text,text) to service_role;
grant execute on function heylo.record_whatsapp_delivery(text,text,bigint,text) to service_role;
revoke all on function heylo.staff_search_conversations(text,text) from public, anon;
revoke all on function heylo.staff_get_conversation_messages(uuid,text) from public, anon;
revoke all on function heylo.staff_assign_conversation(uuid,uuid,text) from public, anon;
grant execute on function heylo.staff_search_conversations(text,text) to authenticated;
grant execute on function heylo.staff_get_conversation_messages(uuid,text) to authenticated;
grant execute on function heylo.staff_assign_conversation(uuid,uuid,text) to authenticated;



-- From 20261121000400_heylo_inbox_role_guard.sql
-- Deny inbox reads when the caller has no active staff role.
create or replace function heylo.staff_search_conversations(p_query text, p_purpose text)
returns table (
  conversation_id uuid, learner_id uuid, display_name text, wa_id text,
  last_message_at timestamptz
)
language plpgsql security definer set search_path = heylo, pg_temp as $$
declare v_role heylo.staff_role;
begin
  select role into v_role from heylo.staff_memberships
  where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner','support','privacy_compliance')
    or length(trim(coalesce(p_purpose,''))) < 5 then
    insert into heylo.staff_audit_events(staff_user_id, action, resource_type, purpose, outcome)
    values (auth.uid(), 'search_conversations', 'conversation', p_purpose, 'denied');
    return;
  end if;
  insert into heylo.staff_audit_events(staff_user_id, action, resource_type, purpose, outcome)
  values (auth.uid(), 'search_conversations', 'conversation', p_purpose, 'allowed');
  return query
    select c.id, c.learner_id, l.display_name, wc.wa_id, c.last_message_at
    from heylo.conversations c
    join heylo.learners l on l.id = c.learner_id
    join heylo.whatsapp_contacts wc on wc.learner_id = l.id
    where (v_role in ('owner','privacy_compliance')
      or exists (select 1 from heylo.staff_conversation_assignments a
        where a.conversation_id = c.id and a.staff_user_id = auth.uid()))
      and (coalesce(p_query,'') = '' or wc.wa_id like '%' || p_query || '%'
        or coalesce(l.display_name,'') ilike '%' || p_query || '%')
    order by c.last_message_at desc limit 50;
end;
$$;

create or replace function heylo.staff_get_conversation_messages(p_conversation_id uuid, p_purpose text)
returns table (
  message_id uuid, role heylo.message_role, content text, created_at timestamptz,
  delivery_status text, delivery_status_at timestamptz
)
language plpgsql security definer set search_path = heylo, pg_temp as $$
declare v_role heylo.staff_role;
begin
  select sm.role into v_role from heylo.staff_memberships sm
  where sm.user_id = auth.uid() and sm.active;
  if v_role is null
    or length(trim(coalesce(p_purpose,''))) < 5
    or not exists (select 1 from heylo.conversations c where c.id = p_conversation_id)
    or not (v_role in ('owner','privacy_compliance')
      or (v_role = 'support' and exists
        (select 1 from heylo.staff_conversation_assignments a
         where a.conversation_id = p_conversation_id and a.staff_user_id = auth.uid())))
  then
    insert into heylo.staff_audit_events(staff_user_id, action, resource_type, resource_id, purpose, outcome)
    values (auth.uid(), 'read_conversation', 'conversation', p_conversation_id::text, p_purpose, 'denied');
    return;
  end if;
  insert into heylo.staff_audit_events(staff_user_id, action, resource_type, resource_id, purpose, outcome)
  values (auth.uid(), 'read_conversation', 'conversation', p_conversation_id::text, p_purpose, 'allowed');
  return query select m.id, m.role, m.content, m.created_at, m.delivery_status, m.delivery_status_at
    from heylo.messages m where m.conversation_id = p_conversation_id
    order by m.created_at desc limit 100;
end;
$$;



-- From 20261121000500_heylo_job_lease.sql
alter table heylo.whatsapp_processing_jobs
  add column if not exists lease_until timestamptz;


-- From 20261121000600_heylo_recompile_job_claim.sql
create or replace function heylo.claim_whatsapp_message(p_message_id text, p_conversation_id uuid)
returns text language plpgsql security definer set search_path = heylo, pg_temp as $$
declare v_state text;
begin
  if p_message_id is null or length(p_message_id) < 5 or p_conversation_id is null then
    raise exception 'Invalid message claim';
  end if;
  insert into heylo.whatsapp_processing_jobs(inbound_message_id, conversation_id)
  values (p_message_id, p_conversation_id) on conflict do nothing;
  select state into v_state from heylo.whatsapp_processing_jobs
  where inbound_message_id = p_message_id for update;
  if v_state = 'sent' then return 'done'; end if;
  if v_state in ('sending','uncertain') then
    update heylo.whatsapp_processing_jobs set state = 'uncertain', updated_at = now()
    where inbound_message_id = p_message_id;
    return 'uncertain';
  end if;
  if v_state = 'processing' and lease_until > now() then return 'wait'; end if;
  update heylo.whatsapp_processing_jobs
    set state = 'processing', lease_until = now() + interval '2 minutes', updated_at = now()
    where inbound_message_id = p_message_id;
  return 'process';
end;
$$;


-- From 20261121000700_fix_whatsapp_job_lease_claim.sql
create or replace function heylo.claim_whatsapp_message(p_message_id text, p_conversation_id uuid)
returns text language plpgsql security definer set search_path = heylo, pg_temp as $$
declare
  v_state text;
  v_lease_until timestamptz;
begin
  if p_message_id is null or length(p_message_id) < 5 or p_conversation_id is null then
    raise exception 'Invalid message claim';
  end if;

  insert into heylo.whatsapp_processing_jobs(inbound_message_id, conversation_id)
  values (p_message_id, p_conversation_id)
  on conflict do nothing;

  select state, lease_until
    into v_state, v_lease_until
  from heylo.whatsapp_processing_jobs
  where inbound_message_id = p_message_id
  for update;

  if v_state = 'sent' then return 'done'; end if;

  if v_state in ('sending','uncertain') then
    update heylo.whatsapp_processing_jobs
    set state = 'uncertain', updated_at = now()
    where inbound_message_id = p_message_id;
    return 'uncertain';
  end if;

  if v_state = 'processing' and v_lease_until > now() then
    return 'wait';
  end if;

  update heylo.whatsapp_processing_jobs
  set state = 'processing',
      lease_until = now() + interval '2 minutes',
      updated_at = now()
  where inbound_message_id = p_message_id;

  return 'process';
end;
$$;


-- From 20261122000100_heylo_orchestrator_context.sql
create or replace function heylo.get_heylo_context(p_conversation_id uuid)
returns jsonb language sql stable security definer
set search_path = heylo, pg_temp as $$
  select jsonb_build_object(
    'locale', l.locale,
    'active_lesson', (
      select jsonb_build_object(
        'title', les.title,
        'objective', coalesce(les.objectives->>0, ''),
        'status', p.status
      )
      from heylo.learner_lesson_progress p
      join heylo.lessons les on les.id = p.lesson_id
      where p.learner_id = l.id and p.status = 'in_progress'
      order by p.updated_at desc
      limit 1
    )
  )
  from heylo.conversations c
  join heylo.learners l on l.id = c.learner_id
  where c.id = p_conversation_id;
$$;
revoke all on function heylo.get_heylo_context(uuid) from public, anon, authenticated;
grant execute on function heylo.get_heylo_context(uuid) to service_role;



-- From 20261122192350_heylo_controlled_memory.sql
-- Heylo's own, consent-controlled memory. Only the Worker service role may call these RPCs.
alter table heylo.personal_memories drop constraint if exists personal_memories_category_check;
alter table heylo.personal_memories add constraint personal_memories_category_check
  check (category in ('relationship', 'preference', 'personal_fact'));

create table heylo.learner_memory_state (
  learner_id uuid primary key references heylo.learners(id) on delete cascade,
  recent_context_after timestamptz not null default '-infinity'::timestamptz,
  pending_content text,
  pending_source_message_id uuid references heylo.messages(id) on delete set null,
  pending_expires_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint pending_memory_length check (pending_content is null or char_length(pending_content) between 1 and 500)
);
alter table heylo.learner_memory_state enable row level security;
revoke all on heylo.learner_memory_state from anon, authenticated;

create table heylo.memory_action_receipts (
  provider_message_id text primary key,
  conversation_id uuid not null references heylo.conversations(id) on delete cascade,
  response_text text not null,
  created_at timestamptz not null default now()
);
create index memory_action_receipts_created_idx on heylo.memory_action_receipts (created_at);
alter table heylo.memory_action_receipts enable row level security;
revoke all on heylo.memory_action_receipts from anon, authenticated;

create or replace function heylo.get_heylo_memory_context(
  p_conversation_id uuid,
  p_current_provider_message_id text default null
) returns jsonb language plpgsql stable security definer
set search_path = heylo, pg_temp as $$
declare
  v_learner_id uuid;
  v_consent boolean := false;
  v_cutoff timestamptz := '-infinity'::timestamptz;
  v_pending boolean := false;
  v_memories jsonb := '[]'::jsonb;
  v_recent jsonb := '[]'::jsonb;
begin
  select learner_id into v_learner_id from heylo.conversations where id = p_conversation_id;
  if v_learner_id is null then raise exception 'Conversation not found'; end if;

  select coalesce((select granted from heylo.learner_consents
    where learner_id = v_learner_id and consent_type = 'personal_memory'
    order by created_at desc, id desc limit 1), false) into v_consent;

  select coalesce(recent_context_after, '-infinity'::timestamptz),
         (pending_content is not null and pending_expires_at > now())
    into v_cutoff, v_pending
  from heylo.learner_memory_state where learner_id = v_learner_id;
  v_cutoff := coalesce(v_cutoff, '-infinity'::timestamptz);
  v_pending := coalesce(v_pending, false);

  if v_consent then
    select coalesce(jsonb_agg(jsonb_build_object('content', content, 'category', category)
      order by created_at desc, id desc), '[]'::jsonb) into v_memories
    from (select content, category, created_at, id from heylo.personal_memories
      where learner_id = v_learner_id and deleted_at is null
      order by created_at desc, id desc limit 12) memories;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('role', role, 'content', content)
    order by created_at, id), '[]'::jsonb) into v_recent
  from (select m.role, left(m.content, 1200) as content, m.created_at, m.id
    from heylo.messages m join heylo.conversations c on c.id = m.conversation_id
    where c.learner_id = v_learner_id and c.channel = 'whatsapp'
      and m.created_at > v_cutoff
      and m.provider_message_id is distinct from p_current_provider_message_id
      and not exists (select 1 from heylo.memory_action_receipts r where r.provider_message_id = m.provider_message_id)
    order by m.created_at desc, m.id desc limit 12) recent;

  return jsonb_build_object('learner_id', v_learner_id, 'memory_enabled', v_consent,
    'pending_memory', v_pending, 'memories', v_memories, 'recent_messages', v_recent);
end;
$$;

create or replace function heylo.apply_heylo_memory_action(
  p_conversation_id uuid,
  p_provider_message_id text,
  p_action text,
  p_content text default null,
  p_index integer default null
) returns text language plpgsql security definer
set search_path = heylo, pg_temp as $$
declare
  v_learner_id uuid;
  v_enabled boolean;
  v_pending text;
  v_pending_source uuid;
  v_expires timestamptz;
  v_source uuid;
  v_target uuid;
  v_response text;
  v_list text;
  v_content text := btrim(coalesce(p_content, ''));
begin
  if p_provider_message_id is null or p_provider_message_id = '' then
    raise exception 'Message ID is required';
  end if;
  if p_action not in ('enable','disable','remember','confirm','cancel','list','forget','forget_all','correct') then
    raise exception 'Invalid memory action';
  end if;
  select response_text into v_response from heylo.memory_action_receipts
    where provider_message_id = p_provider_message_id;
  if found then return v_response; end if;

  select learner_id into v_learner_id from heylo.conversations where id = p_conversation_id;
  if v_learner_id is null then raise exception 'Conversation not found'; end if;
  select id into v_source from heylo.messages
    where conversation_id = p_conversation_id and provider_message_id = p_provider_message_id and role = 'user';
  if v_source is null then raise exception 'Incoming message not recorded'; end if;

  insert into heylo.learner_memory_state (learner_id) values (v_learner_id)
    on conflict (learner_id) do nothing;
  select pending_content, pending_source_message_id, pending_expires_at
    into v_pending, v_pending_source, v_expires
    from heylo.learner_memory_state where learner_id = v_learner_id for update;
  select coalesce((select granted from heylo.learner_consents
    where learner_id = v_learner_id and consent_type = 'personal_memory'
    order by created_at desc, id desc limit 1), false) into v_enabled;

  if p_action = 'enable' then
    if not v_enabled then
      insert into heylo.learner_consents (learner_id, consent_type, granted, policy_version)
      values (v_learner_id, 'personal_memory', true, 'heylo-memory-v1');
    end if;
    v_response := 'Tu memoria personal está activada. Puedes decirme «recuerda que…», «qué recuerdas de mí» u «olvida todo». Solo guardaré lo que me pidas expresamente.';

  elsif p_action = 'disable' then
    if v_enabled then
      insert into heylo.learner_consents (learner_id, consent_type, granted, policy_version)
      values (v_learner_id, 'personal_memory', false, 'heylo-memory-v1');
    end if;
    update heylo.learner_memory_state set pending_content = null, pending_source_message_id = null,
      pending_expires_at = null, recent_context_after = now(), updated_at = now()
      where learner_id = v_learner_id;
    v_response := 'Desactivé tu memoria personal. No usaré ni crearé recuerdos hasta que la actives otra vez. Los recuerdos guardados siguen disponibles para que puedas verlos o borrarlos.';

  elsif p_action = 'remember' then
    if char_length(v_content) < 3 or char_length(v_content) > 500 then
      v_response := 'Dime qué quieres que recuerde en una frase breve: «recuerda que prefiero practicar por la noche».';
    elsif not v_enabled then
      update heylo.learner_memory_state set pending_content = v_content,
        pending_source_message_id = v_source, pending_expires_at = now() + interval '15 minutes', updated_at = now()
        where learner_id = v_learner_id;
      v_response := 'Para guardar recuerdos personales necesito tu permiso. ¿Quieres activar mi memoria y que recuerde eso? Responde «sí» o «no» en los próximos 15 minutos.';
    else
      insert into heylo.personal_memories (learner_id, category, content, source_message_id)
      values (v_learner_id, 'personal_fact', v_content, v_source);
      v_response := 'Lo recordaré.';
    end if;

  elsif p_action = 'confirm' then
    if v_pending is null or v_expires <= now() then
      v_response := 'Ya no tengo un recuerdo pendiente. Si quieres guardar algo, dime «recuerda que…».';
    else
      if not v_enabled then
        insert into heylo.learner_consents (learner_id, consent_type, granted, policy_version)
        values (v_learner_id, 'personal_memory', true, 'heylo-memory-v1');
      end if;
      insert into heylo.personal_memories (learner_id, category, content, source_message_id)
      values (v_learner_id, 'personal_fact', v_pending, v_pending_source);
      update heylo.learner_memory_state set pending_content = null, pending_source_message_id = null,
        pending_expires_at = null, updated_at = now() where learner_id = v_learner_id;
      v_response := 'Memoria activada. Ya guardé lo que me pediste.';
    end if;

  elsif p_action = 'cancel' then
    update heylo.learner_memory_state set pending_content = null, pending_source_message_id = null,
      pending_expires_at = null, updated_at = now() where learner_id = v_learner_id;
    v_response := 'Entendido. No guardaré ese recuerdo.';

  elsif p_action = 'list' then
    select string_agg(format('%s. %s', n, content), E'\n' order by n) into v_list
    from (select row_number() over (order by created_at desc, id desc) as n, content
      from (select content, created_at, id from heylo.personal_memories
        where learner_id = v_learner_id and deleted_at is null
        order by created_at desc, id desc limit 20) listed) numbered;
    v_response := case when v_list is null then 'No tengo recuerdos personales guardados.'
      else 'Esto es lo que recuerdo de ti:' || E'\n' || v_list || E'\nPuedes decir «olvida 1» o «corrige 1: nuevo dato».' end;

  elsif p_action in ('forget','correct') then
    if p_index is null or p_index < 1 then
      v_response := 'Primero escribe «qué recuerdas de mí» para ver los números de tus recuerdos.';
    elsif p_action = 'correct' and (char_length(v_content) < 3 or char_length(v_content) > 500) then
      v_response := 'Escribe «corrige 1: nuevo dato» con una frase breve.';
    else
      select id into v_target from heylo.personal_memories where learner_id = v_learner_id
        and deleted_at is null order by created_at desc, id desc offset (p_index - 1) limit 1;
      if v_target is null then
        v_response := 'No encuentro ese número de recuerdo. Escribe «qué recuerdas de mí» para ver la lista actual.';
      elsif p_action = 'forget' then
        delete from heylo.personal_memories where id = v_target;
        v_response := 'Olvidé ese recuerdo.';
      else
        update heylo.personal_memories set content = v_content, updated_at = now() where id = v_target;
        v_response := 'Corregí ese recuerdo.';
      end if;
      if v_target is not null then
        update heylo.learner_memory_state set recent_context_after = now(), updated_at = now()
          where learner_id = v_learner_id;
      end if;
    end if;

  elsif p_action = 'forget_all' then
    delete from heylo.personal_memories where learner_id = v_learner_id;
    update heylo.learner_memory_state set pending_content = null, pending_source_message_id = null,
      pending_expires_at = null, recent_context_after = now(), updated_at = now()
      where learner_id = v_learner_id;
    v_response := 'Borré todos tus recuerdos personales. Tu historial de mensajes se gestiona por separado.';
  end if;

  if p_action <> 'list' then
    insert into heylo.memory_action_receipts (provider_message_id, conversation_id, response_text)
      values (p_provider_message_id, p_conversation_id, v_response)
      on conflict (provider_message_id) do nothing;
  end if;
  return v_response;
end;
$$;

revoke all on function heylo.get_heylo_memory_context(uuid, text) from public, anon, authenticated;
revoke all on function heylo.apply_heylo_memory_action(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function heylo.get_heylo_memory_context(uuid, text) to service_role;
grant execute on function heylo.apply_heylo_memory_action(uuid, text, text, text, integer) to service_role;


-- From 20261122195645_heylo_conversation_summaries.sql
-- Short-lived conversation summaries for continuity beyond the recent message window.
alter table heylo.conversation_summaries add column through_at timestamptz;
alter table heylo.conversation_summaries add column input_tokens integer not null default 0 check (input_tokens >= 0);
alter table heylo.conversation_summaries add column output_tokens integer not null default 0 check (output_tokens >= 0);
update heylo.conversation_summaries s set through_at = coalesce(
  (select m.created_at from heylo.messages m where m.id = s.through_message_id), s.created_at);
update heylo.conversation_summaries set through_at = created_at where through_at is null;
alter table heylo.conversation_summaries alter column through_at set not null;
create index conversation_summaries_conversation_through_idx
  on heylo.conversation_summaries (conversation_id, through_at desc);

create or replace function heylo.get_heylo_latest_summary(p_conversation_id uuid)
returns text language sql stable security definer
set search_path = heylo, pg_temp as $$
  select s.content from heylo.conversations current_conversation
  join heylo.conversations c on c.learner_id = current_conversation.learner_id and c.channel = 'whatsapp'
  join heylo.conversation_summaries s on s.conversation_id = c.id
  left join heylo.learner_memory_state state on state.learner_id = c.learner_id
  where current_conversation.id = p_conversation_id
    and s.created_at >= now() - interval '90 days'
    and s.created_at > coalesce(state.recent_context_after, '-infinity'::timestamptz)
  order by s.through_at desc, s.id desc limit 1;
$$;

create or replace function heylo.get_heylo_summary_work(p_conversation_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = heylo, pg_temp as $$
declare
  v_learner_id uuid;
  v_cutoff timestamptz;
  v_prior text;
  v_through timestamptz;
  v_messages jsonb;
  v_count integer;
  v_last uuid;
begin
  select learner_id into v_learner_id from heylo.conversations where id = p_conversation_id;
  if v_learner_id is null then raise exception 'Conversation not found'; end if;
  select coalesce(recent_context_after, '-infinity'::timestamptz)
    into v_cutoff from heylo.learner_memory_state where learner_id = v_learner_id;
  v_cutoff := coalesce(v_cutoff, '-infinity'::timestamptz);
  select s.content, s.through_at into v_prior, v_through
    from heylo.conversation_summaries s join heylo.conversations c on c.id = s.conversation_id
    where c.learner_id = v_learner_id and s.created_at >= now() - interval '90 days'
      and s.created_at > v_cutoff
    order by s.through_at desc, s.id desc limit 1;

  with pending as (
    select m.id, m.role, left(m.content, 1200) as content, m.created_at
    from heylo.messages m join heylo.conversations c on c.id = m.conversation_id
    where c.learner_id = v_learner_id and c.channel = 'whatsapp'
      and m.created_at > greatest(v_cutoff, coalesce(v_through, '-infinity'::timestamptz))
      and m.created_at >= now() - interval '90 days'
      and not exists (select 1 from heylo.memory_action_receipts r where r.provider_message_id = m.provider_message_id)
    order by m.created_at, m.id limit 16
  )
  select count(*), (array_agg(id order by created_at desc, id desc))[1],
    coalesce(jsonb_agg(jsonb_build_object('role', role, 'content', content)
      order by created_at, id), '[]'::jsonb)
    into v_count, v_last, v_messages from pending;

  return jsonb_build_object('ready', v_count >= 12, 'previous_summary', coalesce(v_prior, ''),
    'messages', v_messages, 'through_message_id', v_last);
end;
$$;

create or replace function heylo.record_heylo_conversation_summary(
  p_conversation_id uuid, p_through_message_id uuid, p_content text,
  p_input_tokens integer default 0, p_output_tokens integer default 0
) returns boolean language plpgsql security definer
set search_path = heylo, pg_temp as $$
declare
  v_learner_id uuid;
  v_through timestamptz;
  v_cutoff timestamptz;
  v_timezone text;
  v_date date;
begin
  if char_length(btrim(coalesce(p_content, ''))) not between 10 and 1200 then
    raise exception 'Invalid summary length';
  end if;
  select c.learner_id, l.timezone into v_learner_id, v_timezone
    from heylo.conversations c join heylo.learners l on l.id = c.learner_id
    where c.id = p_conversation_id;
  if v_learner_id is null then raise exception 'Conversation not found'; end if;
  select m.created_at into v_through from heylo.messages m
    join heylo.conversations c on c.id = m.conversation_id
    where m.id = p_through_message_id and c.learner_id = v_learner_id;
  if v_through is null then raise exception 'Summary endpoint not found'; end if;
  insert into heylo.learner_memory_state (learner_id) values (v_learner_id)
    on conflict (learner_id) do nothing;
  select recent_context_after into v_cutoff from heylo.learner_memory_state
    where learner_id = v_learner_id for update;
  if v_through <= v_cutoff then return false; end if;
  if exists (select 1 from heylo.conversation_summaries s
    join heylo.conversations c on c.id = s.conversation_id
    where c.learner_id = v_learner_id and s.through_at >= v_through
      and s.created_at > v_cutoff) then return false; end if;
  insert into heylo.conversation_summaries
    (conversation_id, content, through_message_id, through_at, input_tokens, output_tokens)
    values (p_conversation_id, btrim(p_content), p_through_message_id, v_through,
      greatest(coalesce(p_input_tokens, 0), 0), greatest(coalesce(p_output_tokens, 0), 0));
  v_date := (now() at time zone coalesce(v_timezone, 'America/Santo_Domingo'))::date;
  insert into heylo.daily_token_usage as usage (learner_id, usage_date, input_tokens, output_tokens)
    values (v_learner_id, v_date, greatest(coalesce(p_input_tokens, 0), 0),
      greatest(coalesce(p_output_tokens, 0), 0))
  on conflict (learner_id, usage_date) do update
    set input_tokens = usage.input_tokens + excluded.input_tokens,
        output_tokens = usage.output_tokens + excluded.output_tokens,
        updated_at = now();
  return true;
end;
$$;

create or replace function heylo.clear_heylo_summaries_on_reset()
returns trigger language plpgsql set search_path = heylo, pg_temp as $$
begin
  if new.recent_context_after > old.recent_context_after then
    delete from heylo.conversation_summaries s using heylo.conversations c
      where s.conversation_id = c.id and c.learner_id = new.learner_id;
  end if;
  return new;
end;
$$;
create trigger heylo_clear_summaries_on_reset
after update of recent_context_after on heylo.learner_memory_state
for each row execute function heylo.clear_heylo_summaries_on_reset();

create or replace function heylo.purge_expired_heylo_context()
returns jsonb language plpgsql security definer
set search_path = heylo, pg_temp as $$
declare
  v_summaries integer;
  v_receipts integer;
  v_pending integer;
begin
  delete from heylo.conversation_summaries where created_at < now() - interval '90 days';
  get diagnostics v_summaries = row_count;
  delete from heylo.memory_action_receipts where created_at < now() - interval '90 days';
  get diagnostics v_receipts = row_count;
  update heylo.learner_memory_state set pending_content = null, pending_source_message_id = null,
    pending_expires_at = null, updated_at = now()
    where pending_expires_at < now();
  get diagnostics v_pending = row_count;
  return jsonb_build_object('summaries', v_summaries, 'receipts', v_receipts, 'expired_pending', v_pending);
end;
$$;

revoke all on function heylo.get_heylo_latest_summary(uuid) from public, anon, authenticated;
revoke all on function heylo.get_heylo_summary_work(uuid) from public, anon, authenticated;
revoke all on function heylo.record_heylo_conversation_summary(uuid, uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function heylo.purge_expired_heylo_context() from public, anon, authenticated;
revoke all on function heylo.clear_heylo_summaries_on_reset() from public, anon, authenticated;
grant execute on function heylo.get_heylo_latest_summary(uuid) to service_role;
grant execute on function heylo.get_heylo_summary_work(uuid) to service_role;
grant execute on function heylo.record_heylo_conversation_summary(uuid, uuid, text, integer, integer) to service_role;
grant execute on function heylo.purge_expired_heylo_context() to service_role;


-- From 20261122204420_heylo_memory_search.sql
-- Gemini may request a memory search, but the Worker supplies the conversation ID.
-- The model never supplies a learner ID and cannot access other learners' rows.
create or replace function heylo.search_heylo_personal_memories(
  p_conversation_id uuid,
  p_query text,
  p_limit integer default 5
) returns jsonb language plpgsql stable security definer
set search_path = heylo, pg_temp as $$
declare
  v_learner_id uuid;
  v_allowed boolean := false;
  v_query text := left(btrim(coalesce(p_query, '')), 160);
  v_results jsonb := '[]'::jsonb;
begin
  select learner_id into v_learner_id from heylo.conversations where id = p_conversation_id;
  if v_learner_id is null then raise exception 'Conversation not found'; end if;
  select coalesce((select granted from heylo.learner_consents
    where learner_id = v_learner_id and consent_type = 'personal_memory'
    order by created_at desc, id desc limit 1), false) into v_allowed;
  if not v_allowed or char_length(v_query) < 3 then return '[]'::jsonb; end if;

  select coalesce(jsonb_agg(jsonb_build_object('content', content, 'category', category)
    order by hits desc, created_at desc, id desc), '[]'::jsonb) into v_results
  from (
    select m.id, m.category, left(m.content, 500) as content, m.created_at,
      score.hits
    from heylo.personal_memories m
    cross join lateral (
      select count(*)::integer as hits
      from regexp_split_to_table(translate(lower(v_query), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]+') as terms(term)
      where char_length(term) >= 4
        and term not in ('para', 'como', 'esta', 'este', 'that', 'what', 'with', 'from', 'sobre', 'recuerdo', 'recuerdos')
        and translate(lower(m.content), 'áéíóúüñ', 'aeiouun') like '%' || term || '%'
    ) score
    where m.learner_id = v_learner_id and m.deleted_at is null and score.hits > 0
    order by score.hits desc, m.created_at desc, m.id desc
    limit least(greatest(coalesce(p_limit, 5), 1), 5)
  ) matches;
  return v_results;
end;
$$;

revoke all on function heylo.search_heylo_personal_memories(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function heylo.search_heylo_personal_memories(uuid, text, integer)
  to service_role;


-- From 20261122210302_heylo_consent_ordering.sql
-- A grant and a revocation must never share an ambiguous "latest" timestamp.
alter table heylo.learner_consents alter column created_at set default clock_timestamp();
create unique index learner_consents_event_order_unique
  on heylo.learner_consents (learner_id, consent_type, created_at);

commit;
