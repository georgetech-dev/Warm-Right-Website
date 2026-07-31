create or replace function public.callback_new_public_token()
returns text
language sql
volatile
set search_path = public, extensions
as $$
  select translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/', 'AZ');
$$;

alter table public.callback_requests
  alter column public_token set default public.callback_new_public_token();

create or replace function public.callback_normalise_phone(value text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when regexp_replace(coalesce(value, ''), '[^0-9+]', '', 'g') like '0044%' then '+44' || substring(regexp_replace(coalesce(value, ''), '[^0-9+]', '', 'g') from 5)
    when regexp_replace(coalesce(value, ''), '[^0-9+]', '', 'g') like '44%' then '+' || regexp_replace(coalesce(value, ''), '[^0-9+]', '', 'g')
    when regexp_replace(coalesce(value, ''), '[^0-9+]', '', 'g') like '0%' then '+44' || substring(regexp_replace(coalesce(value, ''), '[^0-9+]', '', 'g') from 2)
    else regexp_replace(coalesce(value, ''), '[^0-9+]', '', 'g')
  end;
$$;

update public.callback_requests
set normalized_phone = public.callback_normalise_phone(coalesce(customer_phone, normalized_phone))
where coalesce(normalized_phone, '') = ''
  and coalesce(customer_phone, '') <> '';

create index if not exists callback_requests_normalized_phone_open_idx
  on public.callback_requests (normalized_phone, created_at desc)
  where status in ('pending', 'waiting', 'in_progress');

create or replace function public.callback_queue_status_by_phone(phone text)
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
    select public_token
    from public.callback_requests
    where status in ('pending', 'waiting', 'in_progress')
      and normalized_phone = public.callback_normalise_phone(phone)
    order by created_at desc
    limit 1
  )
  select qs.*
  from target t
  cross join public.callback_queue_status(t.public_token) qs;
$$;

revoke all on function public.callback_new_public_token() from public;
revoke all on function public.callback_normalise_phone(text) from public;
revoke all on function public.callback_queue_status_by_phone(text) from public;
grant execute on function public.callback_queue_status_by_phone(text) to anon, authenticated;

update public.callback_modes
set sms_message_template = case slug
  when 'live' then 'Warm Right callback: track/cancel {{status_url}}'
  when 'delayed' then 'Warm Right callback: delayed. Track/cancel {{status_url}}'
  when 'limited-availability' then 'Warm Right callback queued. Track/cancel {{status_url}}'
  when 'out-of-hours' then 'Warm Right callback queued for reopening. Track/cancel {{status_url}}'
  else sms_message_template
end,
updated_at = now()
where slug in ('live', 'delayed', 'limited-availability', 'out-of-hours');
