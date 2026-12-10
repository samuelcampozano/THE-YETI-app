do $$
declare
  candidate record;
begin
  for candidate in
    select schemaname, tablename, policyname
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename in ('purity_acts', 'purity_comments')
      and cmd = 'INSERT'
      and roles && array['public', 'anon', 'authenticated']::name[]
  loop
    execute pg_catalog.format(
      'drop policy if exists %I on %I.%I',
      candidate.policyname,
      candidate.schemaname,
      candidate.tablename
    );
  end loop;

  for candidate in
    select schemaname, tablename, policyname
    from pg_catalog.pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and cmd in ('INSERT', 'UPDATE')
      and roles && array['public', 'anon', 'authenticated']::name[]
      and (
        coalesce(qual, '') ilike '%purity-photos%'
        or coalesce(with_check, '') ilike '%purity-photos%'
      )
  loop
    execute pg_catalog.format(
      'drop policy if exists %I on %I.%I',
      candidate.policyname,
      candidate.schemaname,
      candidate.tablename
    );
  end loop;
end
$$;

revoke insert on table public.purity_acts, public.purity_comments from public, anon, authenticated;

grant select on table public.purity_acts, public.purity_comments to anon, authenticated;
grant select on table storage.objects to anon, authenticated;
grant execute on function public.increment_purity_upvote(uuid) to anon, authenticated;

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
