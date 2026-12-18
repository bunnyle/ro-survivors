// Cloud save for this fork: optional player accounts that keep the browser save
// (the same data as Export save) on the server, so it follows the player to
// other devices and the GM can see it. Playing without an account still works
// exactly as before. Server: cloudflare/cloud/api.mjs (/cloud/api/*).
const API = new URL("/cloud/api/", location.origin).href;
const SESSION_KEY = "ro-survivors-cloud.v1";
const SYNC_MS = 60_000;
const MAX_BEACON = 60_000;

let ctx = null;          // {translate, dialog, refresh, rules, readProgress, makeSave, readSave, replaceProgress, prepareDownload, download}
let session = load();    // {token, name, rev, hash, at}
let pending = null;      // server save waiting to be applied: {rev, save, by, conflict}
let busy = false;
let statusEl = null, buttonEl = null;
let markReady;
const ready = new Promise(resolve => { markReady = resolve; });
const accountChanged = () => window.dispatchEvent(new Event("ro-account"));

function load() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)) ?? null; } catch { return null; }
}
function store() {
  try { session ? localStorage.setItem(SESSION_KEY, JSON.stringify(session)) : localStorage.removeItem(SESSION_KEY); } catch {}
  render();
}
const t = (...words) => ctx ? ctx.translate(...words) : words[1];
const isSelecting = () => !document.getElementById("charselect")?.classList.contains("hidden");

async function call(method, path, body, keepalive = false) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (session?.token) headers.authorization = `Bearer ${session.token}`;
  const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), keepalive });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || String(res.status)), { status: res.status, body: data });
  return data;
}

