-- 0045: The till's comment on a quotation or receipt, and the customer's email (typed at the till).
-- Only adds; re-runnable.
alter table public.quotations add column if not exists note text check (note is null or length(note) <= 500);
alter table public.invoices   add column if not exists note text check (note is null or length(note) <= 500);
alter table public.customers  add column if not exists email text check (email is null or length(email) <= 200);
