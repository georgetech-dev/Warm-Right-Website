alter table public.callback_requests
  drop constraint if exists callback_requests_status_check;

alter table public.callback_requests
  add constraint callback_requests_status_check
  check (status in (
    'pending',
    'waiting',
    'in_progress',
    'completed',
    'cancelled',
    'cancelled_by_customer',
    'cancelled_by_admin'
  ));

update public.callback_requests
set status = case
  when cancellation_reason = 'customer_cancelled' then 'cancelled_by_customer'
  when cancellation_reason = 'staff_cancelled' then 'cancelled_by_admin'
  else status
end
where status = 'cancelled';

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
      when t.status in ('cancelled', 'cancelled_by_customer') then 'Your callback request has been cancelled.'
      when t.status = 'cancelled_by_admin' then 'Your callback request was cancelled by the team.'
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
  set status = 'cancelled_by_customer',
      cancelled_at = now(),
      cancellation_reason = 'customer_cancelled',
      updated_at = now()
  where public_token = token
    and status in ('pending', 'waiting', 'in_progress');

  get diagnostics affected = row_count;
  return affected > 0;
end;
$$;
