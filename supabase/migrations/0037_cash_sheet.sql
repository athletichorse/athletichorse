-- 0037: Daily cash sheet (يومية الخزينة) per branch.
-- The cashier types what is really there at the end of the day (blind: the till's numbers are not shown to them):
-- cash in the drawer, card machine total, wallets (Apple Pay / STC Pay), bank transfers. Whoever may see the month
-- compares each day with what the till expected. Changing a day that was already saved needs the branch's own
-- cash sheet PIN (not the managers' PIN). Only adds; re-runnable.

create table if not exists public.cash_sheet_days (
  location_id uuid not null references public.locations(id),
  day         date not null,
  cash        numeric(12,2) not null default 0 check (cash >= 0),
  card        numeric(12,2) not null default 0 check (card >= 0),
  wallet      numeric(12,2) not null default 0 check (wallet >= 0),
  transfer    numeric(12,2) not null default 0 check (transfer >= 0),
  note        text not null default '' check (length(note) <= 500),
  entered_by  uuid references public.profiles(id) on delete set null,
  entered_at  timestamptz not null default now(),
  changed_by  uuid references public.profiles(id) on delete set null,
  changed_at  timestamptz,
  changes     int not null default 0,
  primary key (location_id, day)
);
alter table public.cash_sheet_days enable row level security;

-- One PIN per branch, kept only as a bcrypt hash. 5 wrong tries lock it for 15 minutes.
create table if not exists public.cash_sheet_pins (
  location_id  uuid primary key references public.locations(id),
  pin_hash     text not null,
  wrong        int not null default 0,
  locked_until timestamptz,
  set_by       uuid references public.profiles(id) on delete set null,
  set_at       timestamptz not null default now()
);
alter table public.cash_sheet_pins enable row level security;

create or replace function public.set_cash_sheet_pin(p_location uuid, p_pin text, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_pin is null or p_pin !~ '^\d{4,8}$' then raise exception 'bad_pin'; end if;
  insert into cash_sheet_pins (location_id, pin_hash, set_by, set_at)
  values (p_location, crypt(p_pin, gen_salt('bf')), p_user, now())
  on conflict (location_id) do update set pin_hash = excluded.pin_hash, wrong = 0, locked_until = null, set_by = excluded.set_by, set_at = now();
end;
$$;

-- 'ok' | 'wrong' | 'locked' | 'no_pin'
create or replace function public.check_cash_sheet_pin(p_location uuid, p_pin text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare r cash_sheet_pins;
begin
  select * into r from cash_sheet_pins where location_id = p_location for update;
  if not found then return 'no_pin'; end if;
  if r.locked_until is not null and r.locked_until > now() then return 'locked'; end if;
  if r.pin_hash = crypt(coalesce(p_pin, ''), r.pin_hash) then
    update cash_sheet_pins set wrong = 0, locked_until = null where location_id = p_location;
    return 'ok';
  end if;
  update cash_sheet_pins set wrong = case when r.wrong + 1 >= 5 then 0 else r.wrong + 1 end,
         locked_until = case when r.wrong + 1 >= 5 then now() + interval '15 minutes' else null end
   where location_id = p_location;
  return case when r.wrong + 1 >= 5 then 'locked' else 'wrong' end;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['set_cash_sheet_pin(uuid,text,uuid)', 'check_cash_sheet_pin(uuid,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
