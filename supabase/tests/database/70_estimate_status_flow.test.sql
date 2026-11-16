begin;

insert into public.companies (id, company_name)
values ('71000000-0000-0000-0000-000000000001', 'Quote state test');
insert into public.clients (id, company_id, company_name)
values ('71000000-0000-0000-0000-000000000002', '71000000-0000-0000-0000-000000000001', 'Quote state client');

do $$
declare
  q uuid;
  due uuid;
  declined uuid;
  accepted uuid;
begin
  insert into public.estimates (company_id, client_id, title, expiry_date)
  values ('71000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002', 'Normal', (now() at time zone 'America/Santo_Domingo')::date + 1)
  returning id into q;

  begin
    update public.estimates set status = 'Accepted' where id = q;
    raise exception 'Draft -> Accepted should have failed';
  exception when raise_exception then
    if sqlerrm = 'Draft -> Accepted should have failed' then raise; end if;
  end;

  update public.estimates set status = 'Sent' where id = q;
  begin
    update public.estimates set status = 'Converted' where id = q;
    raise exception 'Sent -> Converted should have failed';
  exception when raise_exception then
    if sqlerrm = 'Sent -> Converted should have failed' then raise; end if;
  end;
  update public.estimates set status = 'Accepted' where id = q;
  accepted := q;
  begin
    update public.estimates set status = 'Draft' where id = accepted;
    raise exception 'Accepted -> Draft should have failed';
  exception when raise_exception then
    if sqlerrm = 'Accepted -> Draft should have failed' then raise; end if;
  end;
  begin
    update public.estimates set status = 'Converted' where id = accepted;
    raise exception 'Conversion without invoice should have failed';
  exception when raise_exception then
    if sqlerrm = 'Conversion without invoice should have failed' then raise; end if;
  end;
  if (select status from public.estimates where id = accepted) <> 'Accepted' then
    raise exception 'Failed conversion changed quote status';
  end if;
  insert into public.invoices (company_id, client_id, number, estimate_id)
  values ('71000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002', 'INV-QUOTE-STATE-1', accepted);
  if (select status from public.estimates where id = accepted) <> 'Converted' then
    raise exception 'Invoice creation did not convert quote';
  end if;
  begin
    insert into public.invoices (company_id, client_id, number, estimate_id)
    values ('71000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002', 'INV-QUOTE-STATE-2', accepted);
    raise exception 'Duplicate invoice should have failed';
  exception when others then
    if sqlerrm = 'Duplicate invoice should have failed' then raise; end if;
  end;
  begin
    update public.estimates set status = 'Accepted' where id = accepted;
    raise exception 'Converted -> Accepted should have failed';
  exception when raise_exception then
    if sqlerrm = 'Converted -> Accepted should have failed' then raise; end if;
  end;

  insert into public.estimates (company_id, client_id, title, expiry_date)
  values ('71000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002', 'Due', (now() at time zone 'America/Santo_Domingo')::date - 1)
  returning id into due;
  update public.estimates set status = 'Sent' where id = due;
  begin
    update public.estimates set status = 'Accepted' where id = due;
    raise exception 'Past-due Sent -> Accepted should have failed';
  exception when raise_exception then
    if sqlerrm = 'Past-due Sent -> Accepted should have failed' then raise; end if;
  end;
  perform public.expire_sent_estimates();
  if (select status from public.estimates where id = due) <> 'Expired' then
    raise exception 'Due sent quote did not expire';
  end if;
  if (select status from public.estimates where id = accepted) <> 'Converted' then
    raise exception 'Converted quote expired';
  end if;
  begin
    update public.estimates set status = 'Converted' where id = due;
    raise exception 'Expired -> Converted should have failed';
  exception when raise_exception then
    if sqlerrm = 'Expired -> Converted should have failed' then raise; end if;
  end;
  insert into public.estimates (company_id, client_id, title)
  values ('71000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002', 'Declined')
  returning id into declined;
  update public.estimates set status = 'Sent' where id = declined;
  update public.estimates set status = 'Declined' where id = declined;
  begin
    update public.estimates set status = 'Converted' where id = declined;
    raise exception 'Declined -> Converted should have failed';
  exception when raise_exception then
    if sqlerrm = 'Declined -> Converted should have failed' then raise; end if;
  end;
end;
$$;

rollback;
