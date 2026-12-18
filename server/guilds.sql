-- Apply after town-friends.sql. Membership, chat and the founding item never
-- travel with an exportable character save. Only the two RPCs are public.
begin;
set local lock_timeout = '3s';

create table ro_guard.guild_metal (
  owner_id uuid primary key references public.ro_player_profiles on delete cascade
);
create table ro_guard.guilds (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 16),
  emblem smallint not null check (emblem between 0 and 19),
  notice text not null default '' check (char_length(notice)<=120)
);
create unique index guild_name on ro_guard.guilds(lower(name));
create table ro_guard.guild_roles (
  guild_id uuid references ro_guard.guilds on delete cascade,
  rank smallint check (rank between 0 and 3),
  title text not null check (char_length(title) between 1 and 12),
  invite boolean not null, edit boolean not null, kick boolean not null,
  primary key (guild_id,rank),
  unique (guild_id,title)
);
create table ro_guard.guild_members (
  owner_id uuid primary key references public.ro_player_profiles on delete cascade,
  member_id uuid not null unique default gen_random_uuid(),
  guild_id uuid not null references ro_guard.guilds on delete cascade,
  rank smallint not null default 3,
  display boolean not null default false,
  joined_at timestamptz not null default clock_timestamp(),
  foreign key (guild_id,rank) references ro_guard.guild_roles
);
create unique index guild_master on ro_guard.guild_members(guild_id) where rank=0;
create index guild_roster on ro_guard.guild_members(guild_id,rank);
create table ro_guard.guild_requests (
  id uuid primary key default gen_random_uuid(),
  guild_id uuid not null references ro_guard.guilds on delete cascade,
  candidate uuid not null references public.ro_player_profiles on delete cascade,
  -- A null sponsor means an application from the candidate.
  sponsor uuid references ro_guard.guild_members(member_id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  unique(guild_id,candidate)
);
create index guild_inbox on ro_guard.guild_requests(candidate);
create table ro_guard.guild_messages (
  id bigint generated always as identity primary key,
  guild_id uuid not null references ro_guard.guilds on delete cascade,
  sender text not null,
  body text not null check (char_length(body) between 1 and 160),
  sent_at timestamptz not null default clock_timestamp()
);
create index guild_log on ro_guard.guild_messages(guild_id,id desc);
revoke all on ro_guard.guild_metal, ro_guard.guilds, ro_guard.guild_roles,
  ro_guard.guild_members, ro_guard.guild_requests, ro_guard.guild_messages from public, anon, authenticated;

-- If the Auth account itself is deleted, pass leadership to the most senior
-- remaining member. Normal departures require explicit transfer.
create function ro_guard.guild_succession() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.rank=0 and exists(select from ro_guard.guilds where id=old.guild_id) then
    update ro_guard.guild_members set rank=0 where member_id=(
      select member_id from ro_guard.guild_members where guild_id=old.guild_id
      order by rank,joined_at,member_id limit 1);
    if not found then delete from ro_guard.guilds where id=old.guild_id; end if;
  end if;
  return null;
end;
$$;
create trigger guild_succession after delete on ro_guard.guild_members
  for each row execute function ro_guard.guild_succession();

create function ro_guard.guild_actor() returns uuid
language plpgsql set search_path='' as $$
declare actor uuid := public.ro_cloud_actor();
begin
  perform from public.ro_cloud_leases l where l.owner_id=actor
    and l.session_id=(auth.jwt()->>'session_id')::uuid and l.expires_at>clock_timestamp() for share;
  if not found then raise exception 'lease_required' using errcode='42501'; end if;
  return actor;
end;
$$;

create function public.ro_guild_snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := ro_guard.guild_actor();
  me ro_guard.guild_members%rowtype;
  info jsonb;
  roster jsonb;
  history jsonb;
  requests jsonb;
begin
  select * into me from ro_guard.guild_members where owner_id=actor;
  if found then
    -- Recheck this exact membership after taking the same lock as mutations.
    perform from ro_guard.guilds where id=me.guild_id for share;
    select * into me from ro_guard.guild_members m where m.member_id=me.member_id;
  end if;
  if me.member_id is not null then
    select jsonb_agg(jsonb_build_object('member_id',m.member_id,'rank',m.rank,'handle',p.handle,
      'online',coalesce(l.expires_at>clock_timestamp(),false)) order by m.rank,m.joined_at)
      into roster from ro_guard.guild_members m join public.ro_player_profiles p using(owner_id)
      left join public.ro_cloud_leases l using(owner_id) where m.guild_id=me.guild_id;
    select jsonb_agg(jsonb_build_object('id',id::text,'sender',sender,'body',body,'at',sent_at) order by id)
      into history from ro_guard.guild_messages where guild_id=me.guild_id and sent_at>=me.joined_at;
    select jsonb_build_object('name',g.name,'emblem',g.emblem,'notice',g.notice,
      'display',me.display,'member_id',me.member_id,'rank',me.rank,'members',roster,
      'messages',coalesce(history,'[]'::jsonb),
      'roles',(select jsonb_agg(to_jsonb(r)-'guild_id' order by r.rank)
        from ro_guard.guild_roles r where r.guild_id=g.id))
      into info from ro_guard.guilds g where g.id=me.guild_id;
  end if;
  select jsonb_agg(jsonb_build_object('id',q.id,'name',g.name,'emblem',g.emblem,
    'handle',p.handle,'application',q.sponsor is null) order by q.created_at desc)
    into requests from ro_guard.guild_requests q join ro_guard.guilds g on g.id=q.guild_id
    join public.ro_player_profiles p on p.owner_id=q.candidate
    where (me.member_id is null and q.candidate=actor)
       or (q.guild_id=me.guild_id and exists(select from ro_guard.guild_roles r
          where r.guild_id=me.guild_id and r.rank=me.rank and r.invite));
  return jsonb_build_object('player_id',(select handle from public.ro_player_profiles where owner_id=actor),
    'metal',exists(select from ro_guard.guild_metal where owner_id=actor),
    'guild',info,'requests',coalesce(requests,'[]'::jsonb));
end;
$$;

-- Push invalidations only. Never put chat, player handles or invitations on
-- public town presence. Every actual read is authorized again by snapshot.
create function ro_guard.guild_notice(recipient uuid, kind text) returns void
language plpgsql set search_path='' as $$
begin
  if exists(select from public.ro_cloud_leases where owner_id=recipient and expires_at>clock_timestamp()) then
    perform realtime.send(jsonb_build_object('kind',kind),'guild','ro-play:'||recipient::text,true);
  end if;
end;
$$;

create function public.ro_guild_action(p_action text, p_data jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := ro_guard.guild_actor();
  handle text;
  gid uuid;
  target uuid;
  recipient uuid;
  me ro_guard.guild_members%rowtype;
  other ro_guard.guild_members%rowtype;
  rights ro_guard.guild_roles%rowtype;
  req ro_guard.guild_requests%rowtype;
  val text := btrim(p_data->>'value');
  badge integer := (p_data->>'emblem')::integer;
  slot integer := (p_data->>'rank')::integer;
begin
  select p.handle into handle from public.ro_player_profiles p where p.owner_id=actor for no key update;
  if not found then return 'profile_required'; end if;
  if val ~ '[[:cntrl:]]' or val ~ U&'[\200B-\200F\202A-\202E\2066-\2069]' then return 'invalid'; end if;
  if p_action in ('claim','create','apply') then
    if exists(select from ro_guard.guild_members where owner_id=actor) then return 'already_joined'; end if;
    if p_action='claim' then
      if not exists(select from ro_guard.town_contacts c join public.ro_cloud_leases l using(owner_id,lease_id)
        where c.owner_id=actor and c.contact=(p_data->>'contact')::uuid) then return 'town_required'; end if;
      insert into ro_guard.guild_metal values(actor) on conflict do nothing;
      return 'ok';
    end if;
    if val is null or char_length(val) not between 2 and 16 then return 'invalid'; end if;
    if p_action='create' then
      if badge is null or badge not between 0 and 19 then return 'invalid'; end if;
      if not exists(select from ro_guard.guild_metal where owner_id=actor) then return 'metal_required'; end if;
      insert into ro_guard.guilds(name,emblem) values(val,badge) on conflict do nothing returning id into gid;
      if not found then return 'name_taken'; end if;
      delete from ro_guard.guild_metal where owner_id=actor;
      insert into ro_guard.guild_roles values
        (gid,0,'會長',true,true,true),(gid,1,'副會長',true,true,true),
        (gid,2,'招募官',true,false,false),(gid,3,'會員',false,false,false);
      insert into ro_guard.guild_members(owner_id,guild_id,rank) values(actor,gid,0);
      delete from ro_guard.guild_requests where candidate=actor;
      return 'ok';
    end if;
    select id into gid from ro_guard.guilds where lower(name)=lower(val) for update;
    if not found then return 'missing'; end if;
    target := actor;
  elsif p_action in ('accept','decline','cancel') then
    -- Lock the applicant before locking the guild. Two officers may try to
    -- accept different applications from the same account at the same time.
    if p_action='accept' then
      perform from public.ro_player_profiles p join ro_guard.guild_requests q on q.candidate=p.owner_id
        where q.id=(p_data->>'request')::uuid for no key update of p;
    end if;
    select g.id into gid from ro_guard.guilds g join ro_guard.guild_requests q on q.guild_id=g.id
      where q.id=(p_data->>'request')::uuid for update of g;
    if not found then return 'changed'; end if;
    select * into req from ro_guard.guild_requests where id=(p_data->>'request')::uuid for update;
    if not found then return 'changed'; end if;
    select * into me from ro_guard.guild_members where owner_id=actor;
    if req.candidate=actor then
      if (p_action='cancel')<>(req.sponsor is null) then return 'denied'; end if;
    elsif me.guild_id is distinct from gid or (p_action='cancel')<>(req.sponsor is not null)
      or not exists(select from ro_guard.guild_roles where guild_id=gid and rank=me.rank and invite)
    then return 'denied'; end if;
    target := req.candidate;
    if p_action='accept' then
      if (select count(*) from ro_guard.guild_members where guild_id=gid)>=12 then return 'full'; end if;
      insert into ro_guard.guild_members(owner_id,guild_id) values(target,gid) on conflict do nothing;
      if not found then return 'already_joined'; end if;
      delete from ro_guard.guild_requests where candidate=target;
    else
      delete from ro_guard.guild_requests where id=req.id;
    end if;
  else
    -- Pin every privileged operation to the membership shown in the UI.
    select g.id into gid from ro_guard.guilds g join ro_guard.guild_members m on m.guild_id=g.id
      where m.owner_id=actor and m.member_id=(p_data->>'member_id')::uuid for update of g;
    select * into me from ro_guard.guild_members where owner_id=actor and guild_id=gid;
    if not found or me.member_id is distinct from (p_data->>'member_id')::uuid then return 'changed'; end if;
    select * into strict rights from ro_guard.guild_roles where guild_id=gid and rank=me.rank;
    case p_action
      when 'chat' then
        if val is null or char_length(val) not between 1 and 160 then return 'invalid'; end if;
        perform ro_guard.charge(actor,'guild_chat',1,5,30);
        insert into ro_guard.guild_messages(guild_id,sender,body) values(gid,handle,val);
        delete from ro_guard.guild_messages where guild_id=gid and id <= (
          select id from ro_guard.guild_messages where guild_id=gid order by id desc offset 50 limit 1);
      when 'invite' then
        if not rights.invite then return 'denied'; end if;
        if p_data ? 'contact' then
          select c.owner_id into target from ro_guard.town_contacts c
            join public.ro_cloud_leases l using(owner_id,lease_id)
            where c.peer_id=(p_data->>'peer')::uuid and c.contact=(p_data->>'contact')::uuid
              and l.expires_at>clock_timestamp();
        else
          select p.owner_id into target from public.ro_player_profiles p where p.handle=lower(val);
        end if;
        if target is null then return 'missing'; end if;
        if exists(select from ro_guard.guild_members where owner_id=target) then return 'already_joined'; end if;
      when 'notice' then
        if not rights.edit then return 'denied'; end if;
        if val is null or char_length(val)>120 then return 'invalid'; end if;
        update ro_guard.guilds set notice=val where id=gid;
      when 'display' then
        if jsonb_typeof(p_data->'display') is distinct from 'boolean' then return 'invalid'; end if;
        update ro_guard.guild_members set display=(p_data->>'display')::boolean where owner_id=actor;
        return 'ok';
      when 'emblem' then
        if me.rank<>0 then return 'denied'; end if;
        if badge is null or badge not between 0 and 19 then return 'invalid'; end if;
        update ro_guard.guilds set emblem=badge where id=gid;
      when 'role' then
        if me.rank<>0 then return 'denied'; end if;
        if slot is null or slot not between 0 and 3 or val is null or char_length(val) not between 1 and 12
          or exists(select from ro_guard.guild_roles where guild_id=gid and title=val and rank<>slot)
          then return 'invalid'; end if;
        update ro_guard.guild_roles set title=val, invite=slot=0 or coalesce((p_data->>'invite')::boolean,false),
          edit=slot=0 or coalesce((p_data->>'edit')::boolean,false),
          kick=slot=0 or (slot<3 and coalesce((p_data->>'kick')::boolean,false))
          where guild_id=gid and rank=slot;
      when 'assign','kick','transfer' then
        select * into other from ro_guard.guild_members where guild_id=gid and member_id=(p_data->>'target')::uuid;
        if not found then return 'changed'; end if;
        if me.rank>=other.rank then return 'denied'; end if;
        target := other.owner_id;
        if p_action='kick' and rights.kick then
          delete from ro_guard.guild_members where owner_id=target;
        elsif p_action='assign' and me.rank=0 and slot between 1 and 3 then
          update ro_guard.guild_members set rank=slot where owner_id=target;
        elsif p_action='transfer' and me.rank=0 then
          update ro_guard.guild_members set rank=other.rank where owner_id=actor;
          update ro_guard.guild_members set rank=0 where owner_id=target;
        else return 'denied'; end if;
      when 'leave' then
        if me.rank=0 then return 'transfer_required'; end if;
        delete from ro_guard.guild_members where owner_id=actor;
      when 'dissolve' then
        if me.rank<>0 then return 'denied'; end if;
        if exists(select from ro_guard.guild_members where guild_id=gid and owner_id<>actor)
          then return 'transfer_required'; end if;
        delete from ro_guard.guilds where id=gid and name=val;
        if not found then return 'invalid'; end if;
      else return 'invalid';
    end case;
  end if;

  if p_action in ('invite','apply') then
    if (select count(*) from ro_guard.guild_members where guild_id=gid)>=12 then return 'full'; end if;
    insert into ro_guard.guild_requests(guild_id,candidate,sponsor) values(gid,target,me.member_id)
      on conflict do nothing;
    if not found then return 'pending'; end if;
    perform ro_guard.charge(actor,'invite',1,10,2);
  end if;
  for recipient in
    select owner_id from ro_guard.guild_members where guild_id=gid and owner_id<>actor
    union select target where target is not null and target<>actor
  loop
    perform ro_guard.guild_notice(recipient,p_action);
  end loop;
  return 'ok';
end;
$$;

revoke all on function ro_guard.guild_actor(),ro_guard.guild_succession(),ro_guard.guild_notice(uuid,text),
  public.ro_guild_snapshot(),public.ro_guild_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.ro_guild_snapshot(),public.ro_guild_action(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
