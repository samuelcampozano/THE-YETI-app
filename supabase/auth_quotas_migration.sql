begin;

create table if not exists public.yeti_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  handle text not null,
  avatar_color text not null default '#0EA5E9',
  avatar_style text not null default 'snowflake',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint yeti_profiles_handle_format_check
    check (handle ~ '^[[:alnum:]_#.-]{3,24}$'),
  constraint yeti_profiles_avatar_color_check
    check (avatar_color ~ '^#[0-9A-Fa-f]{6}$'),
  constraint yeti_profiles_avatar_style_check
    check (avatar_style ~ '^[a-z0-9_-]{1,24}$')
);

create unique index if not exists yeti_profiles_handle_lower_uidx
  on public.yeti_profiles (lower(handle));

alter table public.yeti_profiles enable row level security;
revoke all on table public.yeti_profiles from public, anon, authenticated;
grant select on table public.yeti_profiles to anon, authenticated;
grant update (handle, avatar_color, avatar_style, updated_at)
  on table public.yeti_profiles to authenticated;

drop policy if exists "Yeti profiles are publicly readable" on public.yeti_profiles;
create policy "Yeti profiles are publicly readable"
  on public.yeti_profiles for select to anon, authenticated
  using (true);

drop policy if exists "Users can update their own Yeti profile" on public.yeti_profiles;
create policy "Users can update their own Yeti profile"
  on public.yeti_profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

create or replace function public.touch_yeti_profile_updated_at()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.touch_yeti_profile_updated_at() from public, anon, authenticated;
drop trigger if exists touch_yeti_profile_updated_at on public.yeti_profiles;
create trigger touch_yeti_profile_updated_at
  before update on public.yeti_profiles
  for each row execute function public.touch_yeti_profile_updated_at();

create or replace function public.create_yeti_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  base_handle text;
  candidate_handle text;
  suffix text;
  attempt integer;
  inserted_rows integer;
begin
  base_handle := pg_catalog.left(
    pg_catalog.regexp_replace(
      coalesce(new.raw_user_meta_data ->> 'handle', ''),
      '[^[:alnum:]_#.-]',
      '',
      'g'
    ),
    24
  );

  if pg_catalog.char_length(base_handle) < 3 then
    base_handle := 'Yeti#' || pg_catalog.lpad(
      pg_catalog.floor(pg_catalog.random() * 10000)::integer::text,
      4,
      '0'
    );
  end if;

  for attempt in 0..99 loop
    if attempt = 0 then
      candidate_handle := base_handle;
    else
      suffix := '-' || pg_catalog.lpad(attempt::text, 2, '0');
      candidate_handle := pg_catalog.left(base_handle, 24 - pg_catalog.char_length(suffix)) || suffix;
    end if;

    insert into public.yeti_profiles (id, handle)
    values (new.id, candidate_handle)
    on conflict do nothing;
    get diagnostics inserted_rows = row_count;
    if inserted_rows = 1 then
      return new;
    end if;
  end loop;

  for attempt in 1..100 loop
    suffix := '-' || pg_catalog.lpad(
      pg_catalog.floor(pg_catalog.random() * 100000000)::bigint::text,
      8,
      '0'
    );
    candidate_handle := pg_catalog.left(base_handle, 24 - pg_catalog.char_length(suffix)) || suffix;
    insert into public.yeti_profiles (id, handle)
    values (new.id, candidate_handle)
    on conflict do nothing;
    get diagnostics inserted_rows = row_count;
    if inserted_rows = 1 then
      return new;
    end if;
  end loop;

  raise exception 'Unable to create a unique Yeti profile handle';
end;
$$;

revoke all on function public.create_yeti_profile_for_auth_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.create_yeti_profile_for_auth_user();

alter table public.purity_acts
  add column if not exists user_id uuid references auth.users (id) on delete set null;
