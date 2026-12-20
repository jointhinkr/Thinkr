-- Keeps voided payment rows (taken off a tutor's pay) instead of hard-deleting them.
-- To restore one: insert its columns back into session_payments and delete it here.
create table if not exists public.session_payments_void (
  like public.session_payments including defaults,
  void_reason text not null check (char_length(void_reason) <= 300),
  voided_at timestamptz not null default now()
);
alter table public.session_payments_void enable row level security;
revoke all on public.session_payments_void from anon, authenticated;
