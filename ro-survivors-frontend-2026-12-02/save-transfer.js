const format = "ro-survivors-save";
const version = 1;
const maxFileBytes = 16 * 1024 * 1024;
const charactersKey = "ro-survivors.characters.v1";
const accountKey = "ro-survivors.account.v1";
const petsKey = "ro-survivors.pets.v1";
const achievementsKey = "ro-survivors.achievements.v1";
const cosmeticsKey = "ro-survivors.cosmetics.v1";
const runPrefix = "ro-survivors.run.v1.";
const seenPrefix = "ro-survivors.stages-seen.v1.";
const progressKeys = new Set([charactersKey, accountKey, petsKey, achievementsKey, cosmeticsKey]);
const characterKey = /^ro-survivors\.(?:run|stages-seen)\.v1\.[\w-]{1,40}$/;
const unsafeKeys = new Set(["__proto__", "constructor", "prototype"]);
const isProgressKey = key => progressKeys.has(key) || characterKey.test(key);
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isCount = value => Number.isSafeInteger(value) && value >= 0;
const isCountMap = value => isRecord(value) && Object.values(value).every(isCount);

function readProgress(storage) {
  const entries = new Map();
  for (const key of Object.keys(storage)) {
    if (isProgressKey(key)) entries.set(key, storage.getItem(key));
  }
  return entries;
}

function makeSave(entries) {
  const data = Object.fromEntries([...entries].map(([key, value]) => [key, JSON.parse(value)]));
  data[charactersKey] ??= [];
  return {format, version, exportedAt: new Date().toISOString(), data};
}

function validGear(item) {
  return isRecord(item) && typeof item.uid === "string" && isCount(item.itemId)
    && Array.isArray(item.cards) && item.cards.every(card => card === null || isCount(card))
    && (item.affixes === undefined || Array.isArray(item.affixes))
    && (item.jewels === undefined || Array.isArray(item.jewels));
}

function validAccount(account) {
  return isRecord(account) && ["cards", "materials", "jewels"].every(key =>
    account[key] === undefined || isCountMap(account[key]))
    && ["kafra", "dust"].every(key => account[key] === undefined || isCount(account[key]))
    && (account.inventory === undefined || Array.isArray(account.inventory) && account.inventory.every(validGear))
    && (account.unlocks === undefined || Array.isArray(account.unlocks));
}

function validCharacter(character, rules) {
  return isRecord(character)
    && typeof character.id === "string" && /^[\w-]{1,40}$/.test(character.id)
    && typeof character.name === "string" && /^[\p{L}\p{N} _-]{2,16}$/u.test(character.name)
    && typeof character.job === "string" && rules.isJob(character.job)
    && isCount(character.slot) && character.slot < rules.maxCharacters
    && (character.level === undefined || isCount(character.level) && character.level > 0)
    && (character.jobLevel === undefined || isCount(character.jobLevel) && character.jobLevel > 0)
    && isRecord(character.look) && ["m", "f"].includes(character.look.gender)
    && ["hair", "hairColor", "cloth"].every(key => isCount(character.look[key]))
    && isRecord(character.record)
    && (character.equipped === undefined || isRecord(character.equipped))
    && (character.stagesCleared === undefined || Array.isArray(character.stagesCleared))
    && validAccount(character);
}

function validRun(run, isStage) {
  return isRecord(run) && run.v === 1 && typeof run.stage === "string" && isStage(run.stage)
    && Number.isFinite(run.time) && run.time >= 0
    && isRecord(run.player) && ["x", "y"].every(key => Number.isFinite(run.player[key]))
    && isRecord(run.charExp)
    && ["slots", "weapons", "passives", "passiveRank", "runItems", "runLoot", "runCards", "bosses", "pickups"]
      .every(key => Array.isArray(run[key]))
    && run.weapons.every(weapon => isRecord(weapon) && typeof weapon.id === "string" && Array.isArray(weapon.history))
    && ["passives", "passiveRank", "runItems", "killsBy", "dmgLog", "dmgSince", "dmgMax"]
      .every(key => run[key] === undefined || Array.isArray(run[key]) && run[key].every(Array.isArray))
    && run.runItems.every(([, item]) => isRecord(item) && Array.isArray(item.vals))
    && ["bosses", "pickups", "runLoot"].every(key => run[key].every(isRecord))
    && ["runEggs", "mvpsKilled", "runJewels", "runBalls"].every(key => run[key] === undefined || Array.isArray(run[key]));
}

