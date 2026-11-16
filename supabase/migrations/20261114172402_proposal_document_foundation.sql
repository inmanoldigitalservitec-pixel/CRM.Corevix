-- Phase 1: public approval records acceptance without creating an invoice.
create or replace function public.approve_proposal_public(p_proposal_public_token text)
returns table (proposal_id uuid, invoice_id uuid, invoice_public_token text,
  invoice_number text, invoice_status text, invoice_total numeric)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_proposal public.proposals%rowtype;
begin
  if nullif(btrim(p_proposal_public_token), '') is null then
    raise exception 'Token inválido' using errcode = '22023';
  end if;
  select * into v_proposal from public.proposals
   where public_token = p_proposal_public_token for update;
  if not found then raise exception 'No se encontró la propuesta' using errcode = 'P0002'; end if;
  if v_proposal.status in ('Rejected','Expired','Archived') then
    raise exception 'Esta propuesta no puede aceptarse' using errcode = '22023';
  end if;
  update public.proposals set status = 'Accepted', approved_at = coalesce(approved_at, now())
   where id = v_proposal.id and status not in ('Accepted','Approved');
  proposal_id := v_proposal.id;
  invoice_id := null; invoice_public_token := null;
  invoice_number := null; invoice_status := null; invoice_total := null;
  return next;
end;
$$;
revoke all on function public.approve_proposal_public(text) from public;
grant execute on function public.approve_proposal_public(text) to anon, authenticated;

-- Phase 2: narrative content and independent quote/document relationships.
alter table public.proposals
  add column if not exists executive_summary text,
  add column if not exists client_need text,
  add column if not exists proposed_solution text,
  add column if not exists project_scope text,
  add column if not exists methodology text,
  add column if not exists deliverables text,
  add column if not exists estimated_time text,
  add column if not exists general_terms text,
  add column if not exists archived_at timestamptz;

create table if not exists public.proposal_documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  file_name text not null,
  file_format text not null check (file_format in ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  file_size bigint not null check (file_size > 0 and file_size <= 20971520),
  storage_path text not null unique,
  created_at timestamptz not null default now()
);
create index if not exists proposal_documents_proposal_idx on public.proposal_documents(company_id,proposal_id);

create table if not exists public.proposal_estimates (
  company_id uuid not null references public.companies(id) on delete cascade,
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  estimate_id uuid not null references public.estimates(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (proposal_id,estimate_id)
);
create index if not exists proposal_estimates_estimate_idx on public.proposal_estimates(company_id,estimate_id);

create table if not exists public.proposal_activity (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  action text not null,
  details text,
  created_at timestamptz not null default now()
);
create index if not exists proposal_activity_proposal_idx on public.proposal_activity(company_id,proposal_id,created_at desc);

create or replace function public.validate_proposal_document_scope()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if not exists (select 1 from public.proposals p where p.id = new.proposal_id and p.company_id = new.company_id) then
    raise exception 'Document and proposal must share company';
  end if;
  if split_part(new.storage_path,'/',1) <> new.company_id::text
     or split_part(new.storage_path,'/',2) <> new.proposal_id::text then
    raise exception 'Document storage path must contain company and proposal IDs';
  end if;
  return new;
end;
$$;
create trigger proposal_documents_validate before insert or update on public.proposal_documents
for each row execute function public.validate_proposal_document_scope();
revoke all on function public.validate_proposal_document_scope() from public, anon, authenticated;

create or replace function public.validate_proposal_deal_client()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.client_id is not null and not exists (select 1 from public.clients c where c.id = new.client_id and c.company_id = new.company_id) then
    raise exception 'Client and proposal must share company';
  end if;
  if new.deal_id is not null and new.client_id is not null and not exists (
    select 1 from public.deals d where d.id = new.deal_id and d.company_id = new.company_id and d.client_id = new.client_id
  ) then raise exception 'Opportunity and proposal must share client'; end if;
  return new;
end;
$$;
create trigger proposals_validate_deal_client before insert or update of client_id,deal_id,company_id on public.proposals
for each row execute function public.validate_proposal_deal_client();
revoke all on function public.validate_proposal_deal_client() from public, anon, authenticated;

create or replace function public.validate_proposal_estimate_link()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if not exists (
    select 1 from public.proposals p join public.estimates e on e.id = new.estimate_id
     where p.id = new.proposal_id and p.company_id = new.company_id
       and e.company_id = p.company_id and e.client_id = p.client_id
       and (p.deal_id is null or e.deal_id = p.deal_id)
  ) then raise exception 'Proposal and quote must share company, client and opportunity'; end if;
  return new;
end;
$$;
create trigger proposal_estimates_validate before insert or update on public.proposal_estimates
for each row execute function public.validate_proposal_estimate_link();
revoke all on function public.validate_proposal_estimate_link() from public, anon, authenticated;

create or replace function public.record_proposal_activity()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.proposal_activity(company_id,proposal_id,action) values(new.company_id,new.id,'created');
  elsif new.status is distinct from old.status then
    insert into public.proposal_activity(company_id,proposal_id,action,details) values(new.company_id,new.id,'status_changed',new.status);
  else
    insert into public.proposal_activity(company_id,proposal_id,action) values(new.company_id,new.id,'edited');
  end if;
  return new;
end;
$$;
create trigger proposals_record_activity after insert or update on public.proposals
for each row execute function public.record_proposal_activity();
revoke all on function public.record_proposal_activity() from public, anon, authenticated;

alter table public.proposal_documents enable row level security;
alter table public.proposal_estimates enable row level security;
alter table public.proposal_activity enable row level security;
create policy proposal_documents_company on public.proposal_documents to authenticated
using (exists(select 1 from public.profiles p where p.user_id=auth.uid() and p.company_id=proposal_documents.company_id))
with check (exists(select 1 from public.profiles p where p.user_id=auth.uid() and p.company_id=proposal_documents.company_id));
create policy proposal_estimates_company on public.proposal_estimates to authenticated
using (exists(select 1 from public.profiles p where p.user_id=auth.uid() and p.company_id=proposal_estimates.company_id))
with check (exists(select 1 from public.profiles p where p.user_id=auth.uid() and p.company_id=proposal_estimates.company_id));
create policy proposal_activity_company on public.proposal_activity to authenticated
using (exists(select 1 from public.profiles p where p.user_id=auth.uid() and p.company_id=proposal_activity.company_id))
with check (exists(select 1 from public.profiles p where p.user_id=auth.uid() and p.company_id=proposal_activity.company_id));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('proposal-documents','proposal-documents',false,20971520,array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict(id) do nothing;
create policy proposal_document_storage_read on storage.objects for select to authenticated
using(bucket_id='proposal-documents' and exists(select 1 from public.profiles p where p.user_id=auth.uid() and p.company_id::text=split_part(name,'/',1)));
create policy proposal_document_storage_insert on storage.objects for insert to authenticated
with check(bucket_id='proposal-documents' and exists(select 1 from public.profiles p where p.user_id=auth.uid() and p.company_id::text=split_part(name,'/',1)));
create policy proposal_document_storage_delete on storage.objects for delete to authenticated
using(bucket_id='proposal-documents' and exists(select 1 from public.profiles p where p.user_id=auth.uid() and p.company_id::text=split_part(name,'/',1)));

notify pgrst, 'reload schema';
