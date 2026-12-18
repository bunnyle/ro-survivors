-- Apply after town-friends.sql. The play lease is the online heartbeat.
-- No permanent identifiers or friend activity are added to public town presence.
begin;
set local lock_timeout = '3s';

create table if not exists ro_guard.friend_presence (
  owner_id uuid primary key references public.ro_cloud_leases(owner_id) on delete cascade,
  lease_id uuid not null,
  peer uuid not null,
  public_key text not null check (public_key collate "C" ~ '^[A-Za-z0-9_-]{87}$'),
  place text not null check (place in ('select','plaza','town','battle','party','pvp','menu')),
  character_name text check (length(character_name) between 1 and 24 and character_name !~ '[[:cntrl:]]'),
  appearance jsonb check (jsonb_typeof(appearance)='object' and octet_length(appearance::text)<=512)
);
revoke all on ro_guard.friend_presence from public, anon, authenticated;

create or replace function public.ro_friend_presence(
  p_lease uuid, p_peer uuid, p_key text, p_place text, p_name text, p_look jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.ro_cloud_actor();
begin
  perform 1 from public.ro_cloud_leases l join public.ro_player_profiles p using(owner_id)
    where l.owner_id=actor and l.session_id=(auth.jwt()->>'session_id')::uuid
      and l.lease_id=p_lease and l.expires_at>clock_timestamp() for update of l;
  if not found then return false; end if;
  if p_place is null then
    delete from ro_guard.friend_presence where owner_id=actor and peer=p_peer;
    return true;
  end if;
  if p_peer is distinct from substr(encode(sha256(convert_to('ro-town-whisper-key-v1:'||p_key,'UTF8')),'hex'),1,32)::uuid
    then raise exception 'Invalid friend key' using errcode='22023'; end if;
  insert into ro_guard.friend_presence values(actor,p_lease,p_peer,p_key,p_place,p_name,p_look)
    on conflict(owner_id) do update set lease_id=excluded.lease_id, peer=excluded.peer,
      public_key=excluded.public_key, place=excluded.place, character_name=excluded.character_name,
      appearance=excluded.appearance;
  return true;
end;
$$;

-- Use the same active-session filter for list reads and encrypted deliveries.
create or replace view ro_guard.live_friends as
  select f.* from ro_guard.friend_presence f join public.ro_cloud_leases l using(owner_id,lease_id)
    where l.expires_at > statement_timestamp();
revoke all on ro_guard.live_friends from public, anon, authenticated;

create or replace function public.ro_friend_snapshot()
returns jsonb language sql stable security definer set search_path = '' as $$
  with session as materialized (select public.ro_friend_actor() as actor),
  contacts as (
    select f.request_id, f.requested_at, p.handle,
      case when f.accepted_at is not null then 'friend'
           when f.requested_by = s.actor then 'outgoing' else 'incoming' end as status,
      case when live.peer is not null then jsonb_build_object(
        'id',live.peer,'key',live.public_key,'name',live.character_name,'place',live.place,
        'peer',town.peer_id,'ticket',town.contact) end as presence
    from session s
    join public.ro_game_friendships f on s.actor in (f.player_a, f.player_b)
    join public.ro_player_profiles p on p.owner_id =
      case when f.player_a = s.actor then f.player_b else f.player_a end
    left join ro_guard.live_friends live on f.accepted_at is not null and live.owner_id=p.owner_id
    left join ro_guard.town_contacts town on live.place='town' and town.owner_id=live.owner_id
      and town.lease_id=live.lease_id
  )
  select jsonb_build_object(
    'player_id', (select p.handle from public.ro_player_profiles p, session s where p.owner_id = s.actor),
    'contacts', coalesce((select jsonb_agg(
      jsonb_build_object('request_id',c.request_id,'handle',c.handle,'status',c.status)
        || case when c.status='friend' then jsonb_build_object('presence',c.presence) else '{}'::jsonb end
      order by c.handle collate "C", c.requested_at) from contacts c), '[]'::jsonb)
  );
$$;

-- Private account inbox. Resolve both ends on every packet, including replies.
-- Only the recipient can decrypt the whisper, room code or equipment snapshot.
create or replace function public.ro_friend_packet(p_lease uuid,p_request uuid,p_packet jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.ro_cloud_actor();
  target uuid;
  sender jsonb;
begin
  if jsonb_typeof(p_packet) is distinct from 'object' or octet_length(p_packet::text)>51000
    or (p_packet->>'kind') is null or (p_packet->>'kind') not in
      ('message','ack','inspect','inspect-ack','party','party-ack') then return false; end if;
  select dest.owner_id,jsonb_build_object('kind','packet','request',f.request_id,'handle',p.handle,
    'name',src.character_name,'key',src.public_key,'look',case when p_packet->>'kind'='inspect' then src.appearance end,
    'packet',jsonb_build_object('kind',p_packet->>'kind','from',src.peer,'to',dest.peer,
      'messageId',p_packet->>'messageId','iv',p_packet->>'iv','body',p_packet->>'body'))
    into target,sender
    from public.ro_game_friendships f
    join ro_guard.live_friends src on src.owner_id=actor
    join public.ro_cloud_leases l on l.owner_id=actor and l.lease_id=src.lease_id
    join public.ro_player_profiles p on p.owner_id=actor
    join ro_guard.live_friends dest on dest.owner_id=case when f.player_a=actor then f.player_b else f.player_a end
    where f.request_id=p_request and f.accepted_at is not null and actor in (f.player_a,f.player_b)
      and l.session_id=(auth.jwt()->>'session_id')::uuid and l.lease_id=p_lease
      and src.peer::text=p_packet->>'from' and dest.peer::text=p_packet->>'to'
      and (p_packet->>'kind'<>'party' or dest.place in ('select','plaza','town'));
  if not found then return false; end if;
  perform realtime.send(sender,'friend','ro-play:'||target::text,true);
  return true;
end;
$$;

revoke all on function public.ro_friend_presence(uuid,uuid,text,text,text,jsonb),
  public.ro_friend_packet(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ro_friend_presence(uuid,uuid,text,text,text,jsonb),
  public.ro_friend_packet(uuid,uuid,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
