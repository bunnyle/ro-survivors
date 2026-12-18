-- Apply after friends.sql, cloud-handoff.sql and game-security.sql.
-- A new town visit gets an opaque reference. No account ID or player handle
-- needs to be advertised to other clients in public Realtime presence.
begin;
set local lock_timeout = '3s';

create table if not exists ro_guard.town_contacts (
  owner_id uuid primary key references public.ro_cloud_leases(owner_id) on delete cascade,
  lease_id uuid not null,
  peer_id uuid not null,
  contact uuid not null unique default gen_random_uuid()
);
revoke all on ro_guard.town_contacts from public, anon, authenticated;

create or replace function public.ro_town_contact(p_peer uuid, p_leave boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.ro_cloud_actor();
  ticket uuid;
begin
  if p_leave then
    delete from ro_guard.town_contacts c using public.ro_cloud_leases l
      where c.owner_id=actor and c.peer_id=p_peer and l.owner_id=actor
        and l.lease_id=c.lease_id and l.session_id=(auth.jwt()->>'session_id')::uuid;
    return null;
  end if;
  insert into ro_guard.town_contacts as c (owner_id,lease_id,peer_id)
    select l.owner_id,l.lease_id,p_peer from public.ro_cloud_leases l
    join public.ro_player_profiles p using(owner_id)
    where l.owner_id=actor and l.session_id=(auth.jwt()->>'session_id')::uuid
      and l.expires_at>clock_timestamp() and p_peer is not null
    for update of l
  on conflict (owner_id) do update set
    peer_id=excluded.peer_id, lease_id=excluded.lease_id,
    contact=case when c.peer_id=excluded.peer_id and c.lease_id=excluded.lease_id
                 then c.contact else gen_random_uuid() end
  returning contact into ticket;
  return ticket;
end;
$$;

-- A read and a click both resolve the peer again against the live play lease.
-- Reuse the existing friend RPCs and their invitation quota and uniqueness rules.
create or replace function public.ro_town_friend(p_peer uuid, p_contact uuid, p_send boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.ro_cloud_actor();
  target text;
  state text;
begin
  if not exists(select from public.ro_cloud_leases l join public.ro_player_profiles p using(owner_id)
    where l.owner_id=actor and l.session_id=(auth.jwt()->>'session_id')::uuid
      and l.expires_at>clock_timestamp()) then
    return 'profile_required';
  end if;
  select p.handle into target from ro_guard.town_contacts c
    join public.ro_cloud_leases l using(owner_id,lease_id)
    join public.ro_player_profiles p using(owner_id)
    where c.contact=p_contact and c.peer_id=p_peer and l.expires_at>clock_timestamp();
  if target is null then return 'missing'; end if;
  state := public.ro_find_friend(target)->>'status';
  if p_send and state='available' then return public.ro_request_friend(target); end if;
  return coalesce(state,'missing');
end;
$$;

revoke all on function public.ro_town_contact(uuid,boolean), public.ro_town_friend(uuid,uuid,boolean)
  from public, anon, authenticated;
grant execute on function public.ro_town_contact(uuid,boolean), public.ro_town_friend(uuid,uuid,boolean)
  to authenticated;
-- Reuse the private device channel. Send only to an active town visit.
-- Invitations remain in ro_game_friendships if the recipient is disconnected.
create or replace function ro_guard.town_friend_notice() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  pair public.ro_game_friendships%rowtype;
  recipient uuid;
  kind text;
  notice jsonb;
begin
  if tg_op='DELETE' then
    pair := old;
    kind := case when old.accepted_at is not null then 'removed'
      when old.requested_by=actor then 'cancelled' else 'rejected' end;
  elsif tg_op='INSERT' then
    pair := new;
    kind := 'incoming';
  else
    if old.accepted_at is not null or new.accepted_at is null then return null; end if;
    pair := new;
    kind := 'accepted';
  end if;
  if actor is null or actor not in (pair.player_a,pair.player_b) then return null; end if;
  recipient := case when actor=pair.player_a then pair.player_b else pair.player_a end;
  select jsonb_build_object('kind',kind,'request',pair.request_id,
      'handle',p.handle,'peer',sender.peer_id,'to',dest.peer_id)
    into notice from ro_guard.town_contacts dest
    join public.ro_cloud_leases l using(owner_id,lease_id)
    join public.ro_player_profiles p on p.owner_id=actor
    left join ro_guard.town_contacts sender on sender.owner_id=actor
    where dest.owner_id=recipient and l.expires_at>clock_timestamp();
  if found then
    perform realtime.send(notice,'friend','ro-play:'||recipient::text,true);
  end if;
  return null;
end;
$$;

revoke all on function ro_guard.town_friend_notice() from public, anon, authenticated;
create or replace trigger ro_town_friend_notice after insert or update of accepted_at or delete
  on public.ro_game_friendships for each row execute function ro_guard.town_friend_notice();
notify pgrst, 'reload schema';
commit;
