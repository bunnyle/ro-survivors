import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { BIOLAB_ID, BIOLAB_STORY_ID } from "../ro-survivors-frontend-2026-12-02/standalone-biolab.js";

const root = new URL("../", import.meta.url);
const results = new URL("test-results/biolab/", root);
const provenance = JSON.parse(await readFile(new URL(
  "ro-survivors-frontend-2026-12-02/assets/maps/lhz_dun01/import-provenance.json", root), "utf8"));
for (const [id, sprite] of Object.entries({
  lab_knight: "seyren", lab_priest: "magaleta", lab_assassin: "eremes",
  lab_wizard: "katrinn", lab_blacksmith: "harword", lab_hunter: "shecil",
})) {
  const monster = provenance.monsters.find(entry => entry.id === id);
  assert.equal(monster?.source, "data/sprite/몬스터/" + sprite);
  assert.equal(monster.sourceActions, 40);
}
await mkdir(results, { recursive: true });
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: fileURLToPath(root) });
const mobs = {
  ygnizem: "swordsman", whikebain: "thief", kavac: "archer",
  armaia: "merchant", erend: "acolyte", rawrel: "mage",
};
const mvps = {
  lab_assassin: "assassin", lab_wizard: "wizard", lab_knight: "knight",
  lab_priest: "priest", lab_blacksmith: "blacksmith", lab_hunter: "hunter",
};
const expected = Object.keys(mvps);
const storyOrder = ["lab_assassin", "lab_hunter", "lab_blacksmith"];
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Game server did not start")), 30000);
    server.stdout.on("data", bytes => {
      const match = String(bytes).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once("error", reject);
  });
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true, args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ serviceWorkers: "block", locale: "zh-TW", viewport: { width: 1280, height: 860 } });
  page.setDefaultTimeout(90000);
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error); });
  page.on("console", msg => {
    if (msg.type() === "error" && /biolab scene|NaN|shader|WebGL/i.test(msg.text())) errors.push(msg.text());
  });
  page.on("response", response => {
    if (response.status() >= 400 && response.url().includes("/assets/")) errors.push(response.url());
  });
  const bundle = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", root), "utf8");
  // Control only the two gear checks and the weighted pick in this browser fixture.
  const source = bundle
    .replace("ge() < bossChance", "(window.labTest?.gearCheck?.() ?? ge()) < bossChance")
    .replace("bP(ge(), weights)", "bP(window.labTest?.gearPick ?? ge(), weights)");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript", body: source + `
      window.labTest = {
        game: () => W, st, P3, Ff, An, We, cl, Ao, Ae, W5, qi, Xe, ry, bossAttackRate, me, Ec, d,
        make(id, slot, unlocked) {
          const hero = {
            ...OI("knight"), id, slot, job:"knight", name:"實驗室" + slot,
            promotion:"knight", look:{gender:"m",hair:1,hairColor:0,cloth:0},
            record:II(), createdAt:Date.now(), level:64, jobLevel:64,
            advancedJob:"lord_knight", glastRescued:true, stagesCleared:["glast_heim"],
            mvpsDefeated:["dark_lord","doppelganger",...(unlocked ? ["timeholder"] : [])],
          };
          io(hero);
        },
        open(id) { cl(); ve("gameover"); Gt.hide(); OV(id); },
        async regular(snapshot) {
          cl(); Gt.hide();
          await Zi(st("lab"),snapshot,{...An,bank:1},BIOLAB_ID);
          await W.world3d.whenReady();
          W.god=true;
          W.walk.updateFlow(W.player.x,W.player.y);
        },
      };
    `,
  }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.labTest && !document.querySelector("#sp-play").disabled);
  const screenshot = name => page.screenshot({ path: fileURLToPath(new URL(name + ".jpg", results)), quality: 85 });
  const checkBasicAttacks = async () => {
    const checks = await page.evaluate(() => {
      const g = window.labTest.game(), { player, weapons, spawnHold, hurtPlayer, god, hp, pickShieldUntil } = g;
      const flee = g.stats.flee;
      const results = [];
      g.spawnHold = true;
      g.weapons = [];
      g.god = false;
      g.stats.flee = g.pickShieldUntil = 0;
      const step = frames => {
        for (let i = 0; i < frames; i++) g.tick(1/60);
      };
      try {
        for (const [id, distance] of [
          ["lab_assassin", 55], ["lab_blacksmith", 55], ["lab_hunter", 30], ["lab_hunter", 180],
          ...(g.isStory ? [] : [["lab_knight", 55], ["lab_priest", 150], ["lab_wizard", 150]]),
        ]) {
          const boss = g.spawnBoss(id, player.x, player.y + distance);
          // Keep skills on cooldown so only a basic attack can deal damage.
          g.bossBrains.get(boss).ready.fill(60);
          const hits = [];
          g.hp = g.stats.maxHp;
          g.hurtPlayer = (damage, source) => {
            if (source !== boss) return;
            const before = g.hp;
            hurtPlayer.call(g, damage, source);
            hits.push({ time: g.time, damage, lost: before - g.hp });
          };
          step(1);
          if (boss.state !== "attack" || hits.length) throw Error("Bad wind-up for " + id);
          step(47);
          const expected = boss.damage * (boss.def.ranged ? 1 : .30);
          if (hits.length !== 1 || hits[0].damage !== expected || hits[0].lost <= 0) {
            throw Error(id + " at " + distance + " expected " + expected + ", got " + JSON.stringify(hits));
          }
          results.push([id, distance, hits[0].lost]);
          if (!g.isStory && boss.def.bossMelee) {
            g.damageEnemy(boss, boss.maxHp, { src: "bash", final: true });
            step(36); // The 0.6-second fury burst suppresses attacks.
            if (!boss.tierFury || hits.length !== 1) throw Error("Attack during fury burst: " + id);
            step(90);
            if (hits.length !== 3 || Math.abs(hits[2].time - hits[1].time - .7) > 1/60 ||
                hits[1].damage !== expected * 2) throw Error("Incorrect enraged attacks: " + id);
          }
          g.vanishEnemy(boss);
        }
      } finally {
        Object.assign(g, { hurtPlayer, weapons, spawnHold, god, hp, pickShieldUntil });
        g.stats.flee = flee;
      }
      return results;
    });
    console.log("Basic attack HP loss", checks);
  };
  const dialogue = async name => {
    await page.waitForFunction(() => {
      const scene = window.labTest.game().story;
      return scene.sayDone && !scene.typing;
    });
    await screenshot(name);
  };
  const nextLine = async () => {
    const previous = await page.locator("#story-text").textContent();
    await page.keyboard.press("Space");
    await page.waitForFunction(previous => {
      const scene = window.labTest.game().story;
      return scene.sayDone && !scene.typing && document.querySelector("#story-text").textContent !== previous;
    }, previous);
    return page.locator("#story-name, #story-text").allTextContents();
  };
  const indices = await page.evaluate(() => {
    const t = window.labTest;
    t.make("lab", 0, true);
    t.make("locked", 1, false);
    t.make("skip", 2, true);
    t.open("locked");
    return t.We.map(s => s.id);
  });
  const card = id => page.locator('#stg-list [data-i="' + indices.indexOf(id) + '"]');
  const story = page.locator("#stg-story"), skip = page.locator("#stg-skip");
  await page.locator("#stg-pages button").nth(1).click();
  await card("clock_tower").click();
  assert.equal(await story.isVisible(), false);
  await card(BIOLAB_ID).click();
  assert.equal(await story.isDisabled(), true);
  assert.equal(await card(BIOLAB_ID).evaluate(el => Number(el.previousElementSibling.dataset.i)), indices.indexOf("clock_tower"));
  await page.evaluate(() => window.labTest.open("lab"));
  await page.locator("#stg-pages button").nth(1).click();
  await card(BIOLAB_ID).click();
  assert.equal(await story.isEnabled(), true);
  assert.equal(await skip.isVisible(), false);
  assert.equal(await page.locator("#stg-go").isDisabled(), true);
  const bosses = page.locator("#stg-detail .stg-bosses");
  const displayedBosses = () => bosses.locator("[data-mob]").evaluateAll(nodes => nodes.map(n => n.dataset.mob));
  assert.deepEqual(await displayedBosses(), storyOrder);
  assert.match(await page.locator("#stg-detail .stg-banner-text").innerText(), /MVP ×3/);
  assert.equal(await card(BIOLAB_ID).locator(".stg-face").getAttribute("data-mvp"), "lab_blacksmith");
  assert.equal(await bosses.locator(".stg-boss.mvp").count(), 3);
  const names = await page.locator("#stg-detail .stg-mob").evaluateAll(nodes => nodes.map(n => n.dataset.mob));
  assert.deepEqual(names.sort(), Object.keys(mobs).sort());
  assert.equal(await bosses.evaluate(el => el.scrollWidth <= el.clientWidth), true);
  await card(BIOLAB_ID).scrollIntoViewIfNeeded();
  await screenshot("chapter");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await bosses.evaluate(el => el.scrollWidth <= el.clientWidth), true);
  await screenshot("chapter-mobile");
  await page.setViewportSize({ width: 1280, height: 860 });
  await story.click();
  await page.waitForFunction(() => window.labTest.game()?.story?.sayDone);
  const initial = await page.evaluate(() => {
    const game = window.labTest.game();
    game.god = game.autoPick = game.autoChest = true;
    return [game.stageId,game.world3d.map.name,game.difficulty.easy,game.time];
  });
  assert.deepEqual(initial, [BIOLAB_STORY_ID,"prt_throne",1,0]);
  await dialogue("audience");
  const advance = async phase => {
    await page.evaluate(phase => {
      const game = window.labTest.game();
      const timer = setInterval(() => {
        if (game.story.phase === phase || game.state === "over") clearInterval(timer);
        else if (game.story.sayDone) game.story.advance();
      }, 70);
    }, phase);
    await page.waitForFunction(phase => window.labTest.game().story.phase === phase, phase);
  };
  await advance("tanks");
  await dialogue("laboratory");
  await nextLine(); // Lain spots the figure.
  assert.deepEqual(await nextLine(), ["Haru", "那是……人？"]);
  assert.deepEqual(await nextLine(), ["Selene", "……"]);
  assert.deepEqual(await nextLine(), ["Selene", "退後！小心牠們！"]);
  await screenshot("emerged");
  const release = await page.evaluate(() => {
    const { story, world3d } = window.labTest.game();
    const mob = story.experiment;
    const { camUp, camBack } = world3d.shared;
    return [mob.def.id, mob.sprite.actionName, mob.sprite.scale.x, mob.sprite.scale.y,
      mob.view.groundLift, Math.abs(camUp.value.dot(camBack.value)) < 1e-6];
  });
  assert.deepEqual(release, ["whikebain", "idle", 1, 1, 0, true]);
  await advance("search");
  console.log("Arrived in the laboratory.");
  assert.ok(await page.evaluate(() => {
    const { story, world3d } = window.labTest.game();
    return !story.experiment && world3d.shared.camUp.value.z === 0;
  }));
  assert.deepEqual(await page.evaluate(() => {
    const g = window.labTest.game(), { w, h, mask } = g.map.walk;
    const leftWing = mask.some((v, i) => v && (i % w < 22 || Math.floor(i / w) < 18));
    return [g.map.name, w, h, leftWing, g.walk.reachable(48.5 * 32, 69.5 * 32)];
  }), ["lhz_dun01", 200, 200, false, true]);
  await screenshot("story-wing");
  // The wall at y=124–125 separates two walkable floors. The door is to the east.
  const collision = await page.evaluate(() => {
    const { game, me, Ec } = window.labTest;
    const g = game(), { player, walk } = g;
    const south = me(92, 127), north = me(92, 122);
    const original = { x: player.x, y: player.y };
    const canReach = (a, b) => walk.lineClear(a.x, a.y, b.x, b.y);
    const path = [south, ...walk.pathTo(south.x, south.y, north.x, north.y)];
    const doorway = path.length > 2 && path.every((p, i) => !i || canReach(path[i - 1], p));
    Object.assign(player, south);
    walk.updateFlow(player.x, player.y);
    const cast = id => {
      const boss = g.spawnBoss(id, north.x, north.y);
      Ec[id][0].run(g, boss, { aim: () => player, rnd: () => .5 });
      for (let i = 0; i < 40; i++) g.updateFxList(50);
      const stayed = canReach(north, boss);
      g.vanishEnemy(boss);
      g.clearCombatFx();
      return stayed;
    };
    const smith = cast("lab_blacksmith"), assassin = cast("lab_assassin");
    const hurtPlayer = g.hurtPlayer;
    try {
      g.hurtPlayer = () => { throw Error("Double Strafe crossed the laboratory wall"); };
      if (!cast("lab_hunter")) throw Error("Hunter crossed the wall while shooting");
    } finally {
      g.hurtPlayer = hurtPlayer;
    }
    const weapons = g.weapons;
    g.weapons = [];
    g.addWeapon("charge_attack");
    const charge = g.weapons[0];
    charge.timer = 0;
    const enemy = g.spawnEnemy("ygnizem", 1, false, north);
    enemy.hp = enemy.maxHp = 1e9;
    enemy.speedMult = 0;
    g.rebuildGrid();
    let stayed = true;
    for (let i = 0; i < 20; i++) {
      g.tick(.05);
      if (!canReach(south, player)) stayed = false;
    }
    const charged = charge.timer > 1 && player.y < south.y;
    g.vanishEnemy(enemy);
    g.weapons = weapons;
    Object.assign(player, original);
    walk.updateFlow(player.x, player.y);
    return { doorway, smith, assassin, charged, stayed };
  });
  assert.deepEqual(collision, { doorway: true, smith: true, assassin: true, charged: true, stayed: true });
  await checkBasicAttacks();
  const fight = count => page.evaluate(count => {
    const game = window.labTest.game(), scene = game.story;
    const storyHp = { lab_assassin: 135375, lab_hunter: 238450, lab_blacksmith: 118750 };
    const ids = [];
    for (let index = 0; index < count; index++) {
      scene.nextAt = game.time;
      scene.update(.05);
      const boss = game.bosses[0];
      if (!boss || !game.spawnable(boss.x, boss.y)) throw Error("Missing or unreachable experiment");
      if (boss.def.boss !== "mvp" || game.bossBrains.get(boss).skills.length < 2) throw Error("Missing MVP skills");
      ids.push(boss.def.id);
      if (boss.maxHp !== storyHp[boss.def.id]) throw Error("Story HP changed: " + [boss.def.id, boss.maxHp]);
      if (boss.def.id === "lab_assassin" && (boss.def.level !== 67 || boss.damage !== 22 || boss.def.exp !== 1700)) {
        throw Error("Story Assassin stats changed: " + [boss.def.level, boss.maxHp, boss.damage, boss.def.exp]);
      }
      game.damageEnemy(boss, Math.ceil(boss.maxHp * .6), {src:"bash", final:true});
      if (boss.tierFury || boss.hp >= boss.maxHp / 2) throw Error("Story MVP hit the T4 gate: " + boss.def.id);
      game.forceKill(boss);
    }
    return ids;
  }, count);
  assert.deepEqual(await fight(1), ["lab_assassin"]);
  // Visiting the gate before the Hunter falls must not unlock it for later.
  await page.evaluate(() => {
    const { game, me } = window.labTest;
    const g = game(), { player, story } = g;
    const original = { x: player.x, y: player.y };
    Object.assign(player, me(49.5, 73.5));
    story.update(.05);
    if (story.phase !== "search" || story.target || story.gateRing || g.state !== "playing") {
      throw Error("Director gate activated before both kills");
    }
    Object.assign(player, original);
  });
  assert.deepEqual(await fight(1), ["lab_hunter"]);
  const gate = await page.evaluate(() => {
    const { game, me } = window.labTest;
    const g = game(), { player, story, walk } = g;
    // Wait past the usual five-second spawn interval, far from the gate.
    g.time += 10;
    story.update(.05);
    const marker = me(49.5, 73.5);
    const path = walk.pathTo(player.x, player.y, marker.x, marker.y);
    if (!path?.length || !path.every((p, i) => {
      const prev = i ? path[i-1] : player;
      return walk.lineClear(prev.x, prev.y, p.x, p.y);
    })) throw Error("No walkable route to the director");
    return [g.state, story.phase, story.defeated, g.nextBoss, g.bosses.length,
      story.target?.x, story.target?.y, story.gateRing?.w];
  });
  assert.deepEqual(gate, ["playing", "gate", 2, 2, 0, 1600, 2368, 192]);
  assert.equal(await page.locator("#quest-text").textContent(), "踏入閘門前的藍色光圈");
  await page.waitForFunction(() => window.labTest.game().story.trail.some(arrow => arrow.visible)
    && getComputedStyle(document.querySelector("#announce")).opacity === "0");
  await screenshot("gate-route");
  await page.evaluate(() => {
    const { game, me } = window.labTest;
    const g = game();
    Object.assign(g.player, me(49.5, 78.5));
    g.walk.updateFlow(g.player.x, g.player.y);
    g.story.update(.05);
    if (g.story.phase !== "gate" || g.bosses.length) throw Error("Triggered outside the gate ring");
  });
  await page.waitForFunction(() => {
    const { player } = window.labTest.game();
    return player.view.y === player.y;
  });
  await screenshot("gate-ring");
  await page.keyboard.down("w");
  await page.waitForFunction(() => window.labTest.game().story.phase === "director");
  await page.keyboard.up("w");
  assert.ok(await page.evaluate(() => {
    const { story, state, bosses } = window.labTest.game();
    return state === "cutscene" && !story.target && !story.gateRing && !bosses.length;
  }));
  await dialogue("director");
  await nextLine(); // Selene delivers the princess's message.
  await nextLine(); // The director refuses to stop the experiment.
  assert.deepEqual(await nextLine(), ["Selene", "你欠她一個答案。"]);
  await screenshot("answer");
  assert.deepEqual(await nextLine(), ["研究所所長", "先活下來再說吧。"]);
  await screenshot("threat");
  assert.deepEqual(await page.evaluate(() => {
    const g = window.labTest.game();
    return [g.state, g.nextBoss, g.bosses.length];
  }), ["cutscene", 2, 0]);
  await page.keyboard.press("Space");
  await page.waitForFunction(() => {
    const boss = window.labTest.game().bosses[0];
    return boss?.def.id === "lab_blacksmith" && boss.stateTime >= 400;
  });
  assert.deepEqual(await page.evaluate(() => {
    const game = window.labTest.game();
    return [game.state, game.bosses[0].sprite.actionName];
  }), ["cutscene", "idle"]);
  await screenshot("blacksmith-intro");
  await page.waitForFunction(() => {
    const game = window.labTest.game();
    return game.state === "playing" && game.story.phase === "finalBattle" && game.bosses.length === 1;
  });
  await screenshot("blacksmith");
  assert.deepEqual(await fight(1), ["lab_blacksmith"]);
  await page.waitForFunction(() => window.labTest.game().story.phase === "ending");
  await dialogue("escape");
  assert.deepEqual(await page.locator("#story-name, #story-text").allTextContents(), ["Haru", "可惡，被他逃走了。"]);
  assert.deepEqual(await nextLine(), ["Selene", "我們先回去吧。"]);
  await screenshot("return");
  await page.keyboard.press("Space");
  await page.waitForFunction(() => window.labTest.game().story.phase === "done");
  console.log("Director confrontation, Blacksmith battle and retreat completed.");
  const clear = await page.evaluate(() => {
    const t = window.labTest, game = t.game();
    const hero = t.st("lab"), index = t.We.findIndex(stage => stage.id === "biolab_b1");
    return {
      clears: hero.stagesCleared, mvps: hero.mvpsDefeated, killed: game.bossKills,
      drops: [game.runLoot,game.runCards,game.runEggs,game.runJewels].flat().length,
      regular: [549,550].map(gs => t.Ff(hero,gs).includes(index)),
      canSkip: ["locked","skip"].map(id => t.P3(id,"biolab_story")),
    };
  });
  assert.ok(clear.clears.includes(BIOLAB_STORY_ID));
  assert.ok(!clear.mvps.some(id => expected.includes(id)));
  assert.equal(clear.drops, 0);
  assert.equal(clear.killed, 3);
  assert.deepEqual(clear.regular, [false,true]);
  assert.deepEqual(clear.canSkip, [false,true]);
  await page.evaluate(() => window.labTest.open("skip"));
  await page.locator("#stg-pages button").nth(1).click();
  await card(BIOLAB_ID).click();
  assert.equal(await skip.isVisible(), true);
  await skip.click();
  await page.locator("#npc-options button.primary").click();
  await page.waitForFunction(() => window.labTest.st("skip").stagesCleared.includes("biolab_story"));
  await page.locator("#stg-pages button").nth(1).click();
  await card(BIOLAB_ID).click();
  assert.equal(await story.isDisabled(), true);
  assert.equal(await skip.isVisible(), false);
  assert.deepEqual(await displayedBosses(), expected);
  assert.match(await page.locator("#stg-detail .stg-banner-text").innerText(), /MVP ×6/);
  assert.equal(await bosses.locator(".stg-boss.mvp").count(), 6);
  await page.mouse.move(5,5);
  await card(BIOLAB_ID).scrollIntoViewIfNeeded();
  await screenshot("pairs");
  await page.setViewportSize({ width: 390, height: 844 });
  await card(BIOLAB_ID).scrollIntoViewIfNeeded();
  assert.equal(await bosses.evaluate(el => el.scrollWidth <= el.clientWidth), true);
  await screenshot("pairs-mobile");
  await page.setViewportSize({ width: 1280, height: 860 });
  assert.equal(await card(BIOLAB_ID).locator(".stg-face").getAttribute("data-mvp"), "lab_hunter");
  await page.locator("#stg-close").click();
  console.log("Second character skipped the chapter.");
  await page.evaluate(() => window.labTest.regular());
  const court = await page.evaluate(() => {
    const g = window.labTest.game(), { w, h, mask } = g.map.walk;
    const corners = [0, 0, 0, 0];
    for (const { m, pos } of g.map.models.instances) {
      if (m !== 0) continue; // metal housing, not the accompanying glass
      const x = (w/2 + pos[0]/5) * 32, y = (h/2 - pos[2]/5) * 32;
      const [endX] = g.walk.resolveSwept(x - 96, y, x + 96, y);
      if (g.walk.walkable(x, y) || endX >= x || g.walk.lineClear(x - 96, y, x + 96, y)) {
        throw Error("Unblocked capsule at " + [x, y]);
      }
      corners[Number(x > w*16) + 2*Number(y > h*16)]++;
    }
    let open = 0;
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      const x = i % w, y = Math.floor(i / w);
      if (x < 32 || x >= 96 || y < 32 || y >= 104 ||
          !g.spawnable((x+.5)*32, (y+.5)*32)) throw Error("Invalid court cell " + [x, y]);
      open++;
    }
    return [g.map.name, g.script.start, corners, open];
  });
  assert.deepEqual(court, ["lhz_dun01_arena", [64, 68], [3,3,3,3], 64*72 - 12*12]);
  await screenshot("expedition");
  await checkBasicAttacks();
  await page.evaluate(() => {
    const { game, Ec, d } = window.labTest;
    const g = game(), { player, hurtPlayer } = g;
    const knight = g.spawnBoss("lab_knight", player.x - 120, player.y);
    const priest = g.spawnBoss("lab_priest", player.x + 160, player.y);
    const heal = Ec.lab_priest[1], brain = g.bossBrains.get(priest);
    if (d(heal.name) !== "治癒術" || heal.cd !== 20 || heal.can(g, priest)) throw Error("Unexpected Heal setup");
    knight.hp = Math.round(knight.maxHp * .7);
    priest.hp = Math.round(priest.maxHp * .8);
    const initial = [knight.hp, priest.hp, g.hp];
    brain.ready.fill(60);
    brain.ready[1] = brain.gcd = 0;
    brain.update(g, 1/60);
    if (brain.ready[1] !== 20 || knight.hp !== initial[0] + Math.round(knight.maxHp * .05) ||
        priest.hp !== initial[1] || g.hp !== initial[2]) throw Error("Heal must select one boss by HP percentage");
    g.damageEnemy(knight, knight.maxHp, { src:"bash", final:true });
    const half = knight.hp;
    heal.run(g, priest);
    if (knight.hp <= half || !knight.tierFury) throw Error("Heal reset the knight's fury");
    g.vanishEnemy(knight);
    priest.hp = priest.maxHp - 1;
    heal.run(g, priest);
    if (priest.hp !== priest.maxHp || heal.can(g, priest)) throw Error("Heal overflow or removed target");
    g.vanishEnemy(priest);

    const storm = Ec.lab_wizard[1];
    if (d(storm.name) !== "怒雷強擊" || storm.cd !== 7) throw Error("Unexpected Lord of Vermilion setup");
    for (const scenario of ["normal", "fury", "inside", "escape", "interrupted"]) {
      const startX = player.x;
      // At ranged attack distance the wizard is outside the player's warning circle.
      const wizard = g.spawnBoss("lab_wizard", startX - 360, player.y);
      const ai = g.bossBrains.get(wizard), damage = [];
      try {
        if (scenario === "fury") {
          g.damageEnemy(wizard, wizard.maxHp, { src:"bash", final:true });
          g.time = wizard.furyUntil + .01;
          if (!wizard.tierFury) throw Error("Wizard did not enter fury");
        }
        ai.ready.fill(60);
        ai.gcd = ai.ready[1] = 0;
        g.hurtPlayer = (amount, source) => { if (source === wizard) damage.push(amount); };
        ai.update(g, 1/60);
        const started = g.time;
        if (wizard.busyUntil < started + 3 || wizard.busyUntil > started + 3.21)
          throw Error("Wrong three-second cast lock: " + scenario);
        g.updateFxList(1000/60); // Cast and first render share the same tick.
        for (let i = 1; i < 60; i++) {
          g.time = started + i * .05;
          g.updateFxList(50);
        }
        g.time = started + 2.999;
        g.updateFxList(49);
        if (damage.length) throw Error("Lightning before three seconds: " + scenario);
        if (scenario === "inside") player.x += 230;
        if (scenario === "escape") player.x = wizard.x;
        if (scenario === "interrupted") g.vanishEnemy(wizard);
        g.time = started + 3;
        g.updateFxList(1);
        const inside = scenario === "normal" || scenario === "fury" || scenario === "inside";
        if (damage.length !== Number(inside) || (inside && damage[0] !== wizard.damage * 12))
          throw Error("Incorrect lightning strike: " + scenario);
        for (let i = 0; i < 15; i++) g.updateFxList(50);
        if (damage.length !== Number(inside)) throw Error("Repeated lightning damage");
      } finally {
        player.x = startX;
        g.hurtPlayer = hurtPlayer;
        if (!wizard.removed) g.vanishEnemy(wizard);
      }
    }

    const strafe = Ec.lab_hunter[0];
    if (d(strafe.name) !== "二連矢" || strafe.cd !== 5 || strafe.range !== 840)
      throw Error("Unexpected Double Strafe setup");
    const origin = { x: player.x, y: player.y };
    for (const scenario of ["both", "sidestep", "enter", "beyond", "capsule", "interrupted", "fury"]) {
      const blocked = scenario === "capsule";
      if (blocked) {
        const { pos } = g.map.models.instances.find(m => m.m === 0);
        player.x = (g.map.walk.w / 2 + pos[0] / 5) * 32 + 96;
        player.y = (g.map.walk.h / 2 - pos[2] / 5) * 32;
      }
      const x = player.x - (blocked ? 192 : 780), y = player.y;
      const hunter = g.spawnBoss("lab_hunter", x, y);
      const ai = g.bossBrains.get(hunter), hits = [];
      try {
        if (scenario === "fury") {
          g.damageEnemy(hunter, hunter.maxHp, { src:"bash", final:true });
          g.time = hunter.furyUntil + .01;
        }
        ai.ready.fill(60);
        ai.gcd = ai.ready[0] = 0;
        g.hurtPlayer = (amount, source) => { if (source === hunter) hits.push(amount); };
        ai.update(g, 1/60);
        const rate = scenario === "fury" ? 2 : 1;
        if (scenario === "enter") player.y += 120;
        if (scenario === "beyond") player.x += 100;
        const advance = ms => {
          for (let elapsed = 0; elapsed < ms; elapsed += 50) {
            g.time += .05 / rate;
            g.updateFxList(50 / rate);
          }
        };
        advance(1000);
        if (hits.length) throw Error("Double Strafe fired before the warning");
        advance(50);
        const first = !["enter", "beyond", "capsule"].includes(scenario);
        if (hits.length !== Number(first)) throw Error("Wrong first arrow: " + scenario);
        if (scenario === "sidestep") player.y -= 120;
        if (scenario === "enter") player.y = origin.y;
        if (scenario === "interrupted") g.vanishEnemy(hunter);
        advance(400);
        if (hits.length !== Number(first)) throw Error("Second arrow fired too early");
        advance(50);
        const second = ["both", "enter", "fury"].includes(scenario);
        if (hits.length !== Number(first) + Number(second) || hits.some(dmg => dmg !== hunter.damage * 1.7))
          throw Error("Wrong second arrow or damage: " + scenario);
        if (hunter.x !== x || hunter.y !== y) throw Error("Double Strafe moved the hunter");
      } finally {
        Object.assign(player, origin);
        g.hurtPlayer = hurtPlayer;
        if (!hunter.removed) g.vanishEnemy(hunter);
        g.clearCombatFx();
      }
    }

    const smith = g.spawnBoss("lab_blacksmith", player.x - 95, player.y);
    const strike = Ec.lab_blacksmith[0];
    if (d(strike.name) !== "金錢攻擊" || strike.cd !== 9) throw Error("Unexpected Mammonite setup");
    const hits = [], x = player.x, coins = g.zeny;
    g.hurtPlayer = (damage, source) => { if (source === smith) hits.push(damage); };
    try {
      for (const dodge of [true, false]) {
        strike.run(g, smith, { aim: () => player });
        if (dodge) player.x += 160;
        for (let i = 0; i < 34; i++) g.updateFxList(50);
        player.x = x;
        if (hits.length !== (dodge ? 0 : 1) || smith.x !== x-95 || smith.y !== player.y || g.zeny !== coins)
          throw Error("Mammonite moved, charged Zeny or hit outside the warning");
      }
      if (hits[0] !== smith.damage * 3) throw Error("Wrong Mammonite damage");
    } finally {
      player.x = x;
      g.hurtPlayer = hurtPlayer;
      g.vanishEnemy(smith);
    }
  });
  const drops = await page.evaluate(({ mobs, mvps }) => {
    const test = window.labTest, game = test.game();
    const result = {};
    const specialistWeapons = {
      lab_hunter: { "악기": [["bard","m"]], "채찍": [["bard","f"]] },
      lab_priest: { "너클": [["monk"], ["taekwon"], ["star_gladiator"]] },
      lab_blacksmith: { "샷건": [["gunslinger"]] },
    };
    for (const [id, job] of Object.entries({ ...mobs, ...mvps })) {
      const def = test.Xe[id], table = test.qi[id];
      const boss = Object.hasOwn(mvps, id);
      if (boss ? def.boss !== "mvp" : def.boss) throw Error("Wrong monster rank for " + id);
      if (!table?.length) throw Error("Empty loot table for " + id);
      const hero = { job, look: { gender: ["hunter", "priest", "wizard"].includes(job) ? "f" : "m" } };
      const slots = new Set();
      for (const entry of table) {
        const item = test.Ae[entry.id];
        slots.add(item.slot);
        const specialists = id === "lab_assassin" && [13001, 13301, 13303].includes(entry.id)
          ? [["ninja"]] : specialistWeapons[id]?.[item.wtype];
        if (specialists) {
          if (test.Ao(hero, item)) throw Error("Unexpected class access to " + entry.id);
          for (const [wearer, gender = "m"] of specialists) {
            if (!test.W5(wearer, item, "weapon") || !test.Ao({ job: wearer, look: { gender } }, item))
              throw Error("Cannot equip " + entry.id + " on " + wearer);
            if (wearer === "bard" && test.Ao({ job: wearer, look: { gender: gender === "m" ? "f" : "m" } }, item))
              throw Error("Wrong performer restriction: " + entry.id);
          }
        } else if (!test.Ao(hero, item)) {
          throw Error("Invalid " + job + " gear for " + id + ": " + entry.id);
        }
        if (!(test.ry(entry.id, entry.rate, boss) > 0)) throw Error("Zero drop rate: " + entry.id);
        if (!boss && (!item.rare || !["armor", "garment", "shoes", "shield", "acc"].includes(item.slot))) {
          throw Error("Unexpected first-job drop " + entry.id);
        }
        if (boss && item.slot !== "weapon") throw Error("Non-weapon MVP drop " + id + ": " + entry.id);
        // In-run artifacts can have icons and a positive drop rate but cannot be kept.
        const before = game.runLoot.length;
        game.collect({ kind:"loot", ref:entry.id, quality:2, src:id }, undefined, true);
        const collected = game.runLoot[before];
        if (collected?.id !== entry.id || collected.tier !== 4 || collected.src !== id)
          throw Error("Missing T4 pickup " + id + ": " + entry.id);
      }
      if (!boss && (!slots.has("acc") || slots.size < 2)) throw Error("Missing defense or accessory for " + id);
      if (boss) {
        if (def.lootRolls !== 2 || def.gearRollChance !== .4) throw Error("Wrong MVP settings: " + id);
        const hit = .4 - 1e-9, miss = .4;
        for (const multiplier of [1, 2, 2.5]) {
          for (const pair of [[miss, miss], [miss, hit], [hit, miss], [hit, hit]]) {
            const first = game.pickups.length;
            let calls = 0;
            test.gearCheck = () => pair[calls++];
            test.gearPick = 0;
            game.dropEnemyGear({ def, x: game.player.x, y: game.player.y }, 2, multiplier, def.lootRolls);
            const items = game.pickups.slice(first);
            if (calls !== 2 || items.length !== pair.filter(n => n < .4).length ||
                items.some(item => item.kind !== "loot" || item.ref !== table[0].id)) {
              throw Error("Gear roll mismatch " + [id, multiplier, pair]);
            }
          }
        }
        delete test.gearCheck;
        delete test.gearPick;
        result[id] = table.map(entry => entry.id);
        continue;
      }
      // Ordinary enemies still scale with the multiplier.
      const first = game.pickups.length;
      game.dropEnemyGear({ def, x: game.player.x, y: game.player.y }, 0, 100000, def.lootRolls ?? 1);
      const items = game.pickups.slice(first).filter(p => p.kind === "loot");
      if (!items.length || items.some(item => !table.some(entry => entry.id === item.ref))) {
        throw Error("Incorrect drop for " + id);
      }
      result[id] = table.map(entry => entry.id);
    }
    return result;
  }, { mobs, mvps });
  assert.equal(Object.keys(drops).length, 12);
  assert.ok([1228, 13046, 1254, 13001, 13301, 13303].every(id => drops.lab_assassin.includes(id)));
  assert.deepEqual(drops.lab_priest, [1528, 1557, 1525, 1812, 1813]);
  assert.deepEqual(drops.lab_wizard, [1613, 1648, 1612]);
  assert.ok([13156, 13160].every(id => drops.lab_blacksmith.includes(id)));
  assert.deepEqual(drops.lab_hunter, [1718, 1722, 1734, 1724, 1909, 1913, 1958, 1964]);
  assert.ok(!Object.values(drops).flat().some(id => [2328, 2329].includes(id)));
  console.log("Verified job equipment", drops);
  const expedition = await page.evaluate(() => {
    const g = window.labTest.game(), fights = [];
    if (g.story || g.isStory || g.script.bosses.length !== 6) throw Error("Unexpected regular expedition");
    const stats = [
      [66, 2500000, 119, 1400], [66, 1800000, 103, 1200],
      [67, 2850000, 133, 1700], [67, 2200000, 124, 1500],
      [66, 4200000, 119, 1400], [68, 3320000, 156, 4200],
    ];
    for (const t of [180, 360, 540]) {
      g.time = t - .05;
      g.spawn(.05);
      if (g.bosses.length) throw Error("Pair arrived early at " + t);
      g.time = t;
      g.spawn(.05);
      const pair = [...g.bosses];
      if (pair.length !== 2 || g.nextBoss !== fights.length+2 || g.mvpTimed !== (t === 540)) throw Error("Wrong pair at " + t);
      if (Math.hypot(pair[0].x-pair[1].x, pair[0].y-pair[1].y) < 100) throw Error("Overlapping bosses");
      const announcement = document.querySelector("#announce").textContent;
      if (!announcement.includes("＋")) throw Error("Missing paired announcement: " + announcement);
      for (const boss of pair) {
        if (!g.spawnable(boss.x,boss.y) || boss.def.boss !== "mvp" || g.bossBrains.get(boss).skills.length < 2)
          throw Error("Invalid MVP at " + t);
        const damage = boss.damage, speed = boss.speedMult;
        const [level, hp, atk, exp] = stats[fights.length];
        if (boss.def.level !== level || boss.maxHp !== Math.round(hp * .7 * .95) ||
            damage !== Math.round(atk * .7 * .75) || boss.def.exp !== exp) {
          throw Error("Incorrect wave stats: " + [boss.def.id, boss.def.level, boss.maxHp, damage, boss.def.exp]);
        }
        g.damageEnemy(boss,boss.maxHp*2,{src:"bash",final:true});
        if (!boss.tierFury || boss.hp !== Math.floor(boss.maxHp / 2) ||
            Math.abs(boss.furyUntil - g.time - .6) > 1e-6 || boss.damage !== damage * 2 ||
            boss.speedMult !== speed * 2 || window.labTest.bossAttackRate(boss) !== 2) {
          throw Error("Incorrect T4 fury for " + boss.def.id);
        }
        fights.push(boss.def.id);
      }
      g.time += 1;
      g.forceKill(pair[1]);
      if (g.bosses.length !== 1 || g.closeAt >= 0) throw Error("First kill ended a pair");
      g.forceKill(pair[0]);
    }
    return fights;
  });
  assert.deepEqual(expedition, expected);
  const resume = await page.evaluate(async () => {
    const t = window.labTest;
    const saved = t.game().snapshot();
    await t.regular(saved);
    const current = t.game().nextBoss;
    // A six-boss preview suspended at 6:00 with its fourth experiment alive.
    delete saved.biolabBossCount;
    delete saved.biolabMap;
    saved.player = t.me(192, 229);
    Object.assign(saved, { time: 360, nextBoss: 4, mvpUntil: -1, mvpsKilled: [],
      bosses: [{ id: "erend", x: saved.player.x, y: saved.player.y, hp: 700, maxHp: 920 }] });
    await t.regular(saved);
    const updated = t.game().snapshot();
    if (updated.biolabMap !== "lhz_dun01_arena" || !t.game().spawnable(updated.player.x, updated.player.y)) {
      throw Error("Legacy player was not relocated to the courtyard");
    }
    updated.player = t.me(56, 55);
    await t.regular(updated);
    const g = t.game();
    if (g.player.x !== updated.player.x || g.player.y !== updated.player.y) throw Error("New save recentered twice");
    return [current, g.nextBoss, g.bosses[0]?.def.id, g.bosses[0]?.hp, g.script.bosses[g.nextBoss]?.id];
  });
  assert.deepEqual(resume, [6,4,"lab_assassin",700,"lab_blacksmith"]);
  const midPair = await page.evaluate(async () => {
    const t = window.labTest;
    await t.regular();
    const g = t.game();
    g.time = 180;
    g.spawn(.05);
    const both = g.snapshot();
    await t.regular(both);
    const ids = () => t.game().bosses.map(b => b.def.id);
    const initial = ids();
    const [assassin, wizard] = t.game().bosses;
    t.game().damageEnemy(assassin, assassin.maxHp, { src:"bash", final:true });
    t.game().time++;
    t.game().forceKill(assassin);
    const hp = wizard.hp;
    await t.regular(t.game().snapshot());
    t.game().spawn(.05);
    const survivor = ids();
    if (t.game().bosses[0].hp !== hp) throw Error("Survivor HP changed on resume");
    // A previous single-MVP expedition has already cleared the first milestone.
    await t.regular({ ...both, biolabBossCount:3, nextBoss:1, bosses:[], time:359 });
    const legacy = t.game();
    legacy.spawn(.05);
    if (legacy.bosses.length) throw Error("Replayed the previous milestone");
    legacy.time = 360;
    legacy.spawn(.05);
    return [initial, survivor, ids()];
  });
  assert.deepEqual(midPair, [expected.slice(0,2), ["lab_wizard"], expected.slice(2,4)]);
  // A guest animates Heal but only the host HP update grants the recovery.
  await page.evaluate(() => {
    const { game, Ec } = window.labTest, g = game();
    const { x, y } = g.player;
    g.netSpawn(12345, "lab_priest", false, 1000, x, y+150, 700);
    const priest = g.bosses.find(b => b.nid === 12345);
    Ec.lab_priest[1].run({ coop:{ replica:true } }, priest);
    if (priest.hp !== 700) throw Error("Guest cast granted HP locally");
    priest.hp -= 25;
    const sync = hp => g.netUpdate(priest, x, y+150, hp, 0, 0, false);
    sync(700);
    if (priest.hp !== 675) throw Error("An old snapshot erased local damage");
    sync(750);
    sync(750);
    if (priest.hp !== 725) throw Error("Host heal was missed or applied twice");
  });
  assert.deepEqual(errors, []);
  console.log("Biolab chapter, six first jobs, three pairs, skip and expedition passed.");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
