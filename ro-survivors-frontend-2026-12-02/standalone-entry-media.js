import { fetchAsset } from "./standalone-asset-timeout.js";
import { createCharacterPreviews } from "./standalone-character-previews.js";

// Optional, content-addressed media. Originals still work on older clients,
// stale deployments and hosts without native gzip decompression.
export function createEntryMedia(index, base, fetcher) {
  if (!index || typeof DecompressionStream === "undefined") return null;
  const assets = new URL("assets/", base);
  const failed = new Set();
  const url = pack => new URL(pack.file, assets).href;
  function valid(pack) {
    return /^packs\/entry-[a-z0-9_]+-[0-9a-f]{16}\.bin$/.test(pack?.file)
      && /^[0-9a-f]{64}$/.test(pack.sha256) && pack.file.endsWith(pack.sha256.slice(0, 16) + ".bin")
      && Array.isArray(pack.keys) && pack.keys.every(key => typeof key === "string");
  }
  async function load(pack, priority = "auto") {
    try {
      const response = await fetchAsset(fetcher, url(pack), {
        cache: failed.has(pack) ? "reload" : "default", priority,
      });
      if (!response.ok) throw Error("Entry media unavailable");
      const bytes = await response.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      if (!digest.every((value, i) => value === parseInt(pack.sha256.slice(i * 2, i * 2 + 2), 16))) {
        throw Error("Entry media checksum mismatch");
      }
      const stream = new Response(bytes).body.pipeThrough(new DecompressionStream("gzip"));
      const data = await new Response(stream).json();
      failed.delete(pack);
      return data;
    } catch {
      failed.add(pack);
      return null;
    }
  }
  function groups(id) {
    const list = index.maps?.[id];
    return Array.isArray(list) ? list.filter(valid) : [];
  }
  // The first face pack includes Maya and the other special dungeon bosses.
  // Store only compact image URLs, never the animated textures, in the menu.
  const faces = [index.portraits, ...(Array.isArray(index.morePortraits) ? index.morePortraits : [])].filter(valid);
  const rewards = valid(index.rewards) ? index.rewards : null;
  const banners = valid(index.banners) ? index.banners : null;
  const items = valid(index.items) ? index.items : null;
  const cards = Array.isArray(index.cards) ? index.cards.filter(valid) : [];
  const menu = [faces[0], rewards, items, banners, ...faces.slice(1), ...cards].filter(Boolean);
  const byKey = new Map(), ready = new Map(), pending = new Map(), decoded = new Map();
  for (const pack of menu) for (const key of pack.keys) byKey.set(key, pack);

  function ensure(pack, priority = "auto") {
    if (!pack) return Promise.resolve(false);
    if (pending.has(pack)) return pending.get(pack);
    const task = load(pack, priority).then(data => {
      if (!data || !pack.keys.every(key => typeof data[key] === "string")) {
        pending.delete(pack);
        return false;
      }
      for (const key of pack.keys) {
        const type = key.startsWith("items/") ? "png" : "webp";
        ready.set(key, "data:image/" + type + ";base64," + data[key]);
      }
      return true;
    });
    pending.set(pack, task);
    return task;
  }
  let warming, paused = true, complete = false;
  const waitingImages = new Map();
  async function warm() {
    let next = 0;
    async function worker() {
      while (!paused && next < menu.length) {
        const pack = menu[next++];
        if (!await ensure(pack, "low") || typeof Image === "undefined") continue;
        // Decode a few at a time, yielding to the lobby between batches.
        for (let i = 0; !paused && i < pack.keys.length; i += 12) {
          await Promise.all(pack.keys.slice(i, i + 12).map(async key => {
            if (decoded.has(key)) return;
            const image = new Image();
            image.src = ready.get(key);
            try {
              if (typeof image.decode !== "function") return;
              await image.decode();
              decoded.set(key, image);
            } catch { ready.delete(key); }
          }));
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      }
    }
    await Promise.all([worker(), worker()]);
    complete = !paused && ready.size === byKey.size;
  }
  return {
    selection: createCharacterPreviews(index.selection, valid, load),
    warmMenu() {
      paused = false;
      if (complete) return Promise.resolve();
      return warming ??= warm().finally(() => { warming = null; });
    },
    pauseMenu() { paused = true; },
    loadItems() { return Promise.all([ensure(rewards), ensure(items)]); },
    thumbnail(url) {
      return url?.startsWith("assets/") ? ready.get(url.slice(7)) ?? url : url;
    },
    // Reuse in-flight packs. An opened menu can also ask for a thumbnail
    // ahead of the background queue without downloading full card artwork.
    menuImage(url) {
      const key = url?.startsWith("assets/") && url.slice(7);
      const pack = byKey.get(key);
      if (paused || ready.has(key) || !pack || failed.has(pack) || typeof document === "undefined") return ready.get(key) ?? url;
      if (waitingImages.has(key)) return waitingImages.get(key);
      const task = ensure(pack);
      const placeholder = "data:image/svg+xml," + encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><desc>${key}</desc></svg>`);
      waitingImages.set(key, placeholder);
      task.then(() => {
        waitingImages.delete(key);
        const source = ready.get(key) ?? url;
        if (pack === banners) {
          for (const banner of document.querySelectorAll(".stg-banner")) {
            if (banner.style.getPropertyValue("--art").includes(placeholder)) {
              banner.style.setProperty("--art", `url("${new URL(source, document.baseURI).href}")`);
            }
          }
          return;
        }
        for (const image of Array.from(document.images)) {
          if (image.getAttribute("src") === placeholder) image.src = source;
        }
      });
      return placeholder;
    },
    portraitImage(id) { return decoded.get(id); },
    async portrait(id) {
      if (!ready.has(id)) await ensure(byKey.get(id));
      return ready.get(id) ?? null;
    },
    // Share the same chunk across all textures in one map load. The renderer
    // tracks the actual URLs to release them when the map is discarded.
    textures(id) {
      const parts = new Map(), pending = new Map();
      for (const pack of groups(id)) for (const key of pack.keys) parts.set(key, pack);
      if (!parts.size) return null;
      // The renderer may ask for every model at once. Leave capacity for
      // geometry and character data and start each timeout inside its slot.
      let active = 0;
      const waiting = [];
      async function download(pack) {
        if (active >= 3) await new Promise(resolve => waiting.push(resolve));
        else active++;
        try { return await load(pack); }
        finally {
          const resume = waiting.shift();
          if (resume) resume();
          else active--;
        }
      }
      return async file => {
        const pack = parts.get(file);
        if (!pack) return null;
        if (!pending.has(pack)) pending.set(pack, download(pack));
        const item = (await pending.get(pack))?.[file];
        if (typeof item !== "string" || !/^(webp|png|jpeg):/.test(item)) return null;
        // A parked map and the next map can contain identical pixels.
        // Keep their renderer cache keys independent across unloads.
        return "data:image/" + item.replace(":", ";base64,") + "#" + encodeURIComponent(id + "/" + file);
      };
    },
  };
}

// A missing preview or unsupported codec falls back to the full sprite sheet.
export function loadPortrait(media, sheet, frame, scale, render, finish, fail) {
  const read = (url, preview) => {
    const image = new Image();
    image.onload = () => finish(render(image, preview ? { x: 0, y: 0,
      width: frame.width, height: frame.height } : frame, scale));
    image.onerror = () => preview ? read(sheet.url, false) : fail();
    image.src = url;
  };
  if (!media) return read(sheet.url, false);
  media.portrait(sheet.id).then(url => read(url || sheet.url, !!url));
}
