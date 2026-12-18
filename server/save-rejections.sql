-- Run after game-security.sql. Re-runnable. No new REST endpoint or client key.
begin;
set local lock_timeout = '3s';

-- Describe anomalies without modifying the saved values.
-- Project safe, bounded fields. Never concatenate client strings into a log message.
create or replace function ro_guard.array_or_empty(v jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(v)='array' then v else '[]'::jsonb end
$$;

create or replace function ro_guard.bad_amount(v jsonb,maximum integer)
returns boolean language sql immutable set search_path = '' as $$
  select case when v is null then false when jsonb_typeof(v)<>'number' then true
    else v::numeric not between 0 and maximum or trunc(v::numeric)<>v::numeric end
$$;

create or replace function ro_guard.gear_issue(g jsonb, loot boolean)
returns text language plpgsql immutable set search_path = '' as $$
declare
  item jsonb := g->(case when loot then 'id' else 'itemId' end);
  field text;
  card jsonb;
  affix jsonb;
begin
  if jsonb_typeof(g) <> 'object' then return 'format'; end if;
  if not loot and (jsonb_typeof(g->'uid') is distinct from 'string' or length(g->>'uid') not between 1 and 96)
    then return 'uid'; end if;
  if ro_guard.bad_amount(item,9999999) then return 'itemId'; end if;
  if not ro_guard.amount(item,9999999)=any(ro_guard.registry(true)) then return 'unknown_item'; end if;
  if ro_guard.bad_amount(g->'quality',5) then return 'quality'; end if;
  if ro_guard.bad_amount(g->'ilvl',99) then return 'ilvl'; end if;
  if ro_guard.bad_amount(g->'tier',99) then return 'tier'; end if;
  if loot then return null; end if;
  if ro_guard.bad_amount(g->'refine',10) then return 'refine'; end if;
  if jsonb_typeof(g->'cards') is distinct from 'array' then return 'cards'; end if;
  foreach field in array array['cards','jewels','affixes'] loop
    if jsonb_typeof(g->field)<>'array' then return field; end if;
    if jsonb_array_length(g->field) > (case when field='affixes' then 8 else 4 end) then return field; end if;
  end loop;
  for card in select value from jsonb_array_elements(g->'cards') loop
    if card='null' then continue; end if;
    if ro_guard.bad_amount(card,9999999) then return 'cards'; end if;
    if not ro_guard.amount(card,9999999)=any(ro_guard.registry(false)) then return 'cards'; end if;
  end loop;
  if exists(select from jsonb_array_elements_text(g->'jewels') j
    where j !~ ro_guard.jewel_pattern()) then return 'jewels'; end if;
  for affix in select value from jsonb_array_elements(g->'affixes') loop
    if jsonb_typeof(affix->'value') is distinct from 'number' or abs((affix->>'value')::numeric)>1000
      then return 'affixes'; end if;
  end loop;
  return null;
end;
$$;

-- Report the source and one-based position even if an item has no usable UID.
create or replace function ro_guard.rejection_equipment(doc jsonb, previous jsonb, reason text)
returns jsonb language sql stable set search_path = '' as $$
  with prior as materialized (
    select case when reason='Gear identity changed' then ro_guard.inventory(previous)->'ids' end as ids
  ), sources as (
    select 'account' as source, doc#>'{ro-survivors.account.v1,inventory}' as bag, false as loot
    union all
    select 'character['||i||']',c->'inventory',false
      from jsonb_array_elements(ro_guard.array_or_empty(doc->'ro-survivors.characters.v1')) with ordinality as chars(c,i)
    union all
    select 'runLoot['||row_number() over(order by key)||']',value->'runLoot',true
      from jsonb_each(case when jsonb_typeof(doc)='object' then doc else '{}' end)
      where key like 'ro-survivors.run.v1.%' and value is distinct from previous->key
  ), items as (
    select source,loot,pos,g,case when loot then g->'id' else g->'itemId' end as item,
      case when not loot and jsonb_typeof(g->'uid')='string' and length(g->>'uid')<=96 then g->>'uid' end as uid
    from sources cross join lateral jsonb_array_elements(ro_guard.array_or_empty(bag)) with ordinality as bag(g,pos)
    where (loot or reason <> 'Invalid run rewards') and (not loot or reason in ('Invalid run rewards','Invalid asset amount','Invalid save format'))
      and pos<=case when loot then 1000 else 5000 end
  ), counted as (
    select *, count(*) over(partition by uid) as copies from items
  ), checked as (
    select source,pos,uid,item,g,ids->uid as old_item,
      case when reason='Gear identity changed' then
        case when ids ? uid and ids->uid<>item then 'changed_item' end
      when uid is not null and copies>1 then 'duplicate_uid'
      else ro_guard.gear_issue(g,loot) end as issue
    from counted cross join prior
  ), issues as (
    select * from checked where issue is not null order by source,pos limit 10
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'source',source,'position',pos,'issue',issue,
    'uid',case when uid collate "C" ~ '^[a-zA-Z0-9_-]{1,96}$' then uid end,
    'item_id',case when jsonb_typeof(item)='number' and length(item::text)<=16 then item end,
    'previous_item_id',case when issue='changed_item' and jsonb_typeof(old_item)='number' then old_item end,
    'value',case
      when issue in ('refine','quality','tier','ilvl') and jsonb_typeof(g->issue)='number'
        and length(g->>issue)<=16 then g->issue
      when issue in ('cards','affixes','jewels') and jsonb_typeof(g->issue)='array'
        and jsonb_array_length(ro_guard.array_or_empty(g->issue)) > (case when issue='affixes' then 8 else 4 end)
        then to_jsonb(jsonb_array_length(g->issue))
      when issue='cards' then (
        select c from jsonb_array_elements(ro_guard.array_or_empty(g->'cards')) c
        where jsonb_typeof(c)='number' and length(c::text)<=16
          and case when ro_guard.bad_amount(c,9999999) then true else not c::integer=any(ro_guard.registry(false)) end limit 1)
      when issue='affixes' then (
        select a->'value' from jsonb_array_elements(ro_guard.array_or_empty(g->'affixes')) a
        where case when jsonb_typeof(a->'value')='number' and length(a->>'value')<=16 then abs((a->>'value')::numeric)>1000 else false end limit 1)
    end
  )) order by source,pos),'[]'::jsonb) from issues
