import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import {createPartyServer} from '../server/party-server.mjs';
import {createPvpCharacterSnapshots,PVP_CHARACTER_SNAPSHOT_KEY} from '../ro-survivors-frontend-2026-12-02/standalone-pvp-character.js';
import {PVP_ELIMINATION_DELAY_MS,PVP_CAPABILITY,forwardedPvpMonster,pvpRules,pvpRulesName} from '../ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js';
const caps=[PVP_CAPABILITY,'pvp','pvp-build-v1','pvp-preparation-v1','pvp-1v1-v1','pvp-character-v1'];
const profile=name=>({name,look:{job:'mage',gender:'m',equip:{}}});
const wait=async predicate=>{for(let i=0;i<200;i++){const result=predicate();if(result)return result;await new Promise(r=>setTimeout(r,10));}throw Error('Missing server event');};
async function fixture(t,{teamSize=1,pvpRules='character'}={}){
 let time=1000000;const app=createPartyServer({now:()=>time}),base=await app.listen();t.after(()=>app.close());
 const request=async(path,body)=>{const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({v:2,capabilities:caps,...body})});return {status:r.status,...await r.json()};};
 const owner=await request('/rooms',{mode:'pvp',teamSize,pvpRules,profile:profile('出戰甲')}),credentials=[owner];assert.equal(owner.status,201);
 for(let i=1;i<teamSize*2;i++)credentials.push(await request(`/rooms/${owner.code}/join`,{profile:profile('出戰'+i)}));
 const peers=[];
 for(const c of credentials){
  const ws=new WebSocket(base.replace('http:','ws:')+'/socket',{origin:'http://127.0.0.1'}),messages=[];ws.on('message',raw=>messages.push(JSON.parse(raw)));await new Promise(r=>ws.once('open',r));
  const peer={mid:c.mid,ws,messages,send:p=>ws.send(JSON.stringify(p)),wait:pred=>wait(()=>messages.find(pred))};
  peer.send({t:'hello',v:2,code:c.code,mid:c.mid,token:c.token,capabilities:caps});await peer.wait(p=>p.t==='welcome');peers.push(peer);
 }
 const barrier=async peer=>{const at=Math.random();peer.send({t:'ping',at});await peer.wait(p=>p.t==='pong'&&p.at===at);};
 const room=app.rooms.get(owner.code);
 const start=async()=>{for(const p of peers){p.send({t:'ready',ready:true});await barrier(p);}peers[0].send({t:'start'});await peers[0].wait(p=>p.t==='start');for(const p of peers){p.send({t:'runReady'});await p.wait(m=>m.t==='runWelcome');}time+=3000;room.pvp.tick();};
 const state=async(team,down=[])=>{const peer=peers[team*teamSize];peer.send({t:'pvpState',players:peers.slice(team*teamSize,(team+1)*teamSize).map(p=>({mid:p.mid,hp:down.includes(p.mid)?0:100,mhp:100,down:down.includes(p.mid)}))});await barrier(peer);};
 return {app,base,owner,request,peers,room,barrier,start,state,advance:ms=>{time+=ms;room.pvp.tick();}};
}

test('character snapshots retain equipment, talents, pets and perks without mutating the original save',()=>{
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},snapshots=createPvpCharacterSnapshots({storage});
 const character={id:'hero',job:'knight',level:72,jobLevel:35,stats:{str:60},talents:{sword:5},inventory:[{uid:'sword',itemId:1101,refine:7,cards:[4001],jewels:[{id:1}],affixes:[{id:2}]}],equipped:{weapon:'sword'},pet:'poring',pvpWeapon:{id:9}};
 const pets={pets:{poring:{intimacy:900,acc:true}}},perks={reroll:4,revive:2},room={id:'room-uuid',run:'run-one'},original=structuredClone(character);
 const fighter=snapshots.capture(room,1,character,{pets,perks});
 assert.deepEqual(character,original);assert.equal(fighter.pvpWeapon,undefined);assert.equal(fighter.level,72);assert.deepEqual(fighter.inventory,character.inventory);assert.deepEqual(fighter.pvpPets,pets);assert.deepEqual(fighter.pvpPerks,perks);
 fighter.stats.str=1;fighter.inventory[0].refine=0;pets.pets.poring.intimacy=0;perks.reroll=0;character.talents.sword=1;
 const restored=createPvpCharacterSnapshots({storage}).restore(room,1,'hero');assert.equal(restored.stats.str,60);assert.equal(restored.inventory[0].refine,7);assert.equal(restored.talents.sword,5);assert.equal(restored.pvpPets.pets.poring.intimacy,900);assert.equal(restored.pvpPerks.reroll,4);
 for(const [r,mid,id] of [[{...room,run:'next'},1,'hero'],[{...room,id:'another'},1,'hero'],[room,2,'hero'],[room,1,'other']])assert.equal(snapshots.restore(r,mid,id),null);
 data.set(PVP_CHARACTER_SNAPSHOT_KEY,'broken');assert.equal(snapshots.restore(room,1,'hero'),null);
 assert.throws(()=>createPvpCharacterSnapshots({storage:{setItem(){throw Error('Quota');}}}).capture(room,1,original),/無法保存/);
});

