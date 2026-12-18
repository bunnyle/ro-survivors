import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const root = new URL("../", import.meta.url);
const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", root), "utf8");
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: root });
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error("Local server timeout")), 15000);
    server.stdout.on("data", chunk => {
      const address = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (address) { clearTimeout(timeout); resolve(address[0]); }
    });
    server.once("error", reject);
  });
  browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ locale: "zh-TW", serviceWorkers: "block", viewport: { width: 1200, height: 850 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => localStorage.setItem("ro-survivors:settings", JSON.stringify({ lang: "zh-TW", muted: true })));
  await page.route("**/*", route => route.request().url().startsWith(url) ? route.continue() : route.abort());
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript",
    body: main + `
      window.stockTest = {
        make() {
          const inventory = Array.from({ length: 6000 }, (_, index) => ({
            uid: "test-" + index, itemId: 1105, tier: index < 100 ? 2 : 1, quality: 4,
            affixes: [], cards: Array(ig(1105, 4)).fill(null)
          }));
          inventory[1].safe = true;
          inventory[2].cards[0] = 4115;
          Yo({ ...Pt(), inventory, cards: { 4115: 5 } });
          io({ ...OI("swordsman"), starterGiven: true, id: "seller", name: "測試商人", slot: 0, job: "swordsman",
            look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 }, record: II(), createdAt: Date.now(),
            equipped: { weapon: inventory[0].uid } });
          st("seller");
        },
        panel: () => A3("seller"),
        snapshot() {
          const { inventory, cards, kafra } = Pt();
          return { count: inventory.length, first: inventory.slice(0, 3).map(item => item.uid),
            kafra, cards: cards[4115], unit: Vd(4115), proceeds: inventory.slice(2, 100).reduce((sum, gear) => sum + Kd(gear), 0) };
        }
      };`
  }));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator("#sp-play:enabled").waitFor({ timeout: 90000 });
  const click = selector => page.locator(selector).click();
  const count = selector => page.locator(selector).count();
  const snapshot = () => page.evaluate(() => window.stockTest.snapshot());
  await page.evaluate(() => window.stockTest.make());
  const before = await snapshot();
  assert.equal(before.count, 6000);
  await click("#sp-play");
  await page.locator("#charselect:not(.hidden)").waitFor();
  assert.ok(await page.evaluate(() => {
    const top = id => document.getElementById(id).getBoundingClientRect().top;
    return Math.abs(top("btn-vendor") - top("btn-play")) < 2;
  }), "desktop actions fit in one row");
  await page.locator("#btn-vendor").press("Enter");
  await page.locator("#shop:not(.hidden)").waitFor();
  assert.ok(await page.locator("#charselect").isHidden());
  assert.ok(await page.locator("#lobby-ui").isHidden());
  await page.keyboard.press("Escape");
  await page.locator("#charselect:not(.hidden)").waitFor();
  assert.ok(await page.locator("#btn-vendor").evaluate(el => el === document.activeElement));
  await page.evaluate(() => window.stockTest.panel());
  assert.equal(await count("#cp-inventory .item-cell"), 0, "do not build a hidden backpack");
  await click('#charpanel [data-slot="weapon"]');
  assert.equal(await count("#cp-eq-list .cand"), 24);
  const top = () => page.locator("#cp-eq-list .cand").first().getAttribute("data-uid");
  const first = await top();
  await click("#cp-eq-list-pages [data-next]");
  assert.notEqual(await top(), first);
  await click('#charpanel [data-tab="inv"]');
  assert.equal(await count("#cp-inventory .item-cell"), 48);
  await click("#cp-inventory-pages [data-next]");
  await page.locator("#cp-inventory .item-cell").first().click();
  assert.equal(await count("#cp-inventory .sel"), 1);
  assert.equal(await page.locator("#cp-inventory-pages select").evaluate(s => s.selectedIndex), 1);
  await click('#cp-inv-tier [data-t="2"]');
  assert.equal(await page.locator("#cp-inventory-pages select").evaluate(s => s.selectedIndex), 0);
  await page.locator("#cp-inventory-pages select").selectOption({ index: 2 });
  assert.equal(await count("#cp-inventory .item-cell"), 4);
  await click("#cp-back");

  await click("#btn-vendor");
  const grid = "#shop-items";
  const quality = '#shop-quality [data-q="all"]';
  assert.equal(await count(grid + " .item-cell"), 48);
  await click(grid + " .safe");
  await click(grid + " .worn");
  assert.ok(await page.locator("#shop-sell-btn").isDisabled());
  const item = await page.locator('#shop-items [data-uid="test-2"]').elementHandle();
  await item.click();
  assert.ok(await item.evaluate(cell => cell.isConnected && cell.classList.contains("picked")), "selection keeps existing icons");
  assert.equal(await item.evaluate(cell => getComputedStyle(cell, "::before").content), '"✓"');
  await click("#shop-items-pages [data-next]");
  await click('#shop-items [data-uid="test-49"]');
  await click("#shop-items-pages [data-prev]");
  assert.equal(await count(grid + " .picked"), 1);
  await click('#shop-quality [data-q="none"]');
  await click('#shop-filters [data-f="weapon"]');
  await click('#shop-tiers [data-t="2"]');
  assert.equal(await page.locator(quality + " small").textContent(), "98");
  await click('#shop-quality [data-q="4"]');
  assert.equal(await count(grid + " .picked"), 46);
  await page.locator("#shop-items-pages select").selectOption({ index: 2 });
  assert.equal(await count(grid + " .picked"), 4);
  await click(quality);
  assert.ok(await page.locator("#shop-sell-btn").isDisabled());
  await click(quality);
  await click("#shop-sell-btn");
  await click("#npc-options button:first-of-type");
  assert.deepEqual(await snapshot(), before, "cancel leaves the account intact");
  await click("#shop-sell-btn");
  await click("#npc-options button.primary");
  const after = await snapshot();
  assert.equal(after.count, before.count - 98);
  assert.deepEqual(after.first, ["test-0", "test-1", "test-100"]);
  assert.equal(after.kafra, before.kafra + before.proceeds);
  assert.equal(after.cards, before.cards + 1);
  assert.equal(await count(grid + " .item-cell"), 2, "clamp to the last available page");
  assert.ok(await page.locator("#shop-items-pages").isHidden());

  await click('#shop-tiers [data-t="2"]');
  await click('#shop-filters [data-f="cards"]');
  const card = '#shop-items [data-card="4115"]';
  await click(card);
  await click(card);
  assert.equal(await page.locator(card + " .qty").textContent(), "2/6");
  await click("#shop-sell-btn");
  await click("#npc-options button.primary");
  const sold = await snapshot();
  assert.equal(sold.cards, 4);
  assert.equal(sold.kafra, after.kafra + 2 * after.unit);
  await click("#shop-close");
  await page.setViewportSize({ width: 390, height: 844 });
  await click("#btn-vendor");
  assert.equal(await count("#shop-items-pages"), 1);
  await click("#shop-items-pages [data-next]");
  assert.equal(await count(grid + " .item-cell"), 48);
  assert.equal(await count(grid + " .picked"), 0);
  await click("#shop-close");
  assert.ok(await page.locator("#charselect").isVisible());
  assert.ok(await page.locator("#lobby-ui").isHidden());
  assert.deepEqual(errors, []);
  console.log("Large inventory, paged equipment, mobile shop, protected gear and cross-page sales passed.");
} finally {
  await browser?.close();
  server.kill();
}
