alter table public.callback_requests
  add column if not exists sms_status text not null default 'not_sent',
  add column if not exists sms_outbound_id text,
  add column if not exists sms_error text,
  add column if not exists sms_queued_at timestamptz;

alter table public.callback_requests
  drop constraint if exists callback_requests_sms_status_check;

alter table public.callback_requests
  add constraint callback_requests_sms_status_check
  check (sms_status in ('not_sent', 'queued', 'failed', 'skipped'));
