// In-game GM tools for this fork. Only loaded for an account that the server
// says is GM (/cloud/api/me), and every change goes through the server, which
// checks the GM mark again and writes it to the GM operation log
// (cloudflare/cloud/ingame-gm.mjs). Changes land in cloud saves; the game swaps
// the new save in on the character screen, like any other cloud sync.
let api = null;      // {call, translate, characters, sync}
let flags = { maps: false, hide: false };
let button = null, overlay = null, items = null;
let scene = null, hideTimer = 0;

const L = (en, zh) => api.translate(en, en, zh, en, en);

// Hooks the game calls (build/main-*.js): every map open, and Hide in battle.
globalThis.roGmOpenMaps = () => !!(api && flags.maps);
globalThis.roGmRun = run => { scene = run; keepHidden(); };

function keepHidden() {
  clearInterval(hideTimer);
  if (!api || !flags.hide || !scene) return;
  // The game's own Hiding state: monsters stop chasing and hitting you.
  const tick = () => {
    if (!flags.hide || !scene || scene.player?.dead) return;
    scene.hiddenUntil = Math.max(scene.hiddenUntil ?? 0, scene.time + 2);
    scene.hideTotal = 2;
  };
  tick();
  hideTimer = setInterval(tick, 300);
}

function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  for (const kid of kids) if (kid !== null && kid !== undefined) node.append(kid);
  return node;
}
const css = (node, text) => { node.style.cssText = text; return node; };
const input = (props, width = "100%") => css(el("input", props), `width:${width};padding:6px;font:inherit;border-radius:6px;border:1px solid #9fb2d1;box-sizing:border-box`);
const select = (options, width = "100%") => {
  const node = css(el("select"), `width:${width};padding:6px;font:inherit;border-radius:6px;border:1px solid #9fb2d1`);
  for (const [value, label] of options) node.append(el("option", { value, textContent: label }));
  return node;
};
const action = (label, run) => {
  const node = el("button", { type: "button", className: "ro-btn small", textContent: label });
  node.onclick = async () => { node.disabled = true; try { await run(); } finally { node.disabled = false; } };
  return node;
};
const row = (...kids) => css(el("div", {}, ...kids), "display:flex;gap:6px;align-items:center;margin:6px 0;flex-wrap:wrap");
const heading = text => css(el("div", { textContent: text }), "font-weight:bold;margin-top:12px;border-bottom:1px solid #c8d3e6");

function errorText(error) {
  return {
    notGm: L("This account is no longer a GM.", "這個帳號已經唔係 GM。"),
    noSave: L("That player has no cloud save yet.", "呢個玩家未有雲端存檔。"),
    noAccount: L("Create a character first, then give items.", "要先開一個角色，先可以俾道具。"),
    noCharacter: L("Character not found in the cloud save.", "雲端存檔入面搵唔到呢個角色。"),
    badLevel: L("Base level must be 1–99.", "Base Lv 要係 1–99。"),
    badJobLevel: L("Job level is above this character's cap (50, or 100 after the Glast Heim advancement).", "Job Lv 超出咗上限（50，Glast Heim 轉職後係 100）。"),
    badItem: L("Unknown item number.", "冇呢個物品編號。"),
    badCount: L("Check the amount.", "數量唔啱。"),
    nothing: L("Enter a level first.", "請先填等級。"),
    slow: L("Too many changes. Wait a minute.", "改得太密，等一分鐘。"),
  }[error.message] ?? L("Could not reach the server.", "連唔到伺服器。");
}

