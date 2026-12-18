-- Run in a disposable database after server/town-friends.sql.
begin;
set local plpgsql.check_asserts = on;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  pa uuid := gen_random_uuid();
  pb uuid := gen_random_uuid();
  sa uuid := gen_random_uuid();
  sb uuid := gen_random_uuid();
  login_a text := jsonb_build_object('sub',a,'session_id',sa)::text;
  login_b text := jsonb_build_object('sub',b,'session_id',sb)::text;
  contact_a uuid;
  contact_b uuid;
  request_id uuid;
begin
  insert into auth.users(id) values(a),(b),(c);
  insert into public.ro_player_profiles(owner_id,handle) values(a,'town_alice'),(b,'town_bob');
  set local role authenticated;
  assert not has_function_privilege('anon','public.ro_town_friend(uuid,uuid,boolean)','execute');
  assert not has_function_privilege('anon','public.ro_town_contact(uuid,boolean)','execute');
  perform set_config('request.jwt.claims',login_a,true);
  assert public.ro_town_contact(pa) is null;
  perform public.ro_cloud_claim(gen_random_uuid());
  contact_a := public.ro_town_contact(pa);
  assert contact_a is not null and contact_a=public.ro_town_contact(pa);
  assert public.ro_town_friend(pa,contact_a,true)='self';
  perform set_config('request.jwt.claims',login_b,true);
  perform public.ro_cloud_claim(gen_random_uuid());
  contact_b := public.ro_town_contact(pb);
  assert contact_b is not null;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'session_id',gen_random_uuid())::text,true);
  perform public.ro_cloud_claim(gen_random_uuid());
  assert public.ro_town_contact(gen_random_uuid()) is null;
  assert public.ro_town_friend(pa,contact_a,true)='profile_required';
  perform set_config('request.jwt.claims',login_a,true);
  assert public.ro_town_friend(pa,contact_b,true)='missing';
  assert public.ro_town_friend(pb,gen_random_uuid(),true)='missing';
  assert public.ro_town_friend(pb,contact_b)='available';
  assert public.ro_friend_snapshot()->'contacts'='[]'::jsonb;
  assert public.ro_town_friend(pb,contact_b,true)='outgoing';
  assert public.ro_town_friend(pb,contact_b,true)='outgoing';
  assert jsonb_array_length(public.ro_friend_snapshot()->'contacts')=1;
  perform set_config('request.jwt.claims',login_b,true);
  assert public.ro_town_friend(pa,contact_a,true)='incoming';
  request_id := (public.ro_friend_snapshot()->'contacts'->0->>'request_id')::uuid;
  assert public.ro_change_friend(request_id,'reject');
  assert public.ro_town_friend(pa,contact_a,true)='outgoing';
  perform set_config('request.jwt.claims',login_a,true);
  request_id := (public.ro_friend_snapshot()->'contacts'->0->>'request_id')::uuid;
  assert public.ro_change_friend(request_id,'accept');
  assert public.ro_town_friend(pb,contact_b,true)='friend';
  reset role;
  assert (select count(*) from realtime.messages
    where topic='ro-play:'||b and event='friend' and private
      and payload->>'kind'='incoming' and payload->>'handle'='town_alice'
      and payload->>'to'=pb::text and payload->>'peer'=pa::text)=1;
  assert exists(select from realtime.messages where topic='ro-play:'||a and event='friend' and private
    and payload->>'kind'='rejected' and payload->>'handle'='town_bob');
  assert exists(select from realtime.messages where topic='ro-play:'||b and event='friend' and private
    and payload->>'kind'='accepted' and payload->>'request'=request_id::text);
  assert not exists(select from realtime.messages where topic='ro-play:'||c and event='friend');
  set local role authenticated;
  perform public.ro_town_contact(pa,true);
  assert public.ro_town_friend(pa,contact_a)='missing';
  reset role;
  update public.ro_cloud_leases set expires_at=now()-interval '1 second' where owner_id=b;
  set local role authenticated;
  assert public.ro_town_friend(pb,contact_b,true)='missing';
  perform set_config('request.jwt.claims',login_b,true);
  perform public.ro_cloud_claim(gen_random_uuid());
  assert public.ro_town_friend(pb,contact_b,true)='missing';
  assert public.ro_town_contact(pb)<>contact_b;
end;
$$;
rollback;
