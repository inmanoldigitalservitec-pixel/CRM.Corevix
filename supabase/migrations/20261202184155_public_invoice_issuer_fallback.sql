create or replace function public.get_invoice_public(
  p_invoice_public_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_invoice public.invoices%rowtype;
  v_company public.companies%rowtype;
  v_invoice_data jsonb;
  v_issuer_address text;
  v_items jsonb;
begin
  if p_invoice_public_token is null or btrim(p_invoice_public_token) = '' then
    raise exception 'Token inválido' using errcode = '22023';
  end if;

  select i.*
    into v_invoice
  from public.invoices i
  where i.public_token = p_invoice_public_token
  limit 1;

  if v_invoice.id is null then
    raise exception 'No se encontró la factura' using errcode = 'P0002';
  end if;

  select c.*
    into v_company
  from public.companies c
  where c.id = v_invoice.company_id;

  v_issuer_address := nullif(
    concat_ws(
      ', ',
      nullif(btrim(v_company.address), ''),
      nullif(btrim(v_company.city), ''),
      nullif(btrim(v_company.country), '')
    ),
    ''
  );

  v_invoice_data := coalesce(v_invoice.invoice_data, '{}'::jsonb)
    || jsonb_strip_nulls(jsonb_build_object(
      'issuerName', coalesce(nullif(btrim(v_invoice.invoice_data->>'issuerName'), ''), v_company.company_name),
      'issuerTaxId', coalesce(nullif(btrim(v_invoice.invoice_data->>'issuerTaxId'), ''), v_company.tax_id),
      'issuerEmail', coalesce(nullif(btrim(v_invoice.invoice_data->>'issuerEmail'), ''), v_company.email),
      'issuerPhone', coalesce(nullif(btrim(v_invoice.invoice_data->>'issuerPhone'), ''), v_company.phone),
      'issuerAddress', coalesce(nullif(btrim(v_invoice.invoice_data->>'issuerAddress'), ''), v_issuer_address),
      'issuerWebsite', coalesce(nullif(btrim(v_invoice.invoice_data->>'issuerWebsite'), ''), v_company.website),
      'issuerLogoUrl', coalesce(nullif(btrim(v_invoice.invoice_data->>'issuerLogoUrl'), ''), v_company.logo_url),
      'issuerCommercialRegistrationNumber', coalesce(
        nullif(btrim(v_invoice.invoice_data->>'issuerCommercialRegistrationNumber'), ''),
        v_company.commercial_registration_number
      )
    ));

  update public.invoices i
  set viewed_at = coalesce(i.viewed_at, now())
  where i.id = v_invoice.id;

  select coalesce(
    jsonb_agg(to_jsonb(ii) order by ii.created_at asc),
    '[]'::jsonb
  )
    into v_items
  from public.invoice_items ii
  where ii.invoice_id = v_invoice.id;

  return jsonb_build_object(
    'invoice', to_jsonb(v_invoice) || jsonb_build_object('invoice_data', v_invoice_data),
    'items', v_items
  );
end;
$$;
