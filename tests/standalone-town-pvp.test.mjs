import test from 'node:test';
import assert from 'node:assert/strict';
import {WebSocket} from 'ws';
import {createPartyServer} from '../server/party-server.mjs';
import {openParty} from '../ro-survivors-frontend-2026-12-02/standalone-party-client.js';
import {createTownPvpChallenges} from '../ro-survivors-frontend-2026-12-02/standalone-town-pvp.js';
import {challengeParty,validPvpChallenge} from '../ro-survivors-frontend-2026-12-02/standalone-town-pvp-protocol.js';
const pause=()=>new Promise(r=>setTimeout(r,10));
async function until(fn){const end=Date.now()+8000;while(!fn()){if(Date.now()>end)throw Error('challenge did not converge');await pause();}}
class LocalSocket extends WebSocket{constructor(url){super(url,{origin:'http://127.0.0.1'});}}
async function fixture(t,size=2){
 const app=createPartyServer(),base=await app.listen(),people=[],clients=[],packets=[],errors=[],receipts=new Map(),starts=new Map(),drops=new Map();let time=Date.now(),failSeat=-1,heldSeat=-1,gate=null;
 t.after(async()=>{for(const p of people)p.control.destroy();for(const c of clients)c.close();await app.close();});
 for(let index=0;index<size*2;index++){
  const p={id:crypto.randomUUID(),name:'邀戰測試'+index,started:false,locked:false,events:[],notes:[],old:null,current:null};people.push(p);
  const profile={name:p.name,look:{job:'swordsman',gender:'m',equip:{}}};
  if(size===2){p.current=await openParty({serverUrl:base,profile,code:index%2?people[index-1].current.room.code:null,WebSocketImpl:LocalSocket,storage:null});clients.push(p.current);await until(()=>p.current.online);p.old=p.current;}
  p.party={challengeState:()=>({room:p.current?.room??null,me:p.current?.me??null,blocked:false}),lockChallenge:value=>{p.locked=value;},async stageChallenge(options){
   assert.ok(p.locked);assert.equal(p.old?.closed??false,false,'preparation does not leave the original team');
   p.seating=true;
   if(index===failSeat)throw Error('simulated capacity');
   if(index===heldSeat)await gate;
   let candidate;
   candidate=await openParty({serverUrl:base,profile,code:options.code,mode:'pvp',pvpRules:options.rules??'character',teamSize:options.teamSize,WebSocketImpl:LocalSocket,storage:null,onRoom:options.onRoom,onStatus:options.onRoom,onError:options.onError,onStart:room=>{options.onStart(room);p.started=true;p.old?.close();p.current=candidate;}});
   clients.push(candidate);return starts.has(index)?{get room(){return candidate.room;},get me(){return candidate.me;},get online(){return candidate.online;},ready:value=>candidate.ready(value),close:()=>candidate.close(),start(){starts.get(index).release=()=>candidate.start();return true;}}:candidate;
  }};
 }
 if(size===2)await until(()=>people.every(p=>p.current.room.members.length===2&&p.current.room.members.every(m=>m.online)));
 const peer=p=>({id:p.id,name:p.name,pvpChallenges:true,pvpDuels:true,pvpBusy:p.control?.busy??false,pvpParty:challengeParty(p.current?.room,p.current?.me)});
 for(const p of people){
  const network={online:true,peer:id=>{const found=people.find(p=>p.id===id);return found?peer(found):null;},peers:()=>people.filter(other=>other!==p).map(peer),async sendParty(to,data){
   assert.ok(validPvpChallenge(data));packets.push({from:p.id,to,data});const target=people.find(p=>p.id===to);if(!target)return {ok:false};const key=`${people.indexOf(p)}:${data.type}`;
   if(drops.get(key)>0){drops.set(key,drops.get(key)-1);return {ok:false};}
   queueMicrotask(()=>{Promise.resolve(target.control.receive({id:p.id,name:p.name,data})).catch(e=>errors.push(e));});return receipts.get(key)??{ok:true};
  }};
  p.control=createTownPvpChallenges({id:p.id,name:p.name,getNetwork:()=>network,getParty:()=>p.party,now:()=>time,onChange:value=>p.events.push(value),notify:value=>p.notes.push(value)});
 }
 return {app,people,packets,errors,advance(ms){time+=ms;for(const p of people)p.control.tick();},failAt(index){failSeat=index;},holdAt(index){heldSeat=index;let release;gate=new Promise(resolve=>release=resolve);return release;},holdReceipt(index,type){let settle;receipts.set(`${index}:${type}`,new Promise(resolve=>settle=resolve));return ok=>settle({ok});},holdStart(index){const held={};starts.set(index,held);return held;},drop(index,type,count=1){drops.set(`${index}:${type}`,count);}};
}

