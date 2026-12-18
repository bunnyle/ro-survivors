import {PVP_CAPABILITY} from '../ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import {createPartyServer} from '../server/party-server.mjs';
import {openParty} from '../ro-survivors-frontend-2026-12-02/standalone-party-client.js';
const until=async predicate=>{for(let i=0;i<500;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}throw Error('Quick match did not converge');};
const profile=name=>({name,look:{job:'swordsman',gender:'m',equip:{}}});
const storage=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),map};};
async function setup(t,options={}){
 const app=createPartyServer(options),base=await app.listen(),people=[];t.after(()=>{for(const p of people)p.client.close();return app.close();});
 async function person(name,{quick=false,teamSize=2,code=null,Socket=null,saved=null}={}){
  let client,ack;const starts=[],errors=[],sockets=[],io=storage();
  class LocalSocket extends (Socket??WebSocket){constructor(url){super(url,{origin:'http://127.0.0.1'});sockets.push(this);}}
  const ready=room=>{if(client&&room?.quickQueue&&room.quickQueue.id!==ack&&client.online){ack=room.quickQueue.id;client.setProfile(profile(name));client.ready(true);}};
  client=await openParty({serverUrl:base,profile:profile(name),quick,teamSize,code,saved,...quick?{mode:'pvp',pvpRules:'character'}:{},storage:io,WebSocketImpl:LocalSocket,onRoom:ready,onStatus:status=>{if(status==='online')ready(client?.room);else ack=null;},onStart:room=>starts.push(room),onError:e=>errors.push(e)});
  await until(()=>client.online);ready(client.room);
  const value={client,starts,errors,sockets,io};people.push(value);return value;
 }
 async function duo(prefix){const a=await person(prefix+'甲'),b=await person(prefix+'乙',{code:a.client.room.code});await until(()=>a.client.room.members.length===2);return [a,b];}
 return {app,base,people,person,duo};
}

test('two solo quick players automatically enter a 1v1 character battle with fresh credentials',async t=>{
 const f=await setup(t),a=await f.person('快戰甲',{quick:true,teamSize:1}),old=a.client.room.code;
 assert.ok(a.client.room.quickQueue);assert.equal(a.starts.length,0);
 const b=await f.person('快戰乙',{quick:true,teamSize:1});await until(()=>a.starts.length===1&&b.starts.length===1);
 assert.notEqual(a.client.room.code,old);assert.equal(a.client.room.code,b.client.room.code);assert.equal(f.app.rooms.size,1);
 const room=a.client.room;assert.equal(room.trip.stage,'orc_village');assert.equal(room.pvpRulesVersion,4);assert.equal(room.quick,true);assert.equal(room.pvpRules,'character');assert.equal(room.teamSize,1);assert.equal(room.phase,'running');assert.deepEqual(room.members.map(m=>m.team),[0,1]);
 assert.equal(JSON.parse(a.io.getItem('ro-party-session')).code,room.code);assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);
});

test('cancelling an HTTP search wins both before and after the create request reaches the server',async t=>{
 const f=await setup(t),capabilities=[PVP_CAPABILITY,'pvp','pvp-build-v1','pvp-preparation-v1','pvp-1v1-v1','pvp-character-v1','pvp-quick-v1'];
 const post=async(path,body)=>{const r=await fetch(f.base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({v:2,profile:profile('取消請求'),...body})});return {status:r.status,...await r.json()};};
 const first=crypto.randomUUID(),second=crypto.randomUUID();assert.equal((await post('/pvp/quick/cancel',{requestId:first})).status,200);
 assert.equal((await post('/pvp/quick',{mode:'pvp',pvpRules:'character',teamSize:1,capabilities,requestId:first})).error,'quick_cancelled');assert.equal(f.app.rooms.size,0);
 assert.equal((await post('/pvp/quick',{mode:'pvp',pvpRules:'character',teamSize:1,capabilities,requestId:second})).status,201);assert.equal(f.app.rooms.size,1);
 await post('/pvp/quick/cancel',{requestId:first});assert.equal(f.app.rooms.size,1,'an unrelated cancellation cannot remove another waiting request');
 await post('/pvp/quick/cancel',{requestId:second});assert.equal(f.app.rooms.size,0);
});

