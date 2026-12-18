import {emblem} from "./standalone-guild-war-emblem.js";
export {emblem,guildEmblemArt} from "./standalone-guild-war-emblem.js";
// Guild data lives in the signed-in account service, never the local save.
// Town advertises invite availability separately from the guild nameplate.
export let guildService;

const errors = {
  denied:"你沒有這項權限。", changed:"會籍或邀請已變更，請確認最新名單。",
  invalid:"請檢查字數、特殊字元或重複的職稱。", already_joined:"玩家已加入公會。",
  pending:"已有入會申請或邀請，請查看待處理項目。", missing:"找不到該公會或玩家，請確認名稱或對方是否還在南門。",
  full:"公會已滿 12 人。", name_taken:"這個公會名稱已有人使用，華麗金屬已保留。",
  profile_required:"請先設定玩家 ID。", metal_required:"請先至南門領取華麗金屬。",
  town_required:"請在南門連線後再領取。", transfer_required:"請先移交會長職位。",
};
const tabs = {info:"情報", members:"成員", roles:"職位", notice:"公告"};
const permissions = {invite:"招募及審核",edit:"編輯公告",kick:"移除下級"};
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(text, click, primary = false) {
  const node = el("button", text, "ro-btn small" + (primary ? " primary" : ""));
  node.type = "button";
  node.onclick = click;
  return node;
}
function row(...children) {
  const node = el("div", null, "guild-row");
  node.append(...children);
  return node;
}
function field(label, length, value = "") {
  const input = el("input");
  input.type = "text";
  input.autocomplete = "off";
  input.maxLength = length;
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  input.value = value;
  return input;
}
function submitForm(input, label, run) {
  const form = el("form", null, "guild-row");
  const send = button(label, null, true);
  send.type = "submit";
  form.append(input, send);
  form.onsubmit = event => {
    event.preventDefault();
    run(input.value.trim());
  };
  return form;
}
export function appendGuildLabel(node, badge) {
  node.append(el("span", badge.name, "guild-name"));
  if (badge.title) node.append(` [${badge.title}]`);
}
export function paintGuildBadge(label, badge) {
  if (!label) return;
  label.querySelector(".guild-tag")?.remove();
  label.removeAttribute("aria-description");
  if (!badge) return;
  const tag = el("span", null, "guild-tag");
  // Fit the built-in shield's painted bounds to the 20px nameplate slot.
  const crest = emblem(badge.emblem);
  crest.setAttribute("viewBox", "1 2 22 20");
  crest.setAttribute("preserveAspectRatio", "none");
  tag.append(crest);
  appendGuildLabel(tag, badge);
  tag.title = tag.textContent;
  label.append(tag);
  label.setAttribute("aria-description", tag.textContent);
}
export function guildCommand(text) {
  const match = /^\/guild(?:\s+"([^"]*)")?$/i.exec(text.trim());
  return match ? match[1] ?? "" : null;
}