async function openPanel() {
  if (overlay) return;
  const status = css(el("div"), "min-height:1.4em;margin-top:10px;font-size:13px");
  const say = (text, bad = false) => { status.textContent = text; status.style.color = bad ? "#b3261e" : "#1b6b2f"; };

  // Who to change: yourself, or another account found by name.
  let target = null; // null = me, else {id, name, characters}
  const targetLabel = el("b", { textContent: L("Me", "自己") });
  const search = input({ placeholder: L("Find a player by account name", "用帳號名搵玩家") }, "60%");
  const results = css(el("div"), "display:flex;gap:6px;flex-wrap:wrap");
  const characterPick = select([]);
  const fillCharacters = () => {
    characterPick.replaceChildren();
    const list = target ? target.characters.map(name => ({ id: name, name })) : api.characters();
    for (const c of list) characterPick.append(el("option", { value: c.id, textContent: c.name }));
    if (!list.length) characterPick.append(el("option", { value: "", textContent: L("No characters", "冇角色") }));
  };
  const choose = picked => {
    target = picked;
    targetLabel.textContent = picked ? picked.name : L("Me", "自己");
    results.replaceChildren();
    fillCharacters();
  };
  search.onkeydown = async event => {
    if (event.key !== "Enter") return;
    try {
      const found = await api.call("GET", `gm/players?q=${encodeURIComponent(search.value.trim())}`);
      results.replaceChildren(...found.map(p => action(p.name, () => choose(p))));
      if (!found.length) results.append(el("span", { textContent: L("No match", "搵唔到") }));
    } catch (error) { say(errorText(error), true); }
  };

  const run = async body => {
    say("…");
    try {
      if (!target) await api.beforeChange();
      const result = await api.call("POST", "gm/act", { ...body, target: target?.id ?? null });
      if (result.self) await api.sync();
      say(L("Done: ", "完成：") + result.done + (result.self
        ? L(". Loaded into this game.", "。已經載入呢部機。")
        : L(". The player gets it at their next sync on the character screen.", "。玩家下次喺角色畫面同步時會收到。")));
      return true;
    } catch (error) { say(errorText(error), true); return false; }
  };

  // Levels.
  const level = input({ type: "number", min: 1, max: 99, placeholder: "Base Lv" }, "90px");
  const jobLevel = input({ type: "number", min: 1, max: 100, placeholder: "Job Lv" }, "90px");

  // Items.
  items ??= await api.call("GET", "gm/items").catch(() => null);
  const kind = select([["gear", L("Equipment", "裝備")], ["card", L("Card", "卡片")], ["material", L("Refine material", "精煉材料")], ["kafra", L("Kafra points", "Kafra 點數")]], "auto");
  // A list to browse, with each item's picture. Type to narrow it down by name
  // or number; tap a row to pick it.
  const slots = [["", L("All slots", "全部部位")], ["weapon", L("Weapon", "武器")], ["head_top", L("Head (top)", "頭上")], ["head_mid", L("Head (middle)", "頭中")], ["head_low", L("Head (lower)", "頭下")], ["armor", L("Armor", "盔甲")], ["shield", L("Shield", "盾")], ["garment", L("Garment", "斗篷")], ["shoes", L("Shoes", "鞋")], ["acc", L("Accessory", "飾品")]];
  const slot = select(slots, "auto");
  const item = input({ type: "search", placeholder: L("Search name or number", "搜尋名稱或編號") }, "100%");
  const list = css(el("div", { className: "ro-gm-item-list" }), "max-height:240px;overflow:auto;border:1px solid #c8d3e6;border-radius:8px;margin:6px 0;-webkit-overflow-scrolling:touch");
  const picked = css(el("div"), "font-size:13px;margin:4px 0");
  const count = input({ type: "number", min: 1, value: 1 }, "80px");
  let chosen = null;
  const entries = () => {
    const source = { gear: items?.gear, card: items?.cards, material: items?.materials }[kind.value] ?? {};
    return Object.entries(source).map(([id, value]) => Array.isArray(value)
      ? { id, name: value[2], slot: value[0], holes: value[1] }
      : { id, name: value });
  };
  const picture = id => kind.value === "card" ? `assets/cards/${id}.png` : `assets/items/${id}.png`;
  const showPicked = () => picked.replaceChildren(chosen
    ? el("span", { textContent: `${L("Picked: ", "已揀：")}${chosen.name} #${chosen.id}` })
    : el("span", { textContent: L("Nothing picked yet.", "未揀道具。") }));
  const fillItems = () => {
    const kafra = kind.value === "kafra";
    item.disabled = kafra;
    slot.style.display = kind.value === "gear" ? "" : "none";
    list.style.display = picked.style.display = kafra ? "none" : "";
    count.max = kafra ? 1000000 : 99;
    const query = item.value.trim().toLowerCase().replace(/^#/, "");
    const shown = kafra ? [] : entries().filter(entry =>
      (kind.value !== "gear" || !slot.value || entry.slot === slot.value)
      && (!query || entry.name.toLowerCase().includes(query) || entry.id.startsWith(query)));
    if (chosen && !shown.some(entry => entry.id === chosen.id)) chosen = null;
    const scrolled = list.scrollTop;
    list.replaceChildren(...shown.map(entry => {
      const node = css(el("button", { type: "button", className: "ro-gm-item" },
        css(el("img", { src: picture(entry.id), alt: "", loading: "lazy" }), "width:28px;height:28px;object-fit:contain;flex:none"),
        css(el("span", { textContent: entry.name + (entry.holes ? ` [${entry.holes}]` : "") }), "flex:1;text-align:left"),
        css(el("span", { textContent: `#${entry.id}` }), "opacity:.6;font-size:12px")),
        `display:flex;gap:8px;align-items:center;width:100%;padding:5px 8px;border:0;border-bottom:1px solid #eef2f8;font:inherit;color:inherit;cursor:pointer;background:${chosen?.id === entry.id ? "#dbe7ff" : "transparent"}`);
      node.onclick = () => { chosen = entry; say(""); fillItems(); };
      return node;
    }));
    list.scrollTop = scrolled;
    if (!kafra && !shown.length) list.append(css(el("div", { textContent: L("No items match.", "搵唔到道具。") }), "padding:8px;opacity:.7"));
    showPicked();
  };
  kind.onchange = () => { chosen = null; item.value = ""; slot.value = ""; fillItems(); };
  slot.onchange = fillItems;
  item.oninput = fillItems;

  // Switches for your own game.
  const toggle = (key, label) => {
    const box = el("input", { type: "checkbox", checked: flags[key] });
    box.onchange = async () => {
      try {
        flags = await api.call("POST", "gm/flags", { [key]: box.checked });
        keepHidden();
        api.refresh();
        say(L("Saved.", "已儲存。"));
      } catch (error) { box.checked = !box.checked; say(errorText(error), true); }
    };
    return css(el("label", {}, box, " ", label), "display:block;margin:6px 0");
  };

  const close = () => { overlay?.remove(); overlay = null; api.sync(); };
  const panel = css(el("div", {},
    css(el("div", {}, el("b", { textContent: "GM" }), action("✕", close)), "display:flex;justify-content:space-between;align-items:center"),
    heading(L("Who", "對象")),
    row(L("Changing: ", "而家改緊："), targetLabel, action(L("Me", "自己"), () => choose(null))),
    row(search), results,
    heading(L("Levels", "等級")),
    row(characterPick),
    row(level, jobLevel, action(L("Set level", "改等級"), async () => {
      if (await run({ action: "level", character: characterPick.value, level: level.value, jobLevel: jobLevel.value })) { level.value = ""; jobLevel.value = ""; }
    })),
    heading(L("Give items", "俾道具")),
    row(kind, slot),
    row(item), list, picked,
    row(L("Amount", "數量"), count, action(L("Give", "俾"), async () => {
      const id = Number(chosen?.id);
      if (kind.value !== "kafra" && !id) { say(L("Pick an item from the list first.", "請先喺列表揀道具。"), true); return; }
      await run({ action: "give", kind: kind.value, id, count: Number(count.value) || 1 });
    })),
    heading(L("My switches", "我自己嘅開關")),
    toggle("maps", L("Open all maps (skip map requirements)", "開晒地圖（唔使達到入地圖條件）")),
    toggle("hide", L("Hide in battle (monsters ignore you)", "隱身（戰鬥時怪物唔會追你、打你）")),
    css(el("div", { textContent: L("Every change is written to the GM operation log.", "每個改動都會記錄喺 GM 操作記錄。") }), "font-size:12px;opacity:.7;margin-top:8px"),
    status,
  ), "background:#fff;color:#223;max-width:520px;width:calc(100% - 24px);max-height:90vh;overflow:auto;padding:14px;border-radius:12px;box-shadow:0 8px 30px #0006;font-size:14px");
  overlay = css(el("div", { className: "ro-gm-overlay" }, panel), "position:fixed;inset:0;background:#0007;display:flex;align-items:center;justify-content:center;z-index:100000");
  overlay.onclick = event => { if (event.target === overlay) close(); };
  document.body.append(overlay);
  fillCharacters();
  fillItems();
  if (!items) say(L("Could not load the item list.", "載入唔到物品清單。"), true);
}

export function installGmTools(context, state) {
  api = context;
  flags = { maps: !!state.maps, hide: !!state.hide };
  keepHidden();
  if (!button) {
    button = el("button", { type: "button", className: "ro-btn small", textContent: "GM" });
    button.onclick = openPanel;
    document.getElementById("save-transfer-actions")?.appendChild(button);
  }
}

export function removeGmTools() {
  flags = { maps: false, hide: false };
  keepHidden();
  button?.remove();
  button = null;
  overlay?.remove();
  overlay = null;
  api = null;
}
