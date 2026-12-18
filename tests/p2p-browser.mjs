import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], {
  cwd: new URL("../", import.meta.url), stdio:["ignore","pipe","inherit"],
});
let browser;
const errors = [], network = [], people = [];
try {
  const [line] = await once(server.stdout, "data", {signal: AbortSignal.timeout(15000)});
  const url = line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  const main = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",import.meta.url),"utf8");
  browser = await chromium.launch({args:["--enable-unsafe-swiftshader"],executablePath:process.env.CHROME_PATH});
  async function person(mobile = false) {
    const page = await browser.newPage({serviceWorkers:"block", locale:"zh-TW",
      viewport:mobile?{width:390,height:844}:{width:1280,height:860},isMobile:mobile,hasTouch:mobile});
    people.push(page);
    page.setDefaultTimeout(45000);
    page.on("pageerror", e => { errors.push(e.message); console.error(e.stack); });
    page.on("console", m => {if (m.type()==="error" && !/resource|service worker|fonts.googleapis.com/i.test(m.text())) console.warn(m.text().slice(0,200));});
    page.on("websocket", socket => network.push(socket.url()));
    await page.route("https://**", route => route.abort());
    // Use only local ICE and DTLS during this test.
    await page.addInitScript(() => {
      window.originalFetch = fetch; window.originalWS = WebSocket;
      window.calls = [];
      const RTC = RTCPeerConnection;
      window.RTCPeerConnection = class extends RTC {
        constructor(options) {
          super({...options,iceServers:[]});
          window.calls.push(this);
        }
      };
    });
    await page.route("**/build/main-B5fPZH1M.js", r=>r.fulfill({contentType:"text/javascript",body:main + [
      "Be.fpsCap=true;Be.fpsLimit=15;",
      "window.testGame = {plaza:()=>ce, world:()=>W, captain:()=>OV('mod-test'), async enter(name){",
      "Gt.hide(); const hero={...OI('swordsman'),id:'mod-test',slot:0,name,job:'swordsman',look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};",
      "io(hero); await os(hero.id);},finish(){W.events.onGameOver(true);}, runs:()=>st('mod-test').record.runs};",
    ].join("\n")}));
    await page.goto(url);
    await page.waitForFunction(()=>window.testGame && !document.querySelector("#sp-play")?.disabled);
    assert.equal(await page.evaluate(()=>calls.length),0);
    await page.locator("#sp-p2p").click();
    const warning = page.locator("#p2p-warning");
    await warning.waitFor();
    assert.match(await warning.innerText(),/IP.*信任/);
    assert.equal(await page.locator("#p2p-form select, #p2p-form input").count(),0);
    assert.equal(await page.evaluate(()=>calls.length),0);
    return page;
  }
  const a = await person(), b = await person(true);
  // Cancelling an in-progress exchange must not leave a live transport.
  await a.click("#p2p-host");
  await a.click("#p2p-cancel");
  assert.ok(await a.evaluate(()=>calls.length===1 && calls[0].signalingState==="closed"));
  await a.click("#p2p-host");
  const code = async p => {
    await p.waitForFunction(()=>document.querySelector("#p2p-code").value || !document.querySelector("#p2p-form").hidden);
    const value = await p.inputValue("#p2p-code");
    assert.ok(value.startsWith("RO3-"),await p.innerText("#p2p-note"));
    return value;
  };
  const offer = await code(a);
  await b.click("#p2p-join");
  await b.fill("#p2p-paste",offer);
  assert.equal(await b.evaluate(()=>calls.length),0);
  await b.click("#p2p-next");
  const answer = await code(b);
  await a.fill("#p2p-paste",answer);
  await a.click("#p2p-next");
  await Promise.all(people.map(p=>p.locator("#p2p-done").waitFor({timeout:15000})));
  console.log("ICE connected",offer.length,answer.length);
  for (const p of people) {
    assert.ok(await p.evaluate(()=>originalFetch === fetch && originalWS === WebSocket));
    await p.click("#p2p-done");
    await p.evaluate(n=>testGame.enter(n),p===a?"Host":"Guest");
  }
  for(const p of people) await p.waitForFunction(()=>testGame.plaza()?.others.size===1);
  console.log("Plaza connected");
  await a.fill("#chat-input", "HelloParty", {timeout:5000});
  await a.press("#chat-input","Enter");
  await b.waitForFunction(()=>document.querySelector("#chat-log").textContent.includes("HelloParty"));
  await a.evaluate(()=>{const p=testGame.plaza();p.openMenu({id:[...p.others.keys()][0],name:"Guest"},{x:400,y:420});});
  await a.locator(".player-menu button").filter({hasText:/邀請組隊|邀請加入隊伍|Invite to|Invitar al/}).click({timeout:4000});
  await b.waitForFunction(()=>testGame.plaza().partyAsk);
  await b.locator("#npc-options button.primary").click();
  for(const p of people) await p.waitForFunction(()=>testGame.plaza().partyMembers().length===2);
  console.log("Party joined");
  await a.evaluate(()=>testGame.captain());
  await a.click('.stg-card[data-i="0"]');
  await a.click("#stg-go");
  await a.locator("#npc-options button.primary").click({timeout:8000});
  console.log("Expedition chosen");
  await b.waitForFunction(()=>testGame.plaza().tripAsk);
  await b.locator("#npc-options button.primary").click();
  for(const p of people) await p.waitForFunction(()=>testGame.world()?.coop?.started && testGame.world().coop.mates.size===1,null,{timeout:70000});
  console.log("Battle started");
  await a.fill("#chat-input","PrivateBattle");
  await a.press("#chat-input","Enter");
  await b.waitForFunction(()=>document.querySelector("#chat-log").textContent.includes("PrivateBattle"),null,{timeout:10000});
  await a.evaluate(()=>window.dispatchEvent(new Event("ro-pause")));
  assert.equal(await a.textContent("#btn-quit"),"離開戰鬥並返回噴泉廣場");
  await a.click("#btn-resume");
  await a.evaluate(()=>testGame.finish());
  for(const p of people) {
    await p.locator("#gameover:not(.hidden)").waitFor({timeout:15000});
    assert.equal(await p.textContent("#btn-restart"),"返回噴泉廣場");
    assert.equal(await p.evaluate(()=>testGame.runs()),1);
    await p.click("#btn-restart");
  }
  for(const p of people) await p.waitForFunction(()=>testGame.plaza()?.partyMembers().length===2);
  await a.click("#p2p-room");
  await a.click("#p2p-stop");
  for(const p of people) await p.waitForFunction(()=>calls.every(c=>c.signalingState==="closed") && !testGame.plaza()?.net.online);
  await a.goto(url+"?nop2p=1");
  await a.waitForFunction(()=>document.querySelector("#sp-play")?.disabled===false);
  assert.equal(await a.locator("#sp-p2p").count(),0);
  assert.equal(await a.evaluate(()=>calls.length),0);
  assert.deepEqual(network,[]);
  assert.deepEqual(errors,[]);
  console.log("Returned to plaza and closed all transports.");
} catch (error) {
  for (const p of people) {
    if (p.isClosed()) continue;
    console.log(await p.evaluate(()=>({note:document.querySelector("#p2p-note")?.innerText, status:document.querySelector("#p2p-status")?.innerText,
      lobby:document.querySelector("#lobby-online")?.innerText,menu:document.querySelector(".player-menu")?.innerText,npc:document.querySelector("#npc-options")?.innerText,
      connections:calls.map(pc=>pc.connectionState),phase:window.testGame?.world()?.state})).catch(()=>null));
  }
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