test('a premade duo plus two solo players forms 2v2 without splitting the duo',async t=>{
 const f=await setup(t),[a,b]=await f.duo('同行'),original=a.client.room.id;
 assert.equal(a.client.queuePvp(2),true);await until(()=>a.client.room.quickQueue&&a.client.room.members.every(m=>m.ready));
 assert.equal(a.client.room.id,original);assert.equal(a.client.room.mode,undefined);
 const c=await f.person('補位甲',{quick:true,teamSize:2});assert.equal(a.starts.length,0);
 const d=await f.person('補位乙',{quick:true,teamSize:2});await until(()=>[a,b,c,d].every(p=>p.starts.length===1));
 const room=a.client.room;assert.equal(room.teamSize,2);assert.equal(room.members.length,4);assert.equal(f.app.rooms.size,1);
 const team=p=>room.members.find(m=>m.mid===p.client.me).team;
 assert.equal(team(a),team(b));assert.equal(team(c),team(d));assert.notEqual(team(a),team(c));
});

test('two premade duos match each other and cancellation while waiting keeps the original party',async t=>{
 const f=await setup(t),[a,b]=await f.duo('第一隊'),original=a.client.room.id;
 a.client.queuePvp(2);await until(()=>a.client.room.quickQueue);b.client.cancelQuick();await until(()=>!a.client.room.quickQueue);
 assert.equal(a.client.room.id,original);assert.equal(a.client.room.members.length,2);assert.ok(a.client.online&&b.client.online);assert.equal(a.client.room.phase,'lobby');assert.ok(a.client.room.members.every(m=>!m.ready));
 a.client.queuePvp(2);const [c,d]=await f.duo('第二隊');c.client.queuePvp(2);await until(()=>[a,b,c,d].every(p=>p.starts.length===1));
 const room=a.client.room,team=p=>room.members.find(m=>m.mid===p.client.me).team;assert.equal(team(a),team(b));assert.equal(team(c),team(d));assert.notEqual(team(a),team(c));
});

test('four solo players automatically form two teams',async t=>{
 const f=await setup(t),players=[];for(const name of ['單排甲','單排乙','單排丙','單排丁'])players.push(await f.person(name,{quick:true,teamSize:2}));
 await until(()=>players.every(p=>p.starts.length===1));assert.deepEqual(players[0].client.room.members.map(m=>m.team),[0,0,1,1]);
});

test('formats stay separate and a cancelled solo queue leaves no match behind',async t=>{
 const f=await setup(t),a=await f.person('單挑甲',{quick:true,teamSize:1}),b=await f.person('雙打甲',{quick:true,teamSize:2});assert.equal(a.starts.length,0);assert.equal(b.starts.length,0);
 const c=await f.person('單挑乙',{quick:true,teamSize:1});await until(()=>a.starts.length&&c.starts.length);assert.equal(b.starts.length,0);
 const code=b.client.room.code;b.client.close();await until(()=>!f.app.rooms.has(code));assert.equal(f.app.rooms.size,1);
});

test('members cannot queue another party, overfill a duo or start the expedition while queued',async t=>{
 const f=await setup(t),[a,b]=await f.duo('限制');b.client.queuePvp(2);await until(()=>b.errors.includes('leader_only'));a.client.queuePvp(1);await until(()=>a.errors.includes('quick_party_size'));
 a.client.queuePvp(2);await until(()=>a.client.room.quickQueue&&a.client.room.members.every(m=>m.ready));a.client.start();await until(()=>a.errors.includes('quick_wait'));assert.equal(a.client.room.phase,'lobby');a.client.cancelQuick();await until(()=>!a.client.room.quickQueue);
 await f.person('第三位',{code:a.client.room.code});a.client.queuePvp(2);await until(()=>a.errors.filter(e=>e==='quick_party_size').length===2);assert.equal(a.client.room.members.length,3);
});

test('an old teammate blocks quick matchmaking without disconnecting the party leader',async t=>{
 class OldSocket extends WebSocket{send(raw){const p=JSON.parse(raw);if(p.t==='hello')delete p.capabilities;return super.send(JSON.stringify(p));}}
 const f=await setup(t),a=await f.person('新隊長');await f.person('舊隊員',{code:a.client.room.code,Socket:OldSocket});a.client.queuePvp(2);await until(()=>a.errors.includes('quick_upgrade_required'));assert.equal(a.client.online,true);assert.equal(a.client.room.members.length,2);assert.equal(a.client.room.quickQueue,undefined);
});