alter table public.purity_comments
  add column if not exists user_id uuid references auth.users (id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.purity_acts'::regclass
      and conname = 'purity_acts_user_id_fkey'
  ) then
    alter table public.purity_acts
      add constraint purity_acts_user_id_fkey
      foreign key (user_id) references auth.users (id) on delete set null;
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.purity_comments'::regclass
      and conname = 'purity_comments_user_id_fkey'
  ) then
    alter table public.purity_comments
      add constraint purity_comments_user_id_fkey
      foreign key (user_id) references auth.users (id) on delete set null;
  end if;
end
$$;

create index if not exists purity_acts_user_id_idx on public.purity_acts (user_id);
create index if not exists purity_comments_user_id_idx on public.purity_comments (user_id);

alter table public.purity_acts enable row level security;
alter table public.purity_comments enable row level security;
grant select on table public.purity_acts, public.purity_comments to anon, authenticated;

drop policy if exists "Purity acts are readable by everyone" on public.purity_acts;
create policy "Purity acts are readable by everyone"
  on public.purity_acts for select to anon, authenticated
  using (true);

drop policy if exists "Purity comments are readable" on public.purity_comments;
create policy "Purity comments are readable"
  on public.purity_comments for select to anon, authenticated
  using (true);

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select schemaname, tablename, policyname
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename in ('purity_acts', 'purity_comments')
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      and roles && array['public', 'anon', 'authenticated']::name[]
  loop
    execute pg_catalog.format(
      'drop policy if exists %I on %I.%I',
      existing_policy.policyname,
      existing_policy.schemaname,
      existing_policy.tablename
    );
  end loop;
end
$$;

revoke insert, update, delete on table public.purity_acts, public.purity_comments from public, anon, authenticated;
grant delete on table public.purity_acts, public.purity_comments to authenticated;

drop policy if exists "Users can delete their own purity acts" on public.purity_acts;
create policy "Users can delete their own purity acts"
  on public.purity_acts for delete to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own purity comments" on public.purity_comments;
create policy "Users can delete their own purity comments"
  on public.purity_comments for delete to authenticated
  using (auth.uid() = user_id);

grant select on table storage.objects to anon, authenticated;
drop policy if exists "Purity photos are readable" on storage.objects;
create policy "Purity photos are readable"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'purity-photos');
drop policy if exists "Block direct purity photo uploads" on storage.objects;
create policy "Block direct purity photo uploads"
  on storage.objects as restrictive
  for insert to anon, authenticated
  with check (bucket_id <> 'purity-photos');
drop policy if exists "Block direct purity photo updates" on storage.objects;
create policy "Block direct purity photo updates"
  on storage.objects as restrictive
  for update to anon, authenticated
  using (bucket_id <> 'purity-photos')
  with check (bucket_id <> 'purity-photos');

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select schemaname, tablename, policyname
    from pg_catalog.pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and cmd in ('INSERT', 'UPDATE', 'ALL')
      and roles && array['public', 'anon', 'authenticated']::name[]
      and (
        coalesce(qual, '') ilike '%purity-photos%'
        or coalesce(with_check, '') ilike '%purity-photos%'
      )
  loop
    if existing_policy.policyname not in (
      'Block direct purity photo uploads',
      'Block direct purity photo updates'
    ) then
      execute pg_catalog.format(
        'drop policy if exists %I on %I.%I',
        existing_policy.policyname,
        existing_policy.schemaname,
        existing_policy.tablename
      );
    end if;
  end loop;
end
$$;

create table if not exists public.purity_upvotes (
  act_id uuid not null references public.purity_acts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (act_id, user_id)
);

create index if not exists purity_upvotes_user_id_created_at_idx
  on public.purity_upvotes (user_id, created_at desc);

alter table public.purity_upvotes enable row level security;
revoke all on table public.purity_upvotes from public, anon, authenticated;
grant select on table public.purity_upvotes to authenticated;

drop policy if exists "Users can read their own purity upvotes" on public.purity_upvotes;
create policy "Users can read their own purity upvotes"
  on public.purity_upvotes for select to authenticated
  using (auth.uid() = user_id);