for(const teamSize of [1,2])test(`character ${teamSize}v${teamSize} rooms validate capabilities and preserve their rule through the match`,async t=>{
 const f=await fixture(t,{teamSize});assert.equal(f.owner.room.pvpRules,'character');assert.equal(f.room.pvpRules,'character');
 const health=await(await fetch(f.base+'/health')).json();assert.deepEqual(health.pvpRules,['fair','character','duel']);
 const old=caps.filter(c=>c!=='pvp-character-v1');
 assert.equal((await f.request('/rooms',{mode:'pvp',pvpRules:'character',teamSize,capabilities:old,profile:profile('舊版建立')})).error,'upgrade_required');
 assert.equal((await f.request(`/rooms/${f.owner.code}/join`,{capabilities:old,profile:profile('舊版加入')})).error,'upgrade_required');
 for(const value of ['unknown','',null,1])assert.equal((await f.request('/rooms',{mode:'pvp',pvpRules:value,profile:profile('錯誤規則')})).error,'bad_request');
 await f.start();assert.equal(f.room.pvpRules,'character');assert.deepEqual(f.peers.map(p=>p.messages.find(m=>m.t==='runWelcome').host),teamSize===1?[1,2]:[1,1,3,3]);
 f.peers[0].send({t:'pvpKills',kills:Array.from({length:10},(_,i)=>({nid:i+1,monster:{id:'wolf',hp:100,damage:20,speed:80,def:4,mdef:3}}))});await f.peers[0].wait(p=>p.t==='pvpKillsAck');
 f.advance(2999);await f.barrier(f.peers[teamSize]);assert.equal(f.peers[teamSize].messages.some(p=>p.t==='pvpWave'),false);
 f.advance(1);const wave=(await f.peers[teamSize].wait(p=>p.t==='pvpWave')).d;assert.equal(wave.monsters.length,10);assert.deepEqual(wave.monsters[0],forwardedPvpMonster({id:'wolf',hp:100,damage:20,speed:80,def:4,mdef:3}));
 const legacy=await f.request('/rooms',{mode:'pvp',capabilities:old,profile:profile('公平雙打')});assert.equal(legacy.room.pvpRules,'fair');assert.equal(pvpRules({}), 'fair');assert.equal(pvpRulesName(f.room),'角色裝備戰');
});

for(const rules of ['fair','character'])for(const teamSize of [1,2])test(`${rules} ${teamSize}v${teamSize} ends on actual team elimination before ten minutes`,async t=>{
 const f=await fixture(t,{teamSize,pvpRules:rules});await f.start();await f.state(0);await f.state(1);
 if(teamSize===2){await f.state(0,[1]);f.advance(1000);assert.equal(f.room.phase,'running','one dead teammate does not eliminate a team');}
 await f.state(0,f.peers.slice(0,teamSize).map(p=>p.mid));f.advance(PVP_ELIMINATION_DELAY_MS-1);assert.equal(f.room.phase,'running');f.advance(1);
 assert.equal(f.room.phase,'finished');assert.deepEqual(f.room.pvp.view().result,{winner:1,teams:[{survivors:0,kills:0},{survivors:teamSize,kills:0}],reason:'elimination'});
});

test('elimination waits for both teams to report and does not count a disconnect as death',async t=>{
 const f=await fixture(t);await f.start();await f.state(0,[1]);f.advance(10000);assert.equal(f.room.phase,'running','the other captain has not supplied initial HP yet');
 await f.state(1);f.peers[1].ws.close();await new Promise(r=>f.peers[1].ws.once('close',r));f.advance(PVP_ELIMINATION_DELAY_MS);
 assert.equal(f.room.pvp.view().result.winner,1);assert.equal(f.room.pvp.view().result.teams[1].survivors,1,'an alive disconnected opponent still beats an eliminated team');
 const g=await fixture(t);await g.start();await g.state(0);await g.state(1);g.peers[0].ws.close();await new Promise(r=>g.peers[0].ws.once('close',r));g.advance(10000);assert.equal(g.room.phase,'running');
});

test('an old cached client cannot resume a character room or replace its current captain',async t=>{
 const f=await fixture(t),current=f.room.members.get(1).ws;
 const ws=new WebSocket(f.base.replace('http:','ws:')+'/socket',{origin:'http://127.0.0.1'}),messages=[];
 ws.on('message',raw=>messages.push(JSON.parse(raw)));await new Promise(r=>ws.once('open',r));
 const closed=new Promise(r=>ws.once('close',r));
 ws.send(JSON.stringify({t:'hello',v:2,code:f.owner.code,mid:1,token:f.owner.token}));await closed;
 assert.ok(messages.some(p=>p.t==='error'&&p.error==='upgrade_required'));assert.equal(f.room.members.get(1).ws,current);
});

for(const kills of [0,2])test(`simultaneous elimination compares kills (${kills}) within the final report window`,async t=>{
 const f=await fixture(t);await f.start();await f.state(0);await f.state(1);
 if(kills){f.peers[0].send({t:'pvpKills',kills:[1,2].map(nid=>({nid,monster:{id:'wolf',hp:100,damage:20,speed:80,def:4,mdef:3}}))});await f.barrier(f.peers[0]);}
 await f.state(0,[1]);f.advance(100);await f.state(1,[2]);f.advance(PVP_ELIMINATION_DELAY_MS-100);
 assert.equal(f.room.phase,'finished');assert.equal(f.room.pvp.view().result.winner,kills?0:null);assert.deepEqual(f.room.pvp.view().result.teams.map(t=>t.survivors),[0,0]);
});
