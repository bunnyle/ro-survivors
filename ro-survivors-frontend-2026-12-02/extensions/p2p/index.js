let panel;
export const p2p = {
  id: "p2p", apiVersion: 1,
  hooks: {
    ready() {
      const entry = document.createElement("button");
      entry.type = "button";
      entry.id = "sp-p2p";
      entry.lang = "zh-Hant";
      entry.className = "ro-btn sp-submit";
      entry.style.gridColumn = "1 / -1";
      entry.textContent = "P2P 私人廣場";
      document.querySelector(".sp-start-actions").append(entry);
      entry.onclick = async () => {
        entry.disabled = true;
        try {
          const { createPanel } = await import("./panel.js");
          if (!entry.isConnected) return;
          panel ??= createPanel(entry);
          panel.open();
        } catch (error) {
          console.warn("[p2p]", error.name);
          entry.textContent = "私人廣場載入失敗，點此重試";
        } finally { entry.disabled = false; }
      };
      return () => { panel?.destroy(); panel = null; entry.remove(); };
    },
    town({ usePlaza }) {
      if (usePlaza) return panel?.attach(usePlaza);
    },
  },
};
