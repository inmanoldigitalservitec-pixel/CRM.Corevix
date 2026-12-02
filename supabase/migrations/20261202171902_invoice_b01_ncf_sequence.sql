create table public.company_b01_ncf_sequences (
  company_id uuid primary key references public.companies(id) on delete cascade,
  next_sequence integer not null default 380 check (next_sequence between 1 and 99999999),
  updated_at timestamptz not null default now()
);

alter table public.company_b01_ncf_sequences enable row level security;

create or replace function public.get_next_b01_ncf_sequence()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_next integer;
begin
  select company_id into v_company_id
  from public.profiles where user_id = auth.uid() limit 1;
  if v_company_id is null then raise exception 'No hay contexto de compañía.'; end if;

  insert into public.company_b01_ncf_sequences(company_id)
  values (v_company_id) on conflict (company_id) do nothing;

  select next_sequence into v_next
  from public.company_b01_ncf_sequences where company_id = v_company_id;
  return v_next;
end;
$$;

revoke all on function public.get_next_b01_ncf_sequence() from public, anon;
grant execute on function public.get_next_b01_ncf_sequence() to authenticated;

create unique index invoices_company_unique_fiscal_ncf
  on public.invoices(company_id, ((invoice_data->>'fiscalNcf')))
  where nullif(invoice_data->>'fiscalNcf', '') is not null;

create or replace function public.assign_b01_ncf_on_invoice_issue()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_data jsonb := coalesce(new.invoice_data, '{}'::jsonb);
  v_seq integer;
  v_next integer;
begin
  if new.status <> 'Sent' or v_data->>'fiscalReceiptType' <> 'B01'
     or nullif(v_data->>'fiscalNcf', '') is not null then
    return new;
  end if;

  insert into public.company_b01_ncf_sequences(company_id)
  values (new.company_id) on conflict (company_id) do nothing;

  select next_sequence into v_next
  from public.company_b01_ncf_sequences
  where company_id = new.company_id for update;

  v_seq := coalesce(nullif(v_data->>'fiscalSequence', '')::integer, v_next);
  if v_seq < 1 or v_seq > 99999999 then raise exception 'Secuencia B01 fuera de rango.'; end if;
  if exists (
    select 1 from public.invoices i
    where i.company_id = new.company_id
      and i.invoice_data->>'fiscalNcf' = 'B01' || lpad(v_seq::text, 8, '0')
      and i.id <> new.id
  ) then raise exception 'Ese NCF ya fue utilizado. Avanza al siguiente número.'; end if;

  v_data := v_data || jsonb_build_object(
    'fiscalNcf', 'B01' || lpad(v_seq::text, 8, '0'),
    'fiscalSequence', v_seq
  );
  new.invoice_data := v_data;

  update public.company_b01_ncf_sequences
  set next_sequence = greatest(next_sequence, v_seq + 1), updated_at = now()
  where company_id = new.company_id;
  return new;
end;
$$;

revoke all on function public.assign_b01_ncf_on_invoice_issue() from public, anon, authenticated;

create trigger invoices_assign_b01_ncf_on_issue
before insert or update of status, invoice_data on public.invoices
for each row execute function public.assign_b01_ncf_on_invoice_issue();

notify pgrst, 'reload schema';
