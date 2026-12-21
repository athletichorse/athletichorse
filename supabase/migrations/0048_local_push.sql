-- =====================================================================
-- 0048_local_push.sql — work done on a shop computer, sent to the online program.
-- local_applied: every piece of work a computer sent and the server already did (by its own id),
--   so sending it again after a cut connection never does it twice. Only adds; re-runnable.
-- =====================================================================
create table if not exists public.local_applied (
  uid        uuid primary key,
  device_id  uuid not null references public.local_devices(id),
  applied_at timestamptz not null default now(),
  status     int not null,
  result     jsonb
);
create index if not exists local_applied_device_idx on public.local_applied (device_id, applied_at desc);
alter table public.local_applied enable row level security;

-- local_sequences(): where every number counter stands (invoice counters, order numbers…), so a
-- computer carries on from the same place after downloading the data. Only the server may call it.
create or replace function public.local_sequences()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', s.schemaname || '.' || s.sequencename, 'value', s.last_value)), '[]'::jsonb)
    from pg_sequences s
   where s.schemaname = 'public';
$$;
revoke all on function public.local_sequences() from public, anon, authenticated;
grant execute on function public.local_sequences() to service_role;
