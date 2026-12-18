begin;

create table public.ro_player_profiles (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  handle text not null unique check (handle collate "C" ~ '^[a-z0-9_]{3,20}$')
);

alter table public.ro_player_profiles enable row level security;
revoke all on public.ro_player_profiles from public, anon, authenticated;
grant select, insert (handle) on public.ro_player_profiles to authenticated;

create policy ro_player_profile_owner on public.ro_player_profiles for all to authenticated
  using (owner_id = (select auth.uid()) and (select auth.jwt()) ->> 'is_anonymous' is distinct from 'true')
  with check (owner_id = (select auth.uid()) and (select auth.jwt()) ->> 'is_anonymous' is distinct from 'true');

notify pgrst, 'reload schema';
commit;
