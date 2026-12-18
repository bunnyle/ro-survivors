# 自架雲端存檔

用 Email 和密碼登入後，遊戲會自動上傳已儲存的進度。新裝置登入後，會在首頁或角色選擇畫面載入雲端備份。還原前會將原有進度存入「存檔紀錄」。

兩台裝置各自修改了同一份存檔，或這個瀏覽器已有來源不同的進度時，遊戲會暫停自動同步。在「雲端存檔」可先預覽，再選擇保留本機進度或載入雲端進度。登出後，已套用的進度仍可在這個瀏覽器遊玩。

## 進度保護

- 同一個帳號一次可在一台裝置遊玩。換機登入時，按「在此裝置接管」。原裝置會暫停遊戲，儲存可續玩的關卡並補傳最新進度，完成後由新裝置繼續遊玩。
- 如果原裝置已關閉、斷線或無法完成同步，約 4 秒後可選「從雲端接管」。這會使用伺服器最後確認的存檔。尚未上傳的進度可能只留在原裝置。若要保留這些進度，先讓原裝置連線完成同步。兩份存檔有衝突時，請先預覽再選擇。
- 接管時伺服器會保留該版本的雲端還原點，同一版本只存一份。原裝置的舊遊玩權限立即失效。若沒有主動接管或登出，伺服器仍會在最後一次確認後 60 秒釋放遊玩權限。訪客可以離線遊玩。
- 角色、背包、精煉、寵物及關卡結算寫入本機時，會立即排入同步。可續玩的單人關卡在升級、撿到裝備、卡片、寵物蛋或寶石時也會記錄關卡進度。組隊等無法中途續玩的模式以結算後的永久進度為準。
- 重要事件會合併同一批變更，連續上傳間隔至少 2 秒。一般進度每 4 秒在本機比對，通常每 12 秒才需要上傳一次。前景遊戲約每 25 至 28 秒確認遊玩權限和雲端版本。進度相同時只確認版本。
- 在「雲端存檔」選「雲端歷史備份」，按時間預覽角色與等級，再按「還原此版本」。還原會同時更新本機與雲端，先前的本機進度會保存在「存檔紀錄」，原雲端進度會保存在雲端歷史。每個帳號最多保留 10 份舊版本。一般自動存檔每 5 分鐘最多保留一份被取代的版本，手動覆蓋和歷史還原另行保留。

## 帳號設定

正式站首頁預設開啟「登入」。用 Email 和密碼登入、完成註冊驗證，或使用仍有效的登入狀態時，遊戲確認雲端進度後直接顯示角色選擇。若有其他裝置在遊玩或兩份存檔有衝突，請先依提示處理。也可選「訪客」在本機遊玩。登入後回到首頁的「登入」分頁，可選「開始遊玩」或「南門組隊聊天」，再選擇角色。

勾選「記住帳號」後，這個瀏覽器會在登入成功時記住 Email。登出後會自動填入 Email，密碼欄保持空白。取消勾選即可清除記住的 Email。這個選項不會改變登入狀態的有效時間。

如果註冊時確認信箱已註冊，遊戲會回到「登入」並帶入這次輸入的 Email。密碼欄會清空，可以直接登入或選「忘記密碼」。這個提示只根據既有註冊請求的回應顯示，不會在輸入信箱時查詢帳號。

寄信後，「重新寄送」會倒數 60 秒。倒數期間仍可輸入並送出驗證碼。在首頁切換「訪客」、「登入」和「註冊」分頁，切回時會保留原步驟、已填內容和剩餘秒數。密碼及驗證碼只暫存在目前頁面，重新整理、進入遊戲或登入後會清除。重新整理後，倒數期間可在原流程輸入同一個信箱，選「輸入驗證碼」繼續。倒數依信箱和用途分開計算，只在瀏覽器記錄雜湊值和截止時間，伺服器仍會檢查寄信頻率。

雲端備份會原樣保留遊戲數值。等級、點數、掉落、精煉、卡片或寶石超出預期，以及裝備 UID 重複時，伺服器只在後台記錄警告，仍會完成備份。先前同步失敗的玩家可在原裝置重新登入，確認顯示「進度已同步」後再換裝置。已存在的進度衝突仍需先預覽和確認。

已登入後出現「進度未通過檢查」表示伺服器拒絕寫入，這次同步沒有改動本機或雲端進度。按「查看本機角色」可使用這台裝置已有的進度，並在選角畫面匯出存檔。確認同步成功前，請保留原裝置的資料。新裝置若沒有本機進度，會優先下載已有的雲端存檔。

