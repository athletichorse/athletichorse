-- 0044: Yearly budget for each expense group (the expense type, or 'other' for expenses without a type).
-- The recurring expenses page compares each group's yearly cost with its budget. Only adds; re-runnable.
create table if not exists public.expense_budgets (
  year        integer not null check (year between 2000 and 2100),
  type_key    text not null check (type_key = 'other' or type_key ~ '^[0-9a-f-]{36}$'),
  amount      numeric(12,2) not null check (amount >= 0),
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (year, type_key)
);
alter table public.expense_budgets enable row level security;