test('a delayed failed delivery receipt cannot undo a 1v1 invitation already accepted',async t=>{
 const f=await fixture(t,1),[a,b]=f.people,receipt=f.holdReceipt(0,'pvp-request'),release=f.holdAt(0);
 const requested=a.control.request(b.id,1);await until(()=>b.events.at(-1)?.incoming);await b.control.accept();await until(()=>a.seating);
 receipt(false);await requested;
 assert.ok(a.control.busy,'an authenticated acceptance proves delivery despite a missing transport ACK');
 release();await until(()=>f.people.every(p=>p.started));assert.deepEqual(f.errors,[]);
});

test('a delayed failed acceptance receipt cannot cancel a 1v1 seat already assigned by the inviter',async t=>{
 const f=await fixture(t,1),[a,b]=f.people,receipt=f.holdReceipt(1,'pvp-answer'),release=f.holdAt(1);
 await a.control.request(b.id,1);await until(()=>b.events.at(-1)?.incoming);const accepted=b.control.accept();await until(()=>b.seating);
 receipt(false);await accepted;
 assert.ok(b.control.busy,'the matching stage instruction proves the inviter accepted the answer');
 release();await until(()=>f.people.every(p=>p.started));assert.deepEqual(f.errors,[]);
});

for(const type of ['pvp-stage','pvp-seated','pvp-launch','pvp-launch-ack'])test(`a delayed failed ${type} receipt cannot undo a confirmed 1v1 departure`,async t=>{
 const f=await fixture(t,1),[a,b]=f.people,receipt=f.holdReceipt(type==='pvp-seated'||type==='pvp-launch-ack'?1:0,type),start=f.holdStart(0);
 await a.control.request(b.id,1);await until(()=>b.events.at(-1)?.incoming);await b.control.accept();await until(()=>start.release);
 receipt(false);await pause();
 assert.ok(f.people.every(p=>p.control.busy),'the complete application handshake outranks old transport receipts');
 assert.ok([...f.app.rooms.values()].every(room=>room.members.size===2),'neither reserved seat may be released before start');
 start.release();await until(()=>f.people.every(p=>p.started));assert.deepEqual(f.errors,[]);
});

for(const size of [1,2])for(const type of ['pvp-request','pvp-answer','pvp-stage','pvp-seated','pvp-launch','pvp-launch-ack',...size===2?['pvp-team','pvp-armed']:[]])test(`a lost ${type} is retried without duplicating a ${size}v${size} seat`,async t=>{
 const f=await fixture(t,size),a=f.people[0],b=f.people[size],sender=['pvp-answer','pvp-seated','pvp-launch-ack'].includes(type)?size:type==='pvp-armed'?1:0;
 f.drop(sender,type);const requested=a.control.request(b.id,size);let accepted;
 for(let step=0;step<30&&!f.people.every(p=>p.started);step++){
  await pause();if(b.events.at(-1)?.incoming&&!accepted)accepted=b.control.accept();f.advance(1000);
 }
 await until(()=>f.people.every(p=>p.started));await Promise.all([requested,accepted]);
 assert.ok(f.packets.filter(p=>p.from===f.people[sender].id&&p.data.type===type).length>=2);
 await until(()=>f.app.rooms.size===1);assert.equal(a.current.room.members.length,size*2);assert.deepEqual(f.errors,[]);
});

