create table if not exists public.purity_acts (
  id uuid primary key default gen_random_uuid(),
  author_name text not null,
  author_color text not null default '#0EA5E9',
  category text not null check (category in ('clean_water', 'beach_street', 'zero_waste', 'good_deed')),
  caption text not null,
  location text,
  image_url text not null,
  upvotes integer not null default 0 check (upvotes >= 0),
  wallet_address text,
  walrus_blob_id text,
  sui_tx_digest text,
  created_at timestamptz not null default now(),
  constraint purity_acts_author_name_nonempty check (length(trim(author_name)) > 0),
  constraint purity_acts_caption_nonempty check (length(trim(caption)) > 0),
  constraint purity_acts_image_url_nonempty check (length(trim(image_url)) > 0)
);

create index if not exists purity_acts_created_at_id_idx
  on public.purity_acts (created_at desc, id desc);
create index if not exists purity_acts_category_created_at_idx
  on public.purity_acts (category, created_at desc, id desc);

alter table public.purity_acts enable row level security;

drop policy if exists "Purity acts are readable by everyone" on public.purity_acts;
create policy "Purity acts are readable by everyone"
  on public.purity_acts for select to anon, authenticated using (true);

drop policy if exists "Anyone can share a purity act" on public.purity_acts;
create policy "Anyone can share a purity act"
  on public.purity_acts for insert to anon, authenticated
  with check (
    length(trim(author_name)) > 0
    and length(trim(caption)) > 0
    and length(trim(image_url)) > 0
  );

grant select, insert on public.purity_acts to anon, authenticated;
grant usage on schema public to anon, authenticated;

create or replace function public.increment_purity_upvote(act_id uuid)
returns integer
language sql
security definer
set search_path = pg_catalog, public
as $$
  update public.purity_acts
  set upvotes = upvotes + 1
  where id = act_id
  returning upvotes;
$$;

revoke all on function public.increment_purity_upvote(uuid) from public;
grant execute on function public.increment_purity_upvote(uuid) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('purity-photos', 'purity-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Public URLs read from a public bucket bypass object SELECT checks, but this policy also permits listing.
drop policy if exists "Purity photos are readable" on storage.objects;
create policy "Purity photos are readable"
  on storage.objects for select to anon, authenticated using (bucket_id = 'purity-photos');

drop policy if exists "Anyone can upload purity photos" on storage.objects;
create policy "Anyone can upload purity photos"
  on storage.objects for insert to anon, authenticated with check (bucket_id = 'purity-photos');

drop policy if exists "Anyone can replace purity photos" on storage.objects;
create policy "Anyone can replace purity photos"
  on storage.objects for update to anon, authenticated
  using (bucket_id = 'purity-photos')
  with check (bucket_id = 'purity-photos');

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
end
$$;
