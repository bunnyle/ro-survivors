# RO Survivors 驗證信寄件者

共用 Supabase Auth 會依遊戲的 `emailRedirectTo` 選用 RO Survivors 主旨與 HTML 範本。SMTP 轉送服務只在主旨和 HTML 範本標記都吻合時，將 `From` 的顯示名稱改成 RO Survivors。遊戲可使用專用的寄件網域並透過 Cloudflare Email Sending 的 HTTPS API 投遞。xAI Dating 郵件沿用原始的信件內容、SMTP 信封寄件地址與寄信金鑰。

正式環境用 [Compose 覆寫設定](compose.yml) 將 Auth 與轉送服務接到專用的內部網路。轉送服務只在該網路上監聽，Auth 使用私有 CA 驗證 STARTTLS，再用獨立 SMTP 帳密連線。轉送服務用 TLS 連到原本的 SMTP。

## 部署

1. 在正式環境的 Compose 環境檔中設定 `RO_AUTH_MAIL_BUILD_CONTEXT`、`RO_AUTH_MAIL_SUBNET`、`RO_AUTH_MAIL_ADDRESS`、`RO_AUTH_MAIL_USER` 和 `RO_AUTH_MAIL_PASS`。將 TLS 目錄設為 `RO_AUTH_MAIL_TLS_DIR`，放入 `ca.pem`、`server.pem` 與 `server-key.pem`。伺服器憑證需包含 DNS 名稱 `ro-auth-mail-ingress`，Auth 容器只掛載 CA 憑證。沿用原本的 `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS` 與 `SMTP_ADMIN_EMAIL`。
遊戲寄件網域在 Cloudflare Email Sending 啟用後，將 `RO_AUTH_MAIL_GAME_SENDER` 設為該網域的寄件地址，並設定 `RO_AUTH_MAIL_GAME_CF_ACCOUNT_ID` 和具備 Email Sending: Edit 的 `RO_AUTH_MAIL_GAME_CF_API_TOKEN`。這三項都留空時，遊戲沿用既有寄件服務。

2. 將 `compose.yml` 加到 Supabase Compose 設定。先建置與啟動 `ro-auth-mail`，確認容器健康。在容器內執行 `python -B relay.py check-upstream`，可用 TLS 測試上游 SMTP 登入而不寄信。
3. 在 Auth 的 Magic link or OTP 和 Confirm sign up 範本中，主旨與 HTML 都要依 `.RedirectTo` 完整比對下表。其他請求使用共用服務原本的範本。
4. 重新建立 `auth` 服務，確認它能連上轉送服務，再發布含對應設定的遊戲前端。若要回復直連 SMTP，移除 Auth 的轉送設定並重新建立 `auth`。

| Supabase Auth 範本 | 遊戲設定 | 主旨 | HTML |
| --- | --- | --- | --- |
| Confirm sign up | `emailRedirectTo` | RO Survivors 註冊驗證碼 | [註冊與重寄](ro-survivors-signup-code.html) |
| Magic link or OTP | `emailRedirectTo` | RO Survivors 登入驗證碼 | [一般驗證](ro-survivors-code.html) |
| 兩種範本 | `resetEmailRedirectTo` | RO Survivors 重設密碼驗證碼 | [忘記密碼](ro-survivors-reset-code.html) |

## 測試

安裝 `requirements.txt` 後，在此目錄執行 `python -m unittest -v test_relay`。測試會在本機啟動 SMTP，驗證 TLS、帳密和寄件地址檢查、遊戲信的顯示名稱和 xAI Dating 信件的位元組一致性。