create or replace function public.toggle_purity_upvote(p_act_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_user_id uuid := auth.uid();
  current_upvotes integer;
  did_like boolean;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select upvotes into current_upvotes
  from public.purity_acts
  where id = p_act_id
  for update;

  if not found then
    raise exception 'Purity act not found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.purity_upvotes
    where act_id = p_act_id and user_id = current_user_id
  ) then
    delete from public.purity_upvotes
    where act_id = p_act_id and user_id = current_user_id;
    update public.purity_acts
    set upvotes = greatest(0, current_upvotes - 1)
    where id = p_act_id
    returning upvotes into current_upvotes;
    did_like := false;
  else
    insert into public.purity_upvotes (act_id, user_id)
    values (p_act_id, current_user_id);
    update public.purity_acts
    set upvotes = current_upvotes + 1
    where id = p_act_id
    returning upvotes into current_upvotes;
    did_like := true;
  end if;

  return pg_catalog.jsonb_build_object('liked', did_like, 'upvotes', current_upvotes);
end;
$$;

revoke all on function public.toggle_purity_upvote(uuid) from public, anon, authenticated;
grant execute on function public.toggle_purity_upvote(uuid) to authenticated;

revoke all on function public.increment_purity_upvote(uuid) from public, anon, authenticated;
grant execute on function public.increment_purity_upvote(uuid) to service_role;

create table if not exists public.ai_usage_ledger (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  action_type text not null check (action_type in ('post', 'comment', 'suggest')),
  model text,
  prompt_tokens integer not null default 0 check (prompt_tokens >= 0),
  completion_tokens integer not null default 0 check (completion_tokens >= 0),
  estimated_cost_usd numeric(10, 6) not null default 0 check (estimated_cost_usd >= 0),
  created_at timestamptz not null default now()
);

create index if not exists ai_usage_ledger_user_action_created_idx
  on public.ai_usage_ledger (user_id, action_type, created_at desc);
create index if not exists ai_usage_ledger_ip_created_idx
  on public.ai_usage_ledger (ip_hash, created_at desc);
create index if not exists ai_usage_ledger_created_idx
  on public.ai_usage_ledger (created_at desc);

alter table public.ai_usage_ledger enable row level security;
revoke all on table public.ai_usage_ledger from public, anon, authenticated;
grant select, insert, update, delete on table public.ai_usage_ledger to service_role;
revoke all on sequence public.ai_usage_ledger_id_seq from public, anon, authenticated;
grant usage, select, update on sequence public.ai_usage_ledger_id_seq to service_role;

-- These private daily buckets preserve IP and global history if an auth user is deleted.
create table if not exists public.ai_quota_daily_ip (
  quota_day date not null,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  call_count integer not null default 0 check (call_count >= 0),
  primary key (quota_day, ip_hash)
);

create table if not exists public.ai_quota_daily_global (
  quota_day date primary key,
  call_count integer not null default 0 check (call_count >= 0),
  estimated_cost_usd numeric(10, 6) not null default 0 check (estimated_cost_usd >= 0)
);

alter table public.ai_quota_daily_ip enable row level security;
alter table public.ai_quota_daily_global enable row level security;
revoke all on table public.ai_quota_daily_ip, public.ai_quota_daily_global from public, anon, authenticated;
grant select, insert, update, delete on table public.ai_quota_daily_ip, public.ai_quota_daily_global to service_role;

create or replace function public.consume_ai_quota(
  p_user_id uuid,
  p_ip_hash text,
  p_action_type text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  utc_now timestamptz := pg_catalog.now();
  utc_day date := pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'utc')::date;
  next_reset timestamptz := (pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'utc') + interval '1 day') at time zone 'utc';
  minute_window timestamptz := pg_catalog.now() - interval '1 minute';
  reserve_cost numeric(10, 6);
  post_used integer := 0;
  comment_used integer := 0;
  suggest_used integer := 0;
  user_burst_used integer := 0;
  ip_daily_used integer := 0;
  global_daily_used integer := 0;
  global_daily_cost numeric(10, 6) := 0;
  global_cost_with_reserve numeric(10, 6);
  v_reset_at timestamptz;
  v_code text;
  ledger_id bigint;
  remaining jsonb;
