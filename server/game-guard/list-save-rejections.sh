#!/bin/sh
# Run on the game database host. Accept a player ID or account UUID, never an email.
set -eu
player=${1:-}
if [ "$#" -gt 1 ] || [ "${#player}" -gt 64 ]; then
  echo 'Usage: list-save-rejections.sh [player_id_or_uuid]' >&2
  exit 2
fi
case "$player" in
  *[!a-zA-Z0-9_-]*) echo '請輸入玩家 ID 或帳號 UUID。' >&2; exit 2 ;;
esac
docker exec -i supabase-db psql -Xq -U postgres -d postgres -v ON_ERROR_STOP=1 \
    -v player="$player" -P pager=off -P null='—' <<'SQL'
begin read only;
set local statement_timeout = '5s';
select to_char(r.rejected_at at time zone 'Asia/Taipei','YYYY-MM-DD HH24:MI:SS') as "時間（台北）",
  coalesce(r.player_id,p.handle,r.owner_id::text) as "玩家 ID（未設定時顯示帳號 UUID）",
  case r.operation when 'initial' then '首次備份' when 'sync' then '自動同步'
    when 'replace' then '確認覆蓋' when 'manual' then '手動備份' when 'restore' then '歷史還原' end as "操作",
  case r.outcome when 'warning' then '已備份（警告）' else '已拒絕' end as "結果",
  r.reason as "原因",nullif(r.equipment,'[]'::jsonb) as "異常裝備"
from ro_guard.save_rejections r
left join public.ro_player_profiles p on p.owner_id=r.owner_id
where :'player'='' or coalesce(r.player_id,p.handle)=lower(:'player') or r.owner_id::text=lower(:'player')
order by r.id desc limit 50;
commit;
SQL
