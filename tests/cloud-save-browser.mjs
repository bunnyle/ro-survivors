import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {existsSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";

const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], {
  cwd: new URL("../", import.meta.url),
});
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const email = "player@example.test";
const owner = randomUUID();
const testToken = "test-cloud-session";
const authUser = {id: owner, email, aud: "authenticated", app_metadata: {}, user_metadata: {}};
const authResponse = {access_token: testToken, refresh_token: "test-refresh-token", expires_in: 3600, user: authUser};
const firstPassword = "Test-123";
const updatedPassword = "Edit-234";
const resetPassword = "Next-456";
let password;
let pendingSignup;
let signupRequests = 0;
let signupResends = 0;
let signupFailure;
let resendFailure;
let claimedId;
let lastOtpCreatesUser;
let otpRequests = 0;
const gameEmailRedirect = "https://xaidating.com/auth/callback?client=ro-survivors";
const gameEmailSubject = "RO Survivors 登入驗證碼";
const signupEmailSubject = "RO Survivors 註冊驗證碼";
const resetEmailRedirect = "https://xaidating.com/auth/callback?client=ro-survivors-reset-password";
const resetEmailSubject = "RO Survivors 重設密碼驗證碼";
let lastOtpRedirect;
const charactersKey = "ro-survivors.characters.v1";
const errors = [];
let browser;
let row;
let raceOnWrite = false;

function character(id, name) {
  return {id, name, job: "swordsman", slot: 0, level: 12, jobLevel: 6, record: {},
    look: {gender: "m", hair: 1, hairColor: 0, cloth: 0}};
}

const oldCharacter = character("old-device", "OriginalHero");

async function startDevice(base, viewport, seed, enabled = true, protection = null) {
  const context = await browser.newContext({viewport, locale: "zh-TW", reducedMotion: "reduce", serviceWorkers: "block"});
  const page = await context.newPage();
  page.on("pageerror", error => {
    errors.push(error);
    console.error(error);
  });
  await page.addInitScript(() => {
    window.turnstile = {
      render(node, options) {
        if (options.sitekey !== "test-site") throw new Error("Incorrect test key");
        node.dataset.fixtureChallenge = options.action;
        queueMicrotask(() => options.callback("test-" + options.action));
        return "fixture";
      },
      remove() {},
    };
  });
  if (seed) {
    await page.addInitScript(({charactersKey, seed}) => {
      if (!sessionStorage.getItem("seeded-cloud-save")) {
        localStorage.setItem(charactersKey, JSON.stringify([seed]));
        localStorage.setItem("ro-survivors.account.v1", JSON.stringify({kafra: 125, inventory: []}));
        sessionStorage.setItem("seeded-cloud-save", "yes");
      }
    }, {charactersKey, seed});
  }
  await page.route("**/cloud-save-config.json", route => route.fulfill({json: enabled ? {
    supabaseUrl: new URL("cloud-test/", base).href,
    publishableKey: "sb_publishable_local_fixture",
    emailSender: "RO Survivors",
    turnstileSiteKey: "test-site",
    sharedPassword: true,
    emailRedirectTo: gameEmailRedirect,
    emailSubject: gameEmailSubject,
    signupEmailSubject,
    resetEmailRedirectTo: resetEmailRedirect,
    resetEmailSubject,
    saveProtection: Boolean(protection),
    confirmedImports: Boolean(protection),
    liveHandoff: Boolean(protection?.socket),
  } : {supabaseUrl: "", publishableKey: ""}}));
  if (protection?.socket) {
    await page.routeWebSocket("**/realtime/v1/websocket*", ws => protection.socket(ws));
  }
  if (enabled) {
    await page.route("**/cloud-test/**", async route => {
      const request = route.request();
      const url = new URL(request.url());
      const payload = request.postDataJSON();
      const method = request.method();
      const action = url.pathname.split("/").at(-1);
      if (["signup", "otp", "resend"].includes(action)) {
        assert.equal(payload.gotrue_meta_security.captcha_token, "test-" + action);
      } else {
        assert.equal(payload?.gotrue_meta_security?.captcha_token, undefined);
      }
      if (url.pathname.endsWith("/signup")) {
        assert.equal(payload.email, email);
        assert.equal(url.searchParams.get("redirect_to"), gameEmailRedirect);
        signupRequests++;
        if (signupFailure) return route.fulfill(signupFailure);
        if (!password) pendingSignup = payload.password;
        return route.fulfill({json: {...authUser, identities: password ? [] : [{provider:"email"}]}});
      }
      if (url.pathname.endsWith("/resend")) {
        assert.equal(payload.type, "signup");
        assert.equal(payload.email, email);
        assert.equal(payload.password, undefined);
        assert.equal(url.searchParams.get("redirect_to"), gameEmailRedirect);
        signupResends++;
        if (resendFailure) return route.fulfill(resendFailure);
        return route.fulfill({json: {}});
      }
      if (url.pathname.endsWith("/otp")) {
        otpRequests++;
        assert.equal(payload.email, email);
        lastOtpRedirect = url.searchParams.get("redirect_to");
        lastOtpCreatesUser = payload.create_user;
        if (!password) {
          return route.fulfill({status: 422, json: {code: "otp_disabled", msg: "Signups not allowed for OTP"}});
        }
        return route.fulfill({json: {}});
      }
      if (url.pathname.endsWith("/verify")) {
        assert.equal(payload.email, email);
        assert.equal(payload.type, pendingSignup ? "signup" : "email");
        if (payload.token !== "083912") {
          return route.fulfill({status: 403, json: {code: "otp_expired", msg: "Invalid test code"}});
        }
        if (pendingSignup) {
          password = pendingSignup;
          pendingSignup = undefined;
        }
        return route.fulfill({json: authResponse});
      }
      if (url.pathname.endsWith("/token") && url.searchParams.get("grant_type") === "password") {
        if (payload.email !== email || payload.password !== password) {
          return route.fulfill({status: 400, json: {code: "invalid_credentials", msg: "Invalid login credentials"}});
        }
        return route.fulfill({json: authResponse});
      }
      assert.equal((await request.allHeaders()).authorization, "Bearer " + testToken);
      if (protection && url.pathname.includes("/rest/v1/rpc/")) {
        return route.fulfill({json: protection.rpc(url.pathname.split("/").pop(), payload)});
      }
      if (protection && url.pathname.endsWith("/ro_cloud_history")) {
        const revision = url.searchParams.get("revision")?.slice(3);
        assert.equal(url.searchParams.get("owner_id"), "eq." + owner);
        if (revision) return route.fulfill({json: protection.history.filter(entry => entry.revision === revision)});
        assert.equal(url.searchParams.get("select"), "revision,updated_at");
        return route.fulfill({json: protection.history.map(({revision, updated_at}) => ({revision, updated_at}))});
      }
      if (url.pathname.endsWith("/auth/v1/user") && method === "PUT") {
        password = payload.password;
        return route.fulfill({json: authUser});
      }
      if (url.pathname.endsWith("/rest/v1/ro_player_profiles")) {
        if (method === "GET") {
          assert.equal(url.searchParams.get("owner_id"), "eq." + owner);
          return route.fulfill({json: claimedId ? [{handle: claimedId}] : []});
        }
        assert.deepEqual(Object.keys(payload), ["handle"]);
        if (payload.handle === "reserved" || claimedId) {
          return route.fulfill({status: 409, json: {code: "23505", message: "duplicate handle"}});
        }
        claimedId = payload.handle;
        return route.fulfill({status: 201, json: {handle: claimedId}});
      }
      if (url.pathname.endsWith("/logout")) {
        assert.equal(url.searchParams.get("scope"), "local");
        return route.fulfill({status: 204});
      }
      assert.ok(url.pathname.endsWith("/rest/v1/ro_cloud_saves"));
      if (protection) assert.equal(method, "GET", "Protected writes must use a lease");
      if (method === "GET") {
        assert.equal(url.searchParams.get("owner_id"), "eq." + owner);
        const fields = url.searchParams.get("select").split(",");
        const data = row ? [Object.fromEntries(fields.map(field => [field, row[field]]))] : [];
        return route.fulfill({json: data});
      }
      if (method === "POST") {
        assert.equal(payload.owner_id, owner);
        if (row) return route.fulfill({status: 409, json: {code: "23505", message: "duplicate backup"}});
      } else {
        assert.equal(method, "PATCH");
        assert.equal(url.searchParams.get("owner_id"), "eq." + owner);
        if (raceOnWrite) {
          raceOnWrite = false;
          row = {...row, revision: randomUUID(), updated_at: new Date().toISOString()};
          row.save.data[charactersKey][0].name = "RemoteRaceHero";
        }
        if (url.searchParams.get("revision") !== "eq." + row.revision) return route.fulfill({json: []});
      }
      const metadata = {revision: randomUUID(), updated_at: new Date().toISOString()};
      row = {...metadata, save: payload.save};
      return route.fulfill({status: method === "POST" ? 201 : 200, json: method === "POST" ? metadata : [metadata]});
    });
  }
  await page.goto(base, {waitUntil: "domcontentloaded"});
  try {
    await page.waitForFunction(() => !document.getElementById("sp-play").disabled, undefined, {timeout: 120_000});
  } catch (error) {
    console.error("Splash state:", await page.locator("#splash").innerText({timeout: 3000}));
    throw error;
  }
  return page;
}

