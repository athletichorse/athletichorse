-- 0039: Attendance rules.
--  * Each person's usual check-in / check-out time, weekly rest day and yearly leave allowance.
--  * Daily attendance keeps the check-in and check-out times (late and early-leave minutes come from them).
--  * New marks: half_day (half a day's pay taken off) and sick (no pay taken off, like leave).
--  * Official holidays: a day off for everyone; nobody is marked absent on it.
--  * compute_payroll counts half days.
-- Only adds; re-runnable.

alter table public.employees add column if not exists start_time time;
alter table public.employees add column if not exists end_time time;
alter table public.employees add column if not exists rest_day smallint check (rest_day is null or rest_day between 0 and 6); -- 0 = Sunday … 6 = Saturday
alter table public.employees add column if not exists annual_leave_days numeric(5,1) not null default 21 check (annual_leave_days >= 0);

alter table public.attendance add column if not exists check_in time;
alter table public.attendance add column if not exists check_out time;
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'attendance_status_check') then
    alter table public.attendance drop constraint attendance_status_check;
  end if;
  alter table public.attendance add constraint attendance_status_check
    check (status in ('present', 'late', 'absent', 'unexcused', 'leave', 'off', 'half_day', 'sick'));
end $$;

create table if not exists public.holidays (
  day        date primary key,
  name       text not null check (length(btrim(name)) between 1 and 80),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.holidays enable row level security;

alter table public.payroll_lines add column if not exists half_days integer not null default 0;

create or replace function public.compute_payroll(p_month date, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e record; v_status text; v_end date := (p_month + interval '1 month')::date;
  v_allowed numeric := setting_num('late_allowed', 3); v_late_day numeric := setting_num('late_day_value', 0.25);
  v_abs_days numeric := setting_num('absence_days', 1); v_unex_days numeric := setting_num('unexcused_absence_days', 2);
  v_ot numeric := setting_num('overtime_rate', 1);
  v_day numeric; v_hour numeric; v_lates int; v_abs int; v_unex int; v_half int; v_present int; v_ot_h numeric;
  v_bonus numeric; v_ded numeric; v_owed numeric; v_inst numeric; v_adv numeric; n int := 0;
  l_late numeric; l_abs numeric; l_ot numeric; l_net numeric;
begin
  if extract(day from p_month) <> 1 then raise exception 'bad_month'; end if;
  insert into payroll_months (month) values (p_month) on conflict do nothing;
  select status into v_status from payroll_months where month = p_month for update;
  if v_status <> 'draft' then raise exception 'payroll_locked'; end if;
  for e in select * from employees where active loop
    v_day := e.monthly_salary / 30; v_hour := v_day / e.daily_hours;
    select count(*) filter (where status = 'late'), count(*) filter (where status = 'absent' and day not in (select h.day from holidays h)),
           count(*) filter (where status = 'unexcused' and day not in (select h.day from holidays h)), count(*) filter (where status = 'half_day'),
           count(*) filter (where status in ('present', 'late', 'half_day')), coalesce(sum(overtime_hours), 0)
      into v_lates, v_abs, v_unex, v_half, v_present, v_ot_h
      from attendance where profile_id = e.profile_id and day >= p_month and day < v_end;
    select coalesce(sum(amount) filter (where kind = 'bonus'), 0), coalesce(sum(amount) filter (where kind = 'deduction'), 0)
      into v_bonus, v_ded from pay_adjustments where profile_id = e.profile_id and month = p_month;
    v_owed := coalesce((select sum(amount) from advances where profile_id = e.profile_id and given_on < v_end), 0)
            - coalesce((select sum(advance_deduction) from payroll_lines where profile_id = e.profile_id and month < p_month), 0);
    v_inst := coalesce((select sum(installment) from advances where profile_id = e.profile_id and given_on < v_end), 0);
    v_adv := greatest(0, least(v_owed, v_inst));
    l_late := round(greatest(0, v_lates - v_allowed) * v_late_day * v_day, 2);
    l_abs := round((v_abs * v_abs_days + v_unex * v_unex_days + v_half * 0.5) * v_day, 2);
    l_ot := round(v_ot_h * v_hour * v_ot, 2);
    l_net := e.monthly_salary - l_late - l_abs + l_ot + v_bonus - v_ded - v_adv;
    insert into payroll_lines (month, profile_id, base, days_present, lates, late_deduction, absences, unexcused, half_days, absence_deduction,
                               overtime_hours, overtime_pay, bonuses, deductions, advance_deduction, advance_left, net)
    values (p_month, e.profile_id, e.monthly_salary, v_present, v_lates, l_late, v_abs, v_unex, v_half, l_abs, v_ot_h, l_ot, v_bonus, v_ded,
            v_adv, greatest(0, v_owed - v_adv), l_net)
    on conflict (month, profile_id) do update set
      base = excluded.base, days_present = excluded.days_present, lates = excluded.lates, late_deduction = excluded.late_deduction,
      absences = excluded.absences, unexcused = excluded.unexcused, half_days = excluded.half_days, absence_deduction = excluded.absence_deduction,
      overtime_hours = excluded.overtime_hours, overtime_pay = excluded.overtime_pay, bonuses = excluded.bonuses,
      deductions = excluded.deductions, advance_deduction = excluded.advance_deduction, advance_left = excluded.advance_left, net = excluded.net;
    n := n + 1;
  end loop;
  update payroll_months set updated_at = now() where month = p_month;
  insert into audit_log (user_id, action, entity, entity_id, details) values (p_user, 'payroll.compute', 'payroll', p_month::text, jsonb_build_object('employees', n));
  return jsonb_build_object('employees', n);
end;
$$;
revoke all on function public.compute_payroll(date, uuid) from public, anon, authenticated;
grant execute on function public.compute_payroll(date, uuid) to service_role;