test('a temporarily disconnected premade member is retained and the duo never matches separately',async t=>{
 let clock=100000;const f=await setup(t,{now:()=>clock,rateNow:Date.now,reconnectMs:50,runReconnectMs:5000}),[a,b]=await f.duo('保留隊伍');
 a.client.queuePvp(2);await until(()=>a.client.room.quickQueue&&a.client.room.members.every(m=>m.ready));
 const saved=JSON.parse(b.io.getItem('ro-party-session'));b.sockets.at(-1).terminate();b.client.close();await until(()=>!a.client.room.members.find(m=>m.name==='保留隊伍乙').online);
 clock+=1000;await new Promise(r=>setTimeout(r,1100));assert.equal(a.client.room.members.length,2);
 const c=await f.person('等待補位甲',{quick:true,teamSize:2}),d=await f.person('等待補位乙',{quick:true,teamSize:2});assert.equal(a.starts.length,0);assert.equal(c.starts.length,0);
 const restored=await f.person('保留隊伍乙',{saved});await until(()=>[a,restored,c,d].every(p=>p.starts.length===1));
 const room=a.client.room,team=p=>room.members.find(m=>m.mid===p.client.me).team;assert.equal(team(a),team(restored));assert.notEqual(team(a),team(c));
});

test('malformed quick capabilities cannot replace a waiting player or crash the service',async t=>{
 const f=await setup(t),a=await f.person('等待玩家',{quick:true,teamSize:1}),saved=JSON.parse(a.io.getItem('ro-party-session'));
 const socket=new WebSocket(f.base.replace('http:','ws:')+'/socket',{origin:'http://127.0.0.1'}),messages=[];
 socket.on('message',raw=>messages.push(JSON.parse(raw)));await new Promise(r=>socket.once('open',r));const closed=new Promise(r=>socket.once('close',r));
 socket.send(JSON.stringify({t:'hello',v:2,code:saved.code,mid:saved.mid,token:saved.token,capabilities:{includes:true}}));await closed;
 assert.ok(messages.some(m=>m.error==='upgrade_required'));assert.equal(a.client.online,true);assert.equal((await(await fetch(f.base+'/health')).json()).ok,true);
});

test('a dropped socket reconnects into its waiting queue and becomes ready again',async t=>{
 const f=await setup(t),[a,b]=await f.duo('自動重連');a.client.queuePvp(2);await until(()=>a.client.room.quickQueue&&a.client.room.members.every(m=>m.ready));
 const queueId=a.client.room.quickQueue.id,old=b.sockets.at(-1);old.terminate();await until(()=>b.sockets.length===2&&b.client.online&&b.client.room.members.every(m=>m.ready));
 assert.equal(b.client.room.quickQueue.id,queueId);assert.equal(b.client.room.members.length,2);assert.equal(a.starts.length,0);
});

test('leaving or losing a premade member cancels the search instead of matching its teammate alone',async t=>{
 const f=await setup(t),[a,b]=await f.duo('不拆隊');a.client.queuePvp(2);await until(()=>a.client.room.quickQueue&&a.client.room.members.every(m=>m.ready));
 b.client.close();await until(()=>a.client.room.members.length===1&&!a.client.room.quickQueue);
 const c=await f.person('單人等待一',{quick:true,teamSize:2}),d=await f.person('單人等待二',{quick:true,teamSize:2});assert.equal(a.starts.length,0);assert.equal(c.starts.length,0);assert.equal(d.starts.length,0);assert.equal(a.client.room.phase,'lobby');
});

test('a refresh using credentials from before the migration rejoins the same assigned slot',async t=>{
 const f=await setup(t),a=await f.person('重連甲',{quick:true,teamSize:1}),saved=JSON.parse(a.io.getItem('ro-party-session'));
 const b=await f.person('重連乙',{quick:true,teamSize:1});await until(()=>a.starts.length&&b.starts.length);const code=a.client.room.code,mid=a.client.me;
 a.sockets.at(-1).terminate();a.client.close();
 const restored=await f.person('重連甲',{saved});await until(()=>restored.starts.length===1);assert.equal(restored.client.room.code,code);assert.equal(restored.client.me,mid);assert.equal(restored.client.room.members.length,2);assert.equal(f.app.rooms.size,1);
});

for(const teamSize of [1,2])test(`same display names match ${teamSize}v${teamSize} by unique player slots`,async t=>{
 const f=await setup(t),people=[];for(let i=0;i<teamSize*2;i++)people.push(await f.person('同名玩家',{quick:true,teamSize}));await until(()=>people.every(p=>p.starts.length));assert.equal(new Set(people.map(p=>p.client.me)).size,teamSize*2);assert.equal(new Set(people.map(p=>p.client.room.code)).size,1);
});
