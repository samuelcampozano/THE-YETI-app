create table if not exists public.purity_comments (
  id uuid primary key default gen_random_uuid(),
  act_id uuid not null references public.purity_acts(id) on delete cascade,
  author_name text not null check (char_length(trim(author_name)) between 1 and 28),
  author_color text not null default '#0EA5E9',
  body text not null check (char_length(trim(body)) > 0 and char_length(body) <= 280),
  created_at timestamptz not null default now()
);

create index if not exists purity_comments_act_created_at_idx
  on public.purity_comments (act_id, created_at asc, id asc);

alter table public.purity_comments enable row level security;

revoke all on table public.purity_comments from anon, authenticated;
grant select, insert on table public.purity_comments to anon, authenticated;

drop policy if exists "Purity comments are readable" on public.purity_comments;
create policy "Purity comments are readable"
  on public.purity_comments for select to anon, authenticated
  using (true);

drop policy if exists "Anyone can add a purity comment" on public.purity_comments;
create policy "Anyone can add a purity comment"
  on public.purity_comments for insert to anon, authenticated
  with check (
    char_length(trim(author_name)) between 1 and 28
    and char_length(trim(body)) > 0
    and char_length(body) <= 280
  );

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'purity_comments'
  ) then
    alter publication supabase_realtime add table public.purity_comments;
  end if;
end
$$;
