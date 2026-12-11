begin;

alter table public.yeti_profiles
  add column if not exists sui_badge_object_id text,
  add column if not exists sui_badge_tx_digest text;

commit;