async function verifyWarningBackup(base) {
  row = null;
  const lease = randomUUID(), key = "ro-survivors.account.v1";
  const protection = {history:[], rpc(name, args) {
    if (name === "ro_cloud_claim") return {lease_id:lease,head:row && {revision:row.revision,updated_at:row.updated_at}};
    assert.equal(name,"ro_cloud_commit");
    assert.equal(args.p_lease,lease);
    const head = {revision:randomUUID(),updated_at:new Date().toISOString()};
    row = {...head,save:args.p_save};
    return head;
  }};
  const source = await startDevice(base,{width:1280,height:900},oldCharacter,true,protection);
  const stash = {kafra:90000000,dust:-2.5,inventory:[],jewels:{"o.critDmg.2":3,"r.basic-mage.4":1}};
  await source.evaluate(([key,value])=>localStorage.setItem(key,JSON.stringify(value)),[key,stash]);
  await passwordLogin(source,resetPassword);
  assert.equal(row.save.data[key].dust,stash.dust);
  assert.equal(row.save.data[key].kafra,stash.kafra);
  await source.context().close();
  const destination = await startDevice(base,{width:390,height:740},null,true,protection);
  await passwordLogin(destination,resetPassword);
  const restored = await destination.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  assert.equal(restored.kafra,stash.kafra);
  assert.equal(restored.dust,stash.dust);
  assert.deepEqual(restored.jewels,stash.jewels);
  await destination.context().close();
}

async function verifyRejectedFirstUpload(base) {
  row = null;
  const lease = randomUUID();
  const page = await startDevice(base,{width:390,height:740},oldCharacter,true,{
    rpc(name) {
      assert.equal(name,"ro_cloud_claim");
      return {lease_id:lease,head:null};
    },
  });
  let attempts = 0;
  await page.route("**/rpc/ro_cloud_commit",route => {
    attempts++;
    assert.equal(route.request().postDataJSON().p_revision,null);
    return route.fulfill({status:422,json:{code:"PT422",message:"Invalid inventory"}});
  });
  await page.locator("#sp-login-tab").click();
  const panel = page.locator("#sp-login-panel");
  await panel.locator('input[name="email"]').fill(email);
  await panel.locator('input[name="password"]').fill(resetPassword);
  await panel.locator('input[name="password"]').press("Enter");
  await panel.getByText(/進度未通過檢查.*背包/).waitFor();
  await panel.getByRole("button",{name:"查看本機角色"}).click();
  await page.locator("#charselect:not(.hidden)").waitFor();
  await page.locator("#charselect .cloud-sync-status[data-error]").waitFor();
  assert.equal(await storedName(page),oldCharacter.name);
  assert.equal(attempts,1);
  assert.equal(row,null);
  await page.context().close();
}

