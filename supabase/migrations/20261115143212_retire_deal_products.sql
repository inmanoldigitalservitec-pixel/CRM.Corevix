-- Preliminary interests remain in lead_products; quoted lines live in estimate_items.
-- Do not cascade: an unknown dependency must stop this migration for review.
drop table if exists public.deal_products;
