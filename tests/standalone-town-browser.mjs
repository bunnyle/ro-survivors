import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = fileURLToPath(new URL("../", import.meta.url));
const results = new URL("../test-results/town/", import.meta.url);
await mkdir(results, { recursive: true });
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: repo });
const url = await new Promise((resolve, reject) => {
  let output = "";
  const timer = setTimeout(() => reject(new Error("Local town test server did not start")), 10000);
  server.stdout.on("data", chunk => {
    output += chunk;
    const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (match) { clearTimeout(timer); resolve(match[0]); }
  });
  server.once("error", reject);
});
const config = JSON.parse(await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-config.json", import.meta.url), "utf8"));
config.room += "-test-" + Date.now().toString(36);
const main = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
// These inspection helpers are injected into test responses only, never shipped.
const hook = `
const originalTestEquipment=Qs;
Qs=(character,...args)=>{const equipment=originalTestEquipment(character,...args);if(character.name==='南門測試甲'&&window.__entryHat)equipment.headTop=window.__entryHat;return equipment;};
window.__townHarness={lobby:()=>ce,cellSize:ta,app:Es,active:()=>({id:pc,name:st(pc)?.name,level:st(pc)?.level}),
 character:()=>st(pc),
 petLoaded:id=>re.sheetInfo(Wo(id))?.loaded,
 petAccessory(){const pets=Bc();pets.pets.poporing.acc=true;ww(pets);},
 preparePanel(){const c=st(pc);c.level=10;c.jobLevel=10;rC(c);io(c);},
 combatHasHat:id=>Object.hasOwn(Ae,id),
 async setHead(id){const c=st(pc),look=Yf(c);look.equip={...look.equip};if(id===null)delete look.equip.headTop;else look.equip.headTop=id;ce.setAvatar(await Ta(Cn(c),c.look,look.equip),look);},
 make(name,gender='m') { const c={...OI('swordsman'),id:crypto.randomUUID(),name,slot:0,job:'swordsman',look:{gender,hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};
 if(name==='南門測試乙'&&gender==='m'){
   const pets=Bc();for(const id of ['poporing','poring'])pets.pets[id]={intimacy:1000,at:Date.now()};ww(pets);c.pet='poporing';
 }
 io(c);window.dispatchEvent(new Event('ro-local-save-imported'));return c.id; }
};`;
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let browser;
const report = { errors: [] };
async function participant(name, mobile = false, gender = "m", skew = 0, jitter = false, fromSplash = false) {
  const context = await browser.newContext({ locale: "zh-TW", viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block" });
  if (skew) await context.addInitScript(offset => { const clock = Date.now.bind(Date); Date.now = () => clock() + offset; }, skew);
  const page = await context.newPage();
  if (jitter) {
    const network = await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-network.js", import.meta.url), "utf8");
    const delayed = 'let __motionDelay = 0;\n' + network.replace('onMotion(peerId, motion);', 'setTimeout(() => onMotion(peerId, motion), [80, 180, 20, 120][__motionDelay++ % 4]);');
    await page.route("**/standalone-town-network.js", route => route.fulfill({contentType:"text/javascript", body:delayed}));
  }
  page.on("websocket", socket => {
    for (const event of ["framesent", "framereceived"]) socket.on(event, frame => {
      try {
        const raw = JSON.parse(frame.payload);
        const message = Array.isArray(raw) ? { event: raw[3], payload: raw[4] } : raw;
        if (message.event === "broadcast") {
          report.frames ??= []; if (report.frames.length < 50) report.frames.push({ name, event, payload: message.payload });
        }
      } catch {}
    });
  });
  page.on("pageerror", error => report.errors.push(error.message));
  page.on("response", response => { if (response.status() === 404) console.error("MISSING", new URL(response.url()).pathname); });
  page.on("console", message => { if (message.type() === "error" && !message.text().includes("Content Security Policy") && !message.text().includes("ERR_INTERNET_DISCONNECTED")) console.error(name, message.text()); });
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + hook }));
  await page.route("**/standalone-town-config.json", route => route.fulfill({ json: config }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__townHarness && !document.querySelector("#sp-play").disabled, null, { timeout: 120000 });
  if(name==='南門測試甲')await page.evaluate(()=>{window.__entryHat=5528;});
  if (fromSplash) {
    assert.equal(await page.locator("#sp-town").isEnabled(), true);
    for (const [label,width,height] of mobile ? [["mobile",390,844]] : [["desktop",1280,900],["compact",800,540]]) {
      await page.setViewportSize({width,height});
      const left=await page.locator("#sp-play").boundingBox(),right=await page.locator("#sp-town").boundingBox();
      if (mobile) assert.ok(left.y+left.height<=right.y+1 && Math.abs(left.x-right.x)<1,"phone town shortcut starts the row below Start");
      else assert.ok(left.x+left.width<=right.x+1 && Math.abs(left.y-right.y)<1,"title shortcut is on the right of Start");
      assert.ok(left.x>=0 && right.x+right.width<=width,"both title actions fit the viewport");
      await page.screenshot({path:fileURLToPath(new URL(`splash-entry-${label}.png`,results)),animations:"disabled"});
    }
    if (!mobile) await page.setViewportSize({width:1280,height:900});
    if (mobile) await page.locator("#sp-town").click(); else await page.locator("#sp-town").press("Enter");
    await page.locator("#charselect:not(.hidden)").waitFor({timeout:15000});
    assert.equal(await page.locator("#btn-play").isEnabled(),false,"a new player must choose or create a character");
    if (mobile) await page.evaluate(({name,gender})=>window.__townHarness.make(name,gender),{name,gender});
    else {
      await page.locator("#btn-create").click();
      await page.locator("#cc-name").fill(name);
      await page.locator(`#charcreate [data-gender="${gender}"]`).click();
      await page.locator("#cc-ok").click();
      await page.locator("#charselect:not(.hidden)").waitFor();
    }
    assert.equal(await page.locator("#btn-play").textContent(),"進入南門組隊聊天");
    assert.equal(await page.locator("#btn-town").isVisible(),false,"avoid duplicate town actions in town destination mode");
    await page.locator("#btn-play").click();
  } else {
    await page.locator("#sp-play").click();
    await page.locator("#charselect:not(.hidden)").waitFor({ timeout: 15000 });
    await page.evaluate(({ name, gender }) => window.__townHarness.make(name, gender), { name, gender });
    await page.locator("#btn-town").click();
  }
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({ timeout: 120000 });
  await page.locator("#loading").waitFor({ state: "hidden", timeout: 120000 });
  if (mobile) await page.locator("#chat-toggle").click();
  return { context, page };
}
try {
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true, args: ["--enable-unsafe-swiftshader"] });
  const alice = await participant("南門測試甲", false, "f", -60000, false, true);
  const bob = await participant("南門測試乙", false, "m", 0, true);
  for (const person of [alice, bob]) await person.page.locator('#south-gate-town[data-players="2"]').waitFor({ timeout: 30000 });
  await bob.page.waitForFunction(() => [...window.__townHarness.lobby().others.values()].some(other => !!other.player), null, { timeout: 30000 });
  report.twoParticipants = true;
  for (const person of [alice, bob]) {
    assert.equal(await person.page.locator(".town-chat").count(), 0, "use the native chat rather than a second window");
    assert.deepEqual(await person.page.locator("#chat-tabs .chat-tab").evaluateAll(nodes => nodes.map(node => [...node.classList].find(c => ["local", "general", "whisper", "trade", "cn", "ind", "jp", "party"].includes(c)))), ["general", "whisper"]);
    assert.equal(await person.page.locator("#chat-input").isEnabled(), true, "guest town participants can chat without an original-site account");
    assert.equal(await person.page.locator("#chat-tabs .general.on").count(),1,"enter town on General by default");
    assert.equal(await person.page.locator("#chat-tabs .whisper").textContent(),"密語");
  }
  await alice.page.locator("#town-friends").click();
  await alice.page.locator("#game-friends").getByText("登入後即可加好友。",{exact:true}).waitFor();
  await alice.page.locator("#friends-close").click();
  report.friendEntry = true;
  report.nativeChatReused = true;
  const petOwnerId=await bob.page.evaluate(()=>window.__townHarness.lobby().myId);
  const assertPet=async(page,petId)=>page.waitForFunction(({ownerId,petId})=>{
    const h=window.__townHarness,l=h.lobby(),owner=l.myId===ownerId?l:l.others.get(ownerId);
    return owner && (petId===null ? !owner.pet && !owner.petId : owner.petId===petId && owner.pet?.sprite.visible && h.petLoaded(petId));
  },{ownerId:petOwnerId,petId},{timeout:15000});
  await assertPet(bob.page,'poporing');
  await assertPet(alice.page,'poporing');
  await alice.page.screenshot({path:fileURLToPath(new URL('pet-initial-observer.png',results)),animations:'disabled'});
  report.petVisibleOnEntryToOwnerAndObserver=true;
  const petDestination=await bob.page.evaluate(()=>{
    const h=window.__townHarness,l=h.lobby(),p=l.player,start={x:l.pet.x,y:l.pet.y};
    for(const [dx,dy] of [[6,0],[-6,0],[0,6],[0,-6]]){
      const x=p.x+dx*h.cellSize,y=p.y+dy*h.cellSize;
      if(l.walk.lineClear(p.x,p.y,x,y)){l.moveTo(x,y);return{x,y,start};}
    }
    throw new Error('No clear pet-follow destination');
  });
  await bob.page.waitForFunction(({x,y})=>{
    const l=window.__townHarness.lobby();return !l.movePath&&Math.hypot(l.player.x-x,l.player.y-y)<12;
  },petDestination);
  for(const page of [bob.page,alice.page]) await page.waitForFunction(({ownerId,destination})=>{
    const l=window.__townHarness.lobby(),owner=l.myId===ownerId?l:l.others.get(ownerId),pet=owner?.pet;
    const x=owner===l?l.player.x:owner?.x,y=owner===l?l.player.y:owner?.y;
    return pet&&Math.hypot(x-destination.x,y-destination.y)<12&&Math.hypot(pet.x-x,pet.y-y)<90&&Math.hypot(pet.x-destination.start.x,pet.y-destination.start.y)>64;
  },{ownerId:petOwnerId,destination:petDestination},{timeout:15000});
  await alice.page.screenshot({path:fileURLToPath(new URL('pet-follow-observer.png',results)),animations:'disabled'});
  report.remotePetFollowsRenderedOwner=true;
  const dressedId=await alice.page.evaluate(()=>window.__townHarness.lobby().myId);
  assert.equal(await alice.page.evaluate(()=>window.__townHarness.combatHasHat(5528)),false,"the regression hat is a cosmetic outside the combat equipment list");
  const assertHat = async (page,id) => page.waitForFunction(({peerId,hat})=>{
    const peer=window.__townHarness.lobby().others.get(peerId);
    if(!peer?.player)return false;
    const sheets=peer.player.sprite.sheets.headgear;
    return hat===null ? !peer.look.equip.headTop&&sheets.length===0 : peer.look.equip.headTop===hat&&sheets.length>0&&peer.player.sprite.sprites.get('hg0')?.visible;
  },{peerId:dressedId,hat:id},{timeout:5000});
  await assertHat(bob.page,5528);
  await bob.page.screenshot({path:fileURLToPath(new URL('hat-initial-observer.png',results)),animations:'disabled'});
  await alice.page.evaluate(()=>window.__townHarness.setHead(19998));
  await assertHat(bob.page,19998);
  await bob.page.screenshot({path:fileURLToPath(new URL('hat-changed-observer.png',results)),animations:'disabled'});
  await alice.page.evaluate(()=>window.__townHarness.setHead(null));
  await assertHat(bob.page,null);
  await alice.page.evaluate(()=>window.__townHarness.setHead(5528));
  await assertHat(bob.page,5528);
  await alice.page.screenshot({path:fileURLToPath(new URL('hat-initial-owner.png',results)),animations:'disabled'});
  report.cosmeticHeadgearVisibleToOthers=true;
  report.liveHatChangesAndRemoval=true;
  // Use the actual native editor while another connected player observes.
  const panelPage = bob.page;
  await panelPage.evaluate(() => window.__townHarness.preparePanel());
  const townBefore = await panelPage.evaluate(() => {
    const l=window.__townHarness.lobby(),p=l.player,size=window.__townHarness.cellSize;
    for(const [dx,dy] of [[8,0],[-8,0],[0,8],[0,-8]]){
      const x=p.x+dx*size,y=p.y+dy*size;
      if(l.walk.lineClear(p.x,p.y,x,y)){l.moveTo(x,y);break;}
    }
    return {id:l.myId,speed:l.classDef.speed};
  });
  await panelPage.locator('#town-character').press('Enter');
  await panelPage.locator('#charpanel:not(.hidden)').waitFor();
  assert.equal(await panelPage.locator('#cp-back').textContent(),'返回南門組隊聊天');
  const paused = await panelPage.evaluate(() => {
    const l=window.__townHarness.lobby();return {x:l.player.x,y:l.player.y,path:l.movePath};
  });
  assert.equal(paused.path,null,'opening the panel cancels the old movement destination');
  const before = await panelPage.evaluate(() => window.__townHarness.character());
  await panelPage.locator('#charpanel .tab-btn[data-tab="stats"]').click();
  await panelPage.locator('#cp-prim .prim-btn[data-s="str"][data-d="1"]').click();
  const afterStat=await panelPage.evaluate(()=>window.__townHarness.character());
  assert.equal(afterStat.stats.str,before.stats.str+1,'native stat editor saves allocated points');
  await panelPage.locator('#charpanel .tab-btn[data-tab="talents"]').click();
  const talent=panelPage.locator('#cp-trees .talent.can').first();
  const talentId=await talent.getAttribute('data-t');
  await talent.click();
  const afterTalent=await panelPage.evaluate(()=>window.__townHarness.character());
  assert.equal(afterTalent.talents[talentId],(before.talents[talentId]??0)+1,'native skill editor saves allocated points');
  await panelPage.locator('#charpanel .tab-btn[data-tab="equip"]').click();
  await panelPage.locator('#charpanel .equip-slot[data-slot="weapon"]').click();
  await panelPage.locator('#cp-unequip').click();
  assert.equal(await panelPage.evaluate(()=>!!window.__townHarness.character().equipped.weapon),false);
  await panelPage.locator('#cp-back').click();
  await panelPage.waitForTimeout(600);
  assert.deepEqual(await panelPage.evaluate(()=>{
    const l=window.__townHarness.lobby();return {id:l.myId,speed:l.classDef.speed,x:l.player.x,y:l.player.y};
  }),{...townBefore,x:paused.x,y:paused.y},'return preserves the room, position and fixed movement speed');
  await alice.page.waitForFunction(id=>!window.__townHarness.lobby().others.get(id)?.look.equip.weapon,townBefore.id);
  // Keyboard shortcut and repeated opening use the same saved character.
  await panelPage.locator('#town-character').focus();
  await panelPage.keyboard.press('c');
  await panelPage.locator('#charpanel:not(.hidden)').waitFor();
  await panelPage.locator('#charpanel .equip-slot[data-slot="weapon"]').click();
  await panelPage.locator('#cp-eq-list .cand-eq').first().click();
  const dressed=await panelPage.evaluate(()=>window.__townHarness.character());
  assert.ok(dressed.equipped.weapon,'native equipment editor saves the selected weapon');
  assert.equal(dressed.stats.str,afterStat.stats.str);
  assert.equal(dressed.talents[talentId],afterTalent.talents[talentId]);
  for(const [label,width,height] of [['desktop',1280,900],['compact',800,540],['mobile',390,844]]){
    await panelPage.setViewportSize({width,height});
    await panelPage.waitForTimeout(300);
    await panelPage.screenshot({path:fileURLToPath(new URL(`character-panel-${label}.png`,results)),animations:'disabled'});
  }
  await panelPage.locator('#cp-back').click();
  await alice.page.waitForFunction(id=>!!window.__townHarness.lobby().others.get(id)?.look.equip.weapon,townBefore.id);
  for(const [label,width,height] of [['desktop',1280,900],['compact',800,540],['mobile',390,844],['narrow',320,700]]){
    await panelPage.setViewportSize({width,height});
    await panelPage.waitForTimeout(300);
    const geometry=await panelPage.evaluate(()=>{
      const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,right:r.right,y:r.y,bottom:r.bottom};};
      return {heading:box('.town-heading'),actions:box('.town-actions'),character:box('#town-character'),friends:box('#town-friends'),exit:box('#town-exit'),map:box('.town-minimap'),inHeading:!!document.querySelector('.town-heading .town-actions')};
    });
    if(geometry.inHeading){
      // Phones: the actions join the heading's own row and 離開 sits in its title bar.
      for(const control of [geometry.character,geometry.friends,geometry.exit])assert.ok(control.x>=geometry.heading.x&&control.right<=geometry.heading.right&&control.y>=geometry.heading.y&&control.bottom<=geometry.heading.bottom,'phone town actions sit inside the place heading');
      assert.ok(geometry.heading.right+4<=geometry.map.x,'the place heading clears the minimap');
    }else{
      assert.ok(geometry.actions.x>=geometry.heading.right+4||geometry.actions.y>=geometry.heading.bottom+4,'town character actions do not cover the place heading');
      assert.ok(geometry.actions.right<=width&&(geometry.actions.bottom<=geometry.map.y||geometry.actions.right+4<=geometry.map.x),'town actions clear the minimap');
    }
    await panelPage.screenshot({path:fileURLToPath(new URL(`character-entry-${label}.png`,results)),animations:'disabled'});
  }
  await panelPage.setViewportSize({width:1280,height:900});
  report.characterPanel={statPointsSaved:true,skillPointsSaved:true,equipmentSavedAndVisible:true,roomAndPositionPreserved:true,keyboardShortcut:true};
  const choosePet=async id=>{
    await bob.page.locator('#town-character').click();
    await bob.page.locator('#charpanel .tab-btn[data-tab="pets"]').click();
    await bob.page.locator(`#cp-pets [data-pet="${id}"]`).click();
    await bob.page.locator('#cp-pet-detail [data-pet-use]').click();
    await bob.page.locator('#cp-back').click();
  };
  await choosePet('poring');
  for(const page of [bob.page,alice.page])await assertPet(page,'poring');
  await choosePet('poring'); // The native button now puts the active pet away.
  for(const page of [bob.page,alice.page])await assertPet(page,null);
  await bob.page.evaluate(()=>window.__townHarness.petAccessory());
  await choosePet('poporing');
  for(const page of [bob.page,alice.page])await assertPet(page,'poporing_acc');
  await alice.page.screenshot({path:fileURLToPath(new URL('pet-accessory-observer.png',results)),animations:'disabled'});
  report.petSwitchRemovalAndAccessorySynced=true;
  const target = await alice.page.evaluate(() => {
    const lobby = window.__townHarness.lobby(), size = window.__townHarness.cellSize, p = lobby.player;
    const candidates = [];
    for (const [dx, dy] of [[4, 4], [-4, 4], [4, 0], [0, 4], [-4, 0], [0, -4], [-4, -4], [4, -4], [2, 0], [0, 2]]) {
      const point = { x: p.x + dx * size, y: p.y + dy * size };
      if (!lobby.walk.lineClear(p.x, p.y, point.x, point.y)) continue;
      const screen = lobby.world3d.project(point.x, point.y);
      if (screen.x < 250 || screen.x > innerWidth - 200 || screen.y < 150 || screen.y > innerHeight - 290) continue;
      const separation = Math.min(...[...lobby.others.values()].map(other => Math.hypot(point.x - other.x, point.y - other.y)));
      candidates.push({ ...point, screen, start: { x: p.x, y: p.y }, separation });
    }
    if (!candidates.length) throw new Error("No visible walkable test destination");
    return candidates.sort((a,b)=>b.separation-a.separation)[0];
  });
  const movingId = await alice.page.evaluate(() => window.__townHarness.lobby().myId);
  await bob.page.evaluate(id => {
    window.__movementFrames = []; window.__recordMovement = true;
    const record = time => {
      const peer = window.__townHarness.lobby().others.get(id);
      if (peer?.player) window.__movementFrames.push({time,x:peer.x,y:peer.y,walking:peer.player.moving});
      if (window.__recordMovement) requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  }, movingId);
  await alice.page.mouse.click(target.screen.x, target.screen.y);
  await alice.page.waitForFunction(target => {
    const lobby = window.__townHarness.lobby(), p = lobby.player;
    return !lobby.movePath && Math.hypot(p.x - target.x, p.y - target.y) < 12;
  }, target, { timeout: 30000 });
  const pose = await alice.page.evaluate(() => { const lobby = window.__townHarness.lobby(); return { id: lobby.myId, x: lobby.player.x, y: lobby.player.y }; });
  await bob.page.waitForFunction(pose => {
    const other = window.__townHarness.lobby().others.get(pose.id); return other?.player && Math.hypot(other.x - pose.x, other.y - pose.y) < 3;
  }, pose, { timeout: 15000 });
  report.movement = pose;
  const frames = await bob.page.evaluate(() => { window.__recordMovement = false; return window.__movementFrames; });
  assert.ok(frames.length >= 5, "sample actual rendered remote movement across multiple frames");
  const maxFrameDistance = Math.max(0,...frames.slice(1).map((value,index)=>Math.hypot(value.x-frames[index].x,value.y-frames[index].y)));
  assert.ok(maxFrameDistance < 32, `remote avatar jumped ${maxFrameDistance} world units in one frame`);
  report.movementSmoothness = {frames:frames.length,maxFrameDistance,senderClockSkewMs:-60000,packetDelaysMs:[80,180,20,120]};
  await alice.page.locator("#chat-input").fill("注音輸入尚未選字");
  await alice.page.locator("#chat-input").dispatchEvent("compositionstart");
  await alice.page.locator("#chat-form").dispatchEvent("submit");
  assert.equal(await alice.page.locator("#chat-input").inputValue(), "注音輸入尚未選字");
  assert.equal(await bob.page.locator("#chat-log").getByText("注音輸入尚未選字", { exact: false }).count(), 0);
  await alice.page.locator("#chat-input").dispatchEvent("compositionend");
  report.compositionPreserved = true;
  await alice.page.locator("#chat-input").fill("大家好，南門見！");
  await alice.page.locator("#chat-input").press("Enter");
  await bob.page.getByRole("log").getByText("大家好，南門見！", { exact: false }).waitFor({ timeout: 15000 });
  await bob.page.waitForFunction(id => window.__townHarness.lobby().bubbles.get(id)?.el.textContent === "大家好，南門見！", pose.id);
  await alice.page.getByRole("log").getByText("大家好，南門見！", { exact: false }).waitFor();
  await alice.page.waitForFunction(() => {
    const lobby = window.__townHarness.lobby(), bubble = lobby.bubbles.get(lobby.myId)?.el;
    return bubble && Number(getComputedStyle(bubble).opacity) > 0.95 && document.querySelector("#chat-input").value === "";
  });
  report.chatAndBubble = true;
  const originalWidth = await alice.page.locator("#lobby-chat").evaluate(el => el.getBoundingClientRect().width);
  await alice.page.locator("#chat-bigger").click();
  assert.ok(await alice.page.locator("#lobby-chat").evaluate(el => el.getBoundingClientRect().width) > originalWidth);
  await alice.page.locator("#chat-smaller").click();
  await alice.page.locator("#chat-tabs .general").click();
  await bob.page.locator("#chat-tabs .general").click();
  await alice.page.waitForTimeout(1000);
  await alice.page.locator("#chat-input").fill("一般頻道測試");
  await alice.page.locator("#chat-input").press("Enter");
  await bob.page.locator("#chat-log .general").filter({hasText:"一般頻道測試"}).waitFor();
  await bob.page.locator("#chat-tabs .whisper").click();
  assert.equal(await bob.page.locator("#chat-log .general").filter({hasText:"一般頻道測試"}).count(),0);
  await bob.page.locator("#chat-tabs .general").click();
  await alice.page.locator("#chat-input").fill("一般未送草稿");
  await alice.page.locator("#chat-tabs .whisper").click();
  await alice.page.locator("#chat-input").fill("還沒選人不能公開");
  await alice.page.locator("#chat-input").press("Enter");
  assert.equal(await alice.page.locator("#chat-input").inputValue(),"還沒選人不能公開");
  assert.equal(await bob.page.locator("#chat-log").getByText("還沒選人不能公開",{exact:false}).count(),0);
  await alice.page.locator("#chat-tabs .general").click();
  assert.equal(await alice.page.locator("#chat-input").inputValue(),"一般未送草稿");
  await alice.page.locator("#chat-input").fill("");
  report.privateModeBlocksUnaddressedPublicSend = true;
  report.channelDraftsSeparated = true;
  report.nativeChannelsAndSize = true;
  const eve = await participant("南門測試乙", false, "f");
  await assertHat(eve.page,5528);
  await assertPet(eve.page,'poporing_acc');
  report.lateJoinPet=true;
  report.lateJoinHeadgear=true;
  // Separate duplicate-name test actors before clicking their map labels.
  const eveTarget=await eve.page.evaluate(()=>{
    const h=window.__townHarness,l=h.lobby(),p=l.player;
    for(const [dx,dy] of [[6,0],[-6,0],[0,6],[0,-6]]){
      const x=p.x+dx*h.cellSize,y=p.y+dy*h.cellSize;
      if(l.walk.lineClear(p.x,p.y,x,y)){l.moveTo(x,y);return{x,y,id:l.myId};}
    }
    throw new Error('No clear destination to separate test actor labels');
  });
  await eve.page.waitForFunction(target=>{
    const l=window.__townHarness.lobby();return !l.movePath&&Math.hypot(l.player.x-target.x,l.player.y-target.y)<12;
  },eveTarget);
  await alice.page.waitForFunction(target=>{
    const p=window.__townHarness.lobby().others.get(target.id);return p&&Math.hypot(p.x-target.x,p.y-target.y)<12;
  },eveTarget);
  for (const person of [alice, bob, eve]) await person.page.locator('#south-gate-town[data-players="3"]').waitFor({timeout:30000});
  const bobId = await bob.page.evaluate(() => window.__townHarness.lobby().myId);
  await eve.page.evaluate(async ({config, bobId}) => {
    const {createClient} = await import('/vendor/supabase-client.js');
    const client = createClient(config.supabaseUrl, config.publishableKey, {auth:{persistSession:false,autoRefreshToken:false}});
    window.__whisperSpy = [];
    const channel = client.channel(`${config.room}:inbox:${bobId}`);
    await new Promise((resolve,reject) => {
      const timer=setTimeout(()=>reject(new Error('Whisper spy did not subscribe')),15000);
      channel.on('broadcast',{event:'whisper'},({payload})=>window.__whisperSpy.push(payload)).subscribe(status=>{
        if(status==='SUBSCRIBED'){clearTimeout(timer);resolve();}
      });
    });
  }, {config,bobId});
  await alice.page.locator("#chat-input").fill('/w "南門測試乙" 同名不可誤送');
  await alice.page.locator("#chat-input").press("Enter");
  await alice.page.locator("#chat-log .system").filter({hasText:"同名玩家不只一位"}).waitFor();
  assert.equal(await alice.page.locator("#chat-input").inputValue(), '/w "南門測試乙" 同名不可誤送');
  const malformed='/w "未關閉引號 這段不可外流';
  await alice.page.locator("#chat-input").fill(malformed);
  await alice.page.locator("#chat-input").press("Enter");
  assert.equal(await alice.page.locator("#chat-input").inputValue(),malformed);
  for(const person of [bob,eve]) assert.equal(await person.page.locator("#chat-log").getByText("這段不可外流",{exact:false}).count(),0);
  report.malformedPrivateCommandNeverBroadcasts = true;
  await alice.page.locator("#chat-tabs .general").click();
  await bob.page.locator("#chat-input").fill("點這裡找我密語");
  await bob.page.locator("#chat-input").press("Enter");
  const nameLink = alice.page.locator("#chat-log .general").filter({hasText:"點這裡找我密語"}).locator(".chat-name");
  await nameLink.click();
  assert.equal(await alice.page.locator("#chat-input").inputValue(), '/w "南門測試乙" ');
  const privateText="點名後只給乙看的秘密";
  await alice.page.locator("#chat-input").pressSequentially(privateText);
  await alice.page.locator("#chat-input").press("Enter");
  await bob.page.locator("#chat-tabs .whisper.new").waitFor();
  assert.equal(await bob.page.locator("#chat-tabs .general.on").count(),1,"an incoming whisper must not interrupt the current General composer");
  assert.equal(await bob.page.locator("#chat-log .whisper").count(),0,"General excludes private history");
  await bob.page.locator("#chat-tabs .whisper").click();
  await bob.page.locator("#chat-log .whisper:not(.self)").filter({hasText:privateText}).waitFor();
  await alice.page.locator("#chat-log .whisper.self").filter({hasText:privateText}).waitFor();
  assert.equal(await eve.page.locator("#chat-log").getByText(privateText,{exact:false}).count(),0);
  assert.equal(await bob.page.evaluate(({id,text})=>window.__townHarness.lobby().bubbles.get(id)?.el.textContent===text,{id:pose.id,text:privateText}),false,"private messages never create world bubbles");
  await eve.page.waitForFunction(()=>window.__whisperSpy.length>0);
  assert.equal(await eve.page.evaluate(text=>JSON.stringify(window.__whisperSpy).includes(text),privateText),false,"even an inbox eavesdropper receives encrypted content only");
  await bob.page.locator("#chat-input").fill('/r 收到甲的密語');
  await bob.page.locator("#chat-input").press("Enter");
  await alice.page.locator("#chat-log .whisper:not(.self)").filter({hasText:"收到甲的密語"}).waitFor();
  await alice.page.waitForTimeout(1000);
  await alice.page.locator("#chat-input").fill('/r 再回覆乙');
  await alice.page.locator("#chat-input").press("Enter");
  await bob.page.locator("#chat-log .whisper:not(.self)").filter({hasText:"再回覆乙"}).waitFor();
  await eve.page.locator("#chat-tabs .whisper").click();
  assert.equal(await eve.page.locator("#chat-log .whisper").count(),0,"/r pins the sender session rather than a duplicate name");
  await eve.page.locator("#chat-tabs .general").click();
  await alice.page.locator(`.town-player-name[data-peer-id="${bobId}"]`).click();
  await alice.page.locator('[data-town-party="whisper"]').click();
  assert.equal(await alice.page.locator("#chat-input").inputValue(), '/w "南門測試乙" ');
  await alice.page.waitForTimeout(1000);
  await alice.page.locator("#chat-input").pressSequentially("地圖點名密語");
  await alice.page.locator("#chat-input").press("Enter");
  await bob.page.locator("#chat-log .whisper:not(.self)").filter({hasText:"地圖點名密語"}).waitFor();
  await alice.page.locator("#chat-input").fill("");
  report.privateWhispers = true;
  report.replyTargetsExactPeer = true;
  report.playerMenuStartsWhisper = true;
  report.encryptedAgainstInboxEavesdropper = true;
  // 查看裝備 opens the original inspect panel with the other player's own save.
  // 乙 spent a talent point in the character panel step above.
  const { equipped: bobGear, talents: bobTalents } = await bob.page.evaluate(() => { const c = window.__townHarness.character(); return { equipped: c.equipped, talents: c.talents }; });
  await alice.page.locator(`.town-player-name[data-peer-id="${bobId}"]`).click();
  await alice.page.locator('[data-town-party="inspect"]').click();
  await alice.page.locator("#inspect:not(.hidden)").waitFor({timeout:15000});
  assert.match(await alice.page.locator("#ins-title").textContent(), /^南門測試乙 · /);
  assert.equal(await alice.page.locator('#ins-equip .equip-slot:not([data-uid=""])').count(), Object.values(bobGear).filter(Boolean).length);
  await alice.page.locator('#inspect .tab-btn[data-tab="stats"]').click();
  await alice.page.locator('#inspect .tab-btn[data-tab="job"]').click();
  // The game's talent ids contain dots; the job tab must show the points spent.
  const spent = await alice.page.locator("#ins-trees .tree-tab b").evaluateAll(nodes => nodes.reduce((sum, node) => sum + (parseInt(node.textContent, 10) || 0), 0));
  assert.ok(spent > 0 && spent === Object.values(bobTalents).reduce((sum, rank) => sum + rank, 0), `the other player's talent points appear in the job tab (${spent})`);
  await alice.page.screenshot({path:fileURLToPath(new URL("inspect-job-desktop.png",results)),animations:"disabled"});
  await alice.page.locator('#inspect .tab-btn[data-tab="equip"]').click();
  await alice.page.screenshot({path:fileURLToPath(new URL("inspect-desktop.png",results)),animations:"disabled"});
  await alice.page.keyboard.press("Escape");
  await alice.page.locator("#inspect").waitFor({state:"hidden"});
  // Reopening at once uses the kept profile instead of meeting the answer limit.
  await alice.page.locator(`.town-player-name[data-peer-id="${bobId}"]`).click();
  await alice.page.locator('[data-town-party="inspect"]').click();
  await alice.page.locator("#inspect:not(.hidden)").waitFor({timeout:1000});
  await alice.page.locator("#ins-close").click();
  await alice.page.locator("#inspect").waitFor({state:"hidden"});
  assert.equal(await alice.page.locator("#chat-log .system").filter({hasText:"沒有回應"}).count(), 0);
  report.inspectOtherPlayersEquipment = true;
  await alice.page.locator(`.town-player-name[data-peer-id="${bobId}"]`).click();
  await alice.page.locator('[data-town-party="whisper"]').click();
  await alice.page.locator("#chat-tabs .general").click();
  await alice.page.locator("#chat-input").fill('/w ""');
  await alice.page.locator("#chat-input").press("Enter");
  await alice.page.locator("#chat-emote").click();
  await alice.page.locator("#emote-panel .emote-cell").first().click();
  await alice.page.locator("#chat-log .system").getByText("請先點玩家名字選擇密語對象。",{exact:true}).waitFor();
  report.hiddenRecipientNeverUsed = true;
  await alice.page.locator(`.town-player-name[data-peer-id="${bobId}"]`).click();
  await alice.page.locator('[data-town-party="whisper"]').click();
  await alice.page.waitForTimeout(1000);
  await alice.page.locator("#chat-emote").click();
  await alice.page.locator("#emote-panel .emote-cell").first().click();
  await alice.page.locator("#chat-log .whisper.self").filter({hasText:"/!"}).waitFor();
  assert.equal(await bob.page.evaluate(()=>window.__townHarness.lobby().emotes.length),0,"private emotes must not become public world effects");
  report.privateEmotesStayPrivate = true;
  await alice.page.screenshot({path:fileURLToPath(new URL("whisper-desktop.png",results)),animations:"disabled"});
  await alice.page.locator("#chat-tabs .general").click();
  await bob.page.locator("#chat-tabs .general").click();
  assert.equal(await alice.page.locator("#chat-input").inputValue(),"","switching to General removes the private recipient prefix");
  await alice.page.locator("#chat-emote").click();
  await alice.page.locator("#emote-panel .emote-cell").first().click();
  await bob.page.waitForFunction(() => window.__townHarness.lobby().emotes.length > 0);
  report.nativeEmotes = true;
  await alice.page.screenshot({ path: fileURLToPath(new URL("desktop.png", results)), animations: "disabled" });
  await bob.page.screenshot({ path: fileURLToPath(new URL("second-player.png", results)) });
  await alice.page.setViewportSize({ width: 800, height: 540 });
  await alice.page.screenshot({ path: fileURLToPath(new URL("user-800.png", results)), animations: "disabled" });
  await alice.page.setViewportSize({ width: 1280, height: 900 });
  await alice.page.waitForTimeout(1000);
  const hostile = "<img src=x onerror=window.__townXss=true>";
  await alice.page.locator("#chat-input").fill(hostile);
  await alice.page.locator("#chat-input").press("Enter");
  await bob.page.getByRole("log").getByText(hostile, { exact: false }).waitFor();
  assert.equal(await bob.page.evaluate(() => !!window.__townXss), false);
  assert.equal(await bob.page.locator("#chat-log img").count(), 0);
  report.chatTextSafety = true;
  await bob.context.close();
  await alice.page.locator('#south-gate-town[data-players="2"]').waitFor({ timeout: 30000 });
  await alice.page.locator("#chat-input").fill('/r 離開後不可誤送');
  await alice.page.locator("#chat-input").press("Enter");
  await alice.page.waitForFunction(()=>document.querySelector('#chat-input').value==='/r 離開後不可誤送');
  assert.equal(await eve.page.locator("#chat-log .whisper").count(),0);
  report.offlineReplyPreservesDraft = true;
  await eve.context.close();
  await alice.page.locator('#south-gate-town[data-players="1"]').waitFor({ timeout: 30000 });
  const mobile = await participant("後到的冒險者", true, "m", 0, false, true);
  await mobile.page.locator('#town-character').tap();
  await mobile.page.locator('#charpanel:not(.hidden)').waitFor();
  await mobile.page.screenshot({path:fileURLToPath(new URL('character-panel-touch.png',results)),animations:'disabled'});
  await mobile.page.locator('#cp-back').tap();
  await mobile.page.locator('#south-gate-town[data-connection="online"]').waitFor();
  report.touchCharacterPanel=true;
  await mobile.page.locator('#south-gate-town[data-players="2"]').waitFor({ timeout: 30000 });
  await mobile.page.waitForFunction(pose => {
    const other = window.__townHarness.lobby().others.get(pose.id); return other?.player && Math.hypot(other.x - pose.x, other.y - pose.y) < 3;
  }, pose, { timeout: 20000 });
  report.lateJoinPosition = true;
  await mobile.context.setOffline(true);
  await mobile.page.locator('#south-gate-town[data-connection="reconnecting"]').waitFor({ timeout: 10000 });
  assert.equal(await mobile.page.locator("#chat-input").isEnabled(),false);
  // Presence cleanup is server-timed. Test the browser's recovery directly,
  // without assuming a fixed deadline for the remote server's leave event.
  await mobile.page.waitForTimeout(500);
  await mobile.context.setOffline(false);
  await mobile.page.locator('#south-gate-town[data-connection="online"][data-players="2"]').waitFor({ timeout: 30000 });
  await alice.page.locator('#south-gate-town[data-players="2"]').waitFor({ timeout: 15000 });
  report.reconnection = true;
  await alice.page.locator("#chat-tabs .general").click();
  await mobile.page.locator("#chat-input").fill("手機也到南門了！");
  await mobile.page.locator("#chat-input").press("Enter");
  await alice.page.getByRole("log").getByText("手機也到南門了！", { exact: false }).waitFor();
  await mobile.page.getByRole("log").getByText("手機也到南門了！", { exact: false }).waitFor();
  await mobile.page.locator("#chat-input").fill('/w "南門測試甲" 手機重連後密語');
  await mobile.page.locator("#chat-input").press("Enter");
  await alice.page.locator("#chat-tabs .whisper.new").waitFor();
  await alice.page.locator("#chat-tabs .whisper").click();
  await alice.page.locator("#chat-log .whisper:not(.self)").filter({hasText:"手機重連後密語"}).waitFor();
  await alice.page.locator("#chat-input").fill('/r 手機密語回覆');
  await alice.page.locator("#chat-input").press("Enter");
  await mobile.page.locator("#chat-log .whisper:not(.self)").filter({hasText:"手機密語回覆"}).waitFor();
  report.privateAfterReconnect = true;
  const mobileChat = await mobile.page.locator("#lobby-chat").boundingBox();
  const mobileMap = await mobile.page.locator(".town-minimap").boundingBox();
  assert.ok(mobileChat.y >= mobileMap.y + mobileMap.height + 8, "mobile chat must not sit behind the minimap");
  assert.ok(mobileChat.x >= 0 && mobileChat.x + mobileChat.width <= 390 && mobileChat.y + mobileChat.height <= 844, "mobile native controls must fit the viewport");
  await mobile.page.screenshot({ path: fileURLToPath(new URL("mobile.png", results)), animations: "disabled" });
  assert.equal(await mobile.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  report.boundary = await alice.page.evaluate(() => {
    const { lobby: get, app } = window.__townHarness, lobby = get();
    app.ticker.stop();
    for (const key of ["w", "d", "s", "a"]) {
      lobby.keys.add(key);
      for (let i = 0; i < 700; i++) {
        lobby.tick(0.05);
        if (!lobby.walk.walkable(lobby.player.x, lobby.player.y)) throw new Error("Player escaped bounded collision mask");
      }
      lobby.keys.clear(); lobby.tick(0.016);
    }
    const pose = { x: lobby.player.x, y: lobby.player.y };
    app.ticker.start(); return pose;
  });
  await mobile.page.locator("#town-exit").click();
  await mobile.page.locator("#charselect:not(.hidden)").waitFor();
  await alice.page.locator('#south-gate-town[data-players="1"]').waitFor({ timeout: 15000 });
  report.leave = true;
  assert.equal(await mobile.page.locator("#btn-play").textContent(),"進入南門組隊聊天");
  await mobile.page.locator(".phone-toolbar #pb-exit").tap();
  await mobile.page.locator("#sp-play").click();
  await mobile.page.locator("#charselect:not(.hidden)").waitFor();
  assert.equal(await mobile.page.locator("#btn-town").isVisible(),true);
  await mobile.page.locator("#btn-play").click();
  await mobile.page.waitForFunction(()=>window.__townHarness.lobby()?.map.name==='prontera_plaza');
  await mobile.page.locator("#loading").waitFor({state:"hidden",timeout:120000});
  const mobileCharacter=await mobile.page.evaluate(()=>window.__townHarness.active());
  await mobile.page.screenshot({path:fileURLToPath(new URL("plaza-entry-mobile.png",results)),animations:"disabled"});
  await mobile.page.locator("#lobby-town").click();
  await mobile.page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:120000});
  assert.deepEqual(await mobile.page.evaluate(()=>window.__townHarness.active()),mobileCharacter);
  await mobile.page.locator("#town-exit").click();
  await mobile.page.waitForFunction(()=>window.__townHarness.lobby()?.map.name==='prontera_plaza');
  assert.deepEqual(await mobile.page.evaluate(()=>window.__townHarness.active()),mobileCharacter);
  report.mobilePlazaShortcut=true;
  await alice.page.locator("#town-exit").click();
  await alice.page.locator("#charselect:not(.hidden)").waitFor();
  assert.equal(await alice.page.locator("#btn-play").textContent(),"進入南門組隊聊天");
  await alice.page.locator("#pb-exit").click();
  await alice.page.locator("#sp-play").click();
  await alice.page.locator("#charselect:not(.hidden)").waitFor();
  assert.equal(await alice.page.locator("#btn-town").isVisible(),true);
  assert.notEqual(await alice.page.locator("#btn-play").textContent(),"進入南門組隊聊天");
  report.splashTownShortcut=true;
  report.normalStartRestored=true;
  await alice.page.locator("#btn-play").click();
  await alice.page.waitForFunction(() => {
    const lobby = window.__townHarness.lobby();
    return lobby?.map.name === "prontera_plaza" && lobby.npcs.length > 0 && !document.body.classList.contains("in-south-gate-town");
  }, null, { timeout: 120000 });
  report.singlePlayerLobbyPreserved = true;
  await alice.page.locator("#loading").waitFor({state:"hidden",timeout:120000});
  const currentCharacter=await alice.page.evaluate(()=>window.__townHarness.active());
  report.plazaEntryLayouts=[];
  for(const [label,width,height] of [["desktop",1280,900],["compact",800,540]]){
    await alice.page.setViewportSize({width,height});
    const geometry=await alice.page.evaluate(()=>{
      const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom};};
      return{entry:rect('lobby-town'),friends:rect('lobby-friends'),actions:rect('lobby-actions'),place:rect('lobby-place')};
    });
    report.plazaEntryLayouts.push({label,...geometry});
    assert.ok(geometry.entry.right<=geometry.friends.x+1 && Math.abs(geometry.entry.y-geometry.friends.y)<1,"the shortcut sits immediately left of Friends");
    assert.ok(geometry.actions.x>=0 && geometry.actions.right<=width && geometry.actions.bottom<=height,"the whole action row fits the viewport");
    const a=geometry.actions,p=geometry.place;
    assert.ok(!(a.x<p.right&&a.right>p.x&&a.y<p.bottom&&a.bottom>p.y),"the new action row must not overlap the location sign");
    await alice.page.screenshot({path:fileURLToPath(new URL(`plaza-entry-${label}.png`,results)),animations:"disabled"});
  }
  await alice.page.setViewportSize({width:1280,height:900});
  await alice.page.locator("#lobby-town").press("Enter");
  await alice.page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:120000});
  assert.deepEqual(await alice.page.evaluate(()=>window.__townHarness.active()),currentCharacter);
  await alice.page.locator("#town-exit").click();
  await alice.page.waitForFunction(()=>window.__townHarness.lobby()?.map.name==='prontera_plaza');
  assert.deepEqual(await alice.page.evaluate(()=>window.__townHarness.active()),currentCharacter);
  report.plazaShortcutRoundTrip=true;
  assert.deepEqual(report.errors, []);
  report.ok = true;
} catch (error) {
  report.ok = false; report.failure = error.stack;
  if (browser) {
    for (const [index, context] of browser.contexts().entries()) {
      for (const page of context.pages()) {
        report.debug ??= [];
        report.debug.push(await page.evaluate(() => {
          const h=window.__townHarness,l=h?.lobby(); if(!l)return {};
          return { own: {id:l.myId,x:l.player.x,y:l.player.y,f:l.player.facingX,g:l.player.facingY,sitting:l.player.sitting},others:[...l.others.values()].map(o=>({id:o.id,x:o.x,y:o.y,player:!!o.player})),cellSize:h.cellSize };
        }).catch(()=>({})));
        await page.screenshot({ path: fileURLToPath(new URL(`failure-${index}.png`, results)) }).catch(() => {});
      }
    }
  }
  console.error(error);
  process.exitCode = 1;
} finally {
  // Some desktop-hosted browser transports finish the pages but keep close()
  // pending. Bound teardown only after every assertion and capture has finished.
  let timer;
  const closed = await Promise.race([
    Promise.resolve(browser?.close()).then(() => true, () => false),
    new Promise(resolve => { timer = setTimeout(() => resolve(false), 10000); }),
  ]);
  clearTimeout(timer);
  if (!closed) report.cleanupWarning = "Browser transport teardown timed out after completed assertions";
  server.kill("SIGKILL");
  await writeFile(new URL("report.json", results), JSON.stringify(report, null, 2));
}
process.stdout.write(JSON.stringify({ ...report, frames: report.frames?.length }, null, 2) + "\n", () => process.exit(process.exitCode ?? 0));