async function verifySplashProgress(base) {
  const page = await startDevice(base, {width: 390, height: 740}, null);
  await page.clock.setFixedTime(new Date());
  const login = page.locator("#sp-login-panel");
  const registration = page.locator("#sp-register-panel");
  const tab = name => page.locator("#sp-" + name + "-tab");
  const field = (panel, name) => panel.locator('input[name="' + name + '"]');
  const loginCode = field(login, "code");
  const before = otpRequests;
  const switchDuring = async (path, button) => {
    let release;
    const paused = new Promise(resolve => { release = resolve; });
    let started;
    const received = new Promise(resolve => { started = resolve; });
    await page.route("**/auth/v1/" + path + "*", async route => {
      started();
      await paused;
      await route.fallback();
    }, {times: 1});
    await login.getByRole("button", {name: button, exact: true}).click();
    await received;
    await tab("register").click();
    release();
    await registration.locator("input[name=email]:enabled").waitFor({timeout: 5000});
    assert.ok(await field(registration, "confirmPassword").isVisible());
    await tab("login").click();
  };

  await field(login, "email").fill(email);
  await field(login, "password").fill("typed-login-secret");
  await login.getByRole("checkbox", {name: "記住帳號"}).check();
  await tab("register").click();
  assert.equal(await field(registration, "email").inputValue(), "");
  await tab("login").click();
  assert.equal(await field(login, "password").inputValue(), "typed-login-secret");
  assert.ok(await login.getByRole("checkbox", {name: "記住帳號"}).isChecked());
  await login.getByRole("button", {name: "忘記密碼"}).click();
  await field(login, "email").fill(email);
  await switchDuring("otp", "寄送驗證碼");
  await assertCountdown(login);
  await loginCode.fill("083");
  await tab("guest").click();
  await tab("register").click();
  assert.equal(await field(registration, "email").inputValue(), "");
  await field(registration, "email").fill("other@example.test");
  await field(registration, "password").fill("in-memory-test");
  await field(registration, "confirmPassword").fill("in-memory-test");
  await advanceTime(page, 14);
  await tab("register").press("ArrowLeft");
  await login.getByText(new RegExp(resetEmailSubject)).waitFor({timeout: 4000});
  assert.equal(await loginCode.inputValue(), "083");
  await login.getByRole("button", {name: "重新寄送（46 秒）"}).waitFor({timeout: 4000});
  assert.equal(otpRequests, before + 1);
  await loginCode.fill("083912");
  await switchDuring("verify", "確認驗證碼");
  await field(login, "password").fill("new-password-draft");
  await tab("register").click();
  assert.equal(await field(registration, "email").inputValue(), "other@example.test");
  assert.equal(await field(registration, "password").inputValue(), "in-memory-test");
  assert.equal(await field(registration, "confirmPassword").inputValue(), "in-memory-test");
  assert.ok(await page.evaluate(() => ![localStorage, sessionStorage].some(storage =>
    Object.values(storage).some(value => /in-memory-test|new-password-draft|083912|other@example\.test/.test(value)))));
  await tab("login").click();
  assert.equal(await field(login, "password").inputValue(), "new-password-draft");
  assert.ok(await page.locator("#sp-cloud-identity").isHidden());
  await saveNewPassword(login, resetPassword);
  await checkPasswordLogin(login);
  assert.equal(await field(login, "password").inputValue(), "");
  assert.equal(otpRequests, before + 1);

  // An explicit back action must not resurrect the old verification step.
  await advanceTime(page, 61);
  await login.getByRole("button", {name: "忘記密碼"}).click();
  await login.getByRole("button", {name: "寄送驗證碼"}).click();
  await assertCountdown(login);
  await loginCode.fill("234");
  await login.getByRole("button", {name: "重新輸入信箱"}).click();
  await tab("guest").click();
  await tab("login").click();
  assert.equal(await field(login, "email").inputValue(), email);
  assert.ok(await loginCode.isHidden());
  await login.getByRole("button", {name: "輸入驗證碼", exact:true}).click();
  assert.equal(await loginCode.inputValue(), "");
  await login.getByRole("button", {name: "返回登入"}).click();
  await tab("register").click();
  await tab("login").click();
  await checkPasswordLogin(login);
  assert.equal(otpRequests, before + 2);

  await advanceTime(page, 61);
  await login.getByRole("button", {name: "忘記密碼"}).click();
  await login.getByRole("button", {name: "寄送驗證碼"}).click();
  await loginCode.fill("083912");
  await login.getByRole("button", {name: "確認驗證碼"}).click();
  await field(login, "password").fill("expired-password");
  await tab("guest").click();
  await advanceTime(page, 601);
  await tab("login").click();
  await login.getByText("請重新驗證信箱。").waitFor();
  assert.ok(await field(login, "password").isHidden());
  assert.equal(otpRequests, before + 3);

  await tab("guest").click();
  await page.locator("#sp-play").click();
  await page.locator("#pb-exit").click();
  await tab("register").click();
  assert.equal(await field(registration, "email").inputValue(), "");
  assert.equal(await field(registration, "password").inputValue(), "");
  await page.context().close();
}

async function verifyLoginOptions(base) {
  row = null;
  const page = await startDevice(base, {width: 1280, height: 900}, oldCharacter);
  const login = page.locator("#sp-login-panel");
  const remember = login.getByRole("checkbox", {name: "記住帳號"});
  const address = login.locator('input[name="email"]');
  const secret = login.locator('input[name="password"]');
  const readEmail = () => page.evaluate(() => Object.entries(localStorage)
    .find(([key]) => key.endsWith(":remembered-email"))?.[1]);
  await checkPasswordLogin(login);
  assert.ok(!await remember.isChecked());
  assert.equal(await readEmail(), undefined);
  await remember.check();
  const account = await passwordLogin(page, resetPassword, true);
  assert.equal(await readEmail(), email);
  assert.ok(await page.evaluate(value => !Object.values(localStorage).some(item => item.includes(value)), resetPassword));
  await account.locator("#cloud-save-close").click();

  for (const town of [true, false]) {
    await page.locator("#pb-exit").click();
    await page.locator("#sp-login-tab").click();
    await login.getByRole("button", {name: "開始遊玩"}).waitFor();
    for (const name of ["開始遊玩", "南門組隊聊天", "雲端存檔", "登出"]) {
      assert.ok(await login.getByRole("button", {name, exact: true}).isVisible());
    }
    await login.getByRole("button", {name: town ? "南門組隊聊天" : "開始遊玩"}).click();
    await page.locator("#charselect:not(.hidden)").waitFor();
    assert.equal(await page.locator("#btn-play").textContent() === "進入南門組隊聊天", town);
    assert.equal(await page.locator("#btn-town").isVisible(), !town);
  }

  await page.locator("#pb-exit").click();
  await page.locator("#sp-login-tab").click();
  await login.getByRole("button", {name: "登出"}).click();
  await checkPasswordLogin(login);
  assert.equal(await address.inputValue(), email);
  assert.equal(await secret.inputValue(), "");
  assert.ok(await remember.isChecked());

  await page.reload({waitUntil: "domcontentloaded"});
  await checkPasswordLogin(login);
  assert.ok(await remember.isChecked());
  assert.equal(await address.inputValue(), email);
  assert.equal(await secret.inputValue(), "");
  await page.locator("#sp-register-tab").click();
  assert.equal(await page.locator('#sp-register-panel input[name="email"]').inputValue(), "");
  await page.locator("#sp-login-tab").click();
  await address.fill("wrong@example.test");
  await secret.fill("invalid-password");
  await secret.press("Enter");
  await login.locator("#cloud-save-status[data-error]").waitFor();
  assert.equal(await readEmail(), email);
  await remember.uncheck();
  assert.equal(await readEmail(), undefined);
  await page.reload({waitUntil: "domcontentloaded"});
  await checkPasswordLogin(login);
  assert.equal(await address.inputValue(), "");
  assert.ok(!await remember.isChecked());
  await page.context().close();
}

