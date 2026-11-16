-- An accepted quote is the single primary commercial value for its opportunity.
alter table public.estimates
  add column if not exists is_primary boolean not null default false;

-- Preserve existing accepted quotes by choosing the most recently updated one
-- for each opportunity before enforcing the single-primary invariant.
with ranked as (
  select
    id,
    row_number() over (
      partition by company_id, deal_id
      order by updated_at desc nulls last, created_at desc nulls last, id desc
    ) as position
  from public.estimates
  where deal_id is not null
    and status in ('Accepted', 'Converted')
)
update public.estimates e
set is_primary = (ranked.position = 1)
from ranked
where ranked.id = e.id;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'estimates_primary_requires_accepted_deal'
      and conrelid = 'public.estimates'::regclass
  ) then
    alter table public.estimates
      add constraint estimates_primary_requires_accepted_deal
      check (
        not is_primary
        or (status in ('Accepted', 'Converted') and deal_id is not null)
      );
  end if;
end;
$$;

create unique index if not exists estimates_one_primary_per_deal_idx
  on public.estimates (company_id, deal_id)
  where is_primary and deal_id is not null;

create or replace function public.keep_one_primary_estimate_per_deal()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  -- Only accepted or invoiced quotes can remain primary. A converted quote
  -- stays primary so the opportunity retains its accepted commercial value.
  if new.status not in ('Accepted', 'Converted') or new.deal_id is null then
    new.is_primary := false;
  elsif new.status = 'Accepted' then
    new.is_primary := true;
  elsif tg_op = 'UPDATE' then
    new.is_primary := old.is_primary;
  else
    new.is_primary := false;
  end if;

  if new.is_primary then
    update public.estimates
       set is_primary = false
     where company_id = new.company_id
       and deal_id = new.deal_id
       and id <> new.id
       and is_primary;
  end if;

  return new;
end;
$$;

drop trigger if exists estimates_keep_one_primary_per_deal on public.estimates;
create trigger estimates_keep_one_primary_per_deal
before insert or update of status, deal_id
on public.estimates
for each row
execute function public.keep_one_primary_estimate_per_deal();

-- Invoice creation from a quote is an explicit action and only accepted quotes
-- may be converted. This also protects direct invoice writes that carry an
-- estimate_id, not just the UI RPC.
create or replace function public.require_accepted_estimate_for_invoice()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_estimate public.estimates%rowtype;
begin
  if new.estimate_id is null then
    return new;
  end if;

  select e.*
    into v_estimate
    from public.estimates e
   where e.id = new.estimate_id
     and e.company_id = new.company_id;

  if not found then
    raise exception 'The linked quote was not found for this company';
  end if;

  if v_estimate.status not in ('Accepted', 'Converted') then
    raise exception 'Only an accepted quote can be converted into an invoice';
  end if;

  if v_estimate.deal_id is not null and not v_estimate.is_primary then
    raise exception 'Only the primary accepted quote can be converted into an invoice';
  end if;

  return new;
end;
$$;

drop trigger if exists invoices_require_accepted_estimate on public.invoices;
create trigger invoices_require_accepted_estimate
before insert or update of estimate_id, company_id
on public.invoices
for each row
execute function public.require_accepted_estimate_for_invoice();

revoke all on function public.keep_one_primary_estimate_per_deal() from public, anon, authenticated;
revoke all on function public.require_accepted_estimate_for_invoice() from public, anon, authenticated;

notify pgrst, 'reload schema';
