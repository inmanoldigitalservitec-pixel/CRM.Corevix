alter table public.companies
  add column if not exists commercial_registration_number text;

comment on column public.companies.commercial_registration_number is
  'Número de registro mercantil de la empresa.';