async function verifyManualImport(base) {
  const lease = randomUUID();
  const writes = [];
  const protection = {
    history: [],
    rpc(name, args) {
      if (name === "ro_cloud_claim") {
        return {lease_id: lease, head: row && {revision: row.revision, updated_at: row.updated_at}};
      }
      if (name === "ro_cloud_release") return true;
      assert.equal(args.p_lease, lease);
      assert.equal(args.p_revision, row?.revision ?? null);
      writes.push(name);
      if (row) this.history.unshift(row);
      const head = {revision: randomUUID(), updated_at: new Date().toISOString()};
      row = {...head, save: args.p_save};
      return head;
    },
  };
  row = null;
  const page = await startDevice(base, {width: 1280, height: 900}, oldCharacter, true, protection);
  const dialog = await passwordLogin(page, resetPassword);
  await dialog.locator("#cloud-save-close").click();
  assert.ok(await page.locator("#charselect").isVisible());
  const imported = structuredClone(row.save);
  imported.data[charactersKey] = Array.from({length: 8}, (_, slot) => ({
    ...character("hero-" + slot, "Hero" + slot), slot, level: 22, jobLevel: 30,
  }));
  await page.locator("#save-import-file").setInputFiles({
    name: "heroes.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(imported)),
  });
  await page.locator("#npc-options .primary").click();
  await page.locator("#npc-text").filter({hasText: "存檔已匯入"}).waitFor();
  await page.locator("#npc-options button:first-of-type").click();
  await page.locator("#save-cloud").click();
  const preview = () => dialog.getByRole("button", {name: "備份這台裝置"}).click();
  const confirm = () => dialog.getByRole("button", {name: "覆蓋雲端備份"}).click();
  await dialog.getByText(/要上傳匯入的存檔/).waitFor();
  await preview();
  await dialog.getByText(/確認後會先將原本的雲端存檔/).waitFor();
  await dialog.getByRole("button", {name: "取消"}).click();
  await page.reload({waitUntil: "domcontentloaded"});
  await page.locator("#sp-login-panel").getByText(/已匯入本機/).waitFor();
  assert.ok(await page.locator("#sp-login-panel").getByRole("button", {name: "開始遊玩"}).isDisabled());
  assert.ok(await page.locator("#sp-login-panel").getByRole("button", {name: "南門組隊聊天"}).isDisabled());
  assert.ok(await page.locator("#charselect").isHidden());
  await page.locator("#sp-login-panel").getByRole("button", {name:"雲端存檔"}).click();
  await dialog.getByText(/要上傳匯入的存檔/).waitFor();
  await preview();
  await setName(page, "RevisedHero");
  await confirm();
  await dialog.getByText(/本機進度已變更/).waitFor();
  assert.deepEqual(writes, ["ro_cloud_commit"]);
  assert.equal(row.save.data[charactersKey].length, 1);
  await preview();
  await confirm();
  await dialog.getByText("已儲存雲端備份。").waitFor();
  assert.deepEqual(writes, ["ro_cloud_commit", "ro_cloud_replace"]);
  assert.equal(protection.history[0].save.data[charactersKey].length, 1);
  assert.equal(row.save.data[charactersKey].length, 8);
  assert.equal(row.save.data[charactersKey][0].name, "RevisedHero");
  await dialog.locator("#cloud-save-close").click();
  const saved = page.waitForResponse(response => response.url().endsWith("/rpc/ro_cloud_commit"));
  await setName(page, "AutoHero");
  await page.evaluate(() => window.dispatchEvent(new Event("ro-save-important")));
  await saved;
  assert.equal(row.save.data[charactersKey][0].name, "AutoHero");
  await page.context().close();
}

