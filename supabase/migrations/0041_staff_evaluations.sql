-- 0041: Monthly staff evaluations. The owner sets each person's sales target for the month; the branch manager gives a
-- rating out of 100. The page works out: 70% from the numbers (sales against the target) + 30% from the rating.
-- Only adds; safe to run more than once.
create table if not exists public.staff_evaluations (
  month       date not null check (extract(day from month) = 1),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  target      numeric(12,2) check (target is null or target >= 0),
  rating      int check (rating is null or rating between 0 and 100),
  note        text not null default '' check (length(note) <= 300),
  target_by   uuid references public.profiles(id) on delete set null,
  rated_by    uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (month, profile_id)
);
alter table public.staff_evaluations enable row level security;
