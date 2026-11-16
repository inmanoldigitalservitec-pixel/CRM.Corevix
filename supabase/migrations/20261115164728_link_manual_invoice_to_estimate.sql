-- Reuse the existing invoice saver and attach an accepted quote in the same
-- transaction. A failed association rolls back the invoice and its items.
create or replace function public.save_invoice_with_estimate(
  p_invoice_id uuid default null,
  p_invoice jsonb default '{}'::jsonb,
  p_items jsonb default '[]'::jsonb
)
returns table(
  invoice_id uuid,
  created boolean,
  number text,
  status text,
  subtotal numeric,
  tax numeric,
  discount numeric,
  total numeric,
  item_count integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_estimate_id uuid := nullif(p_invoice->>'estimate_id', '')::uuid;
  v_client_id uuid := nullif(p_invoice->>'client_id', '')::uuid;
  v_previous_estimate_id uuid;
  v_estimate public.estimates%rowtype;
  v_saved record;
begin
  select company_id into v_company_id
  from public.profiles
  where user_id = auth.uid()
  limit 1;
  if v_company_id is null then
    raise exception 'No hay contexto de compañía.';
  end if;

  if p_invoice_id is not null then
    select i.estimate_id into v_previous_estimate_id
    from public.invoices i
    where i.id = p_invoice_id and i.company_id = v_company_id
    for update;
    if not found then raise exception 'Factura no encontrada o acceso denegado.'; end if;
    if v_previous_estimate_id is not null
       and v_previous_estimate_id is distinct from v_estimate_id then
      raise exception 'No se puede cambiar la cotización de una factura vinculada.';
    end if;
  end if;

  if v_estimate_id is not null then
    select * into v_estimate
    from public.estimates e
    where e.id = v_estimate_id and e.company_id = v_company_id
    for update;
    if not found then raise exception 'Cotización no encontrada para esta compañía.'; end if;
    if v_estimate.client_id is distinct from v_client_id then
      raise exception 'La cotización y la factura deben corresponder al mismo cliente.';
    end if;
    if v_estimate.deal_id is not null and not v_estimate.is_primary then
      raise exception 'Solo la cotización principal puede vincularse a una factura.';
    end if;
    if v_estimate.status <> 'Accepted'
       and not (v_estimate.status = 'Converted'
                and v_previous_estimate_id = v_estimate_id) then
      raise exception 'Solo una cotización aceptada puede vincularse a una factura.';
    end if;
    if exists (
      select 1 from public.invoices i
      where i.company_id = v_company_id and i.estimate_id = v_estimate_id
        and (p_invoice_id is null or i.id <> p_invoice_id)
    ) then
      raise exception 'Esta cotización ya tiene una factura vinculada.';
    end if;
  end if;

  select * into v_saved
  from public.save_invoice_with_items(
    p_invoice_id,
    case when v_estimate_id is not null
      then p_invoice || jsonb_build_object('proposal_id', null)
      else p_invoice end,
    p_items
  );
  if v_saved.invoice_id is null then
    raise exception 'No se pudo guardar la factura.';
  end if;

  if v_estimate_id is not null and v_previous_estimate_id is distinct from v_estimate_id then
    update public.invoices i
    set estimate_id = v_estimate_id, proposal_id = null
    where i.id = v_saved.invoice_id and i.company_id = v_company_id;
    update public.estimates e
    set status = 'Converted'
    where e.id = v_estimate_id and e.company_id = v_company_id
      and e.status = 'Accepted';
  end if;

  return query select
    v_saved.invoice_id::uuid,
    v_saved.created::boolean,
    v_saved.number::text,
    v_saved.status::text,
    v_saved.subtotal::numeric,
    v_saved.tax::numeric,
    v_saved.discount::numeric,
    v_saved.total::numeric,
    v_saved.item_count::integer;
end;
$$;

revoke all on function public.save_invoice_with_estimate(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_invoice_with_estimate(uuid, jsonb, jsonb) to authenticated;
notify pgrst, 'reload schema';