async function verifyProtectedSaves(base) {
  let device, lease, transfer;
  const listeners = new Map();
  const notify = (event, request) => {
    for (const send of listeners.values()) send("broadcast", {type: "broadcast", event, payload: {request}});
  };
  const protection = {
    history: [],
    socket(ws) {
      ws.onClose(() => listeners.delete(ws));
      ws.onMessage(raw => {
        const packet = JSON.parse(String(raw));
        const [join, ref, topic, event, payload] = Array.isArray(packet) ? packet
          : [packet.join_ref, packet.ref, packet.topic, packet.event, packet.payload];
        const send = (kind, body, seq = null) => ws.send(JSON.stringify(Array.isArray(packet)
          ? [join, seq, topic, kind, body] : {join_ref: join, ref: seq, topic, event: kind, payload: body}));
        if (event === "phx_join") {
          assert.equal(topic, "realtime:ro-play:" + owner);
          assert.equal(payload.config.private, true);
          listeners.set(ws, send);
        }
        if (event === "phx_leave") listeners.delete(ws);
        send("phx_reply", {status: "ok", response: {}}, ref);
      });
    },
    rpc(name, data) {
      if (name === "ro_cloud_handoff") {
        const {p_action, p_request, p_device} = data;
        if (p_action === "request") {
          transfer = {id: p_request, target: p_device};
          notify("prepare", p_request);
          return "waiting";
        }
        assert.equal(p_request, transfer.id);
        if (p_action === "status") return "waiting";
        if (p_action === "check" || p_action === "finish") {
          assert.equal(data.p_lease, lease);
          if (p_action === "check") return "ready";
        } else {
          assert.equal(p_action, "force");
          assert.equal(p_device, transfer.target);
        }
        device = transfer.target;
        lease = randomUUID();
        notify("moved", p_request);
        return "moved";
      }
      if (name === "ro_cloud_claim") {
        if (device && device !== data.p_device) return {locked: true};
        device = data.p_device;
        lease ??= randomUUID();
        return {lease_id: lease, head: row && {revision: row.revision, updated_at: row.updated_at}};
      }
      assert.equal(data.p_lease, lease);
      if (name === "ro_cloud_release") {
        device = lease = undefined;
        return true;
      }
      assert.equal(name, "ro_cloud_commit");
      assert.equal(data.p_revision, row.revision);
      const save = data.p_restore ? this.history.find(entry => entry.revision === data.p_restore).save : data.p_save;
      this.history.unshift(row);
      const head = {revision: randomUUID(), updated_at: new Date().toISOString()};
      row = {...head, save};
      return head;
    },
  };
  const first = await startDevice(base, {width: 1280, height: 900}, null, true, protection);
  const second = await startDevice(base, {width: 390, height: 740}, null, true, protection);
  const original = row.save.data[charactersKey][0].name;
  const cloud = await passwordLogin(first, resetPassword);
  await cloud.locator("#cloud-save-close").click();
  const saved = first.waitForResponse(response => response.url().endsWith("/rpc/ro_cloud_commit"), {timeout: 3000});
  await setName(first, "CheckpointHero");
  await first.evaluate(() => {
    for (let i = 0; i < 8; i++) window.dispatchEvent(new Event("ro-save-important"));
  });
  await saved;
  assert.equal(row.save.data[charactersKey][0].name, "CheckpointHero");
  assert.equal(protection.history.length, 1);
  await second.locator("#sp-login-tab").click();
  const login = second.locator("#sp-login-panel");
  await login.locator('input[name="email"]').fill(email);
  await login.locator('input[name="password"]').fill(resetPassword);
  await login.locator('input[name="password"]').press("Enter");
  const blocker = second.locator("#cloud-device[open]");
  await blocker.getByText(/其他裝置或分頁/).waitFor();
  await second.keyboard.press("Escape");
  assert.ok(await blocker.isVisible());
  assert.ok(await second.locator("#options").isHidden());
  assert.equal(await storedName(second), undefined);
  assert.ok(await second.locator("#charselect").isHidden());
  await first.locator("#save-cloud").click();
  await cloud.getByRole("button", {name: "登出"}).click();
  await checkPasswordLogin(cloud);
  await blocker.getByRole("button", {name: "重試"}).click();
  await blocker.waitFor({state: "hidden"});
  assert.equal(await storedName(second), "CheckpointHero");
  const history = await openCloudAccount(second);
  await history.getByRole("button", {name: "雲端歷史備份"}).click();
  await history.getByRole("button", {name: "預覽"}).click();
  await history.getByText(new RegExp(original)).waitFor();
  assert.equal(await storedName(second), "CheckpointHero");
  await history.getByRole("button", {name: "還原此版本"}).click();
  await history.getByText("已還原本機與雲端存檔。").waitFor();
  assert.equal(await storedName(second), original);
  assert.equal(row.save.data[charactersKey][0].name, original);
  assert.equal(protection.history[0].save.data[charactersKey][0].name, "CheckpointHero");
  await history.locator("#cloud-save-close").click();

  console.log("Transferring pending local progress over a private socket");
  await first.reload({waitUntil: "domcontentloaded"});
  await first.locator("#sp-login-tab").click();
  await first.locator('#sp-login-panel input[name="email"]').fill(email);
  await first.locator('#sp-login-panel input[name="password"]').fill(resetPassword);
  await first.locator('#sp-login-panel input[name="password"]').press("Enter");
  await first.locator("#cloud-device-takeover").waitFor();
  await setName(second, "FinalCheckpoint");
  await first.locator("#cloud-device-takeover").click();
  await second.locator("#cloud-device").getByText(/已由另一台裝置接管/).waitFor({timeout: 8000});
  await first.locator("#cloud-device").waitFor({state: "hidden"});
  assert.equal(await storedName(first), "FinalCheckpoint");
  assert.equal(row.save.data[charactersKey][0].name, "FinalCheckpoint");
  await first.context().close();
  await second.locator("#cloud-device-takeover").click();
  await second.getByRole("button", {name: "從雲端接管"}).waitFor({timeout: 9000});
  assert.ok(await blocker.isVisible());
  await second.locator("#cloud-device-takeover").click();
  await blocker.waitFor({state: "hidden"});
  assert.equal(await storedName(second), "FinalCheckpoint");
}

async function checkPasswordLogin(panel) {
  await panel.locator('input[autocomplete="current-password"]').waitFor();
  assert.doesNotMatch(await panel.innerText(), /驗證碼|每台裝置|xAI Dating|Sign in with a code|same email on each device/i);
}

async function passwordLogin(page, credential, wrongFirst = false) {
  const requestsBeforeLogin = otpRequests;
  await page.locator("#sp-login-tab").click();
  const panel = page.locator("#sp-login-panel");
  await checkPasswordLogin(panel);
  const input = panel.locator('input[autocomplete="current-password"]');
  await panel.locator('input[name="email"]').fill(email);
  if (wrongFirst) {
    await input.fill("wrong-fixture-password");
    await input.press("Enter");
    await panel.locator("#cloud-save-status[data-error]").waitFor();
    await checkPasswordLogin(panel);
  }
  await input.fill(credential);
  await input.press("Enter");
  const dialog = await openCloudAccount(page);
  assert.equal(otpRequests, requestsBeforeLogin);
  return dialog;
}

async function openCloudAccount(page) {
  await page.locator("#charselect:not(.hidden)").waitFor({timeout: 60000});
  await page.locator("#save-cloud").click();
  const dialog = page.locator("#cloud-save");
  await dialog.getByText(email, {exact: true}).waitFor();
  return dialog;
}

async function advanceTime(page, seconds) {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(new Date(now + seconds * 1000));
}

async function assertCountdown(panel) {
  const waiting = panel.getByRole("button", {name: /重新寄送（\d+ 秒）/});
  await waiting.waitFor({timeout: 4000});
  assert.ok(await waiting.isDisabled());
  return waiting;
}