test('undelivered retries still expire at the original deadline and preserve both original parties',async t=>{
 const f=await fixture(t),a=f.people[0],b=f.people[2],codes=f.people.map(p=>p.current.room.code);
 f.drop(0,'pvp-request',Infinity);const requested=a.control.request(b.id,2);await pause();f.advance(1000);await pause();
 assert.ok(f.packets.filter(p=>p.data.type==='pvp-request').length>=2);
 f.advance(59000);assert.equal(await requested,false);await until(()=>f.people.every(p=>!p.control.busy));
 const count=f.packets.length;f.advance(10000);await pause();assert.equal(f.packets.length,count,'cancelled retries stop sending');
 assert.deepEqual(f.people.map(p=>p.current.room.code),codes);assert.equal(f.app.rooms.size,2);
});

test('a late failed acceptance from a cancelled invitation cannot cancel a newer invitation',async t=>{
 const f=await fixture(t,1),[a,b]=f.people,receipt=f.holdReceipt(1,'pvp-answer'),release=f.holdAt(1);
 await a.control.request(b.id,1);await until(()=>b.events.at(-1)?.incoming);const accepted=b.control.accept();await until(()=>b.seating);
 a.control.cancel();await until(()=>!b.control.busy);f.advance(11000);
 await a.control.request(b.id,1);await until(()=>b.events.at(-1)?.incoming);
 receipt(false);await accepted;assert.equal(b.events.at(-1)?.incoming,true);assert.equal(a.control.busy,true);
 b.control.decline();release();await until(()=>f.people.every(p=>!p.control.busy));assert.deepEqual(f.errors,[]);
});
for(const size of [1,2])test(`captains challenge a chosen ${size}v${size} opponent and preserve both sides until the server starts`,async t=>{
 const f=await fixture(t,size),{people}=f,a=people[0],b=people[size];
 assert.equal(await a.control.request(people.at(-1).id,size),true);
 await until(()=>b.events.at(-1)?.incoming);assert.equal(f.packets[0].to,b.id,'clicking a teammate routes to the opposing captain');
 assert.equal(a.started,false);assert.equal(b.started,false);assert.equal(f.app.rooms.size,size===2?2:0);
 await b.control.accept();await until(()=>people.every(p=>p.started));
 assert.deepEqual(f.errors,[]);const room=people[0].current.room;
 assert.equal(room.mode,'pvp');assert.equal(room.teamSize,size);assert.equal(room.phase,'running');assert.equal(room.members.length,size*2);
 for(let i=0;i<people.length;i++){assert.equal(people[i].current.room.code,room.code);assert.equal(people[i].current.room.members.find(m=>m.mid===people[i].current.me).team,Math.floor(i/size));}
 await until(()=>f.app.rooms.size===1);
 assert.equal(f.app.rooms.size,1,'original rooms close only at battle handoff');
});
test('declining or expiring a challenge keeps both original parties and creates no PvP room',async t=>{
 const f=await fixture(t),a=f.people[0],b=f.people[2],codes=f.people.map(p=>p.old.room.code);
 await a.control.request(b.id,2);await until(()=>b.events.at(-1)?.incoming);b.control.decline();await until(()=>!a.control.busy);
 assert.equal(f.app.rooms.size,2);assert.deepEqual(f.people.map(p=>p.current.room.code),codes);assert.ok(f.people.every(p=>!p.old.closed));
 f.advance(11000);await a.control.request(b.id,2);await until(()=>b.events.at(-1)?.incoming);f.advance(61000);await until(()=>f.people.every(p=>!p.control.busy));assert.equal(f.app.rooms.size,2);
});
test('a failed seat releases prepared PvP clients without disbanding either original pair',async t=>{
 const f=await fixture(t);f.failAt(3);await f.people[0].control.request(f.people[2].id,2);await until(()=>f.people[2].events.at(-1)?.incoming);await f.people[2].control.accept();
 await until(()=>f.people.every(p=>!p.control.busy));await until(()=>f.app.rooms.size===2);assert.ok(f.people.every(p=>!p.old.closed&&!p.started));assert.deepEqual(f.errors,[]);
});
test('a party member cannot issue a 2v2 challenge, and one-person parties are not 2v2 teams',async t=>{
 const f=await fixture(t);assert.match(f.people[1].control.eligibility(f.people[2].id,2),/隊長/);assert.match(f.people[0].control.eligibility(f.people[1].id,2),/自己/);
 const g=await fixture(t,1);assert.match(g.people[0].control.eligibility(g.people[1].id,2),/兩人/);
});
test('only the invited captain may accept, and replayed requests never reopen an invitation',async t=>{
 const f=await fixture(t),a=f.people[0],b=f.people[2];await a.control.request(b.id,2);await until(()=>b.events.at(-1)?.incoming);
 const request=f.packets.find(p=>p.data.type==='pvp-request').data;
 await a.control.receive({id:f.people[3].id,data:{type:'pvp-answer',inviteId:request.inviteId,status:'accepted'}});assert.equal(f.app.rooms.size,2);
 b.control.decline();await until(()=>!a.control.busy);await b.control.receive({id:a.id,data:request});assert.equal(b.control.busy,false);assert.equal(f.app.rooms.size,2);
});
test('challenge messages fit the existing encrypted party inbox and strip arbitrary fields',async()=>{
 const {createWhisperIdentity}=await import('../ro-survivors-frontend-2026-12-02/standalone-town-whisper.js');
 const a=await createWhisperIdentity(),b=await createWhisperIdentity(),c={type:'pvp-stage',inviteId:crypto.randomUUID(),size:2,teams:[[a.id,crypto.randomUUID()],[b.id,crypto.randomUUID()]],rooms:[crypto.randomUUID(),crypto.randomUUID()],mids:[[1,2],[1,2]],expiresAt:Date.now()+60000,code:'ABC234',slot:3};
 const clean=validPvpChallenge({...c,token:'must-not-travel',serverUrl:'https://evil.example/'});assert.deepEqual(clean,c);
 const packet=await a.seal(b.publicKey,{from:a.id,to:b.id,messageId:crypto.randomUUID(),kind:'party'},'challenge-test',c);
 assert.ok(packet.body.length<=1024);assert.deepEqual(await b.open(a.publicKey,packet,'challenge-test'),c);
 assert.equal(validPvpChallenge({...c,teams:[[a.id,a.id],[b.id,crypto.randomUUID()]]}),null);
 assert.equal(validPvpChallenge({...c,rooms:[c.rooms[0],c.rooms[0]]}),null);
 assert.equal(validPvpChallenge({...c,slot:4}),null);
});

test('accepting near expiry gives both followers time to prepare their seats',async t=>{
 const f=await fixture(t),release=f.holdAt(0),a=f.people[0],b=f.people[2];
 await a.control.request(b.id,2);await until(()=>b.events.at(-1)?.incoming);f.advance(59000);
 await b.control.accept();await until(()=>a.events.at(-1)?.phase==='preparing');f.advance(2000);
 assert.ok(f.people.every(p=>p.control.busy),'followers must not expire after their captain accepted');
 release();await until(()=>f.people.every(p=>p.started));assert.deepEqual(f.errors,[]);
});

 test('a named direct duel keeps its rule through encrypted invitation and room admission',async t=>{const f=await fixture(t,1),[a,b]=f.people;assert.equal(await a.control.request(b.id,1,'duel'),true);await until(()=>b.events.at(-1)?.incoming);assert.equal(b.events.at(-1).rules,'duel');await b.control.accept();await until(()=>f.people.every(p=>p.started));assert.equal(a.current.room.pvpRules,'duel');assert.equal(a.current.room.teamSize,1);assert.deepEqual(f.errors,[]);});
