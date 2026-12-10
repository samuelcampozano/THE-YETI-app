alter table public.purity_acts
  add column if not exists source_lang text not null default 'es',
  add column if not exists translations jsonb not null default '{}'::jsonb;

alter table public.purity_comments
  add column if not exists source_lang text not null default 'es',
  add column if not exists translations jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.purity_acts'::regclass
      and conname = 'purity_acts_source_lang_check'
  ) then
    alter table public.purity_acts
      add constraint purity_acts_source_lang_check
      check (source_lang in ('es', 'en', 'fr', 'pt'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.purity_comments'::regclass
      and conname = 'purity_comments_source_lang_check'
  ) then
    alter table public.purity_comments
      add constraint purity_comments_source_lang_check
      check (source_lang in ('es', 'en', 'fr', 'pt'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.purity_acts'::regclass
      and conname = 'purity_acts_translations_object_check'
  ) then
    alter table public.purity_acts
      add constraint purity_acts_translations_object_check
      check (jsonb_typeof(translations) = 'object');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.purity_comments'::regclass
      and conname = 'purity_comments_translations_object_check'
  ) then
    alter table public.purity_comments
      add constraint purity_comments_translations_object_check
      check (jsonb_typeof(translations) = 'object');
  end if;
end
$$;

revoke update on public.purity_acts from anon, authenticated;
revoke update on public.purity_comments from anon, authenticated;
grant update (translations) on public.purity_acts to anon, authenticated;
grant update (translations) on public.purity_comments to anon, authenticated;

drop policy if exists "Only act translations can be refreshed" on public.purity_acts;
create policy "Only act translations can be refreshed"
  on public.purity_acts for update to anon, authenticated
  using (true)
  with check (
    jsonb_typeof(translations) = 'object'
    and translations->>source_lang = caption
    and (translations - array['es', 'en', 'fr', 'pt', 'locations']::text[]) = '{}'::jsonb
    and (
      not (translations ? 'locations')
      or (
        jsonb_typeof(translations->'locations') = 'object'
        and ((translations->'locations') - array['es', 'en', 'fr', 'pt']::text[]) = '{}'::jsonb
        and not exists (
          select 1 from jsonb_each(
            case when jsonb_typeof(translations->'locations') = 'object'
              then translations->'locations' else '{}'::jsonb end
          ) as location_entry(key, value)
          where jsonb_typeof(value) <> 'string'
            or char_length(trim(value #>> '{}')) not between 1 and 160
        )
      )
    )
    and not exists (
      select 1 from jsonb_each(translations) as entry(key, value)
      where case when key = 'locations' then false
        else jsonb_typeof(value) <> 'string' or char_length(trim(value #>> '{}')) not between 1 and 560
      end
    )
  );

drop policy if exists "Only comment translations can be refreshed" on public.purity_comments;
create policy "Only comment translations can be refreshed"
  on public.purity_comments for update to anon, authenticated
  using (true)
  with check (
    jsonb_typeof(translations) = 'object'
    and translations->>source_lang = body
    and (translations - array['es', 'en', 'fr', 'pt']::text[]) = '{}'::jsonb
    and not exists (
      select 1 from jsonb_each(translations) as entry(key, value)
      where jsonb_typeof(value) <> 'string'
        or char_length(trim(value #>> '{}')) not between 1 and 560
    )
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'purity_acts'
  ) then
    alter publication supabase_realtime add table public.purity_acts;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'purity_comments'
  ) then
    alter publication supabase_realtime add table public.purity_comments;
  end if;
end
$$;
