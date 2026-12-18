-- Disposable database only. Apply server/save-rejections.sql first.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  owner uuid := gen_random_uuid();
  other_player uuid := gen_random_uuid();
  login text := jsonb_build_object('sub',owner,'session_id',gen_random_uuid())::text;
  lease uuid;
  revision_id uuid;
  doc jsonb := '{"format":"ro-survivors-save","version":1,"data":{
    "ro-survivors.characters.v1":[{"id":"hero","slot":0,"level":3}],
    "ro-survivors.account.v1":{"inventory":[{"uid":"a1","itemId":1101,"cards":[],"refine":3}]},
    "private":"not-for-audit"}}';
  bag text[] := '{data,ro-survivors.account.v1,inventory}';
  item text[] := '{data,ro-survivors.account.v1,inventory,0}';
  candidate jsonb;
  reply jsonb;
  entry ro_guard.save_rejections%rowtype;
  last_id bigint;
  jewel text;
  keys_checked integer := 0;
begin
  -- All five qualities of the six jobs' basic recipes and critDmg work
  -- in the bag and in sockets, without falsely warning the operator.
  for jewel in
    with jobs(job) as (values ('mage'),('swordsman'),('acolyte'),('archer'),('thief'),('merchant')),
    recipes(spec) as (
      select 'o.critDmg' union all select 'r.basic-'||job from jobs
      union all select 'y.basic-'||job||'.haste' from jobs
      union all select 'y.basic-'||job||'.reach' from jobs where job not in ('archer','mage')
      union all select 'y.basic-'||job||'.pierce' from jobs where job in ('archer','mage','acolyte')
    ) select spec||'.'||quality from recipes,generate_series(0,4) quality
  loop
    candidate := jsonb_set(doc,'{data,ro-survivors.account.v1,jewels}',jsonb_build_object(jewel,1));
    candidate := jsonb_set(candidate,item||'{jewels}'::text[],jsonb_build_array(jewel));
    perform ro_guard.inventory(candidate->'data');
    assert ro_guard.gear_issue(candidate#>item,false) is null;
    keys_checked := keys_checked+1;
  end loop;
  assert keys_checked=100;
  assert 'r.basic-knight.4' !~ ro_guard.jewel_pattern();
  assert 'y.basic-mage.reach.4' !~ ro_guard.jewel_pattern();
  assert not has_schema_privilege('authenticated','ro_guard','usage');
  assert not has_table_privilege('authenticated','ro_guard.save_rejections','select,insert,update,delete');
  assert not has_table_privilege('anon','ro_guard.save_rejections','select,insert,update,delete');
  assert not has_function_privilege('authenticated','ro_guard.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean)','execute');
  assert not has_function_privilege('authenticated','ro_guard.record_save_event(uuid,text,text,jsonb,text)','execute');
  assert not has_function_privilege('authenticated','ro_guard.reject_save(uuid,text,text,jsonb)','execute');
  assert not has_function_privilege('anon','public.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean)','execute');
  insert into auth.users(id) values(owner),(other_player);
  insert into public.ro_player_profiles(owner_id,handle) values(owner,'audit_hero');
  perform set_config('request.jwt.claims',login,true);
  perform set_config('request.method','POST',true);
  set local role authenticated;
  lease := (public.ro_cloud_claim(gen_random_uuid())->>'lease_id')::uuid;
  candidate := jsonb_set(doc,item||'{refine}'::text[],'11');
  assert public.ro_cloud_commit(gen_random_uuid(),null,candidate)='{"locked":true}'::jsonb;
  assert public.ro_cloud_commit(lease,gen_random_uuid(),candidate)='{"conflict":true}'::jsonb;
  reply := public.ro_cloud_commit(lease,null,candidate);
  assert nullif(current_setting('response.status',true),'') is null;
  revision_id := (reply->>'revision')::uuid;
  assert revision_id is not null and (select save=candidate from public.ro_cloud_saves);
  reset role;
  assert (select count(*) from ro_guard.save_rejections where owner_id=owner)=1;
  select * into strict entry from ro_guard.save_rejections where owner_id=owner;
  assert entry.outcome='warning' and entry.operation='initial' and entry.player_id='audit_hero' and entry.reason='Invalid asset amount';
  assert entry.equipment @> '[{"uid":"a1","item_id":1101,"issue":"refine","value":11}]'::jsonb;

  set local role authenticated;
  revision_id := (public.ro_cloud_commit(lease,revision_id,doc)->>'revision')::uuid;
  assert revision_id is not null;
  candidate := jsonb_set(doc,item||'{itemId}'::text[],'1105');
  revision_id := (public.ro_cloud_commit(lease,revision_id,candidate)->>'revision')::uuid;
  assert revision_id is not null;
  candidate := jsonb_set(doc,item||'{cards}'::text[],'[9999999]');
  revision_id := (public.ro_cloud_replace(lease,revision_id,candidate)->>'revision')::uuid;
  assert revision_id is not null;
  candidate := jsonb_set(doc,'{data,ro-survivors.characters.v1,0,inventory}',doc#>bag);
  revision_id := (public.ro_cloud_commit(lease,revision_id,candidate,null,true)->>'revision')::uuid;
  assert revision_id is not null;
  candidate := jsonb_set(doc,'{data,ro-survivors.run.v1.hero}','{"runLoot":[{"id":9999999}],"runCards":[]}');
  revision_id := (public.ro_cloud_commit(lease,revision_id,candidate)->>'revision')::uuid;
  assert revision_id is not null;
  candidate := jsonb_set(doc,'{data,ro-survivors.characters.v1,0,level}','105');
  revision_id := (public.ro_cloud_commit(lease,revision_id,candidate)->>'revision')::uuid;
  assert revision_id is not null;
  reset role;
  assert (select count(*) from ro_guard.save_rejections where owner_id=owner and outcome='warning')=6;
  assert exists(select from ro_guard.save_rejections where owner_id=owner and operation='sync'
    and equipment @> '[{"uid":"a1","issue":"changed_item","item_id":1105,"previous_item_id":1101}]');
  assert exists(select from ro_guard.save_rejections where owner_id=owner and operation='replace'
    and equipment @> '[{"uid":"a1","issue":"cards","value":9999999}]');
  assert exists(select from ro_guard.save_rejections where owner_id=owner and operation='manual'
    and equipment @> '[{"source":"account","issue":"duplicate_uid"},{"source":"character[1]","issue":"duplicate_uid"}]');
  assert exists(select from ro_guard.save_rejections where owner_id=owner and reason='Invalid run rewards'
    and equipment @> '[{"issue":"unknown_item","item_id":9999999}]');
  select * into entry from ro_guard.save_rejections where owner_id=owner order by id desc limit 1;
  assert entry.equipment='[]'::jsonb and entry.reason='Invalid asset amount';
  assert not exists(select from ro_guard.save_rejections r where r.owner_id=owner and to_jsonb(r)::text like '%not-for-audit%');
  assert not exists(select from ro_guard.replacements where owner_id=owner);
  assert exists(select from public.ro_cloud_history where owner_id=owner);
  assert not exists(select from ro_guard.budgets where owner_id=owner);
  assert exists(select from public.ro_cloud_saves where owner_id=owner and revision=revision_id and save=candidate);
  assert jsonb_array_length(ro_guard.rejection_equipment(
    jsonb_set(doc,bag,(select jsonb_agg(doc#>item) from generate_series(1,30)))->'data',null,'Invalid or duplicated gear'))=10;
  assert ro_guard.gear_issue('{"itemId":1101,"uid":"a","cards":[],"affixes":[{"value":1001}]}',false)='affixes';
  assert ro_guard.gear_issue('{"itemId":1101,"uid":"a","cards":[],"jewels":["wrong"]}',false)='jewels';
  last_id := entry.id;
  set local role authenticated;
  candidate := jsonb_set(doc,item||'{cards}'::text[],'"broken"');
  reply := public.ro_cloud_replace(lease,revision_id,candidate);
  assert current_setting('response.status')='422';
  assert reply='{"code":"PT422","message":"Invalid inventory","details":null,"hint":null}'::jsonb;
  assert exists(select from public.ro_cloud_saves where revision=revision_id);
  assert not exists(select from public.ro_cloud_history where revision=revision_id);
  reset role;
  assert exists(select from ro_guard.save_rejections where owner_id=owner and outcome='rejected' and operation='replace');
  assert not exists(select from ro_guard.replacements where owner_id=owner);
  set local role authenticated;
  for i in 1..101 loop
    assert public.ro_cloud_commit(lease,revision_id,candidate)->>'code'='PT422';
  end loop;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_player,'session_id',gen_random_uuid())::text,true);
  lease := (public.ro_cloud_claim(gen_random_uuid())->>'lease_id')::uuid;
  assert public.ro_cloud_commit(lease,null,candidate)->>'code'='PT422';
  reset role;
  assert (select count(*)=100 and min(id)>last_id from ro_guard.save_rejections where owner_id=owner);
  assert exists(select from ro_guard.save_rejections where owner_id=other_player and player_id is null);
  delete from auth.users where id=other_player;
  assert not exists(select from ro_guard.save_rejections where owner_id=other_player);
end;
$$;
rollback;