忘記密碼或過去只用驗證碼登入的玩家可選「忘記密碼」，驗證信箱後設定新密碼，再回到登入畫面使用新密碼登入。重設期間的驗證只保存在記憶體中，遊戲會等玩家登入後再同步進度。

南門左上角會分別顯示連線狀態和「訪客」或「已登入」。有玩家 ID 時會一併顯示 ID，不會顯示 Email。在「好友」或「雲端存檔」可以設定唯一的玩家 ID。好友邀請與名單用 Supabase 帳號 UUID 對應玩家。登入後可搜尋完整的玩家 ID、送出邀請、接受或拒絕邀請，以及移除好友。玩家 ID 資料表只儲存 ID 和帳號 UUID，現有的資料庫權限只允許玩家讀取自己的資料。

兩人都已登入並設定玩家 ID 時，點南門其他玩家的名字，選單第一項為「加入好友」。已經是好友、任一方已送出邀請，或對方目前無法加入時，按鈕會停用。收件人可以在「好友邀請」視窗選「接受」、「拒絕」或「稍後」。選「稍後」只會收起視窗，邀請仍保留在「好友」的「收到的邀請」清單中。

## 啟用

1. 準備一個由網站維運者管理的 Supabase 專案。啟用 Email 登入、新帳號註冊和信箱確認，在 **Magic link or OTP** 及 **Confirm sign up** 兩個範本放入 `{{ .Token }}`，正式站設定可寄給玩家的 SMTP。遊戲在確認註冊、忘記密碼和變更密碼時使用信箱驗證碼。[Email OTP 設定](https://supabase.com/docs/guides/auth/auth-email-passwordless) · [SMTP 設定](https://supabase.com/docs/guides/auth/auth-smtp)
2. 在該專案執行 [cloud-save.sql](../server/cloud-save.sql) 和 [player-profiles.sql](../server/player-profiles.sql)。存檔與玩家 ID 都用原本的登入帳號識別。[Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
3. 在 [cloud-save-config.json](../ro-survivors-frontend-2026-12-02/cloud-save-config.json) 填入網站的 Supabase HTTPS URL 和 publishable key，或舊版 anon key。此檔隨 GitHub Pages 發布，僅填寫公開用的 key。[Supabase API Keys](https://supabase.com/docs/guides/api/api-keys)
4. 發布後以測試信箱從首頁登入，在第一個裝置建立角色並等待「進度已同步」。另一個瀏覽器設定檔以同一信箱登入後，確認角色自動出現在角色選擇畫面。

正式站共用 `xai-dating-prod` 的 Supabase Auth 與寄信服務。註冊與重寄註冊信使用 Confirm sign up 範本，遊戲讀取 `signupEmailSubject` 提示玩家查找「RO Survivors 註冊驗證碼」。登入後設定密碼使用 Magic link or OTP 範本與 `emailSubject`。兩者共用 `emailRedirectTo`。忘記密碼使用 `resetEmailRedirectTo` 和 `resetEmailSubject` 選用「RO Survivors 重設密碼驗證碼」。

遊戲驗證信由 Cloudflare Email Sending 以 RO Survivors <noreply@ro.philforge.com> 寄出。xAI Dating 的信件沿用原本的 Resend 設定。共用登入服務的 SMTP 轉送方式見 [寄件者設定](../server/auth-email/README.md)。兩個服務共用 Email 登入身分，登入後的遊戲備份寫入專用的 `ro_cloud_saves` 表。套用資料表後若 PostgREST 尚未讀到它，可執行 `notify pgrst, 'reload schema';`。

`allowedOrigins` 用來控制哪些遊戲網頁顯示雲端存檔入口，本機開發網址和未設定這個欄位的自架站可以直接啟用。各自架站可填自己的 Supabase URL 和公開金鑰，並將 `emailSender` 設為該站實際使用的寄件者名稱。如果與另一項服務共用密碼，可將 `sharedPassword` 設為 `true`，在更改密碼時提示玩家影響範圍。清空 URL 和公開金鑰後，網站只提供本機存檔及 JSON 匯出、匯入。

自架站可在套用玩家 ID 資料表後執行 [friends.sql](../server/friends.sql)，並在雲端設定開啟 `friendsEnabled`。搜尋結果只顯示玩家 ID 和目前的好友關係，邀請只能由當事人處理。

自架站要啟用進度保護，請在已有 `ro_cloud_saves` 的資料庫執行一次 [cloud-save-protection.sql](../server/cloud-save-protection.sql)，並部署設定了 `saveProtection: true` 的新版前端。這項遷移會保留現有存檔，為每份存檔建立第一個還原點，並將寫入權限改由驗證登入工作階段、遊玩權限與存檔版本的資料庫函式處理。已開啟舊版的玩家需重新載入遊戲。

接著執行 [cloud-handoff.sql](../server/cloud-handoff.sql)，確認 Supabase Realtime 支援資料庫廣播，再開啟 `liveHandoff: true`。登入期間遊戲透過帳號專屬的私有 WebSocket 頻道接收接管請求和完成通知。存檔資料仍使用原有的版本檢查與寫入流程。伺服器只為每個帳號保留一筆待處理的請求，有效期 20 秒。

存檔檢查及警告紀錄須依序套用新版 [game-security.sql](../server/game-security.sql) 和 [save-rejections.sql](../server/save-rejections.sql)，再更新前端。舊的拒絕紀錄仍會保留。管理員可按[後台操作說明](../server/game-guard/README.md)查詢。

南門好友邀請還需要 [遊戲防護](../server/game-guard/README.md)。套用 [town-friends.sql](../server/town-friends.sql) 後，啟用 `townFriendsEnabled`、`friendsEnabled` 與 `saveProtection`。南門只公開本次造訪的隨機代碼。開啟選單和送出邀請時，伺服器會核對裝置、玩家與好友狀態。通知沿用帳號的私人連線，漏接時仍可在好友清單回覆。

接著套用 [friend-presence.sql](../server/friend-presence.sql)，更新遊戲防護服務與前端。只在角色或場景改變、重新取得遊玩權限時回報狀態，沿用 60 秒的遊玩權限判斷是否在線。開啟名單期間每 6 秒更新一次。只有已互相接受的好友能讀到角色與所在位置，邀請中的玩家看不到。若伺服器還沒更新，名單顯示「狀態未知」。

南門透過本次造訪的代碼和連線 ID 找到玩家。跨場景的密語、組隊與裝備請求沿用南門加密格式，使用另一組暫時金鑰，經帳號私人頻道傳送。伺服器會核對雙方遊玩權限及好友關係，玩家 ID 不會加入南門的公開廣播。

## 公會服務

在已有帳號、好友、存檔保護、接管、防護與南門好友功能的資料庫，於 `town-friends.sql` 後執行一次 [guilds.sql](../server/guilds.sql)。先更新資料庫，再發布前端。更新 [game-guard](../server/game-guard/README.md) 可讓公會讀寫各自限流。無須改動戰鬥節點。前端 `cloud-save-config.json` 的 `saveProtection`、`friendsEnabled`、`townFriendsEnabled`、`guildsEnabled` 需同時啟用。暫停入口可將 `guildsEnabled` 設為 `false`，資料仍會保留。

公會會籍、華麗金屬、申請與訊息都存在 `ro_guard`。客戶端透過 `ro_guild_snapshot` 與 `ro_guild_action` 讀寫，須有有效登入及遊玩權限。公會使用現有的帳號私人頻道傳送變更提示，收到後重新核對會籍再讀資料。開啟公會時會刷新，視窗可見期間每 15 秒補查。成員的在線狀態依雲端遊玩權限估計，離線後最久約一分鐘才過期。南門名牌依會籍自動顯示會徽、公會名與職稱，僅供辨識。新版前端忽略舊版的 `display` 設定，無須遷移資料。邀請仍須核對本次南門造訪識別。

可在裝有 PostgreSQL 16 工具、Node 及 Chrome 的開發機執行 `npm ci` 和 `npm run test:guilds`。測試會建立獨立的本機 PostgreSQL，在模擬 Auth 及 Realtime 環境套用實際遷移，驗證 [SQL 權限與會籍](../tests/guilds.sql)、最後一席的併發處理和雙人瀏覽器操作。測試結束會關閉並移除測試資料庫。

## 本機驗證

在獨立測試資料庫套用上述遷移後，可執行 [存檔保護測試](../tests/cloud-save-protection.sql) 和 [裝置接管測試](../tests/cloud-handoff.sql) 驗證權限、併發接管、過期請求和歷史備份。測試結束會回滾測試用資料。

好友權限和斷線情境可執行 [南門邀請測試](../tests/town-friends.sql) 與 [好友狀態測試](../tests/friend-presence.sql)。執行 `node tests/game-friends-browser.mjs` 會啟動本機組隊服務，透過模擬的帳號與南門連線測試兩個帳號間的互動。

使用 `serve_local.py` 測試其他 Supabase 專案時，須讓本機伺服器的 Content Security Policy 允許該專案的來源。

執行 `node tests/cloud-save-browser.mjs`，使用兩個獨立的 Chrome 設定檔與模擬的 Supabase API 驗證換裝置流程。測試會載入遊戲本身的首頁與角色選擇畫面。正式啟用時另外驗證 Email 投遞與實際 Supabase 專案。
