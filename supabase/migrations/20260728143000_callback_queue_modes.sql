create extension if not exists pgcrypto with schema extensions;

alter table public.callback_requests
  add column if not exists public_token text,
  add column if not exists queue_source text not null default 'website',
  add column if not exists normalized_phone text,
  add column if not exists is_mobile boolean not null default false,
  add column if not exists queue_position_snapshot integer,
  add column if not exists callback_mode_id uuid,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancellation_reason text,
  add column if not exists raw_payload jsonb not null default '{}'::jsonb;

update public.callback_requests
set public_token = encode(extensions.gen_random_bytes(24), 'hex')
where public_token is null;

alter table public.callback_requests
  alter column public_token set not null,
  alter column public_token set default translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/', 'AZ');

create unique index if not exists callback_requests_public_token_key
  on public.callback_requests (public_token);

create index if not exists callback_requests_queue_idx
  on public.callback_requests (status, created_at)
  where status in ('pending', 'waiting', 'in_progress');

create table if not exists public.callback_modes (
  id uuid primary key default extensions.gen_random_uuid(),
  name text not null,
  slug text not null unique,
  is_active boolean not null default false,
  accepts_new_requests boolean not null default true,
  shows_queue_position boolean not null default true,
  shows_estimate boolean not null default true,
  average_call_minutes integer not null default 5 check (average_call_minutes between 1 and 240),
  delay_buffer_minutes integer not null default 0 check (delay_buffer_minutes between 0 and 1440),
  customer_heading text not null,
  customer_message text not null,
  sms_message_template text not null,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.callback_modes
  (name, slug, is_active, accepts_new_requests, shows_queue_position, shows_estimate, average_call_minutes, delay_buffer_minutes, customer_heading, customer_message, sms_message_template, sort_order)
values
  ('Live', 'live', true, true, true, true, 5, 0, 'You are in the callback queue', 'We have received your callback request. A member of the team will call you as soon as you reach the front of the queue.', 'Warm Right callback: track/cancel {{status_url}}', 10),
  ('Delayed', 'delayed', false, true, true, true, 8, 20, 'We are currently experiencing delays', 'You are still in the callback queue, but callbacks are taking longer than usual today.', 'Warm Right callback: delayed. Track/cancel {{status_url}}', 20),
  ('Limited Availability', 'limited-availability', false, true, true, false, 10, 0, 'We will call you back as soon as we can', 'Our team is currently working remotely or on jobs, so we cannot give an exact callback time right now.', 'Warm Right: your callback request is in the queue. We will call you back as soon as an advisor is available: {{status_url}}', 30),
  ('Out of Hours', 'out-of-hours', false, true, true, false, 10, 0, 'We will call you back when we reopen', 'The office is currently closed. Your request has been added to the callback list for the next working period.', 'Warm Right: the office is currently closed. Your callback is on the list for when we reopen: {{status_url}}', 40)
on conflict (slug) do nothing;

create unique index if not exists callback_modes_single_active_idx
  on public.callback_modes ((is_active))
  where is_active;

alter table public.callback_modes enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'callback_modes' and policyname = 'callback modes readable by authenticated users'
  ) then
    create policy "callback modes readable by authenticated users"
      on public.callback_modes for select
      to authenticated
      using (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'callback_modes' and policyname = 'callback modes manageable by authenticated users'
  ) then
    create policy "callback modes manageable by authenticated users"
      on public.callback_modes for all
      to authenticated
      using (true)
      with check (true);
  end if;
end $$;

create or replace function public.callback_queue_position(request_id uuid)
returns integer
language sql
stable
set search_path = public
as $$
  select count(*)::integer
  from public.callback_requests cr
  where cr.status in ('pending', 'waiting', 'in_progress')
    and cr.created_at <= (select target.created_at from public.callback_requests target where target.id = request_id)
$$;

create or replace function public.callback_queue_status(token text)
returns table (
  id uuid,
  status text,
  requested_at timestamptz,
  queue_position integer,
  customer_heading text,
  customer_message text,
  shows_queue_position boolean,
  shows_estimate boolean,
  estimated_minutes integer,
  mode_name text
)
language sql
security definer
stable
set search_path = public
as $$
  with target as (
    select *
    from public.callback_requests
    where public_token = token
    limit 1
  ),
  active_mode as (
    select *
    from public.callback_modes
    where is_active
    limit 1
  ),
  mode_for_request as (
    select coalesce(cm.id, am.id) as id,
           coalesce(cm.name, am.name) as name,
           coalesce(cm.customer_heading, am.customer_heading) as customer_heading,
           coalesce(cm.customer_message, am.customer_message) as customer_message,
           coalesce(cm.shows_queue_position, am.shows_queue_position) as shows_queue_position,
           coalesce(cm.shows_estimate, am.shows_estimate) as shows_estimate,
           coalesce(cm.average_call_minutes, am.average_call_minutes) as average_call_minutes,
           coalesce(cm.delay_buffer_minutes, am.delay_buffer_minutes) as delay_buffer_minutes
    from target t
    left join public.callback_modes cm on cm.id = t.callback_mode_id
    cross join active_mode am
  )
  select
    t.id,
    t.status,
    t.created_at,
    public.callback_queue_position(t.id),
    m.customer_heading,
    case
      when t.status = 'completed' then 'Your callback has been marked as completed.'
      when t.status = 'cancelled' then 'Your callback request has been cancelled.'
      else m.customer_message
    end,
    m.shows_queue_position,
    m.shows_estimate,
    case
      when m.shows_estimate then greatest(public.callback_queue_position(t.id) - 1, 0) * m.average_call_minutes + m.delay_buffer_minutes
      else null
    end,
    m.name
  from target t
  cross join mode_for_request m;
$$;

create or replace function public.cancel_callback_request(token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  affected integer;
begin
  update public.callback_requests
  set status = 'cancelled',
      cancelled_at = now(),
      cancellation_reason = 'customer_cancelled',
      updated_at = now()
  where public_token = token
    and status in ('pending', 'waiting', 'in_progress');

  get diagnostics affected = row_count;
  return affected > 0;
end;
$$;

revoke all on function public.callback_queue_status(text) from public;
revoke all on function public.cancel_callback_request(text) from public;
grant execute on function public.callback_queue_status(text) to anon, authenticated;
grant execute on function public.cancel_callback_request(text) to anon, authenticated;
grant select, insert, update on public.callback_modes to authenticated;
grant select, insert, update on public.callback_requests to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.callback_requests;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.callback_modes;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