$$;

-- Only the HTTP entry points convert an exception to a non-2xx response.
-- The exception block around the original write has rolled back the save,
-- archival, and budget changes before this separate insert runs.
create or replace function ro_guard.reject_save(actor uuid, operation text, reason text, candidate jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform ro_guard.record_save_event(actor,operation,reason,candidate,'rejected');
  perform set_config('response.status','422',true);
  return jsonb_build_object('code','PT422','message',reason,'details',null,'hint',null);
end;
$$;

-- Keep the existing implementation and its locking and revision checks intact.
-- Revoke all client access to the internal writer in the same transaction.
do $$
begin
  if to_regprocedure('ro_guard.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean)') is null then
    alter function public.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean) set schema ro_guard;
  end if;
end;
$$;
revoke all on function ro_guard.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean),
  ro_guard.array_or_empty(jsonb), ro_guard.bad_amount(jsonb,integer), ro_guard.gear_issue(jsonb,boolean),
  ro_guard.rejection_equipment(jsonb,jsonb,text), ro_guard.reject_save(uuid,text,text,jsonb)
  from public,anon,authenticated;

create or replace function public.ro_cloud_commit(
  p_lease uuid, p_revision uuid, p_save jsonb default null,
  p_restore uuid default null, p_manual boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid;
  operation text;
begin
  -- Label only. This setting is never consulted for access or validation.
  perform set_config('ro_guard.save_operation',case when p_restore is not null then 'restore'
    when p_manual then 'manual' else 'sync' end,true);
  return ro_guard.ro_cloud_commit(p_lease,p_revision,p_save,p_restore,p_manual);
exception when sqlstate 'PT422' then
  if current_setting('request.method',true) is distinct from 'POST' then raise; end if;
  actor := public.ro_cloud_actor();
  operation := case
    when p_restore is not null then 'restore'
    when p_revision is null then 'initial'
    when exists(select from ro_guard.replacements where owner_id=actor and revision=p_revision) then 'replace'
    when p_manual then 'manual' else 'sync' end;
  return ro_guard.reject_save(actor,operation,sqlerrm,case when p_restore is null then p_save end);
end;
$$;

-- The malformed-replacement check happens before the regular commit path.
-- Record it only for the owner of a current lease.
create or replace function public.ro_cloud_replace(p_lease uuid, p_revision uuid, p_save jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.ro_cloud_actor();
  result jsonb;
begin
  if p_revision is null or p_save is null then
    if current_setting('request.method',true)='POST' and exists(
      select from public.ro_cloud_leases where owner_id=actor and lease_id=p_lease
        and session_id=(auth.jwt()->>'session_id')::uuid and expires_at>clock_timestamp()
    ) then
      return ro_guard.reject_save(actor,'replace','An existing revision and full save are required',null);
    end if;
    raise sqlstate 'PT422' using message='An existing revision and full save are required';
  end if;
  insert into ro_guard.replacements(owner_id,revision) values(actor,p_revision);
  result := public.ro_cloud_commit(p_lease,p_revision,p_save,null,true);
  delete from ro_guard.replacements where owner_id=actor and revision=p_revision;
  return result;
end;
$$;
revoke all on function public.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean),
  public.ro_cloud_replace(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean),
  public.ro_cloud_replace(uuid,uuid,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
