import assert from 'node:assert/strict';
import {TOWN_MAP,TOWN_VERSION} from '../../ro-survivors-frontend-2026-12-02/standalone-town-protocol.js';

export async function createLegacyChatProbe(client,source,pose){
  const id=crypto.randomUUID(),messages=[];
  const channel=client.channel(source,{config:{presence:{key:id},broadcast:{ack:true,self:false}}});
  channel.on('presence',{event:'sync'},()=>{}).on('broadcast',{event:'town'},({payload})=>{
    if(payload?.kind==='chat'&&channel.presenceState()[payload.id])messages.push(payload);
  });
  await new Promise(resolve=>channel.subscribe(status=>{if(status==='SUBSCRIBED')resolve();}));
  await channel.track({v:TOWN_VERSION,map:TOWN_MAP,id,name:'舊版測試角色',look:{job:'swordsman',gender:'m',hair:1,equip:{}},motion:{type:'stop',x:pose.x,y:pose.y,f:0,seq:0,at:Date.now()}});
  return {id,messages,async say(text){const messageId=crypto.randomUUID();await channel.send({type:'broadcast',event:'town',payload:{v:1,map:TOWN_MAP,id,kind:'chat',payload:{channel:'general',text,messageId}}});return messageId;},
    async move(){for(let seq=9000;seq<9020;seq++)await channel.send({type:'broadcast',event:'town',payload:{v:1,map:TOWN_MAP,id,kind:'motion',payload:{type:'stop',...pose,f:0,seq,at:Date.now()}}});},
    async close(){await client.removeAllChannels();client.realtime.disconnect();},
  };
}

