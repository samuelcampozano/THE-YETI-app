alter table public.purity_acts
  add column if not exists impact_badges jsonb not null default '{}'::jsonb,
  add column if not exists ai_verified boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.purity_acts'::regclass
      and conname = 'purity_acts_impact_badges_object_check'
  ) then
    alter table public.purity_acts
      add constraint purity_acts_impact_badges_object_check
      check (jsonb_typeof(impact_badges) = 'object');
  end if;
end
$$;

create table if not exists public.ai_rate_limits (
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  bucket_minute timestamptz not null,
  hits integer not null default 1 check (hits > 0),
  primary key (ip_hash, bucket_minute)
);

create index if not exists ai_rate_limits_bucket_minute_idx
  on public.ai_rate_limits (bucket_minute);

alter table public.ai_rate_limits enable row level security;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename = 'ai_rate_limits'
  loop
    execute pg_catalog.format(
      'drop policy if exists %I on public.ai_rate_limits',
      existing_policy.policyname
    );
  end loop;
end
$$;

revoke all on table public.ai_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.ai_rate_limits to service_role;

create or replace function public.check_ai_rate_limit(
  p_ip_hash text,
  p_limit integer default 6
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_bucket timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now());
  current_hits integer;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid client hash';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 60 then
    raise exception 'Invalid request limit';
  end if;

  delete from public.ai_rate_limits
  where bucket_minute < current_bucket - interval '10 minutes';

  insert into public.ai_rate_limits (ip_hash, bucket_minute, hits)
  values (p_ip_hash, current_bucket, 1)
  on conflict (ip_hash, bucket_minute)
  do update set hits = public.ai_rate_limits.hits + 1
  returning hits into current_hits;

  return current_hits <= p_limit;
end;
$$;

revoke all on function public.check_ai_rate_limit(text, integer) from public, anon, authenticated;
grant execute on function public.check_ai_rate_limit(text, integer) to service_role;
