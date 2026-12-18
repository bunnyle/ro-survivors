# RO Survivors github page 網頁版

RO Survivors 是一款受《Ragnarok Online》啟發的生存動作遊戲。選擇職業、迎戰一波波怪物，並在升級時挑選技能。這個版本可直接在瀏覽器用訪客模式單機遊玩，免安裝、免註冊。
此版本主打每個人可自架網站，存檔可自由匯入匯出帶著走，不怕關服。

**[開始遊戲](https://ro.philforge.com/)**

**[加入 Discord 討論區](https://discord.com/invite/gnExqbfnj)**

## 存檔

- 首頁可切換「訪客」、「登入」和「註冊」分頁。新玩家以 Email、密碼和信件驗證碼註冊。登入後遊戲會自動同步進度，換裝置時用同一 Email 登入即可續玩。兩邊各自有新進度時，可先預覽並選擇保留哪一份。[雲端存檔說明](docs/cloud-save.md)（此為原作者網站的 Email 帳號；此站改用自己伺服器的帳號，見下。）
- 角色和進度會儲存在瀏覽器的本機儲存空間（Local Storage）。重開機後，用同一個瀏覽器設定檔開啟相同網址即可繼續遊玩。
- 存檔會在清除網站資料時移除，換瀏覽器或裝置時也會使用各自的存檔。
- 此站（Cloudflare 自架版）：要備份或轉移進度，請在角色選擇畫面按「雲端存檔」登入或建立帳號，進度會存在伺服器，換機登入同一帳號即可。

<img width="255" height="114" alt="截圖 2026-12-07 晚上8 01 35" src="https://github.com/user-attachments/assets/152c29d4-9e0c-4f1f-89d8-9cedfa9b5d68" />

## 遊玩方式

1. 開啟網頁後等素材載入，按「開始遊戲」，選擇職業並建立角色。
2. 進入普隆德拉的噴泉廣場，靠近遠征隊長並與他交談。
3. 選擇第一關「普隆德拉原野」，點「出發」或按空白鍵，再確認難度。一般關卡（含 T3、T4）可在難度視窗選擇 1×、2× 或 3×，單人戰鬥中也能隨時切換。
4. 戰鬥中攻擊和技能會自動施放。移動角色避開怪物，升級時選擇要新增或強化的技能。

## 開放內容

- **特殊副本**　「特殊副本」NPC 站在噴泉廣場右側的遠征隊長與節慶主持人之間。
- **螞蟻地獄**　到普隆德拉南門找「特殊副本」NPC，選「螞蟻地獄」按「出發」，進場就能迎戰世界王蟻后（Maya）。。
- **擴充職業**：建立角色時可直接選擇跆拳、忍者、神槍手。
- **進階二轉技能**需逐招解鎖。選定專精後，在技能的紫色天賦節點投入至少 1 點，該技能才會進入遠征升級卡池。退回最後 1 點後，新遠征就抽不到該招。續玩時仍保留當局已取得的技能與強化卡。

## 好友

登入後，在選角畫面、噴泉廣場或南門開啟「好友」設定玩家 ID。輸入對方的完整玩家 ID 送出邀請，也能在南門點對方的角色名稱加入好友。對方接受後，帳號下所有角色共用這份名單。

## 公會

從選角畫面、噴泉廣場或南門打開「公會」。電腦可按 **Alt+G**，手機版噴泉廣場從「好友」進入。同帳號所有角色共用一席，每個公會最多 12 人。

訪客可直接在公會視窗按「前往登入」。若尚未設定玩家 ID，登入後按「設定玩家 ID」。登入或儲存 ID 完成後會自動回到公會視窗。若本機和雲端存檔有衝突，會先回到選角畫面讓你確認要保留哪份進度。

- **創會**　在南門開啟「公會 → 創會教學」，完成後領取一枚華麗金屬。挑選會徽並輸入 2–16 字的公會名，確認後消耗一枚。南門聊天輸入 `/guild "公會名"` 可預填名稱。還原角色存檔不會補發華麗金屬。
- **入會**　輸入完整公會名送出申請，或接受公會邀請。具招募權限的會員點選南門玩家時，只有對方尚未入會且可接收邀請，才會看到「邀請入會」。也可從好友名單邀請，或在「成員」輸入對方的玩家 ID。

### 普隆德拉公會戰

開啟「公會 → 情報 → 公會戰 · 普隆德拉」。每個整點開新場

### 遠征隊長與三人組隊

- 與南門的遠征隊長交談，可選「單人遠征」或「組隊」。單人遠征沿用原本的關卡、難度、解鎖與未完成存檔，結算或儲存退出後返回南門；已在隊伍時會先詢問是否離隊。
- 點南門的玩家名字可「邀請組隊」或「密語」；對方以目前角色接受即可入隊，邀請 60 秒內有效。沒有隊伍時會先自動建立。

## Fork 後發佈自己的網頁版

用 GitHub 網頁介面就能完成。先 Fork 一份，再設定 GitHub Pages，並執行一次 Auto Sync。以下步驟都在**你自己的 fork** 操作。

### 1. 建立自己的 fork

1. 在右上角按 **Fork**。在 **Owner** 選自己的帳號，**Repository name** 可保留原名或改名。
2. 保留 **Copy the main branch only**，再按 **Create fork**。

![GitHub 儲存庫右上角的 Fork 按鈕](https://docs.github.com/assets/cb-34352/images/help/repository/fork-button.png)

### 2. 設定 GitHub Pages

1. 在你的 fork 上方按 **Settings**，再從左側選單點 **Pages**。
2. 在 **Build and deployment** 底下打開 **Source** 選單，選 **GitHub Actions**。

![GitHub 儲存庫上方的 Settings 分頁](https://github.com/user-attachments/assets/d8148cc3-a834-4b39-905b-039ae3b50829)

### 3. 執行第一次部署

在你的 fork 上方按 **Actions**。如果 GitHub 提示工作流程尚未啟用，先按畫面上的啟用按鈕。

![GitHub 儲存庫上方的 Actions 分頁](docs/images/github-actions-tab.png)

1. 左側選 **Auto Sync**。若有停用提示，先按 **Enable workflow**。
2. 按 **Run workflow**，在 **Branch** 保留 `main`，再按選單中的 **Run workflow**。
3. 完成後會接著啟動 **Deploy RO Survivors to GitHub Pages**。到 Actions 點開這個流程，等 **deploy** 出現綠色勾勾。

![在 Actions 左側選擇 Auto Sync](docs/images/github-enable-workflow.png)

### 4. 開啟自己的遊戲網址

部署成功後，回到 **Settings → Pages**，按 **Visit site** 就能開始玩。

如果保留原本的儲存庫名稱，網址會是 `https://你的帳號.github.io/ro-survivors-github-page/`；改名後，網址最後一段會使用新的儲存庫名稱。

![GitHub Pages 發布成功後的網站網址和 Visit site 按鈕](https://github.com/user-attachments/assets/61e44a0a-001b-435a-8226-959319f3d812)

### 之後如何更新？

Auto Sync 啟用後，約每 20 分鐘會檢查一次（GitHub 排程可能延遲）。上游的 `main` 只放正式版本，有新版本時 Auto Sync 會把你的 `main` 更新到這個版本並重新部署。想立即更新時，到 **Actions → Auto Sync → Run workflow**，保留 `main` 執行即可。也可以直接在 **Code** 按 **Sync fork → Update branch**，網站會自動重新部署。

想改自己的版本，直接改 `main` 就好，改完會自動部署。之後有新版本時，Auto Sync 會像 Sync fork 一樣把正式版合併進來；如果和你的修改衝突，會停下並在紀錄中提示，不會覆蓋你的修改。

<details>
<summary>已經有舊 fork？先更新一次同步工具</summary>

在自己的 fork 回到 **Code**，按 **Sync fork → Update branch**，再照上面的第 3 步執行 Auto Sync。新版直接從 `main` 部署，不再需要設定 `published` 分支的部署許可；舊的 `published` 分支可以留著，也可以刪除。

舊版的檢查排程是每 6 小時一次，更新後才會改成每 20 分鐘。

![GitHub fork 首頁檔案列表上方的 Sync fork 選單](docs/images/github-sync-fork.png)

如果有自己的修改而發生衝突，請先處理衝突；不要用 **Discard commits** 捨棄修改。詳細處理方式見[發布與同步說明](docs/ci-publication.md)。

</details>

### 問題排除

- **找不到 Run workflow**：確認 Actions 已啟用，並在左側選擇 **Auto Sync**。
- **部署失敗**：點開失敗紀錄查看原因；修正後，再執行一次 **Auto Sync → Run workflow**。若訊息指出 `published` 分支不允許部署，表示 fork 還是舊版同步工具，先照上方「已經有舊 fork？」更新一次。
- **Auto Sync 失敗，紀錄寫 `without workflows permission`**：fork 還是舊版同步工具，而這次正式版更新了 workflow 檔，舊版無法自行更新，每次排程都會失敗。照上方「已經有舊 fork？」按一次 **Sync fork → Update branch**。
- **Auto Sync 提示「更新了自動化設定」**：GitHub 不允許自動流程替你更新 workflow 檔。到 **Code → Sync fork → Update branch** 更新一次即可。
- **Auto Sync 顯示「等待你處理」**：同一個正式版需要你處理（衝突、workflow 更新）時，只會失敗並寄通知一次，之後的排程顯示成功並在摘要提醒。按 **Sync fork** 處理後就會恢復。
- **網站暫時顯示 404**：確認 deploy 已成功，等幾分鐘後再從 **Settings → Pages → Visit site** 開啟。

其他情況見[發布與同步說明](docs/ci-publication.md)。

## 參與開發

主專案在 `dev` 分支開發，`main` 只放已發布的正式版本。Pull request 請選 `dev` 作為目標分支；送到 `main` 的 PR 若包含尚未上線的遊戲內容，檢查會失敗。

`ro-survivors-frontend-2026-12-02/sw.js` 裡的 `SHELL`、`ASSETS`、`PRECACHE` 在 git 中是佔位值，由 `scripts/precache.py` 依實際檔案計算：本機伺服器 `serve_local.py` 每次送出 `sw.js` 時計算，部署時寫進發布的副本。修改遊戲檔案不必更新 `sw.js`，也不要提交算好的值，`npm run check:light` 會擋下。新增的頂層 `.js`、`.css`、`.json` 會自動列入離線快取。

## MOD 與插件開發

[擴充開發指南](docs/extensions.md) 說明如何註冊怪物、單人波次、裝備掉落、翻譯與場景掛鉤。內附預設停用的範例 MOD。執行 `npm run test:startup` 可驗證範例並量測首頁讀取量。

### P2P 私人廣場

在首頁按「P2P 私人廣場」。房間可容納房主和 7 位朋友，每隊最多 3 人。一般單機遊玩不會建立 P2P 連線。

1. 私人廣場使用 WebRTC 直連，遊戲會在產生邀請碼或回應碼時透過 Google STUN 取得連線位址。**對方可能從連線碼取得你的 IP**，請只與信任的人交換。
2. 房主按「產生邀請碼」，私下傳給一位朋友。朋友按「加入朋友房間」，貼入邀請碼並產生回應碼。房主貼上回應碼後按「連線」。每位朋友都需要一組新碼，請在兩分鐘內完成。舊版 MOD 的代碼無法使用。
3. 雙方按「完成」，從「開始遊戲」選擇不同名稱的角色，進入噴泉廣場。點選朋友邀請組隊，隊長找遠征隊長選圖，隊員確認後出發。私人戰鬥只使用隊伍聊天，結束後返回噴泉廣場。
4. 房主可在廣場按「管理房間」繼續邀請或結束房間。關閉已連線的對話框會保留連線，關閉分頁會斷線。斷線後需重新交換連線碼並重新組隊。

房主負責轉送角色外觀、位置、等級、裝備評分、訊息和戰鬥資料，可以讀取這些內容。部分網路會阻擋直連，若無法連線，可換個網路重新產生邀請碼。南門與快速組隊使用原本的公開服務。

網址加上 `?nop2p=1` 可暫時停用。安裝與維護其他 MOD 請見[本機清單及私人廣場介面](docs/extensions.md#私人廣場連線)。