async function verifyExistingAccount(base) {
  const page = await startDevice(base, {width: 390, height: 740}, null);
  const registration = page.locator("#sp-register-panel");
  const login = page.locator("#sp-login-panel");
  const originalPassword = password;
  const before = [signupResends, otpRequests];
  for (const error of [null, "user_already_exists", "email_exists"]) {
    signupFailure = error ? {status: 422, json: {error_code: error, code: 422, msg: "User already registered"}} : null;
    await page.locator("#sp-register-tab").click();
    await registration.locator("input[name=email]").fill(email);
    await registration.locator("input[name=password]").fill("test-new-password");
    await registration.locator("input[name=confirmPassword]").fill("test-new-password");
    await registration.getByRole("button", {name: "註冊帳號", exact: true}).click();
    await login.getByText("此信箱已註冊，請登入或使用「忘記密碼」。").waitFor({timeout: 5000});
    assert.equal(await page.locator("#sp-login-tab").getAttribute("aria-selected"), "true");
    assert.equal(await login.locator("input[name=email]").inputValue(), email);
    assert.equal(await login.locator("input[name=password]").inputValue(), "");
    assert.equal(await page.locator('input[autocomplete="one-time-code"]:visible').count(), 0);
    assert.ok(await login.getByRole("button", {name: "登入", exact: true}).isEnabled());
    assert.deepEqual([signupResends, otpRequests], before);
    assert.equal(password, originalPassword);
  }
  signupFailure = null;
  await login.getByRole("button", {name:"忘記密碼"}).click();
  assert.equal(await login.locator("input[name=email]").inputValue(), email);
  assert.ok(await login.getByRole("button", {name:"寄送驗證碼"}).isEnabled());

  // A code was already sent from another device. Use Auth's remaining
  // seconds, not a fresh minute. A duplicate response must leave the OTP view.
  await page.clock.setFixedTime(new Date());
  signupFailure = {status:429,json:{code:429,error_code:"over_email_send_rate_limit",
    msg:"For security purposes, you can only request this after 17 seconds."}};
  await page.locator("#sp-register-tab").click();
  await registration.locator("input[name=email]").fill(email);
  await registration.locator("input[name=password]").fill(firstPassword);
  await registration.locator("input[name=confirmPassword]").fill(firstPassword);
  await registration.getByRole("button", {name: "註冊帳號", exact:true}).click();
  const remaining = await assertCountdown(registration);
  assert.equal(await remaining.textContent(), "重新寄送（17 秒）");
  signupFailure = null;
  resendFailure = {status:422, json:{error_code:"email_exists", msg:"Email already exists"}};
  await advanceTime(page, 17);
  await registration.getByRole("button", {name:"重新寄送", exact:true}).click();
  await login.getByText(/此信箱已註冊/).waitFor({timeout: 5000});
  assert.equal(await login.locator("input[name=email]").inputValue(), email);
  assert.equal(await page.locator('input[name=code]:visible').count(), 0);
  resendFailure = null;
  await page.context().close();
}

async function verifyPasswordChange(dialog, {forgot = false, wrongFirst = false} = {}) {
  if (forgot) {
    await dialog.getByRole("button", {name: "忘記密碼"}).click();
    await dialog.locator('input[name="email"]').fill(email);
  } else {
    await dialog.getByRole("button", {name: "設定／更改密碼"}).click();
  }
  await dialog.getByText(/寄件者會顯示為 RO Survivors/).waitFor();
  await dialog.getByRole("button", {name: "寄送驗證碼"}).click();
  const code = dialog.locator('input[autocomplete="one-time-code"]');
  await code.waitFor();
  await assertCountdown(dialog);
  const expectedRedirect = forgot ? resetEmailRedirect : gameEmailRedirect;
  assert.equal(lastOtpRedirect, expectedRedirect);
  assert.match(await dialog.innerText(), new RegExp(forgot ? resetEmailSubject : gameEmailSubject));
  assert.doesNotMatch(await dialog.innerText(), new RegExp(forgot ? gameEmailSubject : resetEmailSubject));
  assert.doesNotMatch(await dialog.innerText(), new RegExp(signupEmailSubject));
  assert.equal(lastOtpCreatesUser, false);
  if (wrongFirst) {
    await code.fill("000000");
    await code.press("Enter");
    await dialog.locator("#cloud-save-status[data-error]").waitFor();
    await assertCountdown(dialog);
    lastOtpRedirect = undefined;
    await advanceTime(dialog.page(), 61);
    await dialog.getByRole("button", {name: "重新寄送", exact:true}).click();
    await assertCountdown(dialog);
  }
  await code.fill("083912");
  assert.equal(lastOtpRedirect, expectedRedirect);
  await dialog.getByRole("button", {name: "確認驗證碼"}).click();
  await dialog.locator('input[name="confirmPassword"]').waitFor();
  assert.doesNotMatch(await dialog.innerText(), /xAI Dating/i);
}

async function saveNewPassword(dialog, next) {
  await dialog.getByText("密碼請至少輸入 8 個字元。", {exact: true}).waitFor();
  await dialog.locator('input[name="password"]').fill(next);
  await dialog.locator('input[name="confirmPassword"]').fill(next);
  await dialog.getByRole("button", {name: /儲存密碼|Save password/}).click();
  await dialog.getByText(/密碼已儲存|密碼已更新|Password saved|Password updated/).waitFor();
}

const synced = /進度已同步|Progress synced|Partida sincronizada/;
const conflict = /本機和雲端進度不同|Local and cloud progress differ|La partida local y la de la nube/;
const fetchBackup = /還原雲端備份|Restore backup|Restaurar respaldo/;

function setName(page, name) {
  return page.evaluate(({charactersKey, name}) => {
    const characters = JSON.parse(localStorage.getItem(charactersKey));
    characters[0].name = name;
    localStorage.setItem(charactersKey, JSON.stringify(characters));
  }, {charactersKey, name});
}

function storedName(page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "[]")[0]?.name, charactersKey);
}

