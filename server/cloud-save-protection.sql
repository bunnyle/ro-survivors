-- Apply after cloud-save.sql. One short-lived play lease per account.
begin;

create table public.ro_cloud_leases (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  session_id uuid not null,
  device_id uuid not null,
  lease_id uuid not null default gen_random_uuid(),
  expires_at timestamptz not null
);

create table public.ro_cloud_history (
  owner_id uuid not null references auth.users(id) on delete cascade,
  revision uuid not null,
  updated_at timestamptz not null,
  archived_at timestamptz not null default clock_timestamp(),
  save jsonb not null,
  primary key (owner_id, revision)
);
create index on public.ro_cloud_history (owner_id, archived_at desc);

alter table public.ro_cloud_leases enable row level security;
alter table public.ro_cloud_history enable row level security;
revoke all on public.ro_cloud_leases, public.ro_cloud_history from public, anon, authenticated;
grant select on public.ro_cloud_history to authenticated;
create policy ro_read_own_history on public.ro_cloud_history for select to authenticated
  using (owner_id = (select auth.uid()) and (select auth.jwt()) ->> 'is_anonymous' is distinct from 'true');

-- Give existing players a recovery point without changing their live revision.
insert into public.ro_cloud_history (owner_id, revision, updated_at, save)
  select owner_id, revision, updated_at, save from public.ro_cloud_saves;

create function public.ro_cloud_actor() returns uuid
language plpgsql stable set search_path = ''
as $$
begin
  if auth.uid() is null or auth.jwt()->>'session_id' is null or auth.jwt()->>'is_anonymous' = 'true' then
    raise exception 'A signed-in player is required' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

-- Acquisition, renewal and writes serialize on the same row. A stale token
-- cannot become valid again, even when the same browser later reacquires it.
create function public.ro_cloud_claim(p_device uuid, p_previous uuid default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.ro_cloud_actor();
  session_key uuid := (auth.jwt()->>'session_id')::uuid;
  token uuid;
  head jsonb;
begin
  insert into public.ro_cloud_leases as l (owner_id, session_id, device_id, expires_at)
  values (actor, session_key, p_device, clock_timestamp() + interval '60 seconds')
  on conflict (owner_id) do update set
    session_id = excluded.session_id, device_id = excluded.device_id,
    lease_id = case when l.expires_at <= clock_timestamp() or l.session_id <> excluded.session_id
                    then gen_random_uuid() else l.lease_id end,
    expires_at = clock_timestamp() + interval '60 seconds'
  where l.expires_at <= clock_timestamp()
     -- Email re-verification can rotate the Auth session on this same device.
     or (l.device_id = excluded.device_id and (l.session_id = excluded.session_id or l.lease_id = p_previous))
  returning lease_id into token;
  if not found then return '{"locked":true}'::jsonb; end if;
  select jsonb_build_object('revision', revision, 'updated_at', updated_at)
    into head from public.ro_cloud_saves where owner_id = actor;
  return jsonb_build_object('lease_id',token,'head',head);
end;
$$;

create function public.ro_cloud_release(p_lease uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.ro_cloud_leases
    where owner_id = public.ro_cloud_actor() and lease_id = p_lease
      and session_id = (auth.jwt()->>'session_id')::uuid;
  return found;
end;
$$;

create function public.ro_cloud_commit(
  p_lease uuid, p_revision uuid, p_save jsonb default null,
  p_restore uuid default null, p_manual boolean default false
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.ro_cloud_actor();
  previous public.ro_cloud_saves%rowtype;
  next_save jsonb := p_save;
  head jsonb;
begin
  perform 1 from public.ro_cloud_leases where owner_id = actor
    and session_id = (auth.jwt()->>'session_id')::uuid
    and lease_id = p_lease and expires_at > clock_timestamp() for update;
  if not found then return '{"locked":true}'::jsonb; end if;

  select * into previous from public.ro_cloud_saves where owner_id = actor for update;
  if previous.revision is distinct from p_revision then return '{"conflict":true}'::jsonb; end if;
  if p_restore is not null then
    select save into next_save from public.ro_cloud_history
      where owner_id = actor and revision = p_restore;
    if not found then return '{"conflict":true}'::jsonb; end if;
  end if;
  if previous.revision is null then
    insert into public.ro_cloud_saves (owner_id, save) values (actor, next_save)
      returning jsonb_build_object('revision',revision,'updated_at',updated_at) into head;
    return head;
  end if;

  -- Ignore timestamps in an otherwise identical upload.
  if previous.save->'data' = next_save->'data' then
    return jsonb_build_object('revision',previous.revision,'updated_at',previous.updated_at);
  end if;
  if p_restore is not null or p_manual or not exists (
    select 1 from public.ro_cloud_history where owner_id = actor
      and archived_at > clock_timestamp() - interval '5 minutes'
  ) then
    insert into public.ro_cloud_history (owner_id, revision, updated_at, save)
      values (actor, previous.revision, previous.updated_at, previous.save)
      on conflict (owner_id, revision) do nothing;
    delete from public.ro_cloud_history where owner_id = actor and revision in (
      select revision from public.ro_cloud_history where owner_id = actor
      order by archived_at desc, revision desc offset 10
    );
  end if;
  update public.ro_cloud_saves set save = next_save where owner_id = actor
    returning jsonb_build_object('revision',revision,'updated_at',updated_at) into head;
  return head;
end;
$$;

revoke all on function public.ro_cloud_actor(), public.ro_cloud_claim(uuid,uuid),
  public.ro_cloud_release(uuid), public.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean)
  from public, anon, authenticated;
grant execute on function public.ro_cloud_claim(uuid,uuid), public.ro_cloud_release(uuid),
  public.ro_cloud_commit(uuid,uuid,jsonb,uuid,boolean) to authenticated;
-- Existing saves retain their revision, owner and read policy. All writers,
-- including manual backups, must hold a lease and match the current revision.
revoke insert (owner_id,save), update (save) on public.ro_cloud_saves from authenticated;
notify pgrst, 'reload schema';
commit;
