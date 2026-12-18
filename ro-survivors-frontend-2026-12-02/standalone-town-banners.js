import { guildEmblemArt } from "./standalone-guilds.js";
import { partyServerURL } from "./standalone-party-client.js";
import { TOWN_GATE_DX } from "./standalone-town-services.js";
import { createBannerPair } from "./standalone-town-banner-model.js";

// Only the hourly winner owns the castle. The field's current holder and the
// visitor's own guild can both differ from the owner, including at first join.
export function castleBanner(status) {
  if (!Number.isFinite(status?.now) || !Number.isFinite(status?.end) ||
      status.end <= status.now || status.end - status.now > 3600000) return null;
  const { owner } = status;
  if (owner === null) return { emblem: null, name: null };
  if (typeof owner?.name !== "string" || !owner.name.trim() || !guildEmblemArt(owner.emblem)) return null;
  return { emblem: owner.emblem, name: owner.name };
}

// The public status route needs no guild membership, account token or extra
// socket. Use server time so even a device with a skewed clock changes flags.
export function watchCastleOwner(serverUrl, show, doc = document, request = fetch) {
  const url = new URL("guild-war", partyServerURL(serverUrl));
  let timer, pending, closed = false;
  async function refresh() {
    if (closed || doc.hidden || pending) return;
    clearTimeout(timer);
    const controller = pending = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    let next = 60000, banner = null;
    try {
      const response = await request(url, { cache: "no-store", credentials: "omit", signal: controller.signal });
      if (response.ok) {
        const status = await response.json();
        banner = castleBanner(status);
        if (banner) next = status.end - status.now + 250;
      } else if (response.status === 404) {
        // Disabled on this server. Check again only on a new visit.
        next = 0;
      }
    } catch {
      // A temporary outage must not block arrival or leave a stale crest.
    } finally {
      clearTimeout(timeout);
      pending = null;
    }
    if (closed || doc.hidden) return;
    if (next) timer = setTimeout(refresh, next);
    else doc.removeEventListener("visibilitychange", visibility);
    show(banner);
  }
  function visibility() {
    if (doc.hidden) clearTimeout(timer);
    else void refresh();
  }
  doc.addEventListener("visibilitychange", visibility);
  void refresh();
  return () => {
    closed = true;
    clearTimeout(timer);
    pending?.abort();
    doc.removeEventListener("visibilitychange", visibility);
  };
}

export function mountTownBanners({ area, world, three, serverUrl, root }) {
  const { spawn, cellSize } = area;
  const x = spawn.x + TOWN_GATE_DX * cellSize, z = spawn.y - 20.5 * cellSize;
  const map = root.querySelector(".town-minimap");
  let pair, painted;
  function remove() {
    pair?.destroy();
    pair = painted = undefined;
    map.removeAttribute("aria-description");
    delete root.dataset.castleBanners;
  }
  const stop = watchCastleOwner(serverUrl, banner => {
    if (!banner) return remove();
    try {
      pair ??= createBannerPair(world, three, x, z, cellSize);
      if (painted !== banner.emblem) {
        pair.paint(guildEmblemArt(banner.emblem));
        painted = banner.emblem;
      }
      root.dataset.castleBanners = banner.emblem === null ? "neutral" : "owned";
      map.setAttribute("aria-description", banner.name ? "普隆德拉城主公會　" + banner.name : "普隆德拉尚無城主");
    } catch (error) {
      remove();
      console.warn("[south-gate] Could not draw guild banners", error);
    }
  });
  return { destroy() { stop(); remove(); } };
}