export async function runPartyPublicChatChecks({people,observer,legacy,stopRelay,startRelay,report,results}){
  const first=people[0],guards=[];
  for(const person of people)guards.push(await person.page.evaluate(()=>{const w=window.__partyTest.world(),old={god:w.god};w.god=true;w.__publicChatSpawn=w.spawn;w.spawn=()=>{};return old;}));
  try{
  for(const person of people)person.inBattle=true;
  await observer.page.waitForFunction(()=>document.querySelector('#south-gate-town')?.dataset.players==='2');
  assert.equal(await observer.page.locator('.town-player-name').count(),1,'only the legacy probe remains in town; no party avatars or relay bot');
  for(const person of people)await person.page.locator('#chat-tabs .general').click();
  for(const person of people)await person.page.waitForFunction(()=>!document.querySelector('#chat-input').disabled);
  await legacy.say('舊版南門發話驗證');
  for(const person of [...people,observer])await person.page.locator('#chat-log .chat-line.general').filter({hasText:'舊版南門發話驗證'}).waitFor();
  await first.page.locator('#chat-tabs .party').click();await first.page.locator('#chat-input').fill('組字中的私密草稿');
  await first.page.locator('#chat-input').dispatchEvent('compositionstart');await first.page.locator('#chat-tabs .general').click();
  assert.equal(await first.page.locator('#chat-tabs .party.on').count(),1,'IME composition must not move a private draft into public chat');
  await first.page.locator('#chat-input').dispatchEvent('compositionend');await first.page.locator('#chat-input').fill('隊伍私密草稿');
  await first.page.locator('#chat-tabs .general').click();assert.equal(await first.page.locator('#chat-input').inputValue(),'');
  await first.page.locator('#chat-input').fill('出團公開發話驗證');await first.page.locator('#chat-input').press('Enter');
  for(const person of [...people,observer])await person.page.locator('#chat-log .chat-line.general').filter({hasText:'出團公開發話驗證'}).waitFor();
  for(const person of [...people,observer])assert.equal(await person.page.locator('#chat-log .chat-line.general').filter({hasText:'出團公開發話驗證'}).count(),1);
  assert.equal(legacy.messages.some(message=>message.payload.text==='出團公開發話驗證'),false);
  await first.page.locator('#chat-tabs .party').click();assert.equal(await first.page.locator('#chat-input').inputValue(),'隊伍私密草稿');
  await first.page.waitForTimeout(1000);await first.page.locator('#chat-input').press('Enter');
  for(const person of people)await person.page.locator('#chat-tabs .party').click();
  for(const person of people)await person.page.locator('#chat-log .chat-line.party').filter({hasText:'隊伍私密草稿'}).waitFor();
  assert.equal(await observer.page.locator('#chat-log .chat-line').filter({hasText:'隊伍私密草稿'}).count(),0);
  assert.equal(legacy.messages.some(message=>message.payload.text.includes('隊伍私密草稿')),false);
  await observer.page.locator('#chat-input').fill('新版南門發話驗證');await observer.page.locator('#chat-input').press('Enter');
  for(const person of people)await person.page.locator('#chat-tabs .general').click();
  for(const person of people)await person.page.locator('#chat-log .chat-line.general').filter({hasText:'新版南門發話驗證'}).waitFor();
  await observer.page.waitForTimeout(200);
  assert.equal(legacy.messages.some(message=>message.payload.text==='新版南門發話驗證'),true);
  assert.equal(await observer.page.locator('#chat-log .chat-line.general').filter({hasText:'新版南門發話驗證'}).count(),1);
  await legacy.move();await first.page.waitForTimeout(200);
  for(const person of people)assert.equal(person.receivedTownMotion??0,0,'battle clients must not receive the legacy motion topic');
  report.publicChatCompatibility={legacyToNew:true,newTownToLegacy:true,battleToNewOnly:true,noRelayAvatar:true,noTownMotionInBattle:true,separateDrafts:true};
  await first.page.evaluate(()=>new Promise(resolve=>{window.__holdPartyReconnect=true;const ws=window.__partyTestSocket;ws.addEventListener('close',resolve,{once:true});ws.close(4000,'party-only outage fixture');}));
  await first.page.waitForFunction(()=>window.__partyTest.world().state==='partywait');
  await first.page.locator('#chat-tabs .general').click();assert.equal(await first.page.locator('#chat-input').isEnabled(),true);
  await first.page.waitForTimeout(1000);await first.page.locator('#chat-input').fill('隊伍斷線仍可南門發話');await first.page.locator('#chat-input').press('Enter');
  await observer.page.locator('#chat-log .chat-line.general').filter({hasText:'隊伍斷線仍可南門發話'}).waitFor();
  await first.page.evaluate(()=>{window.__holdPartyReconnect=false;window.dispatchEvent(new Event('online'));});
  await first.page.waitForFunction(()=>window.__partyTest.world().state==='playing');report.publicChatSurvivesPartyDisconnect=true;
  if(stopRelay&&startRelay){
    await stopRelay();await first.page.waitForFunction(()=>document.querySelector('#chat-input').disabled);
    await first.page.locator('#chat-tabs .party').click();assert.equal(await first.page.locator('#chat-input').isEnabled(),true);
    await first.page.locator('#chat-input').fill('轉送中斷仍可隊聊');await first.page.locator('#chat-input').press('Enter');
    await people[1].page.locator('#chat-tabs .party').click();await people[1].page.locator('#chat-log .chat-line.party').filter({hasText:'轉送中斷仍可隊聊'}).waitFor();
    await startRelay();await first.page.locator('#chat-tabs .general').click();await first.page.waitForFunction(()=>!document.querySelector('#chat-input').disabled);
    await first.page.locator('#chat-input').fill('轉送恢復後發話');await first.page.locator('#chat-input').press('Enter');
    await observer.page.locator('#chat-log .chat-line.general').filter({hasText:'轉送恢復後發話'}).waitFor();
    report.publicChatRelayRecovery=true;
  }
  if(results){
    const {fileURLToPath}=await import('node:url');
    for(const [label,person]of [['desktop',first],['mobile',people[2]]]){
      await person.page.locator('#chat-tabs .general').click();await person.page.screenshot({path:fileURLToPath(new URL(`public-chat-${label}.png`,results)),animations:'disabled'});
    }
    const mobile=people[2];await mobile.page.setViewportSize({width:844,height:390});await mobile.page.waitForTimeout(200);
    const box=await mobile.page.locator('#lobby-chat').boundingBox();assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=844&&box.y+box.height<=390);
    const toggle=await mobile.page.locator('#chat-toggle').boundingBox(),skills=await mobile.page.locator('#skillbar').boundingBox();
    assert.ok(toggle.x>=box.x && toggle.x+toggle.width<=box.x+box.width && Math.abs(toggle.y-box.y)<2 &&
      box.x+box.width<=skills.x,'landscape collapse button stays in the chat header, clear of the skill bar');
    await mobile.page.screenshot({path:fileURLToPath(new URL('public-chat-landscape.png',results)),animations:'disabled'});await mobile.page.setViewportSize({width:390,height:844});
  }
  for(const person of people){await person.page.locator('#chat-tabs .party').click();await person.page.locator('#chat-input').blur();}
  }finally{for(const [index,person]of people.entries())await person.page.evaluate(old=>{const w=window.__partyTest.world();if(w){w.god=old.god;w.spawn=w.__publicChatSpawn;delete w.__publicChatSpawn;}},guards[index]);}
  console.log('Public chat passed: legacy inbound, new bidirectional chat, no public leakage of party drafts, no town motion or relay avatar, relay recovery');
}
