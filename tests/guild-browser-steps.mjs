import assert from "node:assert/strict";

async function submitLogin(page,account) {
  const cloud = page.locator("#cloud-save");
  await page.locator("#game-guild").getByRole("button",{name:"前往登入"}).click();
  await cloud.locator('input[name="email"]').fill(account.email);
  await cloud.locator('input[name="password"]').fill("fixture-password");
  await cloud.locator('input[name="password"]').press("Enter");
}

async function login(page,account) {
  await submitLogin(page,account);
  await page.locator("#game-guild[open]").waitFor();
  assert.ok(await page.locator("#cloud-save").isHidden());
  assert.ok(await page.locator("#game-friends").isHidden());
}

async function verifyFirstLogin(url,device,novice) {
  const page = await device(url,{width:1280,height:900});
  await page.locator("#btn-create").click();
  await page.locator("#cc-name").fill("GuildNovice");
  await page.locator("#cc-ok").click();
  await page.locator("#btn-town").click();
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});
  await page.locator("#loading").waitFor({state:"hidden"});
  await page.setViewportSize({width:390,height:740});
  await page.locator("#town-guild").click();
  const guild=page.locator("#game-guild");
  const cloud=page.locator("#cloud-save");
  const setup=guild.getByRole("button",{name:"設定玩家 ID"});
  await login(page,novice);
  await setup.click();
  await cloud.getByRole("button",{name:"取消",exact:true}).click();
  await setup.click();
  const id=cloud.locator('input[name="playerId"]');
  await id.fill("alice_hero");
  await id.press("Enter");
  await cloud.getByText(/這個玩家 ID 已有人使用/).waitFor();
  assert.ok(await guild.isHidden());
  await id.fill("guild_new");
  await id.press("Enter");
  await guild.getByText("加入公會",{exact:true}).waitFor();
  assert.ok(await cloud.isHidden());
  assert.ok(await page.locator("#game-friends").isHidden());
  await page.locator("#town-player-id").getByText(/guild_new/).waitFor();
  await guild.getByRole("button",{name:"創會教學"}).click();
  await guild.getByRole("button",{name:"完成並領取"}).click();
  await guild.getByText("華麗金屬 × 1").waitFor();
  await page.context().close();
  console.log("Guest sign-in, cancelled ID setup, duplicate ID and guild return in South Gate passed.");
}

// The earlier player-ID test saved NewHero for this account. Signing in from
// a different guest character must keep the conflict choice ahead of Guild.
async function verifyGuildConflict(url,device,account) {
  const page=await device(url,{width:1280,height:900});
  await page.locator("#btn-create").click();
  await page.locator("#cc-name").fill("LocalHero");
  await page.locator("#cc-ok").click();
  await page.locator("#btn-play").click();
  await page.locator("#lobby-guild").click({timeout:60000});
  const cloud=page.locator("#cloud-save");
  const guild=page.locator("#game-guild");
  await submitLogin(page,account);
  await cloud.getByText(/本機和雲端進度不同/).first().waitFor({timeout:12000});
  assert.ok(await guild.isHidden());
  assert.ok(await page.locator("#charselect").isVisible());
  await cloud.getByRole("button",{name:"還原雲端備份"}).click();
  await cloud.getByRole("button",{name:"備份並還原"}).click();
  await guild.getByText("加入公會",{exact:true}).waitFor();
  await guild.getByRole("button",{name:"關閉"}).click();
  await page.locator("#slot-info .n").getByText("NewHero").waitFor();
  await page.context().close();
  console.log("Plaza guild login preserved the save conflict and returned after explicit restore.");
}

