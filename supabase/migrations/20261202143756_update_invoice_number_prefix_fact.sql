do $$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'public.save_invoice_with_items(uuid,jsonb,jsonb)'::regprocedure
  ) into v_definition;

  if position('INV-' in v_definition) = 0 then
    raise exception 'Expected legacy INV- prefix in save_invoice_with_items';
  end if;

  execute replace(v_definition, 'INV-', 'FACT-');

  select pg_get_functiondef(
    'public.convert_estimate_to_invoice(uuid)'::regprocedure
  ) into v_definition;

  if position('INV-' in v_definition) = 0 then
    raise exception 'Expected legacy INV- prefix in convert_estimate_to_invoice';
  end if;

  execute replace(v_definition, 'INV-', 'FACT-');
end;
$$;