begin
  if p_user_id is null then
    raise exception 'User ID is required' using errcode = '22023';
  end if;
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid client hash' using errcode = '22023';
  end if;
  if p_action_type is null or p_action_type not in ('post', 'comment', 'suggest') then
    raise exception 'Invalid AI action type' using errcode = '22023';
  end if;

  -- Acquire locks in a stable global, IP, user order and reserve cost before model work starts.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('yeti-ai-quota-global-v1', 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('yeti-ai-quota-ip-v1:' || p_ip_hash, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('yeti-ai-quota-user-v1:' || p_user_id::text, 0)
  );

  reserve_cost := case p_action_type
    when 'post' then 0.001500
    when 'comment' then 0.001100
    else 0.000900
  end;

  delete from public.ai_quota_daily_ip where quota_day < utc_day;
  delete from public.ai_quota_daily_global where quota_day < utc_day;

  select
    count(*) filter (where action_type = 'post')::integer,
    count(*) filter (where action_type = 'comment')::integer,
    count(*) filter (where action_type = 'suggest')::integer
  into post_used, comment_used, suggest_used
  from public.ai_usage_ledger
  where user_id = p_user_id and created_at >= next_reset - interval '1 day';

  select count(*)::integer into user_burst_used
  from public.ai_usage_ledger
  where user_id = p_user_id and created_at >= minute_window;

  select call_count into ip_daily_used
  from public.ai_quota_daily_ip
  where quota_day = utc_day and ip_hash = p_ip_hash;
  ip_daily_used := coalesce(ip_daily_used, 0);

  select call_count, estimated_cost_usd
  into global_daily_used, global_daily_cost
  from public.ai_quota_daily_global
  where quota_day = utc_day;
  global_daily_used := coalesce(global_daily_used, 0);
  global_daily_cost := coalesce(global_daily_cost, 0);
  global_cost_with_reserve := global_daily_cost + reserve_cost;

  if user_burst_used >= 3 then
    v_code := 'user_burst_limit';
    select pg_catalog.min(created_at) + interval '1 minute' into v_reset_at
    from public.ai_usage_ledger
    where user_id = p_user_id and created_at >= minute_window;
  elsif (p_action_type = 'post' and post_used >= 3)
     or (p_action_type = 'comment' and comment_used >= 10)
     or (p_action_type = 'suggest' and suggest_used >= 5) then
    v_code := 'user_daily_limit';
    v_reset_at := next_reset;
  elsif ip_daily_used >= 15 then
    v_code := 'ip_daily_limit';
    v_reset_at := next_reset;
  elsif global_daily_used >= 120 or global_cost_with_reserve > 0.150000 then
    v_code := 'global_budget_cap';
    v_reset_at := next_reset;
  end if;

  remaining := pg_catalog.jsonb_build_object(
    'post', greatest(0, 3 - post_used),
    'comment', greatest(0, 10 - comment_used),
    'suggest', greatest(0, 5 - suggest_used)
  );

  if v_code is not null then
    return pg_catalog.jsonb_build_object(
      'allowed', false,
      'code', v_code,
      'reset_at', coalesce(v_reset_at, next_reset),
      'remaining', remaining
    );
  end if;

  insert into public.ai_usage_ledger (
    user_id, ip_hash, action_type, estimated_cost_usd, created_at
  ) values (
    p_user_id, p_ip_hash, p_action_type, reserve_cost, utc_now
  ) returning id into ledger_id;

  insert into public.ai_quota_daily_ip (quota_day, ip_hash, call_count)
  values (utc_day, p_ip_hash, 1)
  on conflict (quota_day, ip_hash)
  do update set call_count = public.ai_quota_daily_ip.call_count + 1;

  insert into public.ai_quota_daily_global (quota_day, call_count, estimated_cost_usd)
  values (utc_day, 1, reserve_cost)
  on conflict (quota_day)
  do update set
    call_count = public.ai_quota_daily_global.call_count + 1,
    estimated_cost_usd = public.ai_quota_daily_global.estimated_cost_usd + excluded.estimated_cost_usd;

  if p_action_type = 'post' then post_used := post_used + 1;
  elsif p_action_type = 'comment' then comment_used := comment_used + 1;
  else suggest_used := suggest_used + 1;
  end if;

  remaining := pg_catalog.jsonb_build_object(
    'post', greatest(0, 3 - post_used),
    'comment', greatest(0, 10 - comment_used),
    'suggest', greatest(0, 5 - suggest_used)
  );

  return pg_catalog.jsonb_build_object(
    'allowed', true,
    'ledger_id', ledger_id,
    'remaining', remaining
  );
end;
$$;

revoke all on function public.consume_ai_quota(uuid, text, text) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid, text, text) to service_role;

