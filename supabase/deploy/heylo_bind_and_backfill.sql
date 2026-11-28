begin;

do $$
declare
  v_company_id uuid;
  v_matches integer;
begin
  select count(*), (array_agg(id))[1] into v_matches, v_company_id
  from public.companies where company_name = 'Heylo';
  if v_matches <> 1 then
    raise exception 'Expected exactly one Heylo company, found %', v_matches;
  end if;
  insert into heylo.crm_company_binding (singleton, company_id)
  values (true, v_company_id)
  on conflict (singleton) do update
    set company_id = excluded.company_id, configured_at = now();
end;
$$;

do $$
declare v_row record;
begin
  for v_row in select id from heylo.conversations order by created_at, id loop
    perform heylo.sync_crm_conversation(v_row.id);
  end loop;
  for v_row in select id from heylo.messages order by created_at, id loop
    perform heylo.sync_crm_message(v_row.id, false);
    perform heylo.sync_crm_inbox_message(v_row.id);
  end loop;
end;
$$;

commit;
