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

之後每次 push 到 `main` 都會自動重新部署。上游的 Auto Sync 工作流程已停用，想合併上游新版時要手動在 GitHub Actions 開回或自行合併。

## 設定（`wrangler.jsonc` 的 `vars`）

- `PARTY_ENABLED`：`"false"` 會關閉自帶組隊服務，改用上游的設定檔。
- `ALLOWED_ORIGINS`：其他也可使用這個房間服務的網站，逗號分隔，例如 `https://bunnyle.github.io`。同一網站（workers.dev 或自訂網域）不用列。
- `MAX_ROOMS`：同時房間上限，預設 32。
- `ACCOUNTS_ENABLED`：`"false"` 會關閉玩家帳號與雲端存檔 API（遊戲照樣用瀏覽器存檔）。
- `REGISTRATION_OPEN`：`"false"` 會停止新註冊（GM 後台亦可即時開關）。
- `STORE_BACKEND`：目前只有 `"cloudflare"`，日後搬去 NAS 時加新後端。
- **`ADMIN_KEY`（密鑰，不放在這檔案）**：GM 後台登入密碼，至少 12 個字元。在 Cloudflare 主控台 Workers & Pages → ro-survivors → Settings → Variables and Secrets → Add → Type 選 Secret，名稱 `ADMIN_KEY`。未設定時 `/gm` 會停用。

## 玩家帳號與雲端存檔

- 開頭畫面的「進入」「建立帳號」分頁（原本連官方伺服器，本 fork 改為用自己伺服器，見 `build/main-*.js` 的 `installLocalAccounts`）：玩家用帳號名＋密碼註冊或登入，之後每分鐘及離開頁面時自動上傳；換裝置登入會自動下載。兩邊進度不同時會問玩家用邊個，選雲端前先下載本機備份。選角畫面的「雲端存檔」按鈕會打開同一個登入畫面；「離開」會登出。
- 「將此裝置的角色上傳到帳號」：勾選就上傳本機角色；唔勾就新帳號由空白開始，會先下載本機進度備份檔。
- 不登入也可以照舊玩，進度只存在這部機的瀏覽器。角色畫面已拿走「匯出存檔」「匯入存檔」掣，存檔只有本機或雲端兩種；雲端存檔的格式沿用原本匯出存檔的 JSON。GM 後台 (/gm) 的完整匯出保留，用來搬去 NAS。
- 伺服器：`cloudflare/cloud/api.mjs`（`/cloud/api/*`），資料存在 SQLite Durable Object `GameStore`（`cloudflare/cloud/store-do.mjs`）。密碼用 PBKDF2-SHA256 加鹽雜湊，登入、註冊、上傳都有每 IP 頻率限制。每個玩家保留最近 10 個存檔版本。
- 找回密碼：註冊時可選填 5 條安全問題，答案只存 PBKDF2 加鹽雜湊（唔分大小寫）。「忘記密碼」答啱全部 5 條會得到 15 分鐘有效、只用一次的重設票，改密碼後其他裝置全部登出，GM 記錄寫 `password-recovered`。每個帳號每星期最多答錯 5 次，之後即使答啱都要等。冇設問題的帳號（包括舊帳號）忘記密碼仍要由 GM 喺 `/gm` 重設。GM 後台玩家頁會顯示有冇設安全問題。

## GM 後台（`/gm`）

用 `ADMIN_KEY` 登入（Cookie 12 小時、只限 `/gm`）。功能：

- **總覽**：玩家數、24 小時／7 日活躍、7 日新註冊、存檔總量、30 日每日訪問與新訪客、國家、來源網站、裝置、語言、`?ref=` 推廣碼、目前組隊房間。
- **玩家**：搜尋、排序、角色等級一覽、下載／編輯存檔、還原舊版本、封鎖（附原因）、重設密碼、改名、刪除帳號。GM 改過的存檔，玩家下次開遊戲會自動套用。
- **公告與設定**：遊戲頂部公告或維護訊息（經 `status.json` 顯示）、開關註冊、匯出全部資料。
- **操作記錄**：GM 登入與每個操作。

## 遊戲內 GM 帳號