// The progress data in a stable order, so the same progress gives the same text.
function snapshot() {
  const entries = ctx.readProgress(localStorage);
  const sorted = new Map([...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const save = ctx.makeSave(sorted);
  return { save, text: JSON.stringify(save.data) };
}
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return `${text.length}:${h.toString(36)}`;
}
const characterCount = save => (save?.data?.["ro-survivors.characters.v1"] ?? []).length;

function message(code, body = {}) {
  const left = Number(body?.left) || 0;
  const text = {
    wrong: t("Usuario o contraseña incorrectos.", "Wrong name or password.", "帳號或密碼錯誤。", "Usuário ou senha incorretos.", "名前かパスワードが違います。"),
    taken: t("Ese nombre ya existe.", "That name is taken.", "這個帳號名已被使用。", "Esse nome já existe.", "その名前は使われています。"),
    badName: t("El nombre lleva de 3 a 16 letras, números o _.", "Names are 3–16 letters, digits or _.", "帳號名需為 3–16 個字、數字或 _。", "O nome tem de 3 a 16 letras, números ou _.", "名前は3〜16文字の文字・数字・_です。"),
    badPassword: t("La contraseña lleva de 6 a 128 caracteres.", "Passwords are 6–128 characters.", "密碼需為 6–128 個字元。", "A senha tem de 6 a 128 caracteres.", "パスワードは6〜128文字です。"),
    slow: t("Demasiados intentos. Espera unos minutos.", "Too many tries. Wait a few minutes.", "嘗試太多次，請稍後再試。", "Muitas tentativas. Espere alguns minutos.", "試行回数が多すぎます。少し待ってください。"),
    regClosed: t("La creación de cuentas está cerrada.", "Sign-ups are closed for now.", "暫時停止註冊。", "Cadastros fechados.", "新規登録は停止中です。"),
    banned: t("Esta cuenta está bloqueada.", "This account is blocked.", "這個帳號已被封鎖。", "Esta conta está bloqueada.", "このアカウントは停止されています。"),
    tooBig: t("El guardado es demasiado grande.", "The save is too large.", "存檔太大。", "O save é grande demais.", "セーブが大きすぎます。"),
    badAnswers: t("Contesta las 5 preguntas de seguridad.", "Answer all 5 security questions.", "請回答全部 5 條安全問題。", "Responda as 5 perguntas de segurança.", "5つの秘密の質問すべてに答えてください。"),
    ticket: t("Ha pasado demasiado tiempo. Vuelve a contestar las preguntas.", "That took too long. Answer the questions again.", "時間太耐，請重新回答安全問題。", "Demorou demais. Responda as perguntas de novo.", "時間切れです。もう一度質問に答えてください。"),
    wrongAnswers: left > 1
      ? t(`Usuario o respuestas incorrectos. Te quedan ${left} intentos esta semana.`, `Wrong name or answers. ${left} tries left this week.`, `帳號或答案錯誤，本星期仲可以試 ${left} 次。`, `Usuário ou respostas incorretos. Restam ${left} tentativas nesta semana.`, `名前か答えが違います。今週はあと${left}回です。`)
      : left === 1
        ? t("Usuario o respuestas incorrectos. Te queda 1 intento esta semana.", "Wrong name or answers. 1 try left this week.", "帳號或答案錯誤，本星期仲可以試 1 次。", "Usuário ou respostas incorretos. Resta 1 tentativa nesta semana.", "名前か答えが違います。今週はあと1回です。")
        : t("Usuario o respuestas incorrectos. No te quedan intentos esta semana.", "Wrong name or answers. No tries left this week.", "帳號或答案錯誤，本星期已經冇得再試。", "Usuário ou respostas incorretos. Sem tentativas nesta semana.", "名前か答えが違います。今週はもう試せません。"),
  }[code];
  return text ?? t("No se pudo conectar con el servidor.", "Could not reach the server.", "無法連線到伺服器。", "Não foi possível conectar.", "サーバーに接続できません。");
}

function info(title, text) {
  ctx.dialog(title, "", [{ label: "OK", primary: true }]);
  const p = document.createElement("p");
  p.textContent = text;
  document.getElementById("npc-text").appendChild(p);
}
const title = () => t("Guardado en la nube", "Cloud save", "雲端存檔", "Save na nuvem", "クラウドセーブ");

function render() {
  if (!buttonEl) return;
  buttonEl.textContent = title();
  if (!session) {
    statusEl.textContent = t("Sin cuenta: el progreso solo está en este navegador.", "No account: progress is only in this browser.", "未登入：進度只存在這個瀏覽器。", "Sem conta: o progresso fica só neste navegador.", "未ログイン：進行状況はこのブラウザーだけに保存されます。");
    return;
  }
  const when = session.at ? new Date(session.at).toLocaleTimeString(document.documentElement.lang || undefined, { hour: "2-digit", minute: "2-digit" }) : "—";
  statusEl.textContent = `${session.name} · ` + (pending
    ? t("Hay cambios en la nube", "Newer save in the cloud", "雲端有較新的存檔", "Save mais novo na nuvem", "クラウドに新しいセーブがあります")
    : t("Sincronizado", "Synced", "已同步", "Sincronizado", "同期済み") + ` ${when}`);
}

function apply(save, rev, backup) {
  const checked = ctx.readSave(JSON.stringify(save), ctx.rules);
  const previous = ctx.readProgress(localStorage);
  if (backup && previous.size) {
    const file = ctx.prepareDownload(ctx.makeSave(previous), "backup");
    ctx.download(file.link);
    setTimeout(() => URL.revokeObjectURL(file.url), 60_000);
  }
  ctx.replaceProgress(localStorage, previous, checked.data);
  session.rev = rev;
  session.hash = hash(snapshot().text);
  session.at = Date.now();
  pending = null;
  store();
  ctx.refresh();
}

async function upload({ force = false, beacon = false } = {}) {
  if (!session || busy || (pending && !force)) return;
  const { save, text } = snapshot();
  const h = hash(text);
  if (h === session.hash && !force) return;
  if (beacon && text.length > MAX_BEACON) return;
  busy = true;
  try {
    const result = await call("PUT", "save", { baseRev: session.rev ?? 0, save }, beacon);
    session.rev = result.rev;
    session.hash = h;
    session.at = Date.now();
    store();
  } catch (error) {
    if (error.status === 409) {
      pending = { rev: error.body.rev, save: error.body.save, by: error.body.by, conflict: true };
      render();
      resolvePending();
    } else if (error.status === 401 || error.status === 403) {
      signOut(false);
      if (error.status === 403) info(title(), message("banned"));
    }
  } finally {
    busy = false;
  }
}

async function pull() {
  if (!session) return;
  try {
    const server = await call("GET", "save");
    if (!server.save) { await upload({ force: true }); return; }
    if (server.rev === session.rev) return;
    // Same progress here and in the cloud (e.g. signing in again on this device).
    const here = snapshot().text;
    if (server.save.data && hash(JSON.stringify(server.save.data)) === hash(here)) {
      session.rev = server.rev; session.hash = hash(here); session.at = Date.now(); pending = null; store();
      return;
    }
    const changedHere = hash(snapshot().text) !== session.hash;
    pending = { rev: server.rev, save: server.save, by: server.by, conflict: changedHere };
    render();
    resolvePending();
  } catch (error) {
    if (error.status === 401 || error.status === 403) signOut(false);
  }
}

// Server saves are only swapped in on the character screen, never mid-run.
function resolvePending() {
  if (!pending || !isSelecting() || !document.getElementById("npc-dialog")?.classList.contains("hidden")) return;
  const next = pending;
  const localEmpty = characterCount(snapshot().save) === 0;
  if (!next.conflict || next.by === "gm" || localEmpty) {
    try { apply(next.save, next.rev, next.conflict && !localEmpty); } catch (error) { console.error("Cloud save", error); pending = null; render(); }
    return;
  }
  ctx.dialog(title(), "", [
    { label: t("Usar este dispositivo", "Keep this device", "使用這部裝置", "Usar este dispositivo", "この端末を使う"), run: () => { session.rev = next.rev; pending = null; upload({ force: true }); } },
    { label: t("Usar la nube", "Use cloud save", "使用雲端存檔", "Usar a nuvem", "クラウドを使う"), primary: true, run: () => { try { apply(next.save, next.rev, true); } catch (e) { console.error(e); } } },
  ]);
  const p = document.createElement("p");
  p.textContent = t(
    "Este navegador y la nube tienen progreso distinto. Si eliges la nube, se descargará antes una copia de este navegador.",
    "This browser and the cloud have different progress. If you pick the cloud save, a backup of this browser downloads first.",
    "這個瀏覽器和雲端的進度不同。選擇雲端存檔時，會先下載這個瀏覽器的備份。",
    "Este navegador e a nuvem têm progresso diferente. Se escolher a nuvem, um backup deste navegador será baixado antes.",
    "このブラウザーとクラウドの進行状況が違います。クラウドを選ぶと、先にこのブラウザーのバックアップをダウンロードします。");
  document.getElementById("npc-text").appendChild(p);
}

async function signIn(kind, name, password) {
  try {
    const result = await call("POST", kind, { name, password });
    session = { token: result.token, name: result.name, rev: 0, hash: "", at: 0 };
    store();
    await pull();
    checkGm();
    // A choice between this browser and the cloud save, if needed, is already showing.
    if (!document.getElementById("npc-dialog")?.classList.contains("hidden")) return;
    info(title(), t("Cuenta conectada. Tu progreso se guardará en la nube.", "Signed in. Your progress now saves to the cloud.", "已登入，進度會自動儲存到雲端。", "Conectado. Seu progresso será salvo na nuvem.", "ログインしました。進行状況はクラウドに保存されます。"));
  } catch (error) {
    info(title(), message(error.message));
  }
}

function signOut(tell = true) {
  if (session?.token) call("POST", "logout").catch(() => {});
  session = null;
  pending = null;
  store();
  checkGm();
  if (tell) info(title(), t("Has salido. El progreso sigue en este navegador.", "Signed out. Your progress stays in this browser.", "已登出，進度仍保留在這個瀏覽器。", "Você saiu. O progresso continua neste navegador.", "ログアウトしました。進行状況はこのブラウザーに残ります。"));
}

function openPanel() {
  if (session) {
    ctx.dialog(title(), "", [
      { label: t("Salir", "Sign out", "登出", "Sair", "ログアウト"), run: () => signOut() },
      { label: t("Sincronizar ahora", "Sync now", "立即同步", "Sincronizar agora", "今すぐ同期"), primary: true, run: async () => { await upload(); await pull(); render(); } },
    ]);
    const p = document.createElement("p");
    p.textContent = t("Cuenta", "Account", "帳號", "Conta", "アカウント") + ` · ${session.name}`;
    document.getElementById("npc-text").appendChild(p);
    return;
  }
  // Sign-in and sign-up live on the opening screen (with security questions).
  if (globalThis.roShowAccount) { globalThis.roShowAccount("login"); return; }
  const form = document.createElement("div");
  form.className = "cloud-save-form";
  const field = (type, placeholder, auto) => {
    const input = document.createElement("input");
    Object.assign(input, { type, placeholder, autocomplete: auto, maxLength: type === "password" ? 128 : 16 });
    input.style.cssText = "display:block;width:100%;margin:6px 0;padding:8px;font:inherit;border-radius:8px;border:1px solid #9fb2d1";
    form.appendChild(input);
    return input;
  };
  const note = document.createElement("p");
  note.textContent = t(
    "Con una cuenta, tu progreso se guarda en la nube y puedes jugar desde otros dispositivos.",
    "With an account, your progress is kept in the cloud and you can play from other devices.",
    "登入帳號後，進度會存到雲端，可以在其他裝置繼續玩。",
    "Com uma conta, seu progresso fica na nuvem e você pode jogar em outros dispositivos.",
    "アカウントがあれば、進行状況がクラウドに保存され、他の端末でも遊べます。");
  form.appendChild(note);
  const name = field("text", t("Usuario", "Account name", "帳號名", "Usuário", "アカウント名"), "username");
  const password = field("password", t("Contraseña", "Password", "密碼", "Senha", "パスワード"), "current-password");
  const warn = document.createElement("p");
  warn.textContent = t(
    "No hay recuperación de contraseña: apúntala.",
    "There is no password recovery, so keep it safe.",
    "目前沒有找回密碼功能，請記好密碼。",
    "Não há recuperação de senha: guarde-a bem.",
    "パスワードの再設定はできません。忘れないでください。");
  warn.style.fontSize = "12px";
  form.appendChild(warn);
  ctx.dialog(title(), "", [
    { label: t("Cancelar", "Cancel", "取消", "Cancelar", "キャンセル") },
    { label: t("Crear cuenta", "Create account", "建立帳號", "Criar conta", "アカウント作成"), run: () => signIn("register", name.value, password.value) },
    { label: t("Entrar", "Sign in", "登入", "Entrar", "ログイン"), primary: true, run: () => signIn("login", name.value, password.value) },
  ]);
  document.getElementById("npc-text").appendChild(form);
  name.focus();
}

// In-game GM tools, only for accounts the server marks as GM (gm-tools.js).
let gmTools = null;
async function checkGm() {
  let me = null;
  if (session) {
    try { me = await call("GET", "me"); } catch (error) { if (error.status === 401 || error.status === 403) signOut(false); return; }
  }
  if (me?.gm) {
    gmTools ??= await import("./gm-tools.js").catch(() => null);
    gmTools?.installGmTools({
      call,
      translate: (...words) => t(...words),
      characters: () => (snapshot().save.data["ro-survivors.characters.v1"] ?? []).map(c => ({ id: c.id, name: c.name })),
      beforeChange: () => upload(),
      sync: () => pull(),
      refresh: () => ctx.refresh(),
    }, me.flags ?? {});
  } else {
    gmTools?.removeGmTools();
  }
}

function visit() {
  try {
    if (sessionStorage.getItem("ro-survivors-cloud.visit")) return;
    sessionStorage.setItem("ro-survivors-cloud.visit", "1");
  } catch {}
  let first = false;
  try { first = !localStorage.getItem("ro-survivors-cloud.visited"); localStorage.setItem("ro-survivors-cloud.visited", "1"); } catch {}
  let referrer = "";
  try { if (document.referrer && new URL(document.referrer).host !== location.host) referrer = document.referrer; } catch {}
  const params = new URLSearchParams(location.search);
  const device = matchMedia("(display-mode: standalone)").matches ? "app" : matchMedia("(pointer: coarse)").matches ? "mobile" : "desktop";
  fetch(API + "visit", {
    method: "POST", headers: { "content-type": "application/json" }, keepalive: true,
    body: JSON.stringify({ referrer, ref: params.get("ref") ?? params.get("utm_source") ?? "", lang: navigator.language, device, first }),
  }).catch(() => {});
}

export function installCloudSave(context) {
  if (ctx) return;
  ctx = context;
  const actions = document.getElementById("save-transfer-actions");
  if (!actions) return;
  buttonEl = document.createElement("button");
  buttonEl.type = "button";
  buttonEl.className = "ro-btn small";
  buttonEl.onclick = openPanel;
  actions.appendChild(buttonEl);
  statusEl = document.createElement("div");
  statusEl.className = "cloud-save-status";
  statusEl.style.cssText = "flex-basis:100%;font-size:12px;opacity:.8;text-align:center";
  actions.appendChild(statusEl);
  window.addEventListener("ro-lang", render);
  render();
  import("./feedback.js").then(f => f.installFeedback({ actions, call, translate: t, dialog: ctx.dialog, info })).catch(error => console.error("Feedback", error));
  markReady();
  const charselect = document.getElementById("charselect");
  if (charselect) new MutationObserver(resolvePending).observe(charselect, { attributes: true, attributeFilter: ["class"] });
  const npc = document.getElementById("npc-dialog");
  if (npc) new MutationObserver(resolvePending).observe(npc, { attributes: true, attributeFilter: ["class"] });
  setInterval(() => upload(), SYNC_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") upload({ beacon: true });
    else pull();
  });
  window.addEventListener("pagehide", () => upload({ beacon: true }));
  pull();
  checkGm();
}

