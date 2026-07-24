-- Warm Right Website
-- PostgREST health hardening
-- Safe to run multiple times.

create index if not exists idx_site_pages_nav_group_sort_order
  on public.site_pages (nav_group, sort_order);

create index if not exists idx_site_pages_page_key
  on public.site_pages (page_key);

create index if not exists idx_site_carousel_tiles_carousel_active_sort
  on public.site_carousel_tiles (carousel_key, is_active, sort_order);

create index if not exists idx_site_content_cards_page_card
  on public.site_content_cards (page_key, card_key);

create index if not exists idx_site_content_cards_page_sort
  on public.site_content_cards (page_key, sort_order);

create index if not exists idx_site_feature_lists_page_list_sort
  on public.site_feature_lists (page_key, list_key, sort_order);

create index if not exists idx_site_feature_list_items_list_sort
  on public.site_feature_list_items (list_key, sort_order);

create index if not exists idx_site_faq_sections_page_section_sort
  on public.site_faq_sections (page_key, section_key, sort_order);

create index if not exists idx_site_faq_items_section_sort
  on public.site_faq_items (section_key, sort_order);

create index if not exists idx_site_heroes_page_sort
  on public.site_heroes (page_key, sort_order);

create index if not exists idx_site_offers_active_sort
  on public.site_offers (is_active, sort_order);

create index if not exists idx_terms_policy_sections_active_sort
  on public.terms_policy_sections (is_active, sort_order);

create index if not exists idx_site_contact_options_active_sort
  on public.site_contact_options (is_active, sort_order);

create unique index if not exists idx_site_contact_settings_settings_key
  on public.site_contact_settings (settings_key);

create unique index if not exists idx_site_settings_setting_key
  on public.site_settings (setting_key);

create index if not exists idx_rates_hidden_sort
  on public.rates (is_hidden, sort_order);

create index if not exists idx_rate_options_rate_sort
  on public.rate_options (rate_id, sort_order);

create index if not exists idx_callback_requests_status_created
  on public.callback_requests (status, created_at desc);

create index if not exists idx_feedback_surveys_created
  on public.feedback_surveys (created_at desc);

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'feedback_surveys'
      and column_name = 'wants_public_review'
  ) then
    execute 'create index if not exists idx_feedback_surveys_review_redirect
      on public.feedback_surveys (wants_public_review, created_at desc)';
  end if;
end
$$;

create index if not exists idx_email_outbox_status_created
  on public.email_outbox (status, created_at asc);

create index if not exists idx_email_outbox_related_table_related_id
  on public.email_outbox (related_table, related_id);

create index if not exists idx_testimonial_submissions_status_created
  on public.testimonial_submissions (status, created_at desc);

create index if not exists idx_testimonials_review_date
  on public.testimonials (review_date desc);

do $$
begin
  if to_regclass('public.homeserve_tracker_state') is not null then
    execute 'create unique index if not exists idx_homeserve_tracker_state_tracker_key
      on public.homeserve_tracker_state (tracker_key)';
  end if;
end
$$;
