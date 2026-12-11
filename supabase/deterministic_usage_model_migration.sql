create or replace function public.consume_ai_quota_v2(
  p_user_id uuid,
  p_ip_hash text,
  p_action_type text,
  p_zero_cost boolean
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
  if p_action_type is null or p_action_type not in ('post', 'comment', 'suggest') or p_zero_cost is null then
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

  reserve_cost := case when p_zero_cost then 0::numeric else
    case p_action_type
      when 'post' then 0.001500
      when 'comment' then 0.001100
      else 0.000900
    end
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


revoke all on function public.consume_ai_quota_v2(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.consume_ai_quota_v2(uuid, text, text, boolean) to service_role;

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
     or p_model not in ('qwen-3.8-27b', 'gpt-oss-120b', 'deterministic-guard')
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

  update public.ai_quota_daily_global
  set estimated_cost_usd = greatest(0, estimated_cost_usd + new_cost - prior_cost)
  where quota_day = pg_catalog.date_trunc('day', ledger_created_at at time zone 'utc')::date;
end;
$$;

revoke all on function public.record_ai_usage_tokens(bigint, text, integer, integer, numeric) from public, anon, authenticated;
grant execute on function public.record_ai_usage_tokens(bigint, text, integer, integer, numeric) to service_role;

notify pgrst, 'reload schema';
