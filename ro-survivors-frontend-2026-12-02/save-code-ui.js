import {compressSave, decodeSaveCode, encodeSaveCodes, maxCodeLength} from "./save-code.js";

function field(label, options) {
  const row = document.createElement("label");
  row.className = "save-code-option";
  const select = document.createElement("select");
  for (const [value, text] of options) select.add(new Option(text, value));
  row.append(label, select);
  return {row, select};
}

function codeArea(label) {
  const area = document.createElement("textarea");
  area.className = "save-code-text";
  area.setAttribute("aria-label", label);
  area.autocomplete = "off";
  area.autocapitalize = "off";
  area.spellcheck = false;
  area.dir = "ltr";
  area.onkeydown = event => event.stopPropagation();
  return area;
}

function action(text, primary = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = primary ? "ro-btn primary" : "ro-btn";
  button.textContent = text;
  return button;
}

function statusLine() {
  const line = document.createElement("p");
  line.setAttribute("role", "status");
  return line;
}

export async function showCopyCode(panel, save, t) {
  const status = statusLine();
  status.textContent = t("Comprimiendo…", "Compressing…", "正在壓縮存檔…", "Comprimindo…", "圧縮中…");
  panel.append(status);
  let bytes;
  try {
    bytes = await compressSave(JSON.stringify(save));
  } catch {
    status.className = "save-warning";
    status.textContent = t("Usa la exportación JSON.", "Use JSON export instead.", "無法產生存檔碼，請改用匯出 JSON。", "Use a exportação JSON.", "JSON で書き出してください。");
    return;
  }
  if (!panel.isConnected) return;
  const format = field(t("Formato", "Format", "編碼", "Formato", "形式"), [
    ["base64", "Base64URL"],
    ["dense", t("Chino compacto", "Dense CJK", "中文高密度", "Chinês compacto", "漢字圧縮")],
  ]);
  const size = field(t("Caracteres por parte", "Characters per part", "每段字數上限", "Caracteres por parte", "分割文字数"), [
    [0, t("Sin dividir", "No split", "不分段", "Sem divisão", "分割しない")],
    [2000, "2,000"], [4500, "4,500"], [10000, "10,000"],
  ]);
  const note = document.createElement("p");
  note.className = "save-warning";
  note.textContent = t("La partida completa no está cifrada. No la publiques.", "Contains your full save, unencrypted. Keep it private.",
    "包含全部角色與共用進度，存檔碼未加密，請勿公開。", "Contém o save inteiro sem criptografia. Não publique.", "全キャラクターを含みます。暗号化されていないため公開しないでください。");
  const area = codeArea(t("Código", "Save code", "存檔碼", "Código", "セーブコード"));
  area.readOnly = true;
  const part = field(t("Parte", "Part", "段落", "Parte", "パート"), []);
  const copy = action("", true);
  const all = action(t("Copiar todo", "Copy all", "複製全部", "Copiar tudo", "すべてコピー"));
  const buttons = document.createElement("div");
  buttons.className = "save-copy-actions";
  const summary = document.createElement("p");
  summary.className = "save-note";
  buttons.append(all, copy);
  panel.replaceChildren(note, format.row, size.row, summary, part.row, area, buttons, status);
  let codes;
  const display = () => {
    area.value = codes[part.select.selectedIndex];
    area.scrollTop = 0;
    status.textContent = "";
  };
  function update() {
    codes = encodeSaveCodes(bytes, format.select.value === "dense", Number(size.select.value));
    const count = codes.length;
    const chars = codes.reduce((n, code) => n + code.length, 0).toLocaleString();
    summary.textContent = t(`${chars} caracteres · ${count} partes`, `${chars} characters · ${count} part(s)`,
      `共 ${chars} 字 · ${count} 段`, `${chars} caracteres · ${count} partes`, `${chars} 文字 · ${count} 分割`);
    part.select.replaceChildren(...codes.map((_, i) => new Option(`${i + 1} / ${count}`, i)));
    part.row.hidden = all.hidden = count === 1;
    copy.textContent = count === 1 ? t("Copiar", "Copy", "複製", "Copiar", "コピー")
      : t("Copiar parte", "Copy part", "複製這段", "Copiar parte", "この部分をコピー");
    display();
  }
  const controls = [format.select, size.select, part.select, copy, all];
  async function write(text) {
    for (const control of controls) control.disabled = true;
    try {
      await navigator.clipboard.writeText(text);
      status.className = "save-status";
      status.textContent = t("Copiado", "Copied", "已複製到剪貼簿", "Copiado", "コピーしました");
    } catch {
      if (!panel.isConnected) return;
      area.value = text;
      area.focus();
      area.select();
      status.className = "save-warning";
      status.textContent = t("Copia el texto seleccionado.", "Copy the selected text manually.", "請手動複製已選取的文字。", "Copie o texto selecionado.", "選択した文字をコピーしてください。");
    } finally {
      for (const control of controls) control.disabled = false;
    }
  }
  copy.onclick = () => {
    display();
    return write(area.value);
  };
  all.onclick = () => write(codes.join("\n"));
  format.select.onchange = size.select.onchange = update;
  part.select.onchange = display;
  update();
}

export function showPasteCode(panel, accept, t) {
  const note = document.createElement("p");
  note.textContent = t("Pega todas las partes separadas por líneas.", "Paste all parts on separate lines, in any order.",
    "請貼上完整存檔碼。多段請分行貼上，順序不限。", "Cole cada parte em uma linha.", "分割コードは一行ずつ貼り付けてください。");
  const area = codeArea(t("Código", "Save code", "存檔碼", "Código", "セーブコード"));
  area.placeholder = "ROS1-… / ROS1Z-…";
  const status = statusLine();
  status.className = "save-warning";
  if (typeof DecompressionStream === "undefined") {
    status.textContent = t("Usa JSON.", "Use JSON import on this browser.", "此瀏覽器不支援解壓縮，請改用匯入 JSON。", "Use JSON.", "JSON を読み込んでください。");
    panel.append(status);
    return;
  }
  const read = action(t("Vista previa", "Preview", "讀取並預覽", "Prévia", "プレビュー"), true);
  panel.append(note, area, read, status);
  read.onclick = async () => {
    read.disabled = area.readOnly = true;
    status.textContent = "";
    try {
      if (area.textLength > maxCodeLength) throw new Error("Code too long");
      const text = await decodeSaveCode(area.value);
      if (panel.isConnected && !panel.closest(".hidden")) accept(text);
    } catch (error) {
      status.textContent = error.missing
        ? t("Faltan partes", "Missing parts", "缺少段落", "Partes faltando", "不足パート") + " " + error.missing.join(", ")
        : t("Código no válido.", "Invalid or incomplete save code.", "存檔碼無效或不完整，請確認內容及段落。", "Código inválido.", "コードが無効です。");
    } finally {
      read.disabled = area.readOnly = false;
    }
  };
  area.focus();
}
