-- Apply after cloud-save-protection.sql. Realtime is only a notification path.
begin;

create table public.ro_cloud_handoffs (
  owner_id uuid primary key references public.ro_cloud_leases(owner_id) on delete cascade,
  request_id uuid not null,
  source_lease uuid not null,
  target_session uuid not null,
  target_device uuid not null,
  requested_at timestamptz not null default clock_timestamp()
);
alter table public.ro_cloud_handoffs enable row level security;
revoke all on public.ro_cloud_handoffs from public, anon, authenticated;

-- Only the database publishes handoff events. Never send a save or a credential.
create policy ro_play_notifications on realtime.messages for select to authenticated
  using (extension = 'broadcast' and topic = (select realtime.topic())
    and (select auth.jwt()) ->> 'is_anonymous' is distinct from 'true'
    and (select realtime.topic()) = 'ro-play:' || (select auth.uid())::text);

create or replace function public.ro_cloud_handoff(
  p_action text, p_device uuid, p_request uuid, p_lease uuid default null
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.ro_cloud_actor();
  session_key uuid := (auth.jwt()->>'session_id')::uuid;
  current_play public.ro_cloud_leases%rowtype;
  transfer public.ro_cloud_handoffs%rowtype;
  topic text := 'ro-play:' || actor::text;
  now_at timestamptz;
  pending boolean;
  requester boolean;
begin
  if p_device is null or p_request is null or p_action is null
     or p_action not in ('request','status','check','finish','force') then
    raise exception 'Invalid handoff' using errcode = '22023';
  end if;
  -- Same lock order as ro_cloud_commit. A write that started first finishes
  -- before ownership moves. Every later write needs the newly rotated token.
  select * into current_play from public.ro_cloud_leases where owner_id = actor for update;
  now_at := clock_timestamp();
  if not found or current_play.expires_at <= now_at then return 'available'; end if;
  select * into transfer from public.ro_cloud_handoffs where owner_id = actor;
  pending := found and transfer.source_lease = current_play.lease_id
    and transfer.requested_at > now_at - interval '20 seconds';
  requester := pending and transfer.request_id = p_request
    and transfer.target_session = session_key and transfer.target_device = p_device;

  if p_action in ('request','status','force') then
    if current_play.session_id = session_key and current_play.device_id = p_device then
      return 'available';
    end if;
    if p_action = 'request' then
      if requester then return 'waiting'; end if;
      if pending then return 'busy'; end if;
      insert into public.ro_cloud_handoffs
        (owner_id, request_id, source_lease, target_session, target_device, requested_at)
      values (actor, p_request, current_play.lease_id, session_key, p_device, now_at)
      on conflict (owner_id) do update set
        request_id = excluded.request_id, source_lease = excluded.source_lease,
        target_session = excluded.target_session, target_device = excluded.target_device,
        requested_at = excluded.requested_at;
      perform realtime.send(jsonb_build_object('request',p_request), 'prepare', topic, true);
      return 'waiting';
    end if;
    if not requester then return 'stale'; end if;
    if p_action = 'status' or now_at < transfer.requested_at + interval '4 seconds' then return 'waiting'; end if;
  else
    if not pending or transfer.request_id <> p_request
       or current_play.lease_id is distinct from p_lease
       or current_play.device_id <> p_device or current_play.session_id <> session_key then
      return 'stale';
    end if;
    if p_action = 'check' then return 'ready'; end if;
  end if;

  -- Keep the exact handoff point even if the next device saves immediately.
  insert into public.ro_cloud_history (owner_id, revision, updated_at, save)
    select owner_id, revision, updated_at, save from public.ro_cloud_saves s
    where s.owner_id = actor and not exists (
      select 1 from public.ro_cloud_history h where h.owner_id = actor and h.revision = s.revision
    )
    on conflict (owner_id, revision) do nothing;
  if found then
    delete from public.ro_cloud_history where owner_id = actor and revision in (
      select revision from public.ro_cloud_history where owner_id = actor
      order by archived_at desc, revision desc offset 10
    );
  end if;
  update public.ro_cloud_leases set
    lease_id = gen_random_uuid(), session_id = transfer.target_session,
    device_id = transfer.target_device, expires_at = clock_timestamp() + interval '60 seconds'
  where owner_id = actor;
  delete from public.ro_cloud_handoffs where owner_id = actor;
  perform realtime.send(jsonb_build_object('request',p_request), 'moved', topic, true);
  return 'moved';
end;
$$;

revoke all on function public.ro_cloud_handoff(text,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.ro_cloud_handoff(text,uuid,uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