try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Local server timed out")), 10_000);
    server.once("error", reject);
    server.stdout.on("data", chunk => {
      const match = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    });
  });
  browser = await chromium.launch({
    ...(existsSync(chrome) ? {executablePath: chrome} : {}),
    args: ["--enable-unsafe-swiftshader"],
  });
  console.log("Checking guest mode with cloud saves disabled");
  const guest = await startDevice(base, {width: 1280, height: 900}, null, false);
  assert.equal(await guest.locator("#sp-cloud").isHidden(), true);
  assert.equal(await guest.locator("#sp-account-tabs").isHidden(), true);
  await guest.locator("#sp-play").click();
  await guest.locator("#save-export").waitFor();
  assert.equal(await guest.locator("#save-cloud").isHidden(), true);
  await guest.context().close();

  console.log("Checking inline guest, login and registration tabs on a narrow screen");
  const origin = await startDevice(base, {width: 360, height: 640}, oldCharacter);
  const tabs = origin.locator("#sp-account-tabs");
  const guestTab = tabs.getByRole("tab", {name: "訪客"});
  const loginTab = tabs.getByRole("tab", {name: "登入"});
  const registerTab = tabs.getByRole("tab", {name: "註冊"});
  assert.deepEqual(await tabs.getByRole("tab").allTextContents(), ["訪客", "登入", "註冊"]);
  assert.equal(await loginTab.getAttribute("aria-selected"), "true");
  assert.ok(await origin.locator("#sp-play").isHidden());
  await loginTab.press("ArrowLeft");
  assert.ok(await origin.locator("#sp-play").isVisible());
  await guestTab.press("ArrowRight");
  assert.equal(await loginTab.getAttribute("aria-selected"), "true");
  assert.equal(await origin.locator("#sp-play").isHidden(), true);
  const loginPanel = origin.locator("#sp-login-panel");
  await checkPasswordLogin(loginPanel);
  assert.equal(await origin.locator("#cloud-save").isHidden(), true);
  await origin.locator(".sp-card > .ro-title").click();
  await origin.keyboard.press("Enter");
  assert.equal(await origin.locator("#charselect").isHidden(), true);
  await loginPanel.getByRole("button", {name: "忘記密碼"}).click();
  await loginPanel.locator('input[name="email"]').fill(email);
  await loginPanel.getByRole("button", {name: "寄送驗證碼"}).click();
  await loginPanel.locator("#cloud-save-status[data-error]").waitFor();
  assert.equal(lastOtpCreatesUser, false);
  assert.equal(signupRequests, 0);
  await registerTab.click();
  const account = origin.locator("#sp-register-panel");
  await account.locator('input[name="password"]').waitFor();
  assert.doesNotMatch(await account.innerText(), /xAI Dating|使用密碼登入|返回登入/i);
  assert.equal(await loginPanel.isHidden(), true);
  assert.equal(await origin.locator("#cloud-save").isHidden(), true);
  assert.ok(await account.getByRole("button", {name: "註冊帳號", exact: true}).evaluate(button => {
    const cardBody = button.closest(".sp-card").querySelector(":scope > .ro-body");
    return button.getBoundingClientRect().bottom <= cardBody.getBoundingClientRect().bottom;
  }), "The mobile card has room for the inline registration action");
  await account.locator('input[name="password"]').fill(firstPassword);
  await registerTab.press("Home");
  assert.equal(await guestTab.getAttribute("aria-selected"), "true");
  assert.equal(await origin.locator("#sp-play").isVisible(), true);
  await guestTab.press("End");
  assert.equal(await registerTab.getAttribute("aria-selected"), "true");
  assert.equal(await account.locator('input[name="password"]').inputValue(), firstPassword);
  await account.locator('input[name="email"]').fill(email);
  await account.locator('input[name="password"]').fill(firstPassword.slice(0, 7));
  await account.locator('input[name="confirmPassword"]').fill(firstPassword.slice(0, 7));
  await account.getByRole("button", {name: "註冊帳號", exact: true}).click();
  assert.equal(await account.locator("#cloud-save-status").innerText(), "密碼請至少輸入 8 個字元。");
  assert.equal(signupRequests, 0);
  await account.locator('input[name="password"]').fill(firstPassword);
  await account.locator('input[name="confirmPassword"]').fill(resetPassword);
  await account.getByRole("button", {name: "註冊帳號", exact: true}).click();
  await account.getByText("兩次輸入的密碼不同。").waitFor();
  assert.equal(signupRequests, 0);
  await account.locator('input[name="confirmPassword"]').fill(firstPassword);
  await origin.clock.setFixedTime(new Date());
  await account.getByRole("button", {name: "註冊帳號", exact: true}).click();
  const registrationCode = account.locator('input[autocomplete="one-time-code"]');
  await registrationCode.waitFor();
  assert.match(await account.innerText(), new RegExp(signupEmailSubject));
  assert.doesNotMatch(await account.innerText(), /登入驗證碼|重設密碼驗證碼/);
  assert.doesNotMatch(await account.innerText(), /xAI Dating|使用密碼登入|返回登入/i);
  assert.equal(signupRequests, 1);
  assert.equal(password, undefined);
  const waiting = await assertCountdown(account);
  assert.equal(await waiting.textContent(), "重新寄送（60 秒）");
  assert.ok(await origin.evaluate(address => !Object.entries(localStorage)
    .some(([key, value]) => key.endsWith(":mail-cooldowns") && value.includes(address)), email));
  await registrationCode.fill("083");
  await loginTab.click();
  assert.equal(await loginPanel.locator("input[name=email]").inputValue(), email);
  await advanceTime(origin, 30);
  await registerTab.click();
  await account.getByRole("button", {name: "重新寄送（30 秒）", exact: true}).waitFor({timeout: 4000});
  assert.equal(await registrationCode.inputValue(), "083");
  assert.ok(await waiting.isDisabled());
  assert.equal(signupResends, 0);
  await origin.reload({waitUntil:"domcontentloaded"});
  await registerTab.click();
  await account.locator("input[name=email]").fill("other@example.test");
  assert.ok(await account.getByRole("button", {name: "註冊帳號"}).isEnabled());
  await account.locator("input[name=email]").fill(email.toUpperCase());
  await assertCountdown(account);
  await account.locator("input[name=email]").fill(email);
  await account.getByRole("button", {name: "輸入驗證碼"}).click();
  await assertCountdown(account);
  assert.equal(signupRequests, 1);
  assert.equal(signupResends, 0);
  await advanceTime(origin, 31);
  await account.getByRole("button", {name: "重新寄送", exact:true}).click();
  await assertCountdown(account);
  await registrationCode.fill("083912");
  assert.equal(signupResends, 1);
  assert.match(await account.innerText(), new RegExp(signupEmailSubject));
  await account.getByRole("button", {name: "驗證並註冊"}).click();
  const created = await openCloudAccount(origin);
  await created.getByText(synced).waitFor();
  assert.equal(await origin.locator("#pb-name").textContent(), "已登入");
  assert.equal(password, firstPassword);
  assert.equal(row.save.data[charactersKey][0].name, oldCharacter.name);
  assert.ok(await origin.locator("#charselect").isVisible());
  await created.getByRole("button", {name: "登出"}).click();
  await checkPasswordLogin(created);
  await created.getByRole("button", {name: "註冊帳號"}).click();
  await created.getByRole("button", {name: "返回登入"}).click();
  await checkPasswordLogin(created);
  await created.locator("#cloud-save-close").click();
  await origin.reload({waitUntil: "domcontentloaded"});
  await origin.setViewportSize({width: 1280, height: 900});

  console.log("Automatically backing up after password sign-in");
  const sourceDialog = await passwordLogin(origin, firstPassword);
  await sourceDialog.getByText(synced).waitFor();
  assert.equal(row.save.data[charactersKey][0].name, oldCharacter.name);

  console.log("Changing an account password and adding a unique player ID after email verification");
  await verifyPasswordChange(sourceDialog);
  await saveNewPassword(sourceDialog, updatedPassword);
  await sourceDialog.getByRole("button", {name: /設定玩家 ID|Choose player ID/}).click();
  await sourceDialog.locator('input[name="playerId"]').fill("Reserved");
  await sourceDialog.getByRole("button", {name: /儲存玩家 ID|Save player ID/}).click();
  await sourceDialog.getByText(/已有人使用|already taken/).waitFor();
  await sourceDialog.locator('input[name="playerId"]').fill("Fixture_Player");
  await sourceDialog.getByRole("button", {name: /儲存玩家 ID|Save player ID/}).click();
  await sourceDialog.getByText(/玩家 ID · fixture_player|Player ID · fixture_player/).waitFor();
  assert.equal(claimedId, "fixture_player");
  assert.equal(await origin.locator("#pb-name").textContent(), claimedId);
  await sourceDialog.locator("#cloud-save-close").click();

  console.log("Automatically restoring on a fresh browser");
  const destination = await startDevice(base, {width: 390, height: 640}, null);
  const restore = await passwordLogin(destination, updatedPassword, true);
  await restore.getByText(synced).waitFor();
  await restore.getByText(/玩家 ID · fixture_player|Player ID · fixture_player/).waitFor();
  assert.equal(await storedName(destination), oldCharacter.name);
  await restore.locator("#cloud-save-close").click();

  console.log("Protecting divergent progress after an offline device reconnects");
  await destination.context().setOffline(true);
  await setName(destination, "OfflineHero");
  const originalRevision = row.revision;
  const updated = origin.waitForResponse(response => response.request().method() === "PATCH"
    && response.url().includes("/ro_cloud_saves") && response.ok());
  await setName(origin, "DesktopHero");
  await updated;
  assert.notEqual(row.revision, originalRevision);
  assert.equal(row.save.data[charactersKey][0].name, "DesktopHero");
  const cloudRevision = row.revision;

  await destination.context().setOffline(false);
  await destination.locator("#save-cloud").click();
  await restore.getByText(conflict).waitFor();
  assert.equal(await storedName(destination), "OfflineHero");
  assert.equal(row.revision, cloudRevision);
  await restore.getByRole("button", {name: fetchBackup}).click();
  await restore.getByText(/DesktopHero/).waitFor();
  await restore.getByRole("button", {name: /取消|^Cancel$|^Cancelar$/}).click();
  assert.equal(await storedName(destination), "OfflineHero");
  await restore.getByRole("button", {name: fetchBackup}).click();
  await restore.getByText(/DesktopHero/).waitFor();
  await restore.getByRole("button", {name: /備份並還原|Back up and restore|Respaldar y restaurar/}).click();
  await restore.getByText(/已在這個瀏覽器還原存檔|Save restored in this browser|Partida restaurada/).waitFor();
  const savedFile = destination.waitForEvent("download");
  await restore.getByRole("link", {name: /下載還原前的存檔|Download previous save|Descargar copia anterior/}).click();
  const localBackup = JSON.parse(await readFile(await (await savedFile).path(), "utf8"));
  assert.equal(localBackup.data[charactersKey][0].name, "OfflineHero");
  await restore.locator("#cloud-save-close").click();

  console.log("Loading new cloud progress with a previously saved login session");
  const latest = origin.waitForResponse(response => response.request().method() === "PATCH"
    && response.url().includes("/ro_cloud_saves") && response.ok());
  await setName(origin, "LatestHero");
  await latest;
  await destination.reload({waitUntil: "domcontentloaded"});
  await destination.waitForFunction(key => JSON.parse(localStorage.getItem(key) ?? "[]")[0]?.name === "LatestHero",
    charactersKey, {timeout: 25000});
  await destination.locator("#charselect:not(.hidden)").waitFor({timeout: 120000});
  await destination.locator("#slots").getByText(/LatestHero/).waitFor();
  const profileName = destination.locator("#pb-name");
  await profileName.filter({hasText: claimedId}).waitFor();
  assert.equal(await profileName.innerText(), claimedId);
  await destination.evaluate(() => window.dispatchEvent(new Event("ro-lang")));
  assert.equal(await profileName.innerText(), claimedId);
  await destination.locator("#save-cloud").click();
  await restore.getByRole("button", {name: /登出|Sign out|Cerrar sesión/}).click();
  await restore.locator('input[type="email"]').waitFor();
  assert.equal(await profileName.textContent(), "訪客");
  assert.equal(await storedName(destination), "LatestHero");

  console.log("Checking recovery without signing into the game or accessing cloud saves");
  const recoveryRequests = [];
  const trackRequests = request => {
    if (request.url().includes("/rest/v1/")) recoveryRequests.push(request.method());
  };
  destination.on("request", trackRequests);
  await verifyPasswordChange(restore, {forgot: true, wrongFirst: true});
  await restore.getByRole("button", {name: "取消", exact: true}).click();
  await checkPasswordLogin(restore);
  assert.equal(password, updatedPassword);
  await advanceTime(destination, 61);
  await verifyPasswordChange(restore, {forgot: true});
  await saveNewPassword(restore, resetPassword);
  await checkPasswordLogin(restore);
  assert.equal(await profileName.textContent(), "訪客");
  destination.off("request", trackRequests);
  assert.deepEqual(recoveryRequests, []);
  assert.equal(password, resetPassword);
  assert.equal(await storedName(destination), "LatestHero");
  assert.equal(await restore.locator('input[name="email"]').inputValue(), email);
  await restore.locator('input[autocomplete="current-password"]').fill(updatedPassword);
  await restore.locator('input[autocomplete="current-password"]').press("Enter");
  await restore.locator("#cloud-save-status[data-error]").waitFor();
  await restore.locator('input[autocomplete="current-password"]').fill(resetPassword);
  await restore.locator('input[autocomplete="current-password"]').press("Enter");
  await restore.getByText(email, {exact: true}).waitFor();
  await restore.getByText(/玩家 ID · fixture_player|Player ID · fixture_player/).waitFor();
  assert.equal(await profileName.textContent(), claimedId);

  console.log("Rejecting a cloud update that loses a revision race");
  raceOnWrite = true;
  await setName(origin, "ConcurrentHero");
  await origin.locator("#charselect .cloud-sync-status").getByText(conflict).waitFor();
  assert.equal(row.save.data[charactersKey][0].name, "RemoteRaceHero");
  assert.equal(await storedName(origin), "ConcurrentHero");
  await origin.context().close();
  await destination.context().close();
  console.log("Testing important checkpoints, exclusive play and cloud history");
  await verifyProtectedSaves(base);
  console.log("Testing whole-save import, cancel, reload, preview changes and explicit cloud replacement");
  await verifyManualImport(base);
  console.log("Checking first login with a rejected upload and local play");
  await verifyRejectedFirstUpload(base);
  console.log("Checking unusual numeric values on first upload and restore on another device");
  await verifyWarningBackup(base);
  console.log("Checking remembered email, sign-out, signed-in Play and South Gate entry");
  await verifyLoginOptions(base);
  console.log("Checking existing-account registration guidance and recovery");
  await verifyExistingAccount(base);
  console.log("Checking independent splash tabs, partial codes and verified recovery");
  await verifySplashProgress(base);
  assert.deepEqual(errors, []);
  console.log("Cloud save verified in independent desktop and mobile browser contexts");
} finally {
  await browser?.close();
  server.kill();
}
