const SPEEDS = [1, 2, 3];
const COMPACT_KEY = "ro-survivors:battle-compact-drops";
const AUTO_OPEN_KEY = "ro-survivors:battle-auto-open";
const icon = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  compact: icon('<path d="m12 3 6 7-6 7-6-7Z"/><path d="M5 21h14M3 14l2 3m16-3-2 3"/>'),
  autoPick: icon('<rect x="8" y="3" width="12" height="17" rx="2"/><path d="M4 7v13a2 2 0 0 0 2 2m5-10 2 2 4-4"/>'),
  autoChest: icon('<path d="M3 11h18v9H3Zm0 0V8a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5v3M8 3v8m8-8v8"/><rect x="10" y="10" width="4" height="5" rx="1"/>'),
  autoDeity: icon('<ellipse cx="12" cy="5" rx="6" ry="2"/><path d="m12 9 2.2 4.5 4.8.7-3.5 3.4.8 4.8-4.3-2.3-4.3 2.3.8-4.8-3.5-3.4 4.8-.7Z"/>'),
  speed: icon('<path d="m3 5 9 7-9 7Zm9 0 9 7-9 7"/>'),
};

export function nextBattleSpeed(speed) {
  return SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
}

// Auto deity goes to the most-upgraded skill; among equals a marked skill
// wins, then a random one, like the auto card pick.
export function pickSkillDeity(game, skills, random = Math.random) {
  if (!skills?.length) return null;
  const rank = id => game.weapons?.find(weapon => weapon.id === id)?.rank ?? 0;
  const best = Math.max(...skills.map(rank));
  const top = skills.filter(id => rank(id) === best);
  return top.find(id => game.focused?.has(id)) ?? top[Math.floor(random() * top.length)];
}

// Auto deity is its own switch, like auto cards and auto chests.
export function wantsAutoDeity(game) {
  return !!game.autoDeity;
}

// Settle a missing deity: the open deity picker, or the slot's "!".
function resolveAutoDeity(game, adapters) {
  if (!wantsAutoDeity(game) || game.hand?.level?.length || game.hand?.chest?.length
      || !game.needsSkillDeity?.()) return false;
  if (game.state !== "levelup" && game.state !== "playing") return false;
  const choice = pickSkillDeity(game, game.skillDeitySkills());
  if (!choice) return false;
  if (game.state === "levelup") adapters.closePicker();
  game.chooseSkillDeity(choice);
  return true;
}

// Reuse the current offer, including rerolls, and leave incompatible chest
// replacements in the player's hands.
export function resolveBattleAutoChoice(game, kind, adapters) {
  if (game.standaloneParty?.room?.pvpRules === "duel") return false;
  if (kind === "autoDeity") return resolveAutoDeity(game, adapters);
  if (game.state !== "levelup") return false;
  if (kind === "autoPick" && game.autoPick && game.pendingLevelUps > 0 && game.hand?.level?.length) {
    const choice = adapters.pickLevel(game, game.hand.level);
    adapters.closePicker();
    game.choose(choice);
    return true;
  }
  if (kind === "autoChest" && game.autoChest && game.hand?.chest?.length) {
    const choices = game.hand.chest.filter(choice => {
      const current = game.runItems.slots.get(choice.slot);
      return !current || current.item === choice.item;
    });
    if (!choices.length) return false;
    const choice = adapters.pickChest(game, choices);
    adapters.closePicker();
    game.chooseChest(choice);
    return true;
  }
  return false;
}

export function canSimplifyBattleDrop(drop) {
  return ["gear", "card", "egg"].includes(drop.kind) && !drop.roll && !drop.result;
}

export function battleControlKeys(game) {
  // Party runs and world boss runs keep a fixed speed: no speed button.
  if (game.standaloneParty?.room?.pvpRules === "duel") return [];
  return game.standaloneParty || game.script?.worldRun || game.script?.guildWar ? ["autoPick", "autoChest", "autoDeity"] : ["speed", "compact", "autoPick", "autoChest", "autoDeity"];
}

