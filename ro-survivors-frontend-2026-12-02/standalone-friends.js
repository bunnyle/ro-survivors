import {guildService} from "./standalone-guilds.js";

const copy = {
  title: ["Amigos", "Friends", "好友", "Amigos", "フレンド"],
  close: ["Cerrar", "Close", "關閉", "Fechar", "閉じる"],
  refresh: ["Actualizar", "Refresh", "重新整理", "Atualizar", "更新"],
  openAccount: ["Abrir cuenta", "Open account", "前往帳號", "Abrir conta", "アカウントを開く"],
  signIn: ["Inicia sesión para agregar amigos.", "Sign in to add friends.", "登入後即可加好友。", "Entre para adicionar amigos.", "ログインしてフレンドを追加できます。"],
  makeId: ["Elige un ID de jugador para agregar amigos.", "Choose a player ID to add friends.", "設定玩家 ID 後就能加好友。", "Escolha um ID de jogador para adicionar amigos.", "プレイヤーIDを設定するとフレンドを追加できます。"],
  myId: ["Tu ID", "Your ID", "我的玩家 ID", "Seu ID", "自分のID"],
  playerId: ["ID de jugador", "Player ID", "對方的玩家 ID", "ID do jogador", "相手のプレイヤーID"],
  search: ["Buscar", "Search", "搜尋", "Buscar", "検索"],
  invite: ["Enviar solicitud", "Send request", "送出好友邀請", "Enviar solicitação", "申請を送る"],
  incoming: ["Solicitudes recibidas", "Received requests", "收到的邀請", "Solicitações recebidas", "受信した申請"],
  outgoing: ["Solicitudes enviadas", "Sent requests", "已送出的邀請", "Solicitações enviadas", "送った申請"],
  friend: ["Lista de amigos", "Friend list", "好友名單", "Lista de amigos", "フレンドリスト"],
  online: ["En línea", "Online", "在線", "Online", "オンライン"],
  offline: ["Desconectado", "Offline", "離線", "Offline", "オフライン"],
  unknown: ["Sin datos", "Unavailable", "狀態未知", "Indisponível", "状態不明"],
  select: ["Selección de personaje", "Character selection", "角色選擇", "Seleção de personagem", "キャラクター選択"],
  plaza: ["Plaza de la fuente", "Fountain Plaza", "噴泉廣場", "Praça da Fonte", "噴水広場"],
  town: ["Puerta sur", "South Gate", "普隆德拉南門", "Portão Sul", "南門"],
  menu: ["Menú", "Main menu", "主選單", "Menu", "メニュー"],
  battle: ["Expedición", "Solo expedition", "單人遠征", "Expedição solo", "ソロ遠征"],
  party: ["En grupo", "Party battle", "組隊戰鬥", "Em grupo", "パーティ戦闘中"],
  pvp: ["PvP", "PvP", "對戰中", "PvP", "対戦中"],
  whisper: ["Susurrar", "Whisper", "密語", "Sussurrar", "耳打ち"],
  inspect: ["Inspeccionar", "View gear", "查看裝備", "Ver equipamento", "装備を見る"],
  partyInvite: ["Invitar al grupo", "Invite to party", "邀請組隊", "Convidar para grupo", "パーティに誘う"],
  travel: ["Ir a la puerta sur e invitar", "Go to South Gate and invite", "前往南門並邀請組隊", "Ir ao Portão Sul e convidar", "南門へ移動して誘う"],
  join: ["Ir al grupo", "Join at South Gate", "前往南門並入隊", "Entrar no Portão Sul", "南門で参加"],
  partyRequest: ["Invitación de grupo", "Party invitation", "組隊邀請", "Convite para grupo", "パーティ招待"],
  partySent: ["Invitación enviada", "Party invitation sent", "已送出組隊邀請", "Convite enviado", "招待を送りました"],
  send: ["Enviar", "Send", "傳送", "Enviar", "送信"],
  me: ["Yo", "Me", "我", "Eu", "自分"],
  noCharacter: ["Elige un personaje.", "Select a character first.", "請先選擇角色。", "Escolha um personagem.", "キャラクターを選択してください。"],
  stale: ["Estado cambiado. Reintenta.", "Friend status changed. Try again.", "好友狀態已變更，請重新確認。", "Estado alterado. Tente novamente.", "状態が変わりました。再確認してください。"],
  failed: ["Sin respuesta. Reintenta.", "No response. Try again.", "無法送達，請確認連線後再試。", "Sem resposta. Tente novamente.", "応答がありません。もう一度お試しください。"],
  partyFailed: ["Grupo no disponible.", "Cannot join or invite right now.", "目前無法組隊，請確認角色與隊伍狀態。", "Grupo indisponível.", "現在パーティに参加できません。"],
  accept: ["Aceptar", "Accept", "接受", "Aceitar", "承認"],
  reject: ["Rechazar", "Decline", "拒絕", "Recusar", "拒否"],
  cancel: ["Cancelar", "Cancel", "取消", "Cancelar", "キャンセル"],
  remove: ["Quitar amigo", "Remove friend", "移除好友", "Remover amigo", "フレンド解除"],
  confirmRemove: ["Confirmar", "Confirm removal", "確認移除", "Confirmar remoção", "解除する"],
  noEntries: ["Todavía no tienes amigos ni solicitudes.", "You have no friends or requests yet.", "目前還沒有好友或邀請。", "Você ainda não tem amigos ou solicitações.", "フレンドや申請はまだありません。"],
  missing: ["No se encontró ese ID.", "Player ID not found.", "找不到這個玩家 ID。", "ID não encontrado.", "プレイヤーIDが見つかりません。"],
  self: ["Este es tu ID.", "This is your player ID.", "這是你自己的玩家 ID。", "Este é o seu ID.", "これは自分のプレイヤーIDです。"],
  alreadyFriend: ["Ya son amigos.", "You are already friends.", "你們已經是好友。", "Vocês já são amigos.", "すでにフレンドです。"],
  sent: ["Solicitud enviada.", "Friend request sent.", "已送出好友邀請。", "Solicitação de amizade enviada.", "フレンド申請を送りました。"],
  received: ["Este jugador ya te envió una solicitud.", "This player has already sent you a request.", "這位玩家已經向你送出邀請。", "Este jogador já enviou uma solicitação.", "このプレイヤーはすでに申請を送っています。"],
  accepted: ["Amigo agregado.", "Friend added.", "已加為好友。", "Amigo adicionado.", "フレンドになりました。"],
  rejected: ["Solicitud rechazada.", "Request declined.", "已拒絕邀請。", "Solicitação recusada.", "申請を拒否しました。"],
  canceled: ["Solicitud cancelada.", "Request canceled.", "已取消邀請。", "Solicitação cancelada.", "申請を取り消しました。"],
  removed: ["Amigo eliminado.", "Friend removed.", "已移除好友。", "Amigo removido.", "フレンドを解除しました。"],
  changed: ["La solicitud cambió. Se actualizó la lista.", "The request changed. The list has been refreshed.", "邀請狀態已變更，名單已更新。", "A solicitação mudou. A lista foi atualizada.", "申請が変更されたためリストを更新しました。"],
  loading: ["Cargando…", "Loading…", "處理中…", "Carregando…", "処理中…"],
  rateLimit: ["Inténtalo más tarde.", "Too many requests. Try again later.", "操作過於頻繁，請稍後再試。", "Tente novamente mais tarde.", "しばらくしてからお試しください。"],
  error: ["No se pudo conectar. Inténtalo de nuevo.", "Couldn't reach the friend list. Try again.", "無法連線至好友服務，請再試一次。", "Não foi possível acessar a lista. Tente novamente.", "フレンドリストに接続できません。もう一度お試しください。"],
};

