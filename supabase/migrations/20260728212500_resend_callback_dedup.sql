alter table public.callback_requests
  add column if not exists resend_email_id text,
  add column if not exists resend_message_id text;

create unique index if not exists callback_requests_resend_email_id_key
  on public.callback_requests (resend_email_id)
  where resend_email_id is not null;