// The tower has a minimap even though it doesn't use the battle shortcuts.
export function mountMinimapToggle(root, endless, text) {
  const key = endless ? "ro-survivors:tower-minimap-open" : "ro-survivors:battle-minimap-open";
  const button = root.querySelector("#minimap-toggle");
  const body = root.querySelector("#minimap-body");
  const events = new AbortController();
  const options = { signal: events.signal };

  function setOpen(open) {
    body.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    button.title = open
      ? text("Ocultar minimapa", "Close minimap", "關閉小地圖", "Ocultar minimapa", "ミニマップを閉じる")
      : text("Mostrar minimapa", "Open minimap", "開啟小地圖", "Mostrar minimapa", "ミニマップを開く");
    button.setAttribute("aria-label", button.title);
  }
  let open = true;
  try { open = localStorage.getItem(key) !== "0"; } catch { /* Storage unavailable. */ }
  setOpen(open);
  window.addEventListener("ro-lang", () => setOpen(!body.hidden), options);
  button.addEventListener("click", event => {
    event.stopPropagation();
    setOpen(body.hidden);
    try { localStorage.setItem(key, body.hidden ? "0" : "1"); } catch { /* Current battle only. */ }
  }, options);
  for (const type of ["pointerdown", "pointerup", "dblclick"]) {
    button.addEventListener(type, event => event.stopPropagation(), options);
  }
  button.addEventListener("keydown", event => {
    if (event.key === " " || event.key === "Enter") event.stopPropagation();
  }, options);
  return { get collapsed() { return body.hidden; }, destroy() { events.abort(); } };
}