function readSave(text, rules) {
  const save = JSON.parse(text.replace(/^\uFEFF/, ""), (key, value) => {
    if (unsafeKeys.has(key)) throw new Error("Invalid save key");
    return value;
  });
  if (!isRecord(save) || save.format !== format || save.version !== version
      || typeof save.exportedAt !== "string" || !Number.isFinite(Date.parse(save.exportedAt))
      || !isRecord(save.data)) throw new Error("Invalid save header");

  const data = save.data;
  const characters = data[charactersKey];
  if (!Array.isArray(characters) || characters.length > rules.maxCharacters
      || !characters.every(character => validCharacter(character, rules))) throw new Error("Invalid characters");
  const ids = new Set(characters.map(character => character.id));
  if (ids.size !== characters.length || new Set(characters.map(character => character.slot)).size !== characters.length) {
    throw new Error("Duplicate characters or slots");
  }
  for (const [key, value] of Object.entries(data)) {
    if (key === charactersKey) continue;
    if (!isProgressKey(key)) throw new Error("Unknown save entry");
    if (key === accountKey && !validAccount(value)) throw new Error("Invalid inventory");
    if (key === petsKey && (!isRecord(value) || !isRecord(value.pets))) throw new Error("Invalid pets");
    if (key === achievementsKey && !isRecord(value)) throw new Error("Invalid achievements");
    if (key === cosmeticsKey && (!isRecord(value) || !Array.isArray(value.owned) || !isRecord(value.worn))) {
      throw new Error("Invalid cosmetics");
    }
    if (key.startsWith(runPrefix) && !validRun(value, rules.isStage)) throw new Error("Invalid suspended run");
    if (key.startsWith(seenPrefix) && (!Array.isArray(value) || !value.every(stage => typeof stage === "string"))) {
      throw new Error("Invalid stage history");
    }
  }
  return save;
}

function replaceProgress(storage, previous, data) {
  const next = new Map(Object.entries(data).map(([key, value]) => [key, JSON.stringify(value)]));
  const changedKeys = new Set([...previous.keys(), ...next.keys()].filter(key => previous.get(key) !== next.get(key)));
  try {
    for (const key of changedKeys) storage.removeItem(key);
    for (const key of changedKeys) {
      if (next.has(key)) storage.setItem(key, next.get(key));
    }
  } catch (error) {
    for (const key of changedKeys) storage.removeItem(key);
    for (const key of changedKeys) {
      if (previous.has(key)) storage.setItem(key, previous.get(key));
    }
    throw error;
  }
}

function prepareDownload(save, prefix) {
  const blob = new Blob([JSON.stringify(save, null, 2)], {type: "application/json"});
  const url = URL.createObjectURL(blob);
  const date = save.exportedAt.replace(/[:.]/g, "-");
  const link = document.createElement("a");
  link.href = url;
  link.download = `ro-survivors-${prefix}-${date}.json`;
  return {link, url};
}

function download(link) {
  const trigger = link.cloneNode();
  trigger.hidden = true;
  document.body.appendChild(trigger);
  try {
    trigger.click();
  } finally {
    trigger.remove();
  }
}

