alter table public.callback_requests
  drop constraint if exists callback_requests_status_check;

alter table public.callback_requests
  add constraint callback_requests_status_check
  check (status in ('pending', 'waiting', 'in_progress', 'completed', 'cancelled'));
