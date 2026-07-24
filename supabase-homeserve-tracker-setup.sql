begin;

create table if not exists public.homeserve_tracker_states (
  tracker_key text primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default timezone('utc', now()),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.homeserve_tracker_states
  add column if not exists payload jsonb not null default '{}'::jsonb;

alter table public.homeserve_tracker_states
  add column if not exists updated_at timestamptz not null default timezone('utc', now());

alter table public.homeserve_tracker_states
  add column if not exists updated_by uuid references auth.users (id) on delete set null;

alter table public.homeserve_tracker_states enable row level security;

revoke all on table public.homeserve_tracker_states from anon;
revoke all on table public.homeserve_tracker_states from authenticated;

grant select, insert, update, delete on table public.homeserve_tracker_states to authenticated;

drop policy if exists homeserve_tracker_states_admin_only on public.homeserve_tracker_states;

create policy homeserve_tracker_states_admin_only
on public.homeserve_tracker_states
for all
to authenticated
using (is_admin_user())
with check (is_admin_user());

commit;