export async function verifyGuilds({url,device,alice,bob,novice,newcomer,recruit,town,room,war,guildDB}) {
  await verifyFirstLogin(url,device,novice);
  await verifyGuildConflict(url,device,newcomer);
  const enter = async account => {
    const p = await device(url,{width:1280,height:900},!!war&&account===bob);
    p.setDefaultTimeout(9000);
    await p.locator("#save-guild").click();
    await login(p,account);
    await p.getByText("華麗金屬 × 0").waitFor();
    await p.locator("#guild-close").click();
    await p.locator("#btn-create").click();
    if(war&&account===bob)await p.locator("#cc-jobs .job-btn").nth(1).click();
    await p.locator("#cc-name").fill(account===recruit?"FreeHero":war&&account===bob?"WarMage":"SameHero");
    await p.locator("#cc-ok").click();
    await p.locator("#btn-town").click();
    await p.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});
    await p.locator("#loading").waitFor({state:"hidden"});
    return p;
  };
  const [a,b]=await Promise.all([enter(alice),enter(bob)]);
  const guild=p=>p.locator("#game-guild");
  const invite=p=>p.locator('#player-menu [data-town-party="guild"]');
  const closeMenu=p=>p.locator('[data-town-party="close"]').click();
  const click=(p,label)=>guild(p).getByRole("button",{name:label,exact:true}).click();
  const screen=async(p,name)=>{
    assert.ok(await guild(p).evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    if(process.env.GUILD_SCREENSHOTS) await p.screenshot({path:process.env.GUILD_SCREENSHOTS+"/"+name+".png"});
  };
  try {
    await b.setViewportSize({width:390,height:740});
    await a.locator(".town-player-name").click();
    assert.equal(await a.locator(".guild-tag").count(),0,"guildless players have no guild line");
    assert.equal(await invite(a).count(),0,"a guildless player cannot recruit");
    await closeMenu(a);
    assert.equal(await a.locator("#town-guild-chat").count(),0);
    await a.locator("#chat-input").fill("無會籍不可公開");
    await a.locator("#chat-input").press("Alt+Enter");
    await a.locator("#chat-log").getByText("請先加入公會。").waitFor();
    assert.equal(await a.locator("#chat-input").inputValue(),"$無會籍不可公開");
    await a.locator("#chat-input").press("Enter");
    assert.ok(!JSON.stringify(town.packets).includes("無會籍不可公開"));
    await a.locator("#chat-input").fill("");
    await a.locator("#chat-input").blur();
    await a.keyboard.press("Alt+g");
    await click(a,"創會教學");
    await click(a,"完成並領取");
    await guild(a).getByText("華麗金屬 × 1").waitFor();
    await click(a,"關閉");
    await a.locator("#chat-input").fill('/guild "星光旅團"');
    await a.locator("#chat-input").press("Enter");
    await guild(a).getByPlaceholder(/公會名稱（/).waitFor();
    assert.equal(await guild(a).getByPlaceholder(/公會名稱（/).inputValue(),"星光旅團");
    await screen(a,"create");
    await click(a,"緋紅王冠");
    assert.ok(!JSON.stringify(town.packets).includes("/guild"));
    await click(a,"建立公會");
    await click(a,"確認創立");
    await guild(a).getByText("星光旅團",{exact:true}).waitFor();
    await screen(a,"guild");
    if(war) {
      const {verifyWar}=await import("./guild-war-browser-steps.mjs");
      return await verifyWar({a,b,alice,bob,guildDB,war,click,guild,screen});
    }
    assert.equal(await guild(a).locator('input[type="checkbox"]').count(),0,"no nameplate toggle for leaders");
    await click(a,"關閉");
    for (const label of [a.locator(".lobby-name.self"), b.locator(".town-player-name")]) {
      await label.getByText("星光旅團 [會長]",{exact:true}).waitFor();
      assert.ok(await label.evaluate(node => {
        const bounds = text => {
          const range = document.createRange();
          range.selectNodeContents(text);
          return range.getBoundingClientRect();
        };
        const name = bounds(node.firstChild);
        const guild = bounds(node.querySelector(".guild-name"));
        const title = bounds(node.querySelector(".guild-tag").lastChild);
        const crest = node.querySelector(".guild-crest");
        const slot = crest.getBoundingClientRect();
        const shield = crest.querySelector("path").getBoundingClientRect();
        return slot.width === 20 && slot.height === 20 &&
          Math.abs(shield.width - 20) < .01 && Math.abs(shield.height - 20) < .01 &&
          Math.abs(name.left - shield.right - 4) < .01 && Math.abs(guild.left - shield.right - 4) < .01 &&
          guild.top > name.top &&
          Math.abs(guild.top - title.top) < 1 && title.left > guild.right;
      }), "a 20px crest sits 4px left of both the name and the guild [role] line");
    }
    await screen(a,"nameplate");
    await screen(b,"nameplate-mobile");
    // A background tab can return with an expired play lease while its
    // independent South Gate connection is still publishing Presence.
    const peerId=await b.locator(".town-player-name").getAttribute("data-peer-id");
    const presenceOfLeader=()=>town.presence(room).find(p=>p.id===peerId);
    const originalBadge=presenceOfLeader().guild;
    assert.ok(presenceOfLeader().friendContact);
    await a.evaluate(()=>{
      const now=Date.now;
      Object.defineProperty(navigator,"onLine",{configurable:true,value:false});
      try {
        Date.now=()=>now()+61000;
        document.dispatchEvent(new Event("visibilitychange"));
      } finally { Date.now=now; }
    });
    await a.locator("#cloud-device[open]").waitFor();
    await a.locator("#town-guild-chat").waitFor({state:"detached"});
    for(let i=0;i<100&&presenceOfLeader()?.friendContact;i++)await b.waitForTimeout(30);
    assert.equal(presenceOfLeader()?.friendContact,undefined);
    assert.deepEqual(presenceOfLeader()?.guild,originalBadge);
    assert.equal(presenceOfLeader().guildInvites,undefined);
    for(const label of [a.locator(".lobby-name.self"),b.locator(".town-player-name")]){
      assert.equal(await label.locator(".guild-tag").textContent(),"星光旅團 [會長]");
      assert.ok(await label.locator(".guild-crest").isVisible());
    }
    await screen(b,"nameplate-idle");
    await a.evaluate(()=>{
      delete navigator.onLine;
      window.dispatchEvent(new Event("online"));
    });
    await a.locator("#cloud-device").waitFor({state:"hidden"});
    await a.locator("#town-guild-chat").waitFor();
    console.log("Idle guild name and crest survived lease loss for both players while private guild chat closed.");
    await a.locator(".town-player-name").click();
    assert.equal(await invite(a).textContent(),"邀請入會");
    if(process.env.GUILD_SCREENSHOTS) await a.locator("#player-menu").screenshot({animations:"disabled",path:process.env.GUILD_SCREENSHOTS+"/player-menu.png"});
    await invite(a).click();
    await click(a,"送出邀請");
    await b.locator("#town-guild[data-unread]").waitFor();
    await b.locator("#town-guild").click();
    await screen(b,"invite");
    await click(a,"關閉");
    await a.locator(".town-player-name").click();
    await invite(a).waitFor();
    await click(b,"接受");
    await guild(b).getByText("星光旅團",{exact:true}).waitFor();
    await screen(b,"member");
    await invite(a).waitFor({state:"detached"});
    assert.ok(await a.locator("#player-menu").isVisible(),"joining updates an open menu");
    assert.equal(await guild(b).locator('input[type="checkbox"]').count(),0,"no nameplate toggle for members");
    await b.locator(".lobby-name.self .guild-tag").filter({hasText:"星光旅團 [會員]"}).waitFor();
    await a.locator(".town-player-name .guild-tag").filter({hasText:"星光旅團 [會員]"}).waitFor();
    await a.locator("#player-menu").getByText("星光旅團 [會員]",{exact:true}).waitFor();
    if(process.env.GUILD_SCREENSHOTS) await a.locator("#player-menu").screenshot({animations:"disabled",path:process.env.GUILD_SCREENSHOTS+"/member-menu.png"});
    await closeMenu(a);
    await a.locator("#town-guild").click();
    await click(b,"關閉");
    const c=await enter(recruit);
    await b.locator(".town-player-name").filter({hasText:"FreeHero"}).press("Enter");
    await b.locator("#player-menu").waitFor();
    assert.equal(await invite(b).count(),0,"a regular member cannot recruit a guildless player");
    await click(a,"職位");
    const officer = guild(a).locator(".guild-role").nth(1);
    await officer.getByRole("textbox").fill("新人教官");
    await officer.getByRole("button").click();
    await guild(a).getByText("已儲存職稱與權限。").waitFor();
    await click(a,"成員");
    const person=guild(a).locator(".guild-member").filter({hasText:bob.handle});
    await person.locator("summary").click();
    await person.locator("select").selectOption("1");
    await person.getByText("指派").click();
    await invite(b).waitFor();
    await closeMenu(b);
    await c.context().close();
    await b.locator("#town-guild").click();
    await guild(b).getByText(/我的職位.*新人教官/).waitFor();
    await a.locator(".town-player-name .guild-tag").filter({hasText:"星光旅團 [新人教官]"}).waitFor();
    assert.equal(await b.locator(".lobby-name.self .guild-tag").textContent(),"星光旅團 [新人教官]");
    assert.deepEqual(await a.locator("#guild-tabs button").allTextContents(),["情報","成員","職位","公告"]);
    await click(a,"公告");
    await guild(a).getByPlaceholder(/公告內容/).fill("今晚八點集合");
    await click(a,"儲存公告");
    await guild(a).locator(".guild-notice").filter({hasText:"今晚八點集合"}).waitFor();
    await click(b,"公告");
    await guild(b).locator(".guild-notice").filter({hasText:"今晚八點集合"}).waitFor();
    await click(a,"關閉");
    await click(b,"關閉");
    const input=p=>p.locator("#chat-input"), tab=p=>p.locator("#town-guild-chat");
    const line=(p,text)=>p.locator("#chat-log .chat-line.guild").filter({hasText:text});
    await input(a).fill("一般草稿");
    await tab(a).click();
    assert.ok(await guild(a).isHidden());
    assert.equal(await a.locator("#chat-channel").textContent(),"公會");
    assert.equal(await input(a).inputValue(),"");
    const note="只有公會可見 <b>今晚出團</b>";
    await input(a).fill(note);
    await input(a).dispatchEvent("compositionstart");
    await a.locator("#chat-form").dispatchEvent("submit");
    await input(a).press("Tab");
    assert.equal(await input(a).inputValue(),note);
    await input(a).dispatchEvent("compositionend");
    await a.locator("#chat-tabs .general").click();
    assert.equal(await input(a).inputValue(),"一般草稿");
    await tab(a).click();
    assert.equal(await input(a).inputValue(),note);
    await input(a).press("Enter");
    await line(a,note).waitFor();
    await b.locator("#town-guild-chat.new").waitFor();
    assert.equal(await line(b,note).count(),0);
    assert.equal(await b.locator("#town-guild[data-unread]").count(),0);
    await tab(b).click();
    await line(b,note).waitFor();
    assert.equal(await b.locator("#town-guild-chat.new").count(),0);
    assert.ok(await guild(b).isHidden());
    await screen(b,"chat");
    await b.locator("#chat-tabs .general").click();
    await input(b).fill("快捷公會回覆");
    await input(b).press("Alt+Enter");
    await line(a,"快捷公會回覆").waitFor();
    assert.equal(await b.locator("#chat-tabs .general.on").count(),1);
    assert.equal(await input(b).inputValue(),"");
    await input(b).fill("$前綴公會回覆");
    await input(b).press("Enter");
    await line(a,"前綴公會回覆").waitFor();
    await tab(b).click();
    assert.equal(await line(b,note).count(),1);
    await b.route("**/rpc/ro_guild_action", route => route.fulfill({status:429,json:{code:"PT429",message:"wait"}}), {times:1});
    await input(b).fill("傳送失敗的公會草稿");
    await input(b).press("Enter");
    await b.locator("#chat-log").getByText("操作太快，請稍候再試。").waitFor();
    assert.equal(await input(b).inputValue(),"傳送失敗的公會草稿");
    await b.locator("#chat-tabs .general").click();
    assert.equal(await input(b).inputValue(),"");
    await tab(b).click();
    assert.equal(await input(b).inputValue(),"傳送失敗的公會草稿");
    await input(b).fill("退會後不可公開的草稿");
    for (const text of [note,"快捷公會回覆","前綴公會回覆"]) assert.ok(!JSON.stringify(town.packets).includes(text));
    const presence=JSON.stringify(town.presence(room));
    for(const actor of [alice,bob]) for(const secret of [actor.id,actor.handle,actor.email,actor.token]) assert.ok(!presence.includes(secret));
    await a.locator("#town-guild").click();
    await click(a,"成員");
    await person.locator("summary").click();
    await person.getByText("移除",{exact:true}).click();
    await click(a,"確認移除");
    await tab(b).waitFor({state:"detached"});
    assert.equal(await line(b,note).count(),0);
    assert.equal(await input(b).inputValue(),"");
    await b.locator("#chat-tabs .general.on").waitFor();
    await b.locator("#town-guild").click();
    await guild(b).getByText("加入公會",{exact:true}).waitFor();
    await a.locator(".town-player-name .guild-tag").waitFor({state:"detached"});
    assert.equal(await b.locator(".lobby-name.self .guild-tag").count(),0);
    await guild(b).getByPlaceholder("完整公會名稱").fill("星光旅團");
    await click(b,"申請加入");
    await click(a,"接受");
    await guild(b).getByText("星光旅團",{exact:true}).waitFor();
    await a.locator(".town-player-name .guild-tag").filter({hasText:"星光旅團 [會員]"}).waitFor();
    await click(b,"關閉");
    await tab(b).click();
    assert.equal(await b.locator("#chat-log .guild").count(),0,"rejoining clears all earlier messages");
    assert.equal(await input(b).inputValue(),"");
    await b.locator("#town-guild").click();
    await person.locator("summary").click();
    await person.getByText("移交會長",{exact:true}).click();
    await click(a,"確認移交");
    await a.locator(".town-player-name .guild-tag").filter({hasText:"星光旅團 [會長]"}).waitFor();
    await click(a,"情報");
    await click(a,"退出公會");
    await click(a,"確認退出");
    await b.locator(".town-player-name .guild-tag").waitFor({state:"detached"});
    await click(b,"情報");
    await guild(b).locator("summary").filter({hasText:"解散公會"}).click();
    await guild(b).getByPlaceholder("輸入完整公會名稱").fill("星光旅團");
    await click(b,"解散");
    await click(b,"確認解散");
    await guild(b).getByText("華麗金屬 × 0").waitFor();
    await a.locator(".town-player-name .guild-tag").waitFor({state:"detached"});
    assert.equal(await b.locator(".lobby-name.self .guild-tag").count(),0);
    console.log("Guild creation, town crest, invite, rank change, private chat, revocation, application, transfer and dissolution passed.");
  } catch (error) {
    for(const p of [a,b]) {
      console.error(await guild(p).textContent());
      if(process.env.GUILD_SCREENSHOTS) await p.screenshot({path:process.env.GUILD_SCREENSHOTS+(a===p?"/a.png":"/b.png")});
    }
    throw error;
  }
}
