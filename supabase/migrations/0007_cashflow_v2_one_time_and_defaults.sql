-- FinPlannr: Cashflow v2 support for one-time ("Sekali") entries
-- Excluded automatically when copying entries from the previous month.

alter table public.entries
  add column if not exists is_one_time boolean not null default false;

-- Mark existing non-routine income entries as one-time
update public.entries
set is_one_time = true
where is_deleted = false
  and lower(trim(name)) in ('bonus', 'thr');
