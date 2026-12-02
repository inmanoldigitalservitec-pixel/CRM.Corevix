create or replace function public.snapshot_estimate_company_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company public.companies%rowtype;
  v_data jsonb := coalesce(new.estimate_data, '{}'::jsonb);
begin
  select c.* into v_company
  from public.companies c
  where c.id = new.company_id
  limit 1;

  if v_company.id is null then return new; end if;

  v_data := v_data || jsonb_strip_nulls(jsonb_build_object(
    'issuerName', coalesce(nullif(btrim(v_data->>'issuerName'), ''), v_company.company_name),
    'issuerTaxId', coalesce(nullif(btrim(v_data->>'issuerTaxId'), ''), v_company.tax_id),
    'issuerCommercialRegistrationNumber', coalesce(
      nullif(btrim(v_data->>'issuerCommercialRegistrationNumber'), ''),
      v_company.commercial_registration_number
    ),
    'issuerEmail', coalesce(nullif(btrim(v_data->>'issuerEmail'), ''), v_company.email),
    'issuerPhone', coalesce(nullif(btrim(v_data->>'issuerPhone'), ''), v_company.phone),
    'issuerAddress', coalesce(nullif(btrim(v_data->>'issuerAddress'), ''), v_company.address),
    'issuerCity', coalesce(nullif(btrim(v_data->>'issuerCity'), ''), v_company.city),
    'issuerCountry', coalesce(nullif(btrim(v_data->>'issuerCountry'), ''), v_company.country),
    'issuerWebsite', coalesce(nullif(btrim(v_data->>'issuerWebsite'), ''), v_company.website),
    'issuerLogoUrl', coalesce(nullif(btrim(v_data->>'issuerLogoUrl'), ''), v_company.logo_url)
  ));

  new.estimate_data := v_data;
  if new.public_token is null or btrim(new.public_token) = '' then
    new.public_token := gen_random_uuid()::text;
  end if;
  return new;
end;
$$;

update public.estimates e
set estimate_data = coalesce(e.estimate_data, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
  'issuerCommercialRegistrationNumber', coalesce(
    nullif(btrim(e.estimate_data->>'issuerCommercialRegistrationNumber'), ''),
    c.commercial_registration_number
  )
))
from public.companies c
where c.id = e.company_id
  and nullif(btrim(e.estimate_data->>'issuerCommercialRegistrationNumber'), '') is null
  and nullif(btrim(c.commercial_registration_number), '') is not null;
