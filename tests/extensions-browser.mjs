import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const game = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);

// Change only the local manifest in an isolated browser. The example module,
// registry, scene transitions, artwork and drops are the ones shipped on disk.
export async function verifyExtensions(browser, url, index) {
  const context = await browser.newContext({ serviceWorkers: "block", locale: "zh-TW" });
  const page = await context.newPage();
  const errors = [], requests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => requests.push(new URL(request.url()).pathname));
  page.on("console", msg => { if (msg.text().includes("[startup assets]")) errors.push(msg.text()); });
  await page.route("https://**", route => route.abort());
  await page.route("**/extensions/local.js", route => route.fulfill({ contentType: "text/javascript", body: `
    import { fieldStudy } from "./examples/field-study.js";
    window.historyOfScenes = [];
    const record = id => {
      historyOfScenes.push(id);
      return () => historyOfScenes.push("leave:" + id);
    };
    export const localExtensions = [fieldStudy, {
      id: "trace", apiVersion: 1, requires: ["field-study"],
      hooks: {
        ready: () => record("ready"),
        town: ({ map }) => record("town:" + map),
        battle: ({ stage }) => record("battle:" + stage),
      }
    }];` }));
  const main = await readFile(new URL("build/main-B5fPZH1M.js", game), "utf8");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + `
    window.extensionTest = {
      menuReady() {
        const media = re.entryMedia;
        return media?.portraitImage("maya") && media.portraitImage("maya_pet") &&
          media.thumbnail("assets/items/9009.png").startsWith("data:") &&
          Object.values(re.manifest.cards).every(c => media.thumbnail("assets/" + c.image).startsWith("data:"));
      },
      openNest() {
        openSpecialDungeons("mod-test");
        document.querySelector('#sd-list [data-stage="ant_nest"]').click();
      },
      async special() {
        const images = [...document.querySelectorAll("#sd-list img, #sd-detail img")];
        await Promise.all(images.map(image => image.decode()));
        return {
          portraits: images.every(image => image.currentSrc.startsWith("data:") && image.naturalWidth > 1),
          banner: document.querySelector("#sd-detail .stg-banner").style.getPropertyValue("--art").includes("data:image/webp"),
          rewards: [...document.querySelectorAll("#sd-detail [data-prize] img")].map(image => image.naturalWidth),
          cardArt: Ca(4146),
        };
      },
      expedition() {
        document.querySelector("#sd-close").click();
        EG(st("mod-test"), () => {});
      },
      async portrait(id) {
        const img = new Image();
        img.src = Tt(id);
        document.body.append(img);
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error("portrait unavailable")), 10000);
          const ready = () => {
            if (!img.src.startsWith("data:image/png")) return;
            clearTimeout(timeout);
            resolve();
          };
          img.onload = ready;
          ready();
        });
        await img.decode();
        img.remove();
        const sheet = re.sheetInfo(id), frame = sheet.action("idle").dirs[0][0].frame;
        return [img.naturalWidth, img.naturalHeight, frame.width, frame.height];
      },
      create() {
        Es.ticker.stop(); Gt.hide();
        const hero = { ...OI("swordsman"), name: "Mod", id: "mod-test", slot: 0, job: "swordsman",
          look: {gender:"m", hair:1, hairColor:0, cloth:0}, record:II(), createdAt:Date.now(), level:1, jobLevel:1 };
        io(hero);
        return os(hero.id);
      },
      async start() {
        Ws();
        await Zi(st("mod-test"), undefined, An, "prontera");
        await W.world3d.whenReady();
        const id = "study_blob";
        const spawned = W.spawnEnemy(id, 1, false, {x: W.player.x + 70, y: W.player.y});
        return {
          name: d(Xe[id].name), spawned: spawned.def.id, drop: qi[id], source: qi.poring,
          solo: W.script.waves[0].pool.includes(id), shared: pt.prontera.waves[0].pool.includes(id),
          icon: re.iconTextures.has("jewel_g"), item: re.itemTextures.has(1301),
          fx: re.fxTextures.size, str: re.strs.size, hud: document.querySelector("#field-study")?.textContent,
        };
      },
      exit() { cl(); return document.querySelector("#field-study") === null; }
    };` }));
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.extensionTest && document.getElementById("sp-play")?.disabled === false);
    const menu = [index.media.portraits, index.media.rewards, ...index.media.morePortraits, index.media.items, index.media.banners, ...index.media.cards];
    const menuRequests = () => requests.filter(path => menu.some(pack => path.endsWith(pack.file)));
    assert.deepEqual(menuRequests(), [], "the title should not start the plaza downloads");
    const stageArtwork = () => requests.filter(p => /\/stages\/(ant_hell|prontera)\.jpg$/.test(p));
    const titleArtwork = [new URL("assets/stages/prontera.jpg", url).pathname];
    assert.deepEqual(stageArtwork(), titleArtwork, "load the field once for the title");
    assert.ok(!requests.some(p => p.endsWith("/splash/geffen.jpg")), "the old tower effect must not fetch a second scene");
    let releaseRewards;
    const held = new Promise(resolve => { releaseRewards = resolve; });
    await page.route("**/assets/"+index.media.rewards.file, async route => { await held; await route.continue(); });
    await page.evaluate(() => window.extensionTest.create());
    await page.waitForFunction(() => historyOfScenes.some(name => name.startsWith("town:")));
    await page.evaluate(() => extensionTest.openNest());
    releaseRewards();
    await page.waitForFunction(() => extensionTest.menuReady());
    assert.deepEqual(menuRequests().sort(),menu.map(pack=>"/assets/"+pack.file).sort());
    const special = await page.evaluate(() => extensionTest.special());
    assert.ok(special.portraits, "Maya and all Ant Hell portraits should already be available");
    assert.ok(special.banner, "Ant Hell should display a compact menu background");
    assert.deepEqual(special.rewards,[24,24,24,24,96]);
    assert.ok(special.cardArt.endsWith("cards/4146.png"), "full-resolution art stays available");
    assert.ok(!requests.some(path=>/\/(?:cards\/4146|items\/(?:9009|2234|2235|2615))\.png$/.test(path)));
    await page.evaluate(() => extensionTest.expedition());
    // The previous plaza prefetch timer fired at four seconds.
    await page.waitForTimeout(4200);
    await page.locator("#stg-close").click();
    assert.ok(!requests.some(p=>p.includes("/assets/maps/") && !p.includes("/maps/prontera_plaza/")));
    assert.ok(!requests.some(p=>p.includes("/entry-prt_fild08-") || p.endsWith("collision.wasm")));
    assert.deepEqual(stageArtwork(), titleArtwork, "the stage list must not request additional full-size banners");
    assert.ok(!requests.some(p=>p.includes("/sprites/") && p.endsWith(".png") && !p.includes("/fx_")),
      "the stage list must not fetch any combat sheets");
    const [width,height,frameWidth,frameHeight] = await page.evaluate(() => extensionTest.portrait("eddga"));
    assert.deepEqual([width,height],[frameWidth,frameHeight]);
    assert.ok(!requests.some(path=>path.endsWith("/sprites/eddga.png")), "a picker portrait must not load the animation sheet");
    assert.equal(requests.filter(path=>path.endsWith(index.media.portraits.file)).length, 1);
    assert.ok(!requests.some(path=>path.includes("/maps/prontera_plaza/models/")), "bundled textures should decode without original requests");
    const battleRequests = () => requests.filter(path => index.battle.packs.some(pack => path.endsWith(pack.file)));
    assert.deepEqual(battleRequests(), []);
    for (let run = 0; run < 2; run++) {
      const result = await page.evaluate(() => window.extensionTest.start());
      assert.equal(result.name, "觀察用果凍");
      assert.equal(result.spawned, "study_blob");
      assert.ok(result.source.length);
      assert.deepEqual(result.drop, result.source);
      assert.ok(result.solo && !result.shared);
      assert.ok(result.icon && result.item && result.fx && result.str);
      assert.equal(result.hud, "擊倒 0");
      assert.ok(await page.evaluate(() => window.extensionTest.exit()));
      assert.equal(battleRequests().length, index.battle.packs.length, "load battle packs once per page");
      assert.equal(requests.filter(p=>p.endsWith(index.media.items.file)).length,1);
      assert.ok(requests.some(p=>p.endsWith("/maps/prt_fild08/map.json")));
      assert.ok(requests.some(p=>p.endsWith("/sprites/poring.png")));
    }
    const scenes = await page.evaluate(() => historyOfScenes);
    assert.deepEqual(scenes, ["ready", "town:prontera_plaza", "leave:town:prontera_plaza",
      "battle:prontera", "leave:battle:prontera", "battle:prontera", "leave:battle:prontera"]);
    assert.deepEqual(errors, []);
    console.log("Example mod: ready, town, two solo battles, drops, HUD cleanup and shared battle assets passed");
  } finally { await context.close(); }
}
