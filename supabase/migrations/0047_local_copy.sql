-- =====================================================================
-- 0047_local_copy.sql — a copy of the program on a shop computer (works without internet).
-- local_devices: the computers the owner registered. Each has its own key (only its hash is kept here);
--   the key lets that computer download the data. Cancelling a computer stops it at once.
-- local_auth_users(): the staff logins (email + password hash only), so people sign in on the
--   computer with the same username and password. Only the server (service role) may call it.
-- Only adds; re-runnable.
-- =====================================================================
create table if not exists public.local_devices (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  key_hash     text not null unique,
  created_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz,
  last_seen_at timestamptz,
  last_pull_at timestamptz,
  info         jsonb
);
alter table public.local_devices enable row level security;

create or replace function public.local_auth_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare v jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email, 'encrypted_password', u.encrypted_password, 'created_at', u.created_at)), '[]'::jsonb)
    into v
    from auth.users u
   where u.email is not null and u.encrypted_password is not null;
  return v;
end;
$$;
revoke all on function public.local_auth_users() from public, anon, authenticated;
grant execute on function public.local_auth_users() to service_role;