create or replace function public.record_ai_usage_tokens(
  p_ledger_id bigint,
  p_model text,
  p_prompt_tokens integer,
  p_completion_tokens integer,
  p_estimated_cost_usd numeric
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  prior_cost numeric(10, 6);
  new_cost numeric(10, 6) := pg_catalog.round(p_estimated_cost_usd, 6);
  ledger_created_at timestamptz;
begin
  if p_ledger_id is null
     or p_model is null
     or p_model not in ('qwen-3.8-27b', 'gpt-oss-120b')
     or p_prompt_tokens is null or p_prompt_tokens < 0
     or p_completion_tokens is null or p_completion_tokens < 0
     or p_estimated_cost_usd is null or p_estimated_cost_usd < 0 then
    raise exception 'Invalid AI usage values' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('yeti-ai-quota-global-v1', 0)
  );

  select estimated_cost_usd, created_at
  into prior_cost, ledger_created_at
  from public.ai_usage_ledger
  where id = p_ledger_id
  for update;
  if not found then
    raise exception 'AI quota ledger row not found' using errcode = 'P0002';
  end if;

  update public.ai_usage_ledger
  set model = p_model,
      prompt_tokens = p_prompt_tokens,
      completion_tokens = p_completion_tokens,
      estimated_cost_usd = new_cost
  where id = p_ledger_id;

  -- Replace the reservation atomically; aggregate history survives account deletion.
  update public.ai_quota_daily_global
  set estimated_cost_usd = greatest(0, estimated_cost_usd + new_cost - prior_cost)
  where quota_day = pg_catalog.date_trunc('day', ledger_created_at at time zone 'utc')::date;
end;
$$;

revoke all on function public.record_ai_usage_tokens(bigint, text, integer, integer, numeric) from public, anon, authenticated;
grant execute on function public.record_ai_usage_tokens(bigint, text, integer, integer, numeric) to service_role;

create or replace function public.get_my_ai_quota()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_user_id uuid := auth.uid();
  utc_day_start timestamptz := pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'utc') at time zone 'utc';
  posts_used integer := 0;
  comments_used integer := 0;
  suggestions_used integer := 0;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select
    count(*) filter (where action_type = 'post')::integer,
    count(*) filter (where action_type = 'comment')::integer,
    count(*) filter (where action_type = 'suggest')::integer
  into posts_used, comments_used, suggestions_used
  from public.ai_usage_ledger
  where user_id = current_user_id and created_at >= utc_day_start;

  return pg_catalog.jsonb_build_object(
    'limits', pg_catalog.jsonb_build_object('post', 3, 'comment', 10, 'suggest', 5),
    'used', pg_catalog.jsonb_build_object(
      'post', posts_used,
      'comment', comments_used,
      'suggest', suggestions_used
    ),
    'remaining', pg_catalog.jsonb_build_object(
      'post', greatest(0, 3 - posts_used),
      'comment', greatest(0, 10 - comments_used),
      'suggest', greatest(0, 5 - suggestions_used)
    ),
    'reset_at', utc_day_start + interval '1 day'
  );
end;
$$;

revoke all on function public.get_my_ai_quota() from public, anon;
grant execute on function public.get_my_ai_quota() to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'purity_upvotes'
  ) then
    alter publication supabase_realtime add table public.purity_upvotes;
  end if;
end
$$;

commit;
