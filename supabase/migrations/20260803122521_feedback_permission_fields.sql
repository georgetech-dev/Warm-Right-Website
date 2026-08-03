alter table public.feedback_surveys
  add column if not exists feedback_permission_wording_version text not null default 'feedback-permissions-v1.0-2026-07',
  add column if not exists consent_recorded_at timestamptz,
  add column if not exists privacy_notice_accepted boolean not null default false,
  add column if not exists privacy_notice_version text not null default 'privacy-notice-v1.0-2026-07',
  add column if not exists privacy_notice_accepted_at timestamptz;

comment on column public.feedback_surveys.feedback_permission_wording_version
  is 'Version identifier for the feedback sharing permission wording shown to the customer.';
comment on column public.feedback_surveys.consent_recorded_at
  is 'Timestamp recorded by the feedback submission function when sharing permissions were submitted.';
comment on column public.feedback_surveys.privacy_notice_accepted
  is 'Whether the customer confirmed the privacy notice before submitting feedback.';
comment on column public.feedback_surveys.privacy_notice_version
  is 'Version identifier for the privacy notice shown to the customer.';
comment on column public.feedback_surveys.privacy_notice_accepted_at
  is 'Timestamp recorded by the feedback submission function when the privacy notice was accepted.';

notify pgrst, 'reload schema';