在 `/gm` 玩家頁按「設為遊戲內 GM」，該玩家帳號登入遊戲後，角色畫面會多一個 **GM** 按鈕（只有角色畫面有）：

- **改等級**：自己或其他玩家角色的 Base Lv（1–99）與 Job Lv（上限 50，Glast Heim 轉職後 100），經驗值歸零。
- **俾道具**：裝備、卡片、精煉材料（Phracon、Emveretarcon、Oridecon、Elunium 及強化版）、Kafra 點數。可給自己或用帳號名搜尋其他玩家。
- **開晒地圖**（只影響 GM 自己）：所有地圖都可進入，不用打 MVP、Gearscore 或 Job Lv 條件。
- **隱身**（只影響 GM 自己）：戰鬥時用遊戲本身的 Hiding 狀態，怪物不追不打；隱身期間自己也不會攻擊，要打怪就關掉。

伺服器每次都重新檢查 GM 標記（`cloudflare/cloud/ingame-gm.mjs`），取消 GM 即時生效；每個改動寫入操作記錄（`ingame-level`、`ingame-give`、`ingame-switch`）。改動寫進雲端存檔（標記為 GM），遊戲在角色畫面同步時載入。可給的物品清單在 `cloudflare/cloud/gm-items.json`，遊戲加新物品時要重新產生（從 `build/soul_linker-*.js` 的裝備／卡片表與 `assets/manifest.json` 的名稱）。遊戲端兩個掛鉤在 `build/main-*.js`（搜尋 `roGm`），上游更新該檔時要重新加上。

流量統計只存每日計數，不保存個別瀏覽紀錄；頻率限制會短暫記住 IP。Cloudflare 主控台的 Analytics 另外有請求數與頻寬。

## 可疑存檔（存檔檢查）

玩家每次上傳雲端存檔，伺服器（`cloudflare/cloud/save-check.mjs`）會檢查：

- **超出上限**：角色多過 15 個、Base Lv 唔喺 1–99、Job Lv 唔喺 1–100、Kafra 或卡片／材料數量係負數或者唔正常。
- **突然暴增**（同上一次雲端存檔比，帳號第一次上傳唔計）：一次同步 Base 或 Job 升 40 級以上、Kafra 多 500,000 以上、裝備多 60 件以上、卡片多 40 張以上、精煉材料多 300 個以上。

存檔照常儲存，唔會被擋；有問題就喺 `/gm` 嘅「可疑存檔」分頁同玩家頁列出原因，玩家列表會有「可疑」標籤。同一個原因重複出現只會加次數。睇完可以按「標記為已查看」，要還原就用玩家頁嘅舊版本。GM 寫入嘅存檔（`/gm` 編輯、還原、遊戲內 GM 工具）唔會檢查。數字係估計，太多真玩家被標記就改 `save-check.mjs` 入面嘅 `JUMPS`。物品編號唔檢查，因為分支嘅地圖模組會喺遊戲入面加裝備，固定清單會誤判。

## 意見回饋

角色畫面有「意見回饋」掣（`ro-survivors-frontend-2026-12-02/feedback.js`），訪客都用得。內容送去 `POST /cloud/api/feedback`，連同類別（問題、建議、帳號、其他）、國家、裝置、瀏覽器語言、遊戲版本；有登入就記埋帳號名。每個 IP 每小時最多 5 次，全站每小時 300 次，每條最多 2000 字，保留最新 5000 條。喺 `/gm` 嘅「意見回饋」分頁睇，可以標為已讀或刪除。聲明頁（`legal.html`）用呢個掣做唯一聯絡方法。

## 搬去 NAS

所有讀寫都經 `cloudflare/cloud/store.mjs` 的 `openStore()`，介面方法列在檔案註解。搬遷步驟：

1. GM 後台「匯出全部資料」（或 `GET /gm/api/export`）下載 JSON，內含玩家、密碼雜湊、存檔、版本、統計與設定。
2. 在 NAS 實作同一組方法（例如 Node + SQLite），匯入該 JSON。
3. 加一個 `STORE_BACKEND` 值指去 NAS，或把 `/cloud/*` 與 `/gm*` 直接反向代理到 NAS。玩家帳號密碼不用重設。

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
