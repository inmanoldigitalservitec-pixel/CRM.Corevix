-- Preserve the existing view contract while making an outstanding balance overdue
-- even when a previous payment or credit has partially settled the invoice.
create or replace view public.invoice_finance_summary as
select
  i.id as invoice_id,
  i.company_id,
  i.client_id,
  i.number,
  i.status,
  i.currency,
  i.base_currency,
  i.exchange_rate,
  i.exchange_rate_source,
  i.exchange_rate_updated_at,
  i.total,
  b.total_base::numeric(14,2) as total_base,
  i.date_issued,
  i.due_date,
  b.completed_payments::numeric(14,2) as paid_amount,
  b.completed_payments_base::numeric(14,2) as paid_amount_base,
  b.valid_credits::numeric(14,2) as credit_amount,
  b.valid_credits_base::numeric(14,2) as credit_amount_base,
  b.balance_due::numeric(14,2) as balance_due,
  b.balance_due_base::numeric(14,2) as balance_due_base,
  case
    when i.status in ('Draft', 'Cancelled') then i.status::text
    when b.total_base <= 0 then i.status::text
    when b.balance_due_base <= 0 then 'Paid'::text
    when i.due_date < current_date then 'Overdue'::text
    when b.completed_payments_base + b.valid_credits_base > 0 then 'Partial'::text
    else i.status::text
  end as finance_status
from public.invoices i
cross join lateral public.get_invoice_financial_balance(i.id) b;
