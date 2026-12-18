-- Apply after guilds.sql. Issue a short-lived, single-use capability, never
-- a cloud session or an account ID. The battle service calls the second RPC.
begin;
set local lock_timeout = '3s';
create table ro_guard.war_passes (
  owner_id uuid primary key references public.ro_player_profiles on delete cascade,
  seat uuid not null unique default gen_random_uuid(),
  membership uuid not null,
  lease uuid not null,
  token uuid unique,
  expires_at timestamptz not null
);
revoke all on ro_guard.war_passes from public,anon,authenticated;

create function public.ro_guild_war_pass() returns uuid
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := ro_guard.guild_actor();
  pass uuid;
begin
  insert into ro_guard.war_passes(owner_id,membership,lease,token,expires_at)
    select actor,m.member_id,l.lease_id,gen_random_uuid(),clock_timestamp()+interval '15 seconds'
    from ro_guard.guild_members m join public.ro_cloud_leases l using(owner_id) where m.owner_id=actor
    on conflict(owner_id) do update set
      membership=excluded.membership, lease=excluded.lease,
      token=excluded.token, expires_at=excluded.expires_at
    returning token into pass;
  return pass;
end;
$$;

create function public.ro_redeem_guild_war_pass(p_token uuid) returns jsonb
language sql security definer set search_path='' as $$
  update ro_guard.war_passes w set token=null
  from ro_guard.guild_members m join ro_guard.guilds g on g.id=m.guild_id
    join public.ro_cloud_leases l on l.owner_id=m.owner_id
  where w.token=p_token and w.expires_at>clock_timestamp() and w.owner_id=m.owner_id
    and w.membership=m.member_id and w.lease=l.lease_id and l.expires_at>clock_timestamp()
  returning jsonb_build_object('seat',w.seat,'guild',g.id,'name',g.name,'emblem',g.emblem);
$$;
revoke all on function public.ro_guild_war_pass(),public.ro_redeem_guild_war_pass(uuid) from public,anon,authenticated;
grant execute on function public.ro_guild_war_pass() to authenticated;
grant execute on function public.ro_redeem_guild_war_pass(uuid) to anon;
notify pgrst,'reload schema';
commit;
