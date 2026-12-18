begin;

create table public.ro_cloud_saves (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default statement_timestamp(),
  save jsonb not null,
  constraint ro_cloud_save_format check ((
    save ->> 'format' = 'ro-survivors-save'
    and save -> 'version' = '1'::jsonb
    and jsonb_typeof(save -> 'data' -> 'ro-survivors.characters.v1') = 'array'
    and octet_length(save::text) <= 16777216
  ) is true)
);

alter table public.ro_cloud_saves enable row level security;
revoke all on public.ro_cloud_saves from public, anon, authenticated;
grant select, insert (owner_id, save), update (save) on public.ro_cloud_saves to authenticated;

create policy ro_cloud_save_owner on public.ro_cloud_saves for all to authenticated
  using (owner_id = (select auth.uid()) and (select auth.jwt()) ->> 'is_anonymous' is distinct from 'true')
  with check (owner_id = (select auth.uid()) and (select auth.jwt()) ->> 'is_anonymous' is distinct from 'true');

create function public.ro_cloud_save_set_revision()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.revision := gen_random_uuid();
  new.updated_at := statement_timestamp();
  return new;
end;
$$;

revoke all on function public.ro_cloud_save_set_revision() from public, anon, authenticated;

create trigger ro_cloud_save_set_revision before update on public.ro_cloud_saves
  for each row execute function public.ro_cloud_save_set_revision();

commit;
