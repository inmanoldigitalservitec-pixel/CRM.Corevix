-- A public invoice token may read only that invoice's aggregate financial balance.
-- The existing public invoice response and payment records are unchanged.
create or replace function public.get_invoice_public_balance(p_invoice_public_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_invoice_id uuid;
  v_balance record;
begin
  if p_invoice_public_token is null or btrim(p_invoice_public_token) = '' then
    raise exception 'Token inválido' using errcode = '22023';
  end if;

  select i.id into v_invoice_id
  from public.invoices i
  where i.public_token = p_invoice_public_token
  limit 1;

  if v_invoice_id is null then
    raise exception 'No se encontró la factura' using errcode = 'P0002';
  end if;

  select b.balance_due, b.completed_payments, b.valid_credits
    into v_balance
  from public.get_invoice_financial_balance(v_invoice_id) b;

  return jsonb_build_object(
    'balance_due', v_balance.balance_due,
    'completed_payments', v_balance.completed_payments,
    'valid_credits', v_balance.valid_credits
  );
end;
$$;

revoke all on function public.get_invoice_public_balance(text) from public;
grant execute on function public.get_invoice_public_balance(text) to anon, authenticated;
