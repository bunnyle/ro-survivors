# 部署到 Cloudflare（Workers + 組隊戰鬥服務）

這個 fork 可以整個放在自己的 Cloudflare 帳號，不需要另開主機或 NAS：

- **遊戲本體**：`scripts/stage-pages.mjs` 把遊戲資料夾複製到 `dist/`（同 GitHub Pages 流程，含 Service Worker 快取版本），由 Workers 靜態資源提供。
- **組隊戰鬥服務**：上游的 `server/party-server.mjs` 原封不動跑在一個 Durable Object（`PartyRooms`）裡，網址是同一個網站的 `/party/`。`cloudflare/node-shims.mjs` 只是把 `node:http` 與 `ws` 換成 Workers 的等價物。
- **設定檔**：Worker 會即時回應 `/standalone-party-config.json`，指向同網站的 `/party/`，所以不用改上游檔案，Auto Sync 合併上游正式版時不會衝突。

上游的 `party.philforge.com` 只接受 `ro.philforge.com` 與 `*.github.io`，自訂網域或 `workers.dev` 連不上，所以這裡自帶一個房間服務。南門（廣場、一般聊天）仍沿用上游的 Supabase，與其他玩家共用；只有組隊戰鬥房間是自己的，所以兩邊的隊伍房號互不相通。

## 連結 GitHub（第一次設定）

1. Cloudflare 主控台 → **Workers & Pages** → **Create** → **Import a repository**，連結 GitHub 並選 `bunnyle/ro-survivors`。
2. 設定：
   - Project name：`ro-survivors`（要與 `wrangler.jsonc` 的 `name` 相同）
   - Build command：`node scripts/stage-pages.mjs dist`
   - Deploy command：`npx wrangler deploy`
   - Root directory：`/`，Production branch：`main`
3. 按 Deploy。完成後網址是 `https://ro-survivors.<你的子網域>.workers.dev`，也可在 Settings → Domains & Routes 加自訂網域。

之後每次 push 到 `main`（包括 Auto Sync 合併上游正式版）都會自動重新部署。

## 設定（`wrangler.jsonc` 的 `vars`）

- `PARTY_ENABLED`：`"false"` 會關閉自帶組隊服務，改用上游的設定檔。
- `ALLOWED_ORIGINS`：其他也可使用這個房間服務的網站，逗號分隔，例如 `https://bunnyle.github.io`。同一網站（workers.dev 或自訂網域）不用列。
- `MAX_ROOMS`：同時房間上限，預設 32。

## 本機測試

```sh
node scripts/stage-pages.mjs dist
npx wrangler dev
```

開 `http://localhost:8787`，`/party/health` 應回 `{"ok":true,"v":2,...}`。

## 限制

- 房間只存在記憶體，Durable Object 重啟或重新部署時進行中的房間會消失（與上游服務重啟相同）。
- Workers 不能主動送 WebSocket ping，所以開著的連線一律當作在線，斷線靠 Cloudflare 回報的關閉事件偵測。
- 免費方案：Durable Object 每日 100,000 次請求（WebSocket 訊息 20 則算 1 次）與 13,000 GB-秒，一般幾隊人玩夠用；靜態檔案請求不計。