export function installGuilds({getClient, getOwner, ready, openAccount, game}) {
  const dialog = document.getElementById("game-guild");
  const content = dialog.querySelector("#guild-content");
  const nav = dialog.querySelector("#guild-tabs");
  const status = dialog.querySelector("#guild-status");
  const refresh = dialog.querySelector("#guild-refresh");
  let war, openingWar=false;
  let data, town, version = 0, reading = 0, writing = false, pending = false;
  let tab = "info", proposed = "", unread = false, timer;
  const guild = () => data?.guild;
  const rights = () => guild()?.roles[guild().rank];
  // Only the public nameplate can outlive a play lease, and only during
  // this account's current visit. Chat, permissions and invites use live data.
  let idleBadge;
  const badge = () => {
    if (guild()) return {name:guild().name, emblem:guild().emblem, title:rights().title};
    if (town && idleBadge && idleBadge.owner === getOwner()) return idleBadge.value;
  };
  // Wait for confirmed non-membership before accepting invitations.
  const canReceiveInvites = () => data?.guild === null && ready();

  function message(text = "", error = false) {
    status.textContent = text;
    status.toggleAttribute("data-error", error);
  }
  function indicators() {
    const attention = !!data?.requests.some(r => r.application === !!guild());
    for (const node of document.querySelectorAll("[data-open-guild]")) node.toggleAttribute("data-unread", attention);
    nav.querySelector('[data-page="members"]')?.toggleAttribute("data-unread", !!data?.requests.some(r => r.application));
  }
  function reset({keepTownBadge = false} = {}) {
    const visible = keepTownBadge && town && getOwner() && badge();
    idleBadge = visible ? {owner:getOwner(), value:visible} : undefined;
    war?.close();
    version++;
    reading++;
    clearTimeout(timer);
    timer = null;
    content.inert = nav.inert = refresh.disabled = false;
    data = undefined;
    pending = writing = unread = false;
    proposed = "";
    town?.syncGuild(null);
    if (dialog.open) dialog.close();
    content.replaceChildren();
    nav.replaceChildren();
    message();
    indicators();
    town?.refresh();
  }
  function failure(error) {
    if (["PT429","PT422"].includes(error?.code)) return "操作太快，請稍候再試。";
    if (error?.code === "42501") return "遊玩權限已變更，請重新登入。";
    if (error?.code === "PGRST202") return "此伺服器尚未開放公會。";
    return "無法連線至公會服務，請重新整理。";
  }
  async function rpc(name, args) {
    const response = await getClient().rpc(name, args);
    if (response.error) throw response.error;
    return response.data;
  }
  async function load(force = false) {
    if (!getOwner() || !ready()) return;
    if (writing) { pending = true; return; }
    const read = ++reading;
    try {
      const next = await rpc("ro_guild_snapshot");
      if (reading !== read || !ready()) return;
      const switched = guild()?.member_id !== next.guild?.member_id;
      const oldBadge = badge();
      const wasRecruitable = canReceiveInvites(), couldInvite = rights()?.invite;
      const changed = JSON.stringify(data) !== JSON.stringify(next);
      if (switched) {
        war?.close();
        tab = "info";
        unread = false;
      }
      data = next;
      // A confirmed snapshot, including no membership, supersedes the badge.
      idleBadge = undefined;
      if (town) {
        town.syncGuild(guild(), data.player_id, unread);
        unread = false;
      }
      if (wasRecruitable !== canReceiveInvites() || couldInvite !== rights()?.invite ||
          JSON.stringify(oldBadge) !== JSON.stringify(badge())) town?.refresh();
      if (dialog.open && (force || switched || changed)) {
        if (force || switched || !content.contains(document.activeElement) && !content.querySelector("[data-dirty]")) {
          render();
        }
      }
      indicators();
    } catch (error) {
      if (reading !== read) return;
      if (error?.code === "42501") reset({keepTownBadge:true});
      else if (dialog.open) {
        if (!data) content.replaceChildren();
        message(failure(error), true);
      }
    }
  }
  function receive(kind) {
    if (kind === "chat" && !town) {
      unread = true;
      return;
    }
    if (timer) return;
    timer = setTimeout(() => { timer = null; void load(); }, 250);
  }
  async function act(action, args = {}, success = "", after) {
    if (writing) return;
    if (!getOwner() || !ready()) return message("請等待雲端同步完成。",true);
    const started = version;
    reading++;
    writing = true;
    content.inert = nav.inert = true;
    refresh.disabled = true;
    message("處理中…");
    try {
      const result = await rpc("ro_guild_action", {p_action:action, p_data:{member_id:guild()?.member_id,...args}});
      if (started !== version) return;
      if (result === "ok") {
        after?.();
        message(success);
      } else {
        message(errors[result] ?? "操作未完成，請重新整理。", true);
        if (!["changed","denied","already_joined"].includes(result)) return;
      }
      writing = false;
      await load(true);
    } catch (error) {
      if (started === version) message(failure(error), true);
    } finally {
      if (started === version) {
        writing = false;
        content.inert = nav.inert = false;
        refresh.disabled = false;
        if (pending) { pending = false; receive("refresh"); }
      }
    }
  }
  function confirmAction(prompt, label, action) {
    const box = el("div", null, "guild-confirm");
    const cancel = button("取消", () => { message(); render(); });
    box.append(el("p", prompt), row(cancel, button(label, action, true)));
    box.dataset.dirty = "";
    content.replaceChildren(box);
    message();
    cancel.focus();
  }
  function picker(initial, save) {
    const box = el("div", null, "guild-picker");
    let selected = initial;
    const choices = el("div", null, "guild-choices");
    const update = () => {
      for (const node of choices.children) node.setAttribute("aria-pressed", String(Number(node.dataset.emblem) === selected));
    };
    for (let slot=0; slot<20; slot++) {
      const i=(slot%5)*4+Math.floor(slot/5);
      const pick = button("", () => { selected=i; box.dataset.dirty=""; update(); });
      pick.dataset.emblem=String(i);
      const icon = emblem(i);
      pick.setAttribute("aria-label",icon.getAttribute("aria-label"));
      pick.append(icon);
      choices.append(pick);
    }
    update();
    box.append(choices, save(() => selected));
    return box;
  }
  function requests() {
    if (!data.requests.length) return;
    content.append(el("h3", "申請與邀請"));
    for (const req of data.requests) {
      const who = guild() ? req.handle : req.name;
      const incoming = req.application === !!guild();
      const line = row(emblem(req.emblem), el("strong",who), el("small",req.application ? "申請入會" : "入會邀請"));
      if (incoming) line.append(button("接受", () => act("accept",{request:req.id},"已接受。"),true),
        button("拒絕", () => act("decline",{request:req.id},"已拒絕。")));
      else line.append(button("撤回", () => act("cancel",{request:req.id},"已撤回。")));
      content.append(line);
    }
  }
  function renderEntry() {
    requests();
    content.append(el("h3","加入公會"));
    const find = field("完整公會名稱",16);
    find.required = true;
    content.append(submitForm(find,"申請加入",value => act("apply",{value},"已送出申請。")));
    content.append(el("h3","創立公會"));
    const metal = row(el("strong","華麗金屬 × " + Number(data.metal)));
    metal.classList.add("guild-metal");
    content.append(metal);
    if (!data.metal) {
      content.append(el("p","在普隆德拉南門開啟「公會」，完成創會教學即可領取一枚。加入別人的公會不需要材料。"));
      if (town) metal.append(button("創會教學", () => confirmAction(
        "全帳號的角色共用一席。創會消耗一枚華麗金屬，會長離會前須先移交職位。僅剩會長時才能解散公會。",
        "完成並領取", () => act("claim",{contact:town?.contact()},"已領取華麗金屬。")),true));
      return;
    }
    const name = field("公會名稱（2–16 字）",16,proposed);
    name.required = true;
    name.minLength = 2;
    name.oninput = () => { proposed = name.value; };
    content.append(el("p","挑選會徽並輸入公會名稱。創會後全帳號共用會籍。"));
    content.append(picker(0, selected => submitForm(name, "建立公會", value => {
      if (value.length<2) return message(errors.invalid,true);
      const index = selected();
      confirmAction("消耗一枚華麗金屬，創立「"+value+"」？名稱確定後無法修改。", "確認創立",
        () => act("create",{value,emblem:index},"公會成立！",() => { proposed=""; }));
    })));
  }
  async function openWar() {
    if (openingWar || war || !ready()) return;
    const member = guild()?.member_id;
    const available = () => member && member===guild()?.member_id && ready() && dialog.open &&
      !town?.busy() && town?.warParty()!==null && ["select","town","plaza"].includes(game.scene().place);
    if (!available()) return message("請取消配對，並確認一般隊伍全員在線、同屬一個公會。",true);
    const character = game.scene().read();
    if (!character) return message("請先選擇出戰角色。",true);
    openingWar = true;
    message("正在開啟戰前準備…");
    try {
      const {openGuildWar} = await import("./standalone-guild-war.js");
      if (!available()) return message("狀態已變更，請重新開啟公會戰。",true);
      message();
      town?.stop();
      war = openGuildWar({
        profile:{name:character.name,look:game.war.appearance(character)}, guild:guild().name,member,
        native:game.war, emblem, current:{talents:character.talents,spec:character.spec},
        getParty:()=>town?.busy()?null:town?.warParty(),
        takeParty:()=>town?.takeWarParty(),
        ticket:async()=>member===guild()?.member_id && ready() ? rpc("ro_guild_war_pass") : null,
        suspend:()=>dialog.close(),
        resume:()=>{
          if(member!==guild()?.member_id||!ready())return false;
          open();
          return true;
        },
        onClose:()=>{war=undefined;}
      });
    } catch { message("無法載入公會戰，請稍後再試。",true); }
    finally { openingWar=false; }
  }

  function renderInfo(g) {
    const info = el("div");
    const leader = g.members.find(m => m.rank===0);
    info.append(el("h3",g.name), el("p","會長　"+leader.handle+"　·　"+g.members.length+" / 12 人"),
      el("small","我的職位　"+rights().title+"　·　在線 "+g.members.filter(m => m.online).length+" 人"));
    const heading = row(emblem(g.emblem),info);
    heading.classList.add("guild-heading");
    content.append(heading);
    if (game?.war) {
      // Warm the dialog modules while the player reads guild info.
      void import("./standalone-guild-war.js").catch(()=>{});
      const entry=button("公會戰 · 普隆德拉",openWar,true);
      entry.id="guild-war-open";
      heading.after(entry);
    }
    if (g.rank===0) {
      const change = el("details");
      change.append(el("summary","更換會徽"),picker(g.emblem, selected => button("儲存會徽",
        () => act("emblem",{emblem:selected()},"已更新會徽。"),true)));
      content.append(change);
      if (g.members.length===1) {
        const remove = el("details"), name=field("輸入完整公會名稱",16);
        name.required = true;
        remove.append(el("summary","解散公會"),submitForm(name,"解散",value =>
          confirmAction("確認解散「"+g.name+"」？公會與頻道紀錄將永久刪除。","確認解散",
            () => act("dissolve",{value},"已解散公會。"))));
        content.append(remove);
      } else content.append(el("small","可在「成員」移交會長。僅剩自己時才可解散。"));
    } else content.append(button("退出公會",()=>confirmAction("確定要離開「"+g.name+"」？","確認退出",
      () => act("leave",{},"已退出公會。"))));
  }
  function renderMembers(g) {
    if (rights().invite) {
      const id = field("玩家 ID",20);
      id.required=true;
      id.pattern="[A-Za-z0-9_]{3,20}";
      content.append(submitForm(id,"邀請入會",value=>act("invite",{value},"已送出公會邀請。")));
      requests();
    }
    content.append(el("h3","公會成員　"+g.members.length+" / 12"));
    for (const member of g.members) {
      const target = member.member_id;
      const title = g.roles[member.rank].title;
      const line = row(el("strong",member.handle+(target===g.member_id?"（你）":"")),
        el("span",title),el("small",member.online?"在線":"離線",member.online?"guild-online":""));
      line.classList.add("guild-member");
      if (member.rank>g.rank && (g.rank===0 || rights().kick)) {
        const menu = el("details");
        menu.append(el("summary","管理"));
        if (g.rank===0) {
          const select = el("select");
          select.setAttribute("aria-label",member.handle+" 的職位");
          for (const role of g.roles.slice(1)) select.add(new Option(role.title,role.rank,false,role.rank===member.rank));
          menu.append(row(select,button("指派",()=>act("assign",{target,rank:Number(select.value)},"職位已更新。"))),
            button("移交會長",()=>confirmAction("將會長移交給 "+member.handle+"？你將接任對方的職位。","確認移交",
              ()=>act("transfer",{target},"已移交會長。"))));
        }
        if (rights().kick) menu.append(button("移除",()=>confirmAction("將 "+member.handle+" 移出公會？","確認移除",
          ()=>act("kick",{target},"已移除成員。"))));
        line.append(menu);
      }
      content.append(line);
    }
  }
  function renderRoles(g) {
    content.append(el("p","依序由高至低。會長保有全部權限，只有會長能指派職位與移交。"));
    for (const role of g.roles) {
      const box = el("div",null,"guild-role");
      const title = field("職稱 "+(role.rank+1),12,role.title);
      title.required = true;
      title.readOnly = g.rank!==0;
      const options = row();
      const flags = {};
      for (const [key,text] of Object.entries(permissions)) {
        const label = el("label"), checkbox = el("input");
        checkbox.type="checkbox";
        checkbox.checked=role[key];
        checkbox.disabled=g.rank!==0 || role.rank===0 || key==="kick" && role.rank===3;
        flags[key]=checkbox;
        label.append(checkbox,text);
        options.append(label);
      }
      if (g.rank===0) box.append(submitForm(title,"儲存",value=>act("role",{rank:role.rank,value,
        invite:flags.invite.checked,edit:flags.edit.checked,kick:flags.kick.checked},"已儲存職稱與權限。")));
      else box.append(el("strong",role.title));
      box.append(options);
      content.append(box);
    }
  }
  function renderNotice(g) {
    content.append(el("h3","公會公告"),el("p",g.notice || "尚無公告。","guild-notice"));
    if (rights().edit) content.append(submitForm(field("公告內容（最多 120 字）",120,g.notice),
      "儲存公告",value => act("notice",{value},"公告已更新。")));
  }
  function render() {
    nav.replaceChildren();
    content.replaceChildren();
    content.scrollTop = 0;
    refresh.hidden = !getOwner();
    if (!getOwner() || data && !data.player_id) {
      const signedIn = Boolean(getOwner());
      content.append(el("p", signedIn ? "設定玩家 ID 後，即可加入或建立公會。" : "登入並設定玩家 ID 後，即可加入或建立公會。"),
        button(signedIn ? "設定玩家 ID" : "前往登入", () => {
          // Signing in resets guild state. Preserve a name entered with /guild.
          const name = proposed;
          if (openAccount(() => {
            data = undefined;
            open(name);
          })) dialog.close();
          else message("帳號操作進行中，請稍後再試。", true);
        }, true));
    } else if (!data) content.append(el("p","正在讀取公會資料…"));
    else if (!guild()) renderEntry();
    else {
      for (const [key,text] of Object.entries(tabs)) {
        const pick = button(text,()=>{tab=key;message();render();},key===tab);
        pick.dataset.page=key;
        pick.setAttribute("aria-pressed",String(key===tab));
        nav.append(pick);
      }
      ({info:renderInfo,members:renderMembers,roles:renderRoles,notice:renderNotice})[tab](guild());
    }
    indicators();
  }
  function open(name = "") {
    if (dialog.open || war?.inBattle) return;
    town?.stop();
    document.getElementById("game-friends").close();
    proposed = name;
    tab = "info";
    message();
    dialog.showModal();
    render();
    if (getOwner() && !ready()) message("請等待雲端同步完成。");
    else void load(!data);
    watch();
  }
  dialog.addEventListener("keydown",event=>event.stopPropagation());
  dialog.addEventListener("input",event=>{
    event.target.dataset.dirty="";
  });
  dialog.addEventListener("close",()=>{
    if (dialog.open) return;
    if(!war?.inBattle)war?.close();
    watch();
    nav.replaceChildren();
    content.replaceChildren();
  });
  dialog.querySelector("#guild-close").onclick=()=>dialog.close();
  refresh.onclick=()=>{message();void load(true);};
  for (const opener of document.querySelectorAll("[data-open-guild]")) {
    opener.hidden=false;
    opener.onclick=()=>open();
  }
  window.addEventListener("keydown",event=>{
    if (!event.altKey || event.code!=="KeyG" || event.repeat || event.isComposing ||
        event.target?.closest?.("input,textarea,select,[contenteditable]") ||
        document.querySelector("dialog[open]") ||
        !document.querySelector("#charselect:not(.hidden), #lobby-ui:not(.hidden)")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    open();
  },true);
  // Only poll while someone is looking at the roster or reading guild chat.
  let poll;
  function watch() {
    clearInterval(poll);
    if (dialog.open || town?.readingGuild()) {
      poll = setInterval(() => { if (!document.hidden) void load(); }, 15000);
    }
  }
  guildService = {
    readingChanged() {
      watch();
      if (town?.readingGuild()) void load();
    },
    async sendChat(member, value) {
      if (!ready() || !member || member !== guild()?.member_id) return errors.changed;
      const started = version;
      try {
        const result = await rpc("ro_guild_action", {p_action:"chat", p_data:{member_id:member, value}});
        if (started !== version) return errors.changed;
        if (["ok","changed","denied"].includes(result)) await load();
        return result === "ok" ? null : errors[result] ?? "公會訊息未送出。";
      } catch (error) {
        if (started === version && error?.code === "42501") reset({keepTownBadge:true});
        return failure(error);
      }
    },
    reset, receive, badge, canReceiveInvites,
    leaseChanged() {
      if (!ready()) reset({keepTownBadge:true});
      else { message(); void load(true); }
    },
    canInvite:()=>!!rights()?.invite && ready(),
    invitePlayer(name, details) {
      if (!guildService.canInvite()) return;
      open();
      tab="members";
      confirmAction("邀請 "+name+" 加入「"+guild().name+"」？","送出邀請",
        ()=>act("invite",details,"已送出公會邀請。"));
    },
    command(text) {
      const name = guildCommand(text);
      if (name===null) return false;
      open(name);
      return true;
    },
    attachTown(options) {
      idleBadge = undefined;
      town = options;
      town.syncGuild(guild(), data?.player_id, unread);
      if (unread) void load();
      unread = false;
      const entry=button("公會",()=>open());
      entry.id="town-guild";
      entry.dataset.openGuild="";
      options.root.querySelector("#town-friends").after(entry);
      indicators();
      options.refresh();
      return ()=>{
        if (town === options) {
          if(!war?.inBattle)war?.close();
          town = undefined;
          idleBadge = undefined;
          watch();
        }
      };
    },
  };
  return guildService;
}
