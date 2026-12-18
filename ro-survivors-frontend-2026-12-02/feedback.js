// In-game feedback for this fork: a "Feedback" button on the character screen
// opens a short form that sends text to this site's own server
// (POST /cloud/api/feedback, cloudflare/cloud/api.mjs). The GM reads it in /gm
// under 意見回饋. Guests can send it too; a signed-in player's account name is
// kept with it. Installed by fork-cloud-save.js.
const MAX = 2000;

export function installFeedback({ actions, call, translate: t, dialog, info }) {
  if (!actions || document.getElementById("feedback-btn")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.id = "feedback-btn";
  button.className = "ro-btn small";
  const label = () => { button.textContent = t("Comentarios", "Feedback", "意見回饋", "Feedback", "ご意見"); };
  label();
  window.addEventListener("ro-lang", label);
  button.onclick = () => open();
  // Before the status line, which takes a whole row.
  const status = actions.querySelector(".cloud-save-status");
  actions.insertBefore(button, status ?? null);

  function open(before = {}) {
    const title = t("Comentarios", "Feedback", "意見回饋", "Feedback", "ご意見");
    const form = document.createElement("div");
    form.className = "feedback-form";
    const intro = document.createElement("p");
    intro.textContent = t(
      "Cuéntanos un fallo, una idea o un problema con tu cuenta. Lo lee el administrador de este sitio.",
      "Tell us about a bug, an idea or a problem with your account. The admin of this site reads it.",
      "回報問題、提出建議或帳號問題都可以在這裡留言，本網站管理員會查看。",
      "Conte um bug, uma ideia ou um problema com sua conta. O administrador deste site lê.",
      "不具合、アイデア、アカウントの問題を送ってください。このサイトの管理者が読みます。");
    form.appendChild(intro);
    const kind = document.createElement("select");
    kind.id = "feedback-kind";
    for (const [value, words] of [
      ["bug", ["Fallo", "Bug", "問題／Bug", "Bug", "不具合"]],
      ["idea", ["Idea", "Idea", "建議", "Ideia", "アイデア"]],
      ["account", ["Cuenta", "Account", "帳號", "Conta", "アカウント"]],
      ["other", ["Otro", "Other", "其他", "Outro", "その他"]],
    ]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = t(...words);
      kind.appendChild(option);
    }
    const text = document.createElement("textarea");
    text.id = "feedback-text";
    text.maxLength = MAX;
    text.rows = 6;
    text.placeholder = t("Escribe aquí…", "Write here…", "在這裡輸入…", "Escreva aqui…", "ここに入力…");
    const style = "display:block;width:100%;margin:6px 0;padding:8px;font:inherit;border-radius:8px;border:1px solid #9fb2d1;box-sizing:border-box";
    kind.style.cssText = style;
    text.style.cssText = style + ";resize:vertical;min-height:110px";
    form.append(kind, text);
    if (before.category) kind.value = before.category;
    if (before.text) text.value = before.text;
    if (before.error) {
      const error = document.createElement("p");
      error.className = "feedback-error";
      error.style.cssText = "color:#c0392b;font-size:13px;margin:0";
      error.textContent = before.error;
      form.appendChild(error);
    }
    const note = document.createElement("p");
    note.style.fontSize = "12px";
    note.textContent = t(
      "No escribas contraseñas ni datos personales.",
      "Please don't include passwords or personal details.",
      "請勿填寫密碼或個人資料。",
      "Não escreva senhas nem dados pessoais.",
      "パスワードや個人情報は書かないでください。");
    form.appendChild(note);
    dialog(title, "", [
      { label: t("Cancelar", "Cancel", "取消", "Cancelar", "キャンセル") },
      { label: t("Enviar", "Send", "送出", "Enviar", "送信"), primary: true, run: () => send(title, kind.value, text.value) },
    ]);
    document.getElementById("npc-text").appendChild(form);
    setTimeout(() => text.focus(), 50);
  }

  async function send(title, category, raw) {
    const text = String(raw ?? "").trim();
    if (text.length < 5) {
      open({ category, text: raw, error: t("Escribe un poco más (5 letras como mínimo).", "Please write a little more (at least 5 characters).", "請多寫一點（最少 5 個字）。", "Escreva um pouco mais (pelo menos 5 letras).", "もう少し書いてください（5文字以上）。") });
      return;
    }
    const device = matchMedia("(display-mode: standalone)").matches ? "app" : matchMedia("(pointer: coarse)").matches ? "mobile" : "desktop";
    const script = document.querySelector('script[src*="main-"]')?.getAttribute("src") ?? "";
    const version = (script.match(/main-([\w-]+)\.js/) ?? [])[1] ?? "";
    try {
      await call("POST", "feedback", { category, text, lang: navigator.language, device, version });
      info(title, t("¡Gracias! Hemos recibido tu mensaje.", "Thanks! Your message was sent.", "謝謝！已收到你的訊息。", "Obrigado! Sua mensagem foi enviada.", "ありがとうございます！送信しました。"));
    } catch (error) {
      info(title, error.message === "slow"
        ? t("Has enviado muchos mensajes. Prueba más tarde.", "You've sent a lot of messages. Please try again later.", "送出次數太多，請稍後再試。", "Você enviou muitas mensagens. Tente mais tarde.", "送信が多すぎます。後でもう一度お試しください。")
        : t("No se pudo enviar. Prueba otra vez.", "Could not send. Please try again.", "無法送出，請再試一次。", "Não foi possível enviar. Tente de novo.", "送信できませんでした。もう一度お試しください。"));
    }
  }
}
