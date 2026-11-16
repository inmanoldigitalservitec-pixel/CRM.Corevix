-- Keep historical rows intact. Enforce the lifecycle on new changes only.
create or replace function public.validate_estimate_status_transition()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'Draft' then
      raise exception 'New quotes must start as Draft';
    end if;
    return new;
  end if;
  if new.status is not distinct from old.status then return new; end if;
  if old.status = 'Draft' and new.status = 'Sent' then return new; end if;
  if old.status = 'Sent' and new.status in ('Accepted', 'Declined') then
    if old.expiry_date is not null and old.expiry_date < (now() at time zone 'America/Santo_Domingo')::date then
      raise exception 'An expired quote cannot be accepted or declined';
    end if;
    return new;
  end if;
  if old.status = 'Sent' and new.status = 'Expired'
     and old.expiry_date is not null
     and old.expiry_date < (now() at time zone 'America/Santo_Domingo')::date then
    return new;
  end if;
  if old.status = 'Accepted' and new.status = 'Converted'
     and exists (select 1 from public.invoices i where i.company_id = old.company_id and i.estimate_id = old.id) then
    return new;
  end if;
  raise exception 'Invalid quote status transition: % -> %', old.status, new.status;
end;
$$;

drop trigger if exists estimates_validate_status_transition on public.estimates;
create trigger estimates_validate_status_transition
before insert or update of status on public.estimates
for each row execute function public.validate_estimate_status_transition();

-- Direct invoice inserts must obey the same rules as the conversion RPC.
create or replace function public.require_accepted_estimate_for_invoice()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare v_estimate public.estimates%rowtype;
begin
  if new.estimate_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.estimate_id is not distinct from old.estimate_id
     and new.company_id is not distinct from old.company_id then return new; end if;
  select * into v_estimate from public.estimates
   where id = new.estimate_id and company_id = new.company_id for update;
  if not found then raise exception 'The linked quote was not found for this company'; end if;
  if v_estimate.status <> 'Accepted' then
    raise exception 'Only an accepted quote can be converted into an invoice';
  end if;
  if v_estimate.deal_id is not null and not v_estimate.is_primary then
    raise exception 'Only the primary accepted quote can be converted into an invoice';
  end if;
  return new;
end;
$$;

create or replace function public.mark_estimate_converted_on_invoice()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.estimate_id is not null then
    update public.estimates set status = 'Converted'
     where id = new.estimate_id and company_id = new.company_id and status = 'Accepted';
  end if;
  return new;
end;
$$;
drop trigger if exists invoices_mark_estimate_converted on public.invoices;
create trigger invoices_mark_estimate_converted after insert on public.invoices
for each row execute function public.mark_estimate_converted_on_invoice();

create or replace function public.expire_sent_estimates()
returns integer language plpgsql set search_path = pg_catalog, public as $$
declare v_count integer;
begin
  update public.estimates set status = 'Expired'
   where status = 'Sent' and expiry_date < (now() at time zone 'America/Santo_Domingo')::date;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.validate_estimate_status_transition() from public, anon, authenticated;
revoke all on function public.require_accepted_estimate_for_invoice() from public, anon, authenticated;
revoke all on function public.mark_estimate_converted_on_invoice() from public, anon, authenticated;
revoke all on function public.expire_sent_estimates() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('corevix-expire-sent-estimates', '0 * * * *',
  'select public.expire_sent_estimates()');
notify pgrst, 'reload schema';