export function installSaveTransfer({translate, dialog, describeCharacter, describeEquipment, refresh, ...rules}) {
  const actions = document.getElementById("save-transfer-actions");
  if (!actions) return;
  const exportButton = document.getElementById("save-export");
  const importButton = document.getElementById("save-import");
  const input = document.getElementById("save-import-file");
  const isSelecting = () => !document.getElementById("charselect").classList.contains("hidden");
  const exportTitle = () => translate("Exportar partida", "Export save", "匯出存檔", "Exportar save", "セーブを書き出す");
  const importTitle = () => translate("Importar partida", "Import save", "匯入存檔", "Importar save", "セーブを読み込む");
  const okay = () => translate("Vale", "OK", "確定", "OK", "OK");
  let backupUrl;

  function showMessage(title, message, backup) {
    dialog(title, "", [{label: okay(), primary: true}]);
    const body = document.getElementById("npc-text");
    const note = document.createElement("p");
    note.textContent = message;
    body.appendChild(note);
    if (backup) {
      backup.textContent = translate("Descargar respaldo", "Download backup", "下載原有存檔備份", "Baixar backup", "バックアップをダウンロード");
      body.appendChild(backup);
    }
  }

  function importSave(save) {
    if (!isSelecting()) return;
    let backup;
    try {
      const previous = readProgress(localStorage);
      if (backupUrl) URL.revokeObjectURL(backupUrl);
      const file = prepareDownload(makeSave(previous), "backup");
      backupUrl = file.url;
      backup = file.link;
      download(backup);
      replaceProgress(localStorage, previous, save.data);
    } catch (error) {
      console.error("Import save", error);
      showMessage(importTitle(), translate("No se pudo importar la partida.", "The save could not be imported.", "無法匯入存檔。", "Não foi possível importar o save.", "セーブを読み込めませんでした。"), backup);
      return;
    }
    refresh();
    showMessage(importTitle(), translate("Partida importada.", "Save imported.", "存檔已匯入。", "Save importado.", "セーブを読み込みました。"), backup);
  }

  function exportSave(save) {
    if (!isSelecting()) return;
    const file = prepareDownload(save, "save");
    try {
      download(file.link);
    } finally {
      setTimeout(() => URL.revokeObjectURL(file.url), 60_000);
    }
  }

  function exportError(error) {
    console.error("Export save", error);
    showMessage(exportTitle(), translate("No se pudo exportar la partida.", "The save could not be exported.", "無法匯出存檔。", "Não foi possível exportar o save.", "セーブを書き出せませんでした。"));
  }

  function preview(save, exporting) {
    const characters = save.data[charactersKey];
    const runs = characters.filter(character => save.data[runPrefix + character.id]).length;
    const confirm = exporting ? {
      label: translate("Descargar JSON", "Download JSON", "下載 JSON", "Baixar JSON", "JSON をダウンロード"),
      primary: true,
      run: () => {
        try {
          exportSave(save);
        } catch (error) {
          exportError(error);
        }
      },
    } : {
      label: translate("Respaldar e importar", "Back up and import", "備份並匯入", "Fazer backup e importar", "バックアップして読み込む"),
      primary: true,
      run: () => importSave(save),
    };
    dialog(exporting ? exportTitle() : importTitle(), "", [
      {label: translate("Cancelar", "Cancel", "取消", "Cancelar", "キャンセル")},
      confirm,
    ]);
    const body = document.getElementById("npc-text");
    const date = document.createElement("p");
    date.textContent = translate("Fecha del respaldo", "Save date", "存檔時間", "Data do save", "保存日時") +
      " · " + new Date(save.exportedAt).toLocaleString(document.documentElement.lang);
    body.appendChild(date);
    const count = document.createElement("p");
    const counts = [
      [translate("Personajes", "Characters", "角色", "Personagens", "キャラクター"), characters.length],
      [translate("Partidas en curso", "Suspended runs", "未完成的關卡", "Partidas em andamento", "中断中のプレイ"), runs],
    ];
    count.textContent = counts.map(([label, total]) => `${label} ${total}`).join(" · ");
    body.appendChild(count);

    const sorted = [...characters].sort((left, right) => left.slot - right.slot);
    if (exporting) {
      const account = save.data[accountKey];
      const inventory = account?.inventory ?? sorted.flatMap(character => character.inventory ?? []);
      const cardStores = account?.cards ? [account.cards] : sorted.map(character => character.cards ?? {});
      const cardCount = cardStores.flatMap(Object.values).reduce((total, amount) => total + amount, 0);
      const overview = document.createElement("p");
      overview.textContent = [
        [translate("Piezas de equipo", "Gear pieces", "裝備", "Peças de equipamento", "装備"), inventory.length],
        [translate("Cartas", "Cards", "卡片", "Cartas", "カード"), cardCount],
        [translate("Mascotas", "Pets", "寵物", "Pets", "ペット"), Object.keys(save.data[petsKey]?.pets ?? {}).length],
        [translate("Cosméticos", "Cosmetics", "外觀", "Cosméticos", "外見"), save.data[cosmeticsKey]?.owned?.length ?? 0],
      ].map(([label, total]) => `${label} ${total}`).join(" · ");
      body.appendChild(overview);

      const entries = document.createElement("div");
      entries.className = "save-preview-characters";
      for (const [index, character] of sorted.entries()) {
        const details = document.createElement("details");
        details.open = index === 0;
        const heading = document.createElement("summary");
        heading.textContent = `${character.name} · ${describeCharacter(character)} · Base Lv ${character.level ?? 1} · Job Lv ${character.jobLevel ?? 1}`;
        details.appendChild(heading);
        const equipped = describeEquipment(character, inventory);
        const itemList = document.createElement("ul");
        for (const text of equipped.length ? equipped : [
          translate("Sin equipo puesto", "No equipment worn", "未穿戴裝備", "Sem equipamento equipado", "装備なし"),
        ]) {
          const item = document.createElement("li");
          item.textContent = text;
          itemList.appendChild(item);
        }
        details.appendChild(itemList);
        entries.appendChild(details);
      }
      body.appendChild(entries);
      return;
    }

    if (characters.length) {
      const list = document.createElement("ul");
      for (const character of sorted) {
        const row = document.createElement("li");
        row.textContent = `${character.name} · ${describeCharacter(character)} · Lv ${character.level ?? 1}`;
        list.appendChild(row);
      }
      body.appendChild(list);
    }
    const note = document.createElement("p");
    note.textContent = translate(
      "Se descargará una copia y después se reemplazará la partida de este navegador.",
      "A backup will download before the save in this browser is replaced.",
      "確認後會先下載備份，再取代這個瀏覽器的存檔。",
      "Um backup será baixado antes de substituir o save neste navegador.",
      "このブラウザーのセーブを置き換える前に、バックアップをダウンロードします。",
    );
    body.appendChild(note);
  }

  function updateLabels() {
    exportButton.textContent = exportTitle();
    importButton.textContent = importTitle();
  }

  updateLabels();
  window.addEventListener("ro-lang", updateLabels);
  // Fork change: saves live only in this browser or in the account's cloud
  // save, so players don't get Export / Import buttons. The code stays for
  // cloud-save.js, which reuses this module's save format; the GM backend
  // (/gm) keeps its own full export for moving the data to another server.
  exportButton.hidden = importButton.hidden = true;
  exportButton.style.display = importButton.style.display = "none";
  actions.classList.remove("hidden");
  exportButton.onclick = () => {
    try {
      preview(makeSave(readProgress(localStorage)), true);
    } catch (error) {
      exportError(error);
    }
  };
  importButton.onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    importButton.disabled = true;
    try {
      if (file.size > maxFileBytes) throw new Error("Save file is too large");
      const save = readSave(await file.text(), rules);
      if (isSelecting()) preview(save, false);
    } catch (error) {
      console.error("Read save", error);
      if (isSelecting()) {
        showMessage(importTitle(), translate("Elige un archivo JSON de RO Survivors compatible.", "Choose a compatible RO Survivors JSON save.", "請選擇相容的 RO Survivors JSON 存檔。", "Escolha um save JSON compatível de RO Survivors.", "対応する RO Survivors の JSON セーブを選んでください。"));
      }
    } finally {
      importButton.disabled = false;
    }
  };

  // Fork addition: optional accounts with cloud saves (cloud-save.js).
  import("./cloud-save.js").then(cloud => cloud.installCloudSave({
    translate, dialog, refresh, rules, readProgress, makeSave, readSave, replaceProgress, prepareDownload, download,
  })).catch(error => console.error("Cloud save", error));
}
