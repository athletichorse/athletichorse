-- 0040: Daily breaks per branch. Each branch sets how many people may be on a break at once (slots) and how long a
-- break is. start_break refuses when every slot is taken or the person is already out. Only adds; re-runnable.
create table if not exists public.break_settings (
  location_id uuid primary key references public.locations(id),
  slots       int not null default 1 check (slots between 1 and 20),
  minutes     int not null default 30 check (minutes between 5 and 240),
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);
create table if not exists public.breaks (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id),
  location_id uuid not null references public.locations(id),
  started_at  timestamptz not null default now(),
  ended_at    timestamptz,
  allowed_min int not null,
  started_by  uuid references public.profiles(id) on delete set null
);
create index if not exists breaks_loc_idx on public.breaks (location_id, started_at desc);
create unique index if not exists breaks_one_open on public.breaks (profile_id) where ended_at is null;
alter table public.break_settings enable row level security;
alter table public.breaks enable row level security;

create or replace function public.start_break(p_location uuid, p_profile uuid, p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_slots int; v_min int; v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('breaks:' || p_location::text));
  select coalesce(max(slots), 1), coalesce(max(minutes), 30) into v_slots, v_min from break_settings where location_id = p_location;
  if exists (select 1 from breaks where profile_id = p_profile and ended_at is null) then raise exception 'already_out'; end if;
  if (select count(*) from breaks where location_id = p_location and ended_at is null) >= v_slots then raise exception 'no_slot'; end if;
  insert into breaks (profile_id, location_id, allowed_min, started_by) values (p_profile, p_location, v_min, p_user) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.start_break(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_break(uuid, uuid, uuid) to service_role;
