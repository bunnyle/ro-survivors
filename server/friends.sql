begin;

create table public.ro_game_friendships (
  player_a uuid not null references public.ro_player_profiles (owner_id) on delete cascade,
  player_b uuid not null references public.ro_player_profiles (owner_id) on delete cascade,
  requested_by uuid not null,
  request_id uuid not null unique default gen_random_uuid(),
  requested_at timestamptz not null default statement_timestamp(),
  accepted_at timestamptz,
  primary key (player_a, player_b),
  check (player_a < player_b and requested_by in (player_a, player_b))
);

create index on public.ro_game_friendships (player_b);
alter table public.ro_game_friendships enable row level security;
revoke all on public.ro_game_friendships from public, anon, authenticated;

create function public.ro_friend_actor()
returns uuid
language plpgsql stable
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or auth.jwt() ->> 'is_anonymous' = 'true' then
    raise exception 'Authenticated player required' using errcode = '42501';
  end if;
  return actor;
end;
$$;

create function public.ro_friend_snapshot()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with session as materialized (select public.ro_friend_actor() as actor),
  contacts as (
    select f.request_id, f.requested_at, p.handle,
      case when f.accepted_at is not null then 'friend'
           when f.requested_by = s.actor then 'outgoing'
           else 'incoming' end as status
    from session s
    join public.ro_game_friendships f on s.actor in (f.player_a, f.player_b)
    join public.ro_player_profiles p on p.owner_id =
      case when f.player_a = s.actor then f.player_b else f.player_a end
  )
  select pg_catalog.jsonb_build_object(
    'player_id', (select p.handle from public.ro_player_profiles p, session s where p.owner_id = s.actor),
    'contacts', coalesce(
      (select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('request_id', c.request_id, 'handle', c.handle, 'status', c.status)
        order by c.handle collate "C", c.requested_at
      ) from contacts c),
      '[]'::jsonb
    )
  );
$$;

create function public.ro_find_friend(player_handle text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with session as materialized (select public.ro_friend_actor() as actor)
  select pg_catalog.jsonb_build_object('handle', p.handle, 'status',
    case when p.owner_id = s.actor then 'self'
         when f.request_id is null then 'available'
         when f.accepted_at is not null then 'friend'
         when f.requested_by = s.actor then 'outgoing'
         else 'incoming' end)
  from session s
  join public.ro_player_profiles caller on caller.owner_id = s.actor
  join public.ro_player_profiles p on p.handle = pg_catalog.lower(pg_catalog.btrim(player_handle) collate "C")
  left join public.ro_game_friendships f
    on f.player_a = least(s.actor, p.owner_id) and f.player_b = greatest(s.actor, p.owner_id);
$$;

create function public.ro_request_friend(player_handle text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  actor uuid := public.ro_friend_actor();
  peer uuid;
  requested record;
begin
  if not exists (select 1 from public.ro_player_profiles where owner_id = actor) then
    return 'profile_required';
  end if;

  select owner_id into peer from public.ro_player_profiles
  where handle = pg_catalog.lower(pg_catalog.btrim(player_handle) collate "C");
  if not found then return 'missing'; end if;
  if peer = actor then return 'self'; end if;

  insert into public.ro_game_friendships as f (player_a, player_b, requested_by)
  values (least(actor, peer), greatest(actor, peer), actor)
  on conflict (player_a, player_b) do update set requested_by = f.requested_by
  returning f.requested_by, f.accepted_at into requested;

  if requested.accepted_at is not null then return 'friend'; end if;
  if requested.requested_by = actor then return 'outgoing'; end if;
  return 'incoming';
end;
$$;

create function public.ro_change_friend(request_id_to_change uuid, friend_action text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  actor uuid := public.ro_friend_actor();
begin
  if friend_action = 'accept' then
    update public.ro_game_friendships
    set accepted_at = pg_catalog.statement_timestamp()
    where request_id = request_id_to_change
      and actor in (player_a, player_b)
      and requested_by <> actor
      and accepted_at is null;
  else
    delete from public.ro_game_friendships
    where request_id = request_id_to_change
      and actor in (player_a, player_b)
      and (
        (friend_action = 'reject' and requested_by <> actor and accepted_at is null)
        or (friend_action = 'cancel' and requested_by = actor and accepted_at is null)
        or (friend_action = 'remove' and accepted_at is not null)
      );
  end if;
  return found;
end;
$$;

revoke all on function public.ro_friend_actor() from public, anon, authenticated;
revoke all on function public.ro_friend_snapshot() from public, anon, authenticated;
revoke all on function public.ro_find_friend(text) from public, anon, authenticated;
revoke all on function public.ro_request_friend(text) from public, anon, authenticated;
revoke all on function public.ro_change_friend(uuid, text) from public, anon, authenticated;
grant execute on function public.ro_friend_snapshot(), public.ro_find_friend(text),
  public.ro_request_friend(text), public.ro_change_friend(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