const actions = {
  accept: "accepted",
  reject: "rejected",
  cancel: "canceled",
  remove: "removed",
};

const lookupMessages = {
  missing: "missing",
  self: "self",
  friend: "alreadyFriend",
  outgoing: "sent",
  incoming: "received",
  profile_required: "makeId",
};

// The town only receives operations scoped to an opaque, per-visit contact.
export let townFriendService;

export function installGameFriends({translate, getClient, getOwner, getPlayerId, canOpenAccount, openAccount, accountLabel, savePlayerId, game, getLease}) {
  const dialog = document.getElementById("game-friends");
  const heading = dialog.querySelector("h2");
  const close = dialog.querySelector("#friends-close");
  const refresh = dialog.querySelector("#friends-refresh");
  const account = dialog.querySelector("#friends-account");
  const ownerId = dialog.querySelector("#friends-owner-id");
  const form = dialog.querySelector("form");
  const input = form.querySelector("input");
  const search = form.querySelector("button");
  const lookup = dialog.querySelector("#friends-lookup");
  const lists = dialog.querySelector("#friends-lists");
  const status = dialog.querySelector("#friends-status");
  const selectButton = document.getElementById("save-friends");
  const notice = document.getElementById("friend-notice");
  const chat = dialog.querySelector("#friend-chat");
  const draft = chat.querySelector("input");
  const log = chat.querySelector('[role="log"]');
  const messages = new Map(), unread = new Set(), invitations = new Map();
  let conversation, connection, starting, changingScene, polling, pollTimer, noticeTimer;
  let snapshot, found, removing, message, busy = false;
  let editingId = false;
  let generation = 0;

  function label(key) {
    return copy[key] ? translate(...copy[key]) : accountLabel(key);
  }

  function button(text, click, primary = false) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = primary ? "ro-btn small primary" : "ro-btn small";
    node.textContent = label(text);
    node.disabled = busy;
    node.onclick = click;
    return node;
  }

  function setMessage(key, error = false) {
    message = {key, error};
  }

  function renderContact(contact, group) {
    const row = document.createElement("li");
    const name = document.createElement("b");
    name.textContent = contact.handle;
    row.append(name);
    if (group === "incoming") {
      row.append(button("accept", () => change(contact, "accept"), true),
        button("reject", () => change(contact, "reject")));
    } else if (group === "outgoing") {
      row.append(button("cancel", () => change(contact, "cancel")));
    } else {
      renderFriend(row, contact);
    }
    return row;
  }

  function renderFriend(row, contact) {
    const {presence,request_id:id} = contact;
    row.className = presence ? "fr-row on" : "fr-row";
    const dot = document.createElement("i");
    dot.className = "fr-dot";
    row.prepend(dot);
    const where = document.createElement("span");
    where.className = "fr-where";
    where.textContent = presence ? [label("online"),presence.name,label(presence.place)].filter(Boolean).join(" · ")
      : label(presence === null ? "offline" : "unknown");
    row.append(where);
    if (removing === id) {
      const confirm = document.createElement("div");
      confirm.className = "fr-acts";
      confirm.append(button("confirmRemove", () => change(contact, "remove"), true),
        button("cancel", () => { removing = undefined; render(); }));
      row.append(confirm);
      return;
    }
    const remove = button("remove", () => { removing = id; render(); });
    remove.title = remove.textContent;
    remove.setAttribute("aria-label",remove.title);
    remove.textContent = "×";
    remove.classList.add("fr-remove");
    row.append(remove);
    const actions = document.createElement("div");
    actions.className = "fr-acts";
    if (presence || messages.has(id)) {
      const whisper = button("whisper", () => interact(contact,"whisper"));
      if (unread.has(id)) whisper.classList.add("primary");
      actions.append(whisper);
    }
    if (presence && ["select","plaza","town"].includes(presence.place)) {
      const invitation = invitations.get(id);
      if (invitation && invitation.expiresAt > Date.now()) {
        actions.append(button("join", () => travel(contact,invitation), true),
          button("reject", () => decline(contact)));
      } else if (presence.name) {
        actions.append(button(town ? "partyInvite" : "travel", () => interact(contact,"invite")));
      }
    }
    if (presence?.name) actions.append(button("inspect", () => interact(contact,"inspect")));
    if (guildService?.canInvite()) {
      const invite = button("invite", () => guildService.invitePlayer(contact.handle,{value:contact.handle}));
      invite.textContent = "邀請入會";
      actions.append(invite);
    }
    if (actions.childElementCount) row.append(actions);
  }

  function alertFriend(text) {
    clearTimeout(noticeTimer);
    notice.textContent = text;
    notice.hidden = dialog.open || !["select","plaza","town"].includes(game.scene().place);
    noticeTimer = setTimeout(() => { notice.hidden = true; },8000);
  }

  function showLog() {
    log.replaceChildren();
    const lines = messages.get(conversation) ?? [];
    for (const line of lines) {
      const entry = document.createElement("div");
      entry.textContent = (line.mine ? label("me") : line.handle) + " · " + line.text;
      log.append(entry);
    }
    log.scrollTop = log.scrollHeight;
  }

  function addMessage(peer,text,mine=false) {
    const id = peer.request_id;
    messages.set(id,[...(messages.get(id) ?? []).slice(-39),{text,handle:peer.handle,mine}]);
    if (conversation === id) showLog();
    else if (!mine) {
      unread.add(id);
      alertFriend(peer.handle + " · " + label("whisper"));
      if (dialog.open) render();
    }
    updateBadge();
  }

  function openChat(contact) {
    if (conversation !== contact.request_id) draft.value = "";
    conversation = contact.request_id;
    unread.delete(conversation);
    render();
    showLog();
    draft.focus();
  }

  function closeChat() {
    conversation = undefined;
    draft.value = "";
    log.replaceChildren();
    chat.hidden = true;
  }

  function updateBadge() {
    const count = unread.size + invitations.size;
    for (const trigger of [selectButton,document.getElementById("lobby-friends"),document.getElementById("town-friends")]) {
      if (trigger) trigger.toggleAttribute("data-friend-unread",count > 0);
    }
  }

  function onParty(peer,data) {
    if (data.type !== "invite" || data.quick || data.expiresAt <= Date.now() ||
        data.expiresAt > Date.now()+65000 || !["select","plaza","town"].includes(game.scene().place)) return;
    const id = peer.request_id;
    invitations.set(id,data);
    alertFriend(peer.handle + " · " + label("partyRequest"));
    updateBadge();
    if (dialog.open) { render(); void poll(); }
    setTimeout(() => {
      if (invitations.get(id) !== data) return;
      invitations.delete(id);
      updateBadge();
      if (dialog.open) render();
    },data.expiresAt-Date.now());
  }

  function decline(contact) {
    invitations.delete(contact.request_id);
    updateBadge();
    render();
  }

  async function connect() {
    if (!game || !getOwner() || !getPlayerId?.()) return;
    if (connection) return connection.sync();
    if (starting) return starting;
    const owner = getOwner();
    const task = import("./standalone-friend-network.js").then(async module => {
      const next = await module.createFriendNetwork({
        game, lease:getLease, request, onMessage:addMessage, onParty,
        show: display => {
          if (!dialog.open || owner !== getOwner()) return;
          dialog.close();
          display();
        },
        error: text => { if (dialog.open) { status.textContent = text; status.setAttribute("data-error",""); } },
      });
      if (starting !== task || getOwner() !== owner) return next.close();
      connection = next;
      await next.sync();
    }).catch(() => { /* Keep ID and request controls independent of the live inbox. */ })
      .finally(() => { if (starting === task) starting = undefined; });
    starting = task;
    return task;
  }

  // Recheck the relationship and session before reusing a public town peer.
  async function resolve(contact,current) {
    await connect();
    await load(current);
    if (!current()) return;
    const next = snapshot.contacts.find(c => c.request_id === contact.request_id && c.status === "friend");
    if (!next?.presence || next.presence.id !== contact.presence?.id ||
        next.presence.name !== contact.presence?.name || !getLease()) {
      setMessage("stale",true);
      return;
    }
    return next;
  }

  function interact(contact,kind) {
    if (kind === "whisper" && (messages.has(contact.request_id) || !town?.action(contact.presence,kind))) {
      return openChat(contact);
    }
    if (kind === "invite") return travel(contact);
    void run(async current => {
      const next = await resolve(contact,current);
      if (!next) return;
      const action = town?.action(next.presence,kind);
      if (action) {
        dialog.close();
        action();
      } else if (kind === "whisper") openChat(next);
      else if (!await connection?.act(next,"inspect") && current()) setMessage("failed",true);
    });
  }

  async function travel(contact,invitation) {
    if (changingScene) return;
    await run(async current => {
      const next = await resolve(contact,current);
      if (!next) return;
      const scene = game.scene();
      if (![next.presence.place,scene.place].every(place => ["select","plaza","town"].includes(place))) return setMessage("stale",true);
      const action = !invitation && town?.action(next.presence,"invite");
      if (action) {
        dialog.close();
        action();
        return;
      }
      const entry = document.getElementById(scene.place === "select" ? "btn-town" : "lobby-town");
      if (!town && (!entry || entry.disabled || !scene.read())) return setMessage("noCharacter",true);
      const owner = getOwner(), channel = connection;
      if (!channel) return setMessage("failed",true);
      const active = () => channel === connection && owner === getOwner() && getLease();
      changingScene = true;
      dialog.close();
      try {
        if (!town) {
          entry.click();
          const deadline = Date.now()+30000;
          while (active() && Date.now() < deadline && !document.getElementById("loading").classList.contains("hidden")) {
            await new Promise(done => setTimeout(done,100));
          }
        }
        if (!active()) return;
        const party = town?.getParty();
        if (!party || party.busy) throw new Error("Party unavailable");
        if (invitation) {
          if (invitations.get(next.request_id) !== invitation || Date.now() >= invitation.expiresAt) throw new Error("Expired");
          invitations.delete(next.request_id);
          updateBadge();
          if (!await party.joinInvitation(invitation.code)) throw new Error("Cannot join");
        } else {
          const {partyInvitation} = await import("./standalone-friend-network.js");
          const offer = await partyInvitation(party);
          if (!offer || !active() || !await channel.act(next,"party",offer)) throw new Error("Cannot invite");
          town?.system(next.handle + " · " + label("partySent"));
        }
      } catch {
        if (active()) alertFriend(label("partyFailed"));
      } finally { changingScene = false; }
    });
  }

  chat.onsubmit = async event => {
    event.preventDefault();
    const id = conversation, value = draft.value.trim();
    const target = snapshot?.contacts.find(c => c.request_id === id && c.status === "friend");
    if (!target?.presence || !value || draft.readOnly) return;
    draft.readOnly = true;
    try {
      await connect();
      const ok = await connection?.act(target,"message",value);
      if (id !== conversation) return;
      if (ok) {
        addMessage(target,value,true);
        draft.value = "";
        message = undefined;
      } else setMessage("failed",true);
    } catch {
      if (id === conversation) setMessage("failed",true);
    } finally {
      draft.readOnly = false;
      if (id === conversation) { render(); draft.focus(); }
    }
  };
  chat.querySelector('[type="button"]').onclick = () => { closeChat(); render(); };

  function render() {
    selectButton.textContent = label("title");
    heading.textContent = label("title");
    close.textContent = label("close");
    refresh.textContent = label("refresh");
    account.textContent = label(editingId ? "cancel" : "openAccount");
    const signedIn = Boolean(getOwner());
    const playerId = snapshot?.player_id;
    const needsId = signedIn && playerId === null && !editingId;
    account.hidden = signedIn ? !editingId : !canOpenAccount();
    account.disabled = busy;
    refresh.hidden = !signedIn || editingId;
    refresh.disabled = busy;
    form.hidden = !playerId && !editingId;
    form.querySelector("label").textContent = editingId ? accountLabel("playerId") : label("playerId");
    input.enterKeyHint = editingId ? "done" : "search";
    input.disabled = busy;
    search.textContent = label(editingId ? "savePlayerId" : "search");
    search.disabled = busy;
    ownerId.hidden = !playerId && !editingId;
    ownerId.textContent = editingId ? label("playerIdRule") : playerId ? `${label("myId")} · ${playerId}` : "";
    const key = busy ? "loading" : message?.key ?? (!signedIn ? "signIn" : needsId ? "makeId" : undefined);
    status.textContent = key ? label(key) : "";
    status.toggleAttribute("data-error", !busy && Boolean(message?.error));
    lookup.replaceChildren();
    if (found?.status === "available") {
      const resultId = document.createElement("b");
      resultId.textContent = found.handle;
      lookup.append(resultId, button("invite", () => invite(found.handle), true));
    }

    lists.replaceChildren();
    if (needsId) {
      lists.append(button("choosePlayerId", () => {
        editingId = true;
        message = undefined;
        input.value = "";
        render();
        input.focus();
      }, true));
    }
    const contacts = snapshot?.contacts ?? [];
    const talking = conversation && contacts.find(c => c.request_id === conversation && c.status === "friend");
    if (conversation && !talking) closeChat();
    chat.hidden = !talking;
    if (talking) {
      chat.querySelector("label").textContent = label("whisper") + " · " + talking.handle;
      const send = chat.querySelector('[type="submit"]');
      send.textContent = label("send");
      draft.disabled = send.disabled = !talking.presence;
      draft.placeholder = label(talking.presence ? "whisper" : "offline");
      chat.querySelector('[type="button"]').textContent = label("close");
    }
    updateBadge();
    for (const group of ["incoming", "outgoing", "friend"]) {
      const matching = contacts.filter(row => row.status === group);
      if (!matching.length) continue;
      if (group === "friend") matching.sort((a,b) => Number(!!b.presence)-Number(!!a.presence));
      const section = document.createElement("section");
      const title = document.createElement("h3");
      title.textContent = group === "friend" && matching.every(row => "presence" in row)
        ? label(group) + " · " + label("online") + " " + matching.filter(row => row.presence).length + "/" + matching.length
        : label(group);
      const rows = document.createElement("ul");
      rows.append(...matching.map(contact => renderContact(contact, group)));
      section.append(title, rows);
      lists.append(section);
    }
    if (playerId && !contacts.length) {
      const note = document.createElement("p");
      note.textContent = label("noEntries");
      lists.append(note);
    }
  }

  async function request(name, args) {
    const {data, error} = await getClient().rpc(name, args);
    if (error) throw error;
    return data;
  }

  function changeRequest(id, action) {
    return request("ro_change_friend", {request_id_to_change: id, friend_action: action});
  }

  let town;
  if (getPlayerId) townFriendService = {
    ready: () => Boolean(getOwner() && getPlayerId()),
    contact: (peer, leave = false) => request("ro_town_contact", {p_peer: peer, p_leave: leave}),
    friend: (peer, contact, send) => request("ro_town_friend", {p_peer: peer, p_contact: contact, p_send: send}),
    respond: changeRequest,
    subscribe(listener) {
      town = listener;
      updateBadge();
      void connect();
      return () => { if (town === listener) town = undefined; };
    },
  };

  async function load(current) {
    const next = await request("ro_friend_snapshot");
    if (!current()) return;
    const accepted = new Set(next.contacts.filter(c => c.status === "friend").map(c => c.request_id));
    for (const map of [messages,unread,invitations]) {
      for (const id of map.keys()) if (!accepted.has(id)) map.delete(id);
    }
    snapshot = next;
  }

  async function poll() {
    if (!dialog.open || !getOwner() || busy || editingId || polling || document.hidden) return;
    const started = generation, previous = snapshot;
    const current = () => dialog.open && started === generation && !busy && !editingId && snapshot === previous;
    polling = true;
    try {
      await load(current);
      if (dialog.open && !busy && started === generation && JSON.stringify(previous) !== JSON.stringify(snapshot)) {
        if (message?.key === "error") message = undefined;
        render();
      }
    } catch {
      if (current()) {
        for (const contact of snapshot?.contacts ?? []) delete contact.presence;
        setMessage("error",true);
        render();
      }
    } finally { polling = false; }
  }

  async function run(operation, failure = "error") {
    const owner = getOwner();
    if (busy || !owner) return;
    const started = generation;
    const current = () => dialog.open && generation === started && getOwner() === owner;
    busy = true;
    message = undefined;
    render();
    try {
      await operation(current);
    } catch (error) {
      if (current()) setMessage(error?.code === "PT429" ? "rateLimit" : failure, true);
    } finally {
      if (current()) {
        busy = false;
        render();
      }
    }
  }

  function invite(handle) {
    void run(async current => {
      const outcome = await request("ro_request_friend", {player_handle: handle});
      if (!current()) return;
      found = undefined;
      input.value = "";
      setMessage(lookupMessages[outcome] ?? "error");
      await load(current);
    });
  }

  function change(contact, action) {
    void run(async current => {
      const updated = await changeRequest(contact.request_id, action);
      town?.dismiss(contact.request_id);
      if (!current()) return;
      removing = undefined;
      found = undefined;
      setMessage(updated ? actions[action] : "changed");
      await load(current);
    });
  }

  form.onsubmit = event => {
    event.preventDefault();
    const player_handle = input.value.trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(player_handle)) return;
    if (editingId) {
      void run(async current => {
        const handle = await savePlayerId(player_handle);
        if (!current() || handle === undefined) return;
        if (!handle) return setMessage("playerIdTaken", true);
        snapshot.player_id = handle;
        editingId = false;
        input.value = "";
        setMessage("playerIdSaved");
      }, "playerIdError");
      return;
    }
    if (!snapshot?.player_id) return;
    void run(async current => {
      const result = await request("ro_find_friend", {player_handle});
      if (!current()) return;
      found = result;
      if (result?.status !== "available") setMessage(lookupMessages[result?.status] ?? "missing");
    });
  };
  input.oninput = () => {
    found = undefined;
    lookup.replaceChildren();
  };
  refresh.onclick = () => run(load);
  close.onclick = () => dialog.close();
  account.onclick = () => {
    if (editingId) {
      editingId = false;
      message = undefined;
      input.value = "";
      render();
      lists.querySelector("button")?.focus();
      return;
    }
    dialog.close();
    openAccount();
  };
  dialog.addEventListener("keydown", event => event.stopPropagation());
  dialog.addEventListener("close", () => {
    clearInterval(pollTimer);
    connection?.cancelInspect();
    closeChat();
    generation++;
    snapshot = found = removing = message = undefined;
    editingId = false;
    busy = false;
    input.value = "";
  });

  function open() {
    if (dialog.open) return;
    notice.hidden = true;
    dialog.showModal();
    render();
    if (getOwner()) {
      void connect();
      void run(load);
      if (game) pollTimer = setInterval(poll,6000);
    }
  }
  notice.onclick = open;
  document.addEventListener("visibilitychange",poll);
  window.addEventListener("online",poll);

  document.addEventListener("click", event => {
    if (!event.target.closest?.("#lobby-friends, #save-friends")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    open();
  }, true);
  window.addEventListener("ro-open-game-friends", open);
  window.addEventListener("ro-lang", render);
  selectButton.hidden = false;
  document.body.classList.add("ro-game-friends-enabled");
  render();
  return {
    open, refreshTown() { void town?.register(); void connect(); },
    receiveTown(event) {
      if (event?.kind === "packet") {
        void connection?.receive(event);
        return;
      }
      if (!town?.receive(event)) return;
      if (dialog.open && !editingId) void run(load);
    },
    reset() {
      if (dialog.open) dialog.close();
      starting = undefined;
      connection?.close();
      connection = undefined;
      messages.clear();
      unread.clear();
      invitations.clear();
      notice.hidden = true;
      updateBadge();
    },
  };
}
