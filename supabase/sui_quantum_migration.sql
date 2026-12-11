begin;

alter table public.yeti_profiles
  add column if not exists sui_address text,
  add column if not exists sui_network text not null default 'testnet',
  add column if not exists sui_auth_kind text,
  add column if not exists sui_pq_ready boolean not null default false,
  add column if not exists sui_linked_at timestamptz;

create unique index if not exists yeti_profiles_sui_address_lower_uidx
  on public.yeti_profiles (lower(sui_address))
  where sui_address is not null;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.yeti_profiles'::regclass
      and conname = 'yeti_profiles_sui_network_check'
  ) then
    alter table public.yeti_profiles
      add constraint yeti_profiles_sui_network_check
      check (sui_network in ('mainnet', 'testnet'));
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.yeti_profiles'::regclass
      and conname = 'yeti_profiles_sui_auth_kind_check'
  ) then
    alter table public.yeti_profiles
      add constraint yeti_profiles_sui_auth_kind_check
      check (sui_auth_kind is null or sui_auth_kind in ('wallet', 'zklogin', 'alias_pq'));
  end if;
end
$$;

alter table public.purity_acts
  add column if not exists proof_sha256 text,
  add column if not exists walrus_blob_id text,
  add column if not exists sui_tx_digest text;

create extension if not exists pgcrypto with schema extensions;

-- Keep proof inputs canonical across Postgres and application code:
-- image URL, caption, location (empty when null), and UTC created_at with millisecond precision,
-- separated by newline characters and encoded as UTF-8.
do $$
declare
  digest_schema text;
begin
  select namespace.nspname
    into digest_schema
  from pg_catalog.pg_extension extension_row
  join pg_catalog.pg_namespace namespace
    on namespace.oid = extension_row.extnamespace
  where extension_row.extname = 'pgcrypto';

  if digest_schema is null then
    raise exception 'pgcrypto digest function is unavailable';
  end if;

  execute pg_catalog.format(
    'update public.purity_acts
       set proof_sha256 = pg_catalog.encode(
         %I.digest(
           pg_catalog.convert_to(
             image_url || E''\n'' || caption || E''\n'' || coalesce(location, '''') || E''\n'' ||
             pg_catalog.to_char(created_at at time zone ''UTC'', ''YYYY-MM-DD"T"HH24:MI:SS.MS"Z"''),
             ''UTF8''
           ),
           ''sha256''
         ),
         ''hex''
       )
     where proof_sha256 is null',
    digest_schema
  );
end
$$;

create table if not exists public.sui_auth_nonces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  sui_address text not null,
  nonce text not null unique,
  message text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  constraint sui_auth_nonces_sui_address_format_check
    check (sui_address ~ '^0x[0-9a-fA-F]{64}$'),
  constraint sui_auth_nonces_nonce_format_check
    check (nonce ~ '^[0-9a-f]{64}$')
);

create index if not exists sui_auth_nonces_user_nonce_idx
  on public.sui_auth_nonces (user_id, nonce, expires_at desc);

alter table public.sui_auth_nonces enable row level security;
revoke all on table public.sui_auth_nonces from public, anon, authenticated;
grant all on table public.sui_auth_nonces to service_role;

commit;