export function mountBattleControls({ game, enabled, text, getSpeed, setSpeed,
  pickLevel, pickChest, closePicker, checkpoint, dropName, toast,
  root = document.getElementById("battle-controls"), storage }) {
  if (!root || !enabled || game.standaloneParty?.room?.pvpRules === "duel" || game.endless || game.isStory || game.coop && !game.standaloneParty) return null;
  // The auto group starts open on desktop and collapsed on phones (touch or narrow screens),
  // where it would cover the battle; the player's last choice is remembered either way.
  let compact = false, settingsStorage;
  let autoOpen = !globalThis.matchMedia?.("(pointer: coarse), (max-width: 720px)").matches;
  try {
    settingsStorage = storage ?? globalThis.localStorage;
    compact = !game.standaloneParty && settingsStorage?.getItem(COMPACT_KEY) === "1";
    const saved = settingsStorage?.getItem(AUTO_OPEN_KEY);
    if (saved === "1" || saved === "0") autoOpen = saved === "1";
  } catch { /* Session-only setting. */ }
  const labels = {
    compact: () => text("Omitir presentación del botín", "Skip drop display", "略過掉落展示", "Pular exibição dos drops", "ドロップ表示を省略"),
    autoPick: () => text("Auto habilidades", "Auto skills", "自動選取卡片", "Habilidades auto", "スキル自動"),
    autoChest: () => text("Auto cofres", "Auto chests", "自動選取寶箱", "Baús auto", "宝箱自動"),
    autoDeity: () => text("Auto Deity", "Auto deity", "自動選取神祇", "Deity auto", "神格自動"),
    speed: () => text("Velocidad", "Battle speed", "戰鬥加速", "Velocidade", "戦闘速度"),
  };
  const shortLabels = {
    compact: () => text("Omitir", "Skip", "略過展示", "Pular", "表示省略"),
    autoPick: () => text("Cartas", "Cards", "選取卡片", "Cartas", "スキル"),
    autoChest: () => text("Cofre", "Chest", "選取寶箱", "Baú", "宝箱"),
    autoDeity: () => text("Deity", "Deity", "選取神祇", "Deity", "神格"),
    speed: () => `${getSpeed()}×`,
  };
  const hints = {
    compact: text("Omite la presentación del botín; conserva los premios.", "Show drops as brief notices; keep every reward.", "略過掉落展示，改用簡短提示；獎勵照常取得。", "Mostra drops em avisos curtos; mantém os prêmios.", "報酬をそのまま獲得し、表示を短い通知にします。"),
    autoPick: text("Prioriza las habilidades enfocadas; las demás se eligen al azar.", "Prefer focused skills; otherwise choose at random.", "優先選擇已標記的技能，其餘依原規則隨機選擇。", "Prioriza habilidades marcadas; senão escolhe ao acaso.", "指定したスキルを優先し、それ以外はランダムに選びます。"),
    autoChest: text("Elige premios compatibles; los reemplazos se eligen a mano.", "Choose compatible rewards; select replacements by hand.", "自動選擇相容獎勵；需要替換現有物品時仍手動選擇。", "Escolhe prêmios compatíveis; trocas são manuais.", "適合する報酬を自動選択し、装備交換は手動で選びます。"),
    autoDeity: text("En Nv 20 la Deity va a la skill con más mejoras; en empate, a la enfocada.", "At Lv 20 the deity goes to your most-upgraded skill; a focused one wins a tie.", "Lv 20 時神祇自動放到升級次數最多的技能；同分時優先已標記的技能。", "No Nv 20 a Deity vai para a skill mais melhorada; no empate, a marcada.", "Lv 20 で神格を最も強化したスキルに付けます。同数なら指定したスキルを優先します。"),
    speed: text("Cambiar 1× → 2× → 3× → 1×", "Cycle 1× → 2× → 3× → 1×", "點擊切換 1× → 2× → 3× → 1×", "Alternar 1× → 2× → 3× → 1×", "1× → 2× → 3× → 1× の順に切り替え"),
  };
  const buttons = new Map();
  const hud = root.closest("#hud");
  hud?.classList.add("has-battle-controls");
  root.replaceChildren();
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", text("Opciones de combate", "Battle controls", "戰鬥快捷設定", "Opções de combate", "戦闘設定"));
  const autoGroup = document.createElement("div");
  autoGroup.className = "battle-auto-controls";
  autoGroup.setAttribute("role", "group");
  autoGroup.setAttribute("aria-labelledby", "battle-auto-title");
  const autoTitle = document.createElement("button");
  autoTitle.type = "button";
  autoTitle.id = "battle-auto-title";
  autoTitle.className = "battle-controls-title";
  autoTitle.setAttribute("aria-controls", "battle-auto-list");
  autoTitle.innerHTML = `<span class="battle-auto-title-label"></span><span class="battle-auto-chevron">${icon('<path d="m6 9 6 6 6-6"/>')}</span>`;
  const autoList = document.createElement("div");
  autoList.id = "battle-auto-list";
  autoList.className = "battle-auto-list";
  autoGroup.append(autoTitle, autoList);
  autoTitle.addEventListener("click", event => {
    event.stopPropagation();
    autoOpen = !autoOpen;
    try { settingsStorage?.setItem(AUTO_OPEN_KEY, autoOpen ? "1" : "0"); } catch { /* Session-only setting. */ }
    update();
  });
  for (const event of ["pointerdown", "pointerup", "dblclick"]) {
    autoTitle.addEventListener(event, e => e.stopPropagation());
  }
  autoTitle.addEventListener("keydown", event => {
    if ([" ", "Enter"].includes(event.key)) event.stopPropagation();
  });
  for (const key of battleControlKeys(game)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "battle-control";
    button.dataset.battleControl = key;
    button.title = hints[key];
    button.innerHTML = `<span class="battle-control-icon">${ICONS[key]}</span><span class="battle-control-label"></span><span class="battle-control-check" aria-hidden="true">${icon('<path d="m5 12 4 4L19 6"/>')}</span>`;
    button.addEventListener("click", event => {
      event.stopPropagation();
      if (game.state === "over" || game.player.dead) return;
      if (key === "speed") setSpeed(nextBattleSpeed(getSpeed()));
      else if (key === "compact") {
        compact = !compact;
        try { settingsStorage?.setItem(COMPACT_KEY, compact ? "1" : "0"); } catch { /* Session-only setting. */ }
      } else {
        game[key] = !game[key];
        resolveBattleAutoChoice(game, key, { pickLevel, pickChest, closePicker });
      }
      checkpoint();
      update();
    });
    // Battle movement also listens on the page: keep control gestures local.
    for (const event of ["pointerdown", "pointerup", "dblclick"]) {
      button.addEventListener(event, e => e.stopPropagation());
    }
    button.addEventListener("keydown", event => {
      if ([" ", "Enter"].includes(event.key)) event.stopPropagation();
    });
    (key === "speed" ? root : autoList).append(button);
    buttons.set(key, button);
  }
  root.append(autoGroup);
  let signature = "";
  function update() {
    root.hidden = game.state === "over";
    const state = [compact, autoOpen, game.autoPick, game.autoChest, game.autoDeity, getSpeed(), game.player.dead, labels.speed()];
    const next = JSON.stringify(state);
    if (signature === next) return;
    signature = next;
    autoTitle.querySelector(".battle-auto-title-label").textContent = text("Auto", "Auto", "自動", "Auto", "自動");
    autoTitle.setAttribute("aria-expanded", String(autoOpen));
    autoTitle.title = autoOpen ? text("Ocultar opciones auto", "Hide auto options", "收合自動設定", "Ocultar opções auto", "自動設定を閉じる")
      : text("Mostrar opciones auto", "Show auto options", "展開自動設定", "Mostrar opções auto", "自動設定を開く");
    autoList.hidden = !autoOpen;
    const on = text("Sí", "On", "開", "Ligado", "オン");
    const off = text("No", "Off", "關", "Desligado", "オフ");
    for (const [key, button] of buttons) {
      const active = key === "compact" ? compact : key === "speed" ? getSpeed() > 1 : !!game[key];
      const suffix = key === "speed" ? ` ${getSpeed()}×` : `${text(": ", ": ", "：", ": ", "：")}${active ? on : off}`;
      const fullLabel = labels[key]() + suffix;
      button.querySelector(".battle-control-label").textContent = shortLabels[key]();
      // The speed button shows only "2×"; its accessible name still says what it is.
      button.setAttribute("aria-label", key === "speed" ? fullLabel : shortLabels[key]() + suffix);
      button.title = `${fullLabel}\n${hints[key]}`;
      button.classList.toggle("active", active);
      button.disabled = game.player.dead;
      if (key !== "speed") button.setAttribute("aria-pressed", String(active));
    }
  }
  update();
  // Portrait phones stack the strip under the buff icons, which wrap onto more rows as buffs
  // accumulate; follow their bottom edge so the strip never covers them.
  const buffs = hud?.querySelector("#buffs");
  const clearBuffs = () => {
    if (!buffs || !hud) return;
    const hudTop = hud.getBoundingClientRect().top, rect = buffs.getBoundingClientRect();
    root.style.setProperty("--battle-controls-top", rect.height > 0 ? `${Math.ceil(rect.bottom - hudTop + 6)}px` : "0px");
  };
  let buffWatch = null;
  if (buffs && typeof ResizeObserver === "function") {
    buffWatch = new ResizeObserver(clearBuffs);
    buffWatch.observe(buffs);
    clearBuffs();
  }
  return {
    update,
    reveal(drop, done) {
      if (!compact || !canSimplifyBattleDrop(drop)) return false;
      toast(dropName(drop), drop.quality);
      drop.closed?.();
      done();
      return true;
    },
    destroy() { buffWatch?.disconnect(); root.style.removeProperty("--battle-controls-top"); root.hidden = true; root.replaceChildren(); hud?.classList.remove("has-battle-controls"); },
  };
}