visit();

// The opening screen's Enter / Create account / forgotten-password forms
// (build/main-*.js, installLocalAccounts) call these. Errors are thrown as
// text the form shows; success returns quietly and the form starts the game.
async function startSession(kind, body) {
  await ready;
  let result;
  try { result = await call("POST", kind, body); } catch (error) { throw new Error(message(error.message, error.body)); }
  session = { token: result.token, name: result.name, rev: 0, hash: "", at: 0 };
  store();
  return result;
}

export async function accountLogin(name, password) {
  await startSession("login", { name, password });
  await pull();
  checkGm();
  accountChanged();
}

// uploadDevice: the "upload this device's characters" box. Without it the new
// account starts empty, after a backup file of this browser's progress.
export async function accountRegister(name, password, uploadDevice, answers) {
  await startSession("register", { name, password, ...(answers ? { answers } : { declined: true }) });
  if (uploadDevice) {
    await upload({ force: true });
  } else {
    const empty = ctx.makeSave(new Map());
    try {
      const result = await call("PUT", "save", { baseRev: 0, save: empty });
      apply(empty, result.rev, characterCount(snapshot().save) > 0);
    } catch (error) { console.error("Cloud save", error); }
  }
  checkGm();
  accountChanged();
}

export async function accountCheckRecovery(name, answers) {
  await ready;
  try { return (await call("POST", "recover/check", { name, answers })).ticket; }
  catch (error) { throw new Error(message(error.message, error.body)); }
}

export async function accountRecover(ticket, password) {
  await startSession("recover", { ticket, password });
  await pull();
  checkGm();
  accountChanged();
}

export async function accountLogout() {
  await ready;
  if (session) signOut(false);
  accountChanged();
}
