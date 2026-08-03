create table if not exists public.fernox_health_check_reports (
  id uuid primary key default extensions.gen_random_uuid(),
  title text not null default 'Untitled form',
  bottle_serial text,
  internal_notes text,
  form_values jsonb not null default '{}'::jsonb,
  form_checks jsonb not null default '{}'::jsonb,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists fernox_health_check_reports_updated_at_idx
  on public.fernox_health_check_reports (updated_at desc);

create index if not exists fernox_health_check_reports_search_idx
  on public.fernox_health_check_reports
  using gin (
    to_tsvector(
      'english',
      coalesce(title, '') || ' ' ||
      coalesce(bottle_serial, '') || ' ' ||
      coalesce(form_values->>'siteAddress', '') || ' ' ||
      coalesce(form_values->>'jobReference', '')
    )
  );

create or replace function public.set_fernox_health_check_reports_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_fernox_health_check_reports_updated_at on public.fernox_health_check_reports;

create trigger set_fernox_health_check_reports_updated_at
  before update on public.fernox_health_check_reports
  for each row
  execute function public.set_fernox_health_check_reports_updated_at();

alter table public.fernox_health_check_reports enable row level security;

grant select, insert, update, delete on public.fernox_health_check_reports to authenticated;

create policy "fernox health reports manageable by admins"
  on public.fernox_health_check_reports
  for all
  to authenticated
  using (
    exists (
      select 1
      from public.user_roles
      where user_roles.user_id = (select auth.uid())
        and user_roles.role = 'admin'
    )
  )
  with check (
    exists (
      select 1
      from public.user_roles
      where user_roles.user_id = (select auth.uid())
        and user_roles.role = 'admin'
    )
  );
