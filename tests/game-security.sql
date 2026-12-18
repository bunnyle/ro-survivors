-- Run only in a disposable database with the game migrations installed.
begin;
set local plpgsql.check_asserts = on;
do $$
declare
  player uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  device uuid := gen_random_uuid();
  lease uuid;
  head uuid;
  original uuid;
  doc jsonb := '{"format":"ro-survivors-save","version":1,"data":{
    "ro-survivors.characters.v1":[{"id":"alpha","slot":0,"level":31,"jobLevel":95}],
    "ro-survivors.account.v1":{"kafra":46567,"cards":{"4001":2},"jewels":{"g.agi.2":1},
      "inventory":[{"uid":"starter","itemId":1101,"cards":[],"refine":4}]}}}';
  candidate jsonb;
  path text[] := '{data,ro-survivors.account.v1}';
  change jsonb;
  invite uuid;
  replacement jsonb;
  replaced uuid;
begin
  insert into auth.users(id) values(player),(peer);
  insert into public.ro_player_profiles(owner_id,handle) values(player,'fixture1'),(peer,'fixture2');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',player,'session_id',gen_random_uuid())::text,true);
  set local role authenticated;
  assert not has_schema_privilege('authenticated','ro_guard','usage');
  lease := (public.ro_cloud_claim(device)->>'lease_id')::uuid;
  candidate := jsonb_set(doc,path||'{kafra}'::text[],'10000001');
  original := (public.ro_cloud_commit(lease,null,candidate)->>'revision')::uuid;
  assert original is not null and (select save=candidate from public.ro_cloud_saves);
  head := (public.ro_cloud_commit(lease,original,doc,null,true)->>'revision')::uuid;
  assert head<>original and exists(select from public.ro_cloud_history where revision=original and save=candidate);
  assert not has_function_privilege('anon','public.ro_cloud_replace(uuid,uuid,jsonb)','execute');
  -- The same values must round-trip unchanged through every backup path.
  for change in select * from jsonb_array_elements('[
      {"kafra":-1},{"kafra":1.5},{"kafra":9999999},{"dust":1000000},
      {"cards":{"9999999":1}},{"cards":{"4001":9000}},{"materials":{"984":-10}},
      {"inventory":[{"uid":"a","itemId":999999,"cards":[]}]},
      {"inventory":[{"uid":"starter","itemId":1105,"cards":[]}]},
      {"inventory":[{"uid":"a","itemId":1101,"cards":[],"refine":11}]},
      {"inventory":[{"uid":"a","itemId":1101,"cards":[999999]}]},
      {"inventory":[{"uid":"a","itemId":1101,"cards":[],"affixes":[{"value":2000}]}]},
      {"inventory":[{"uid":"a","itemId":1101,"cards":[]},{"uid":"a","itemId":1101,"cards":[]}]}
    ]') loop
    candidate := jsonb_set(doc,path,(doc#>path)||change);
    head := (public.ro_cloud_commit(lease,head,candidate,null,true)->>'revision')::uuid;
    assert head is not null and (select save=candidate from public.ro_cloud_saves);
    head := (public.ro_cloud_commit(lease,head,doc)->>'revision')::uuid;
  end loop;
  candidate := jsonb_set(doc,'{data,ro-survivors.characters.v1,0,level}','100');
  head := (public.ro_cloud_commit(lease,head,candidate)->>'revision')::uuid;
  assert head is not null;
  candidate := jsonb_set(doc,'{data,ro-survivors.run.v1.alpha}',
      '{"runLoot":[{"id":1101,"quality":999}],"runCards":[4001]}');
  head := (public.ro_cloud_commit(lease,head,candidate)->>'revision')::uuid;
  assert head is not null and (select save=candidate from public.ro_cloud_saves);
  replacement := jsonb_set(doc,path||'{kafra}'::text[],'99999999');
  assert public.ro_cloud_replace(gen_random_uuid(),head,replacement)='{"locked":true}'::jsonb;
  assert public.ro_cloud_replace(lease,original,replacement)='{"conflict":true}'::jsonb;
  assert (select revision=head and save=candidate from public.ro_cloud_saves);
  replaced := (public.ro_cloud_replace(lease,head,replacement)->>'revision')::uuid;
  assert replaced<>head and (select revision=replaced and save=replacement from public.ro_cloud_saves);
  assert exists(select from public.ro_cloud_history where revision=head and save=candidate);
  assert public.ro_cloud_commit(lease,replaced,null,head)->>'revision' is not null;
  assert (select save=candidate from public.ro_cloud_saves);
  select revision into head from public.ro_cloud_saves;
  -- A malformed document still fails before any advisory exception handler.
  for change in select * from jsonb_array_elements('[
    {"format":"other"},{"version":2},{"data":null},{"data":{"ro-survivors.characters.v1":{}}},
    {"data":{"ro-survivors.characters.v1":[{"id":"alpha","slot":0},{"id":"alpha","slot":1}]}},
    {"data":{"ro-survivors.characters.v1":[{"id":"a","slot":0},{"id":"b","slot":0}]}},
    {"data":{"ro-survivors.characters.v1":[{"id":"a","slot":15}]}},
    {"data":{"ro-survivors.characters.v1":[{"id":"a","slot":0,"level":"9"}]}},
    {"data":{"ro-survivors.characters.v1":[],"ro-survivors.account.v1":{"kafra":"4"}}},
    {"data":{"ro-survivors.characters.v1":[],"ro-survivors.account.v1":{"cards":[]}}},
    {"data":{"ro-survivors.characters.v1":[],"ro-survivors.account.v1":{"cards":{"__proto__":1}}}},
    {"data":{"ro-survivors.characters.v1":[],"ro-survivors.account.v1":{"inventory":{}}}},
    {"data":{"ro-survivors.characters.v1":[],"ro-survivors.run.v1.a":{"runCards":{}}}}
  ]') loop
    begin
      perform public.ro_cloud_commit(lease,head,doc||change);
      raise exception 'Malformed backup accepted';
    exception when sqlstate 'PT422' then null;
    end;
    begin
      perform public.ro_cloud_replace(lease,head,doc||change);
      raise exception 'Malformed replacement accepted';
    exception when sqlstate 'PT422' then null;
    end;
  end loop;
  begin
    perform public.ro_cloud_commit(lease,head,jsonb_set(doc,'{data,too_big}',to_jsonb(repeat('x',16777216))));
    raise exception 'Oversized backup accepted';
  exception when sqlstate 'PT422' then null;
  end;
  assert (select revision=head and save=candidate from public.ro_cloud_saves);
  reset role;
  assert exists(select from ro_guard.save_rejections where owner_id=player and outcome='warning' and reason='Unexpected asset gain');
  assert exists(select from ro_guard.save_rejections where owner_id=player and outcome='warning' and operation='initial');
  assert exists(select from ro_guard.save_rejections where owner_id=player and outcome='warning' and operation='replace');
  set local role authenticated;
  for i in 1..10 loop
    assert public.ro_request_friend('fixture2')='outgoing';
    invite := (public.ro_friend_snapshot()->'contacts'->0->>'request_id')::uuid;
    assert public.ro_change_friend(invite,'cancel');
  end loop;
  begin
    perform public.ro_request_friend('fixture2');
    raise exception 'Invitation budget exceeded';
  exception when sqlstate 'PT429' then null;
  end;
  reset role;
  assert not exists(select from ro_guard.replacements where owner_id=player);
end;
$$;
rollback;
