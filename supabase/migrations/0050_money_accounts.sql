-- =====================================================================
-- 0050_money_accounts.sql — where the money is: the accounts of each branch (and of the company).
--   money_accounts  cash box, bank account, wallet (STC Pay, …) — each with an opening balance on a date
--   money_moves     money put in or taken out by hand, and transfers between two accounts (a pair with the same transfer_id)
--   supplier_payments.account_id / expense_payments.account_id
--                   a supplier payment or an expense paid from one of these accounts (shown on its statement)
--   money_entries   every line of every account (moves + supplier payments + expenses), for statements
--   money_account_list  each account with its balance now
-- Only adds; re-runnable.
-- =====================================================================
create table if not exists public.money_accounts (
  id              uuid primary key default gen_random_uuid(),
  location_id     uuid references public.locations(id) on delete set null,   -- null = the company
  name            text not null check (length(btrim(name)) between 1 and 80),
  kind            text not null default 'cash' check (kind in ('cash', 'bank', 'wallet', 'other')),
  opening_balance numeric(14,2) not null default 0,
  opening_on      date not null default current_date,
  active          boolean not null default true,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists money_accounts_location_idx on public.money_accounts (location_id);

create table if not exists public.money_moves (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null unique,
  account_id  uuid not null references public.money_accounts(id),
  moved_on    date not null default current_date,
  amount      numeric(14,2) not null check (amount <> 0),   -- + in, − out
  kind        text not null check (kind in ('in', 'out', 'transfer')),
  transfer_id uuid,
  note        text not null default '' check (length(note) <= 300),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists money_moves_account_idx on public.money_moves (account_id, moved_on);
create index if not exists money_moves_transfer_idx on public.money_moves (transfer_id) where transfer_id is not null;

alter table public.supplier_payments add column if not exists account_id uuid references public.money_accounts(id);
alter table public.expense_payments add column if not exists account_id uuid references public.money_accounts(id);
create index if not exists supplier_payments_account_idx on public.supplier_payments (account_id) where account_id is not null;
create index if not exists expense_payments_account_idx on public.expense_payments (account_id) where account_id is not null;

create or replace view public.money_entries with (security_invoker = true) as
select m.account_id, m.moved_on as on_date, m.created_at, m.kind as entry, m.amount, m.note, m.id as ref_id, m.transfer_id, null::uuid as supplier_id
  from public.money_moves m
union all
select p.account_id, p.paid_on, p.created_at, 'supplier', -p.amount_sar, coalesce(nullif(p.note, ''), coalesce(p.ref, '')), p.id, null, p.supplier_id
  from public.supplier_payments p where p.account_id is not null
union all
select e.account_id, e.paid_on, e.created_at, 'expense', -e.amount, coalesce(e.name, coalesce(e.ref, '')), e.id, null, null
  from public.expense_payments e where e.account_id is not null;

create or replace view public.money_account_list with (security_invoker = true) as
select a.*,
       a.opening_balance + coalesce((select sum(e.amount) from public.money_entries e where e.account_id = a.id and e.on_date >= a.opening_on), 0) as balance
  from public.money_accounts a;

-- money_transfer(p): {client_id, from_id, to_id, amount, moved_on, note, user_id}: out of one account, into the other, together.
create or replace function public.money_transfer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_t uuid; v_amt numeric := (p->>'amount')::numeric; v_on date := coalesce(nullif(p->>'moved_on', '')::date, current_date);
begin
  select transfer_id into v_t from money_moves where client_id = (p->>'client_id')::uuid;
  if found then return jsonb_build_object('transfer_id', v_t, 'duplicate', true); end if;
  if v_amt is null or v_amt <= 0 then raise exception 'bad_amount'; end if;
  if (p->>'from_id') = (p->>'to_id') then raise exception 'same_account'; end if;
  if (select count(*) from money_accounts where id in ((p->>'from_id')::uuid, (p->>'to_id')::uuid) and active) <> 2 then raise exception 'bad_account'; end if;
  v_t := gen_random_uuid();
  insert into money_moves (client_id, account_id, moved_on, amount, kind, transfer_id, note, created_by)
  values ((p->>'client_id')::uuid, (p->>'from_id')::uuid, v_on, -v_amt, 'transfer', v_t, left(coalesce(p->>'note', ''), 300), nullif(p->>'user_id', '')::uuid),
         (gen_random_uuid(), (p->>'to_id')::uuid, v_on, v_amt, 'transfer', v_t, left(coalesce(p->>'note', ''), 300), nullif(p->>'user_id', '')::uuid);
  return jsonb_build_object('transfer_id', v_t, 'duplicate', false);
end;
$$;
revoke all on function public.money_transfer(jsonb) from public, anon, authenticated;
grant execute on function public.money_transfer(jsonb) to service_role;

alter table public.money_accounts enable row level security;
alter table public.money_moves enable row level security;
revoke all on public.money_accounts, public.money_moves, public.money_entries, public.money_account_list from anon, authenticated;
grant all on public.money_accounts, public.money_moves to service_role;
grant select on public.money_entries, public.money_account_list to service_role;
