import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import {createPartyServer} from '../server/party-server.mjs';
import {PARTY_VERSION} from '../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js';
import {PVP_SECONDS,PVP_CAPABILITY,pvpWinner,forwardedPvpMonster} from '../ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js';
const monster={id:'wolf',hp:100,damage:20,speed:80,def:4,mdef:3};
const profile=name=>({name,look:{job:'mage',gender:'m',equip:{}}});
async function connect(base,c){
 const ws=new WebSocket(base.replace(/^http/,'ws')+'/socket',{origin:'http://127.0.0.1'}),messages=[];
 ws.on('message',data=>messages.push(JSON.parse(data)));await new Promise(resolve=>ws.once('open',resolve));
 const wait=async predicate=>{for(let i=0;i<150;i++){const m=messages.find(predicate);if(m)return m;await new Promise(r=>setTimeout(r,10));}throw Error('Missing packet: '+predicate);};
 ws.send(JSON.stringify({t:'hello',v:PARTY_VERSION,code:c.code,mid:c.mid,token:c.token,capabilities:[PVP_CAPABILITY]}));await wait(m=>m.t==='welcome');
 return {ws,messages,wait,send:p=>ws.send(JSON.stringify(p))};
}
async function fixture(t){
 let time=1000000;const app=createPartyServer({now:()=>time}),base=await app.listen();t.after(()=>app.close());
 const request=async(path,body)=>{const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({v:PARTY_VERSION,capabilities:[PVP_CAPABILITY,"pvp","pvp-build-v1","pvp-preparation-v1"],...body})});return r.json();};
 const owner=await request('/rooms',{mode:'pvp',profile:profile('玩家甲')}),creds=[owner];
 for(const name of ['玩家乙','玩家丙','玩家丁'])creds.push(await request(`/rooms/${owner.code}/join`,{profile:profile(name)}));
 const peers=[];for(const c of creds)peers.push(await connect(base,c));
 const room=app.rooms.get(owner.code);
 const barrier=async p=>{const at=Math.random();p.send({t:'ping',at});await p.wait(m=>m.t==='pong'&&m.at===at);};
 const start=async()=>{
   for(const p of peers){p.send({t:'ready',ready:true});await barrier(p);}
   peers[0].send({t:'start'});await peers[0].wait(m=>m.t==='start');
   for(const p of peers){p.send({t:'runReady'});await p.wait(m=>m.t==='runWelcome');}
   assert.equal(room.pvp.view().startAt,time+3000);time+=3000;room.pvp.tick();
 };
 return {app,base,request,owner,creds,peers,room,start,barrier,advance:ms=>{time+=ms;room.pvp.tick();}};
}

test('PVP requires four ready players, separates both captains, arenas, loot and chat',async t=>{
 const f=await fixture(t),[a,b,c,d]=f.peers;
 assert.deepEqual([...f.room.members.values()].map(m=>m.team),[0,0,1,1]);
 assert.equal((await f.request(`/rooms/${f.owner.code}/join`,{profile:profile('第五人')})).error,'full');
 a.send({t:'start'});await a.wait(m=>m.t==='error'&&m.error==='not_ready');
 await f.start();
 assert.equal(b.messages.find(m=>m.t==='runWelcome').host,1);assert.equal(d.messages.find(m=>m.t==='runWelcome').host,3);
 assert.deepEqual(d.messages.find(m=>m.t==='runWelcome').mates.map(m=>m.mid),[3]);
 const mobs={k:'mobs',n:[],u:[],d:[],g:[]};c.send({t:'run',d:mobs});await d.wait(m=>m.t==='run'&&m.d.k==='mobs');await f.barrier(c);
 assert.equal(a.messages.some(m=>m.t==='run'&&m.d.k==='mobs'),false);
 d.send({t:'run',d:mobs});await d.wait(m=>m.t==='error'&&m.error==='host_only');
 const loot={id:'pvp-private-loot-0001',kind:'meat',ref:0,value:10,quality:0};c.send({t:'loot',d:loot});await d.wait(m=>m.t==='loot');await f.barrier(c);
 assert.equal(a.messages.some(m=>m.t==='loot'),false);
 c.send({t:'chat',text:'隊內聊天'});await d.wait(m=>m.t==='chat');await f.barrier(c);assert.equal(a.messages.some(m=>m.t==='chat'),false);
 // A local expedition ending cannot end the other arena or the match.
 c.send({t:'run',d:{k:'over',win:true}});await f.barrier(c);assert.equal(f.room.phase,'running');
});

test('ten kills arrive exactly three seconds later with compounding strength, replay safely and survive captain handoff',async t=>{
 const f=await fixture(t),[a,b,c,d]=f.peers;await f.start();
 const kills=Array.from({length:10},(_,i)=>({nid:i+1,monster}));
 b.send({t:'pvpKills',kills});await b.wait(m=>m.t==='error'&&m.error==='host_only');assert.equal(f.room.pvp.view().teams[0].kills,0);
 a.send({t:'pvpKills',kills});await a.wait(m=>m.t==='pvpKillsAck');assert.equal(f.room.pvp.view().teams[0].kills,10);
 a.send({t:'pvpKills',kills});await f.barrier(a);assert.equal(f.room.pvp.view().teams[0].kills,10);
 f.advance(2999);await f.barrier(c);assert.equal(c.messages.some(m=>m.t==='pvpWave'),false);
 f.advance(1);const wave=(await c.wait(m=>m.t==='pvpWave')).d;
 assert.equal(wave.monsters.length,10);assert.deepEqual(wave.monsters[0],forwardedPvpMonster({id:'wolf',hp:100,damage:20,speed:80,def:4,mdef:3}));
 c.ws.close();await d.wait(m=>m.t==='runHost'&&m.mid===4);
 f.advance(1000);assert.deepEqual((await d.wait(m=>m.t==='pvpWave')).d,wave);
 assert.equal(a.messages.some(m=>m.t==='runHost'),false);
 d.send({t:'pvpAck',id:wave.id});await f.barrier(d);assert.equal(f.room.pvp.view().teams[1].waves.length,0);
 // Killing a sent monster compounds its current HP/attack again.
 d.send({t:'pvpKills',kills:[{nid:20,monster:wave.monsters[0]}]});await d.wait(m=>m.t==='pvpKillsAck');f.advance(3000);
 assert.ok(Math.abs((await a.wait(m=>m.t==='pvpWave')).d.monsters[0].hp-121)<1e-8);
});

test('the server settles at 600 seconds, ranks survivors before kills, freezes scores and replays the final result',async t=>{
 const f=await fixture(t),[a,b,c]=f.peers;await f.start();
 const state=(mid,hp=100)=>({mid,hp,mhp:100,down:hp===0});
 a.send({t:'pvpState',players:[state(1),state(2,0)]});
 c.send({t:'pvpState',players:[state(3),state(4)]});
 a.send({t:'pvpKills',kills:Array.from({length:10},(_,i)=>({nid:i+1,monster}))});await f.barrier(a);await f.barrier(c);
 // A dead player cannot be resurrected by a stale captain snapshot.
 a.send({t:'pvpState',players:[state(1),state(2)]});await f.barrier(a);assert.equal(f.room.pvp.view().teams[0].survivors,1);
 f.advance(PVP_SECONDS*1000-1);assert.equal(f.room.phase,'running');f.advance(1);
 const final=(await b.wait(m=>m.t==='pvp'&&m.d.result)).d.result;
 assert.deepEqual(final,{winner:1,teams:[{survivors:1,kills:10},{survivors:2,kills:0}]});
 a.send({t:'pvpKills',kills:[{nid:50,monster}]});await f.barrier(a);assert.deepEqual(f.room.pvp.view().result,final);
 const old=f.creds[1];b.ws.close();const rejoined=await connect(f.base,old);rejoined.send({t:'runReady'});assert.deepEqual((await rejoined.wait(m=>m.t==='pvp'&&m.d.result)).d.result,final);
});

test('ties compare kills, identical scores draw, and repeated forwarding stays finite',()=>{
 assert.equal(pvpWinner([{survivors:2,kills:3},{survivors:2,kills:2}]),0);
 assert.equal(pvpWinner([{survivors:0,kills:3},{survivors:0,kills:5}]),1);
 assert.equal(pvpWinner([{survivors:1,kills:3},{survivors:1,kills:3}]),null);
 assert.equal(forwardedPvpMonster({...monster,hp:1e12}).hp,1e12);
});

test('legacy clients cannot enter PVP and full-room team swaps cancel all readiness',async t=>{
 const f=await fixture(t),[a,b]=f.peers;
 assert.equal((await f.request(`/rooms/${f.owner.code}/join`,{capabilities:undefined,profile:profile('舊版玩家')})).error,'upgrade_required');
 a.send({t:'ready',ready:true});await f.barrier(a);b.send({t:'ready',ready:true});await f.barrier(b);
 b.send({t:'team',team:1});await f.barrier(b);
 assert.deepEqual([...f.room.members.values()].map(m=>m.team),[0,1,1,0]);
 assert.ok([...f.room.members.values()].every(m=>!m.ready));
});

test('a player who never loads cancels the match instead of holding four browsers indefinitely',async t=>{
 const f=await fixture(t),[a]=f.peers;
 for(const p of f.peers){p.send({t:'ready',ready:true});await f.barrier(p);}
 a.send({t:'start'});await a.wait(m=>m.t==='start');
 for(const p of f.peers.slice(0,3)){p.send({t:'runReady'});await p.wait(m=>m.t==='runWelcome');}
 assert.equal(f.room.pvp.view().startAt,null);f.advance(120000);
 assert.equal(f.room.phase,'finished');assert.match((await a.wait(m=>m.t==='pvp'&&m.d.cancelled)).d.cancelled,/取消/);
});

test('opening configuration cancels the countdown, waits without timing out and locks changes after combat starts',async t=>{
 const f=await fixture(t),[a,b]=f.peers;
 for(const p of f.peers){p.send({t:'ready',ready:true});await f.barrier(p);}
 a.send({t:'start'});await a.wait(m=>m.t==='start');
 for(const p of f.peers){p.send({t:'runReady'});await p.wait(m=>m.t==='runWelcome');}
 assert.notEqual(f.room.pvp.view().startAt,null);
 b.send({t:'pvpPrepare',id:1,preparing:true});assert.equal((await b.wait(m=>m.t==='pvpPrepareAck'&&m.id===1)).ok,true);
 assert.equal(f.room.pvp.view().startAt,null);assert.deepEqual(f.room.pvp.view().preparing,[2]);
 f.advance(180000);assert.equal(f.room.phase,'running');assert.equal(f.room.pvp.view().startAt,null);
 b.send({t:'pvpPrepare',id:2,preparing:false});assert.equal((await b.wait(m=>m.t==='pvpPrepareAck'&&m.id===2)).ok,true);f.room.pvp.tick();
 const start=f.room.pvp.view().startAt;assert.notEqual(start,null);
 f.advance(3000);b.send({t:'pvpPrepare',id:3,preparing:true});assert.equal((await b.wait(m=>m.t==='pvpPrepareAck'&&m.id===3)).ok,false);
 assert.equal(f.room.pvp.view().startAt,start);assert.deepEqual(f.room.pvp.view().preparing,[]);
});

test('an asset-loading preparation gate still times out when a player never finishes loading',async t=>{
 const f=await fixture(t),[a]=f.peers;
 for(const peer of f.peers){peer.send({t:'ready',ready:true});await f.barrier(peer);}
 a.send({t:'start'});await a.wait(m=>m.t==='start');
 a.send({t:'pvpPrepare',id:1,preparing:true,editing:false});assert.equal((await a.wait(m=>m.t==='pvpPrepareAck')).ok,true);
 for(const peer of f.peers.slice(0,3)){peer.send({t:'runReady'});await peer.wait(m=>m.t==='runWelcome');}
 f.advance(120000);assert.equal(f.room.phase,'finished');assert.ok(f.room.pvp.view().cancelled);
});

test('background captains hand their arena only to a teammate, without crossing teams',async t=>{
 const f=await fixture(t),[a,b,c,d]=f.peers;await f.start();
 a.send({t:'away',away:true});await b.wait(m=>m.t==='runHost'&&m.mid===2&&m.why==='away');await f.barrier(a);
 assert.equal(f.room.hosts[0],2);assert.equal(f.room.hosts[1],3);
 assert.equal(c.messages.some(m=>m.t==='runHost'),false);
 c.send({t:'away',away:true});await d.wait(m=>m.t==='runHost'&&m.mid===4&&m.why==='away');await f.barrier(c);
 assert.equal(f.room.hosts[0],2);assert.equal(f.room.hosts[1],4);
 assert.equal(a.messages.some(m=>m.t==='runHost'&&m.mid===4),false);
 b.send({t:'pvpKills',kills:[{nid:70,monster}]});await b.wait(m=>m.t==='pvpKillsAck');f.advance(3000);
 const wave=await d.wait(m=>m.t==='pvpWave');assert.ok(Math.abs(wave.d.monsters[0].hp-110)<1e-8);
 assert.equal(c.messages.some(m=>m.t==='pvpWave'),false);
});

async function duelFixture(t){
 let time=1000000;const app=createPartyServer({now:()=>time}),base=await app.listen();t.after(()=>app.close());
 const request=async(path,body)=>{const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({v:PARTY_VERSION,capabilities:[PVP_CAPABILITY,'pvp','pvp-build-v1','pvp-preparation-v1','pvp-1v1-v1'],...body})});return {status:r.status,...await r.json()};};
 const owner=await request('/rooms',{mode:'pvp',teamSize:1,profile:profile('單挑甲')}),second=await request(`/rooms/${owner.code}/join`,{profile:profile('單挑乙')});
 const a=await connect(base,owner),b=await connect(base,second),room=app.rooms.get(owner.code);
 const barrier=async peer=>{const at=Math.random();peer.send({t:'ping',at});await peer.wait(m=>m.t==='pong'&&m.at===at);};
 const start=async()=>{for(const peer of [a,b]){peer.send({t:'ready',ready:true});await barrier(peer);}a.send({t:'start'});await a.wait(m=>m.t==='start');for(const peer of [a,b]){peer.send({t:'runReady'});await peer.wait(m=>m.t==='runWelcome');}time=room.pvp.view().startAt;room.pvp.tick();};
 return {app,base,request,owner,second,a,b,room,barrier,start,advance:ms=>{time+=ms;for(const member of room.members.values())member.lastSeenAt=time;room.pvp.tick();}};
}

test('1v1 admits exactly two opposing captains, rejects early starts, and cannot hand the arena to an opponent',async t=>{
 const f=await duelFixture(t),{a,b}=f;
 assert.equal(f.owner.room.teamSize,1);assert.deepEqual([...f.room.members.values()].map(m=>m.team),[0,1]);
 assert.equal((await f.request(`/rooms/${f.owner.code}/join`,{profile:profile('單挑丙')})).error,'full');
 a.send({t:'start'});await a.wait(m=>m.t==='error'&&m.error==='not_ready');
 a.send({t:'ready',ready:true});await f.barrier(a);b.send({t:'ready',ready:true});await f.barrier(b);
 b.send({t:'team',team:0});await f.barrier(b);assert.deepEqual([...f.room.members.values()].map(m=>m.team),[1,0]);assert.ok([...f.room.members.values()].every(m=>!m.ready));
 b.send({t:'team',team:1});await f.barrier(b);await f.start();
 assert.equal(a.messages.find(m=>m.t==='runWelcome').host,1);assert.equal(b.messages.find(m=>m.t==='runWelcome').host,2);
 assert.deepEqual(a.messages.find(m=>m.t==='runWelcome').mates,[]);assert.deepEqual(b.messages.find(m=>m.t==='runWelcome').mates,[]);
 a.send({t:'away',away:true});await f.barrier(a);assert.deepEqual(f.room.hosts,{0:1,1:2});assert.equal(b.messages.some(m=>m.t==='runHost'),false);
 a.send({t:'run',d:{k:'mobs',n:[],u:[],d:[],g:[]}});a.send({t:'chat',text:'單挑隊內訊息'});await f.barrier(a);
 assert.equal(b.messages.some(m=>m.t==='run'||m.t==='chat'),false);
 a.ws.close();await new Promise(resolve=>a.ws.once('close',resolve));assert.equal(b.messages.some(m=>m.t==='runHost'),false);
 const rejoined=await connect(f.base,f.owner);rejoined.send({t:'runReady'});assert.equal((await rejoined.wait(m=>m.t==='runWelcome')).host,1);assert.deepEqual(f.room.hosts,{0:1,1:2});
});

test('1v1 accepts one-player HP snapshots, forwards ten delayed monsters once, and settles by survivor then kills',async t=>{
 const f=await duelFixture(t),{a,b}=f;await f.start();
 const player=mid=>({mid,hp:100,mhp:100,down:false});
 a.send({t:'pvpState',players:[player(1)]});b.send({t:'pvpState',players:[player(2)]});await f.barrier(a);await f.barrier(b);
 assert.deepEqual(f.room.pvp.view().teams.map(team=>team.survivors),[1,1]);
 // Another arena or a duplicated player cannot be used to inflate the local survivor count.
 a.send({t:'pvpState',players:[player(2)]});a.send({t:'pvpState',players:[player(1),player(1)]});await f.barrier(a);assert.equal(f.room.pvp.view().teams[0].players.length,1);
 const kills=Array.from({length:10},(_,i)=>({nid:i+1,monster}));a.send({t:'pvpKills',kills});await a.wait(m=>m.t==='pvpKillsAck');
 f.advance(2999);await f.barrier(b);assert.equal(b.messages.some(m=>m.t==='pvpWave'),false);f.advance(1);
 const wave=(await b.wait(m=>m.t==='pvpWave')).d;assert.equal(wave.monsters.length,10);assert.deepEqual(wave.monsters[0],forwardedPvpMonster(monster));
 b.send({t:'pvpAck',id:wave.id});await f.barrier(b);f.advance(PVP_SECONDS*1000-3001);assert.equal(f.room.phase,'running');f.advance(1);
 const result=(await a.wait(m=>m.t==='pvp'&&m.d.result)).d.result;assert.deepEqual(result,{winner:0,teams:[{survivors:1,kills:10},{survivors:1,kills:0}]});
});

test('1v1 format requires supported client capabilities and rejects unsupported team sizes',async t=>{
 const f=await duelFixture(t);
 for(const teamSize of [0,3,1.5,'1',null])assert.equal((await f.request('/rooms',{mode:'pvp',teamSize,profile:profile('無效模式')})).error,'bad_request');
 const capabilities=[PVP_CAPABILITY,'pvp','pvp-build-v1','pvp-preparation-v1'];
 assert.equal((await f.request('/rooms',{mode:'pvp',teamSize:1,capabilities,profile:profile('舊版模式')})).error,'upgrade_required');
 assert.equal((await f.request(`/rooms/${f.owner.code}/join`,{capabilities,profile:profile('舊版加入')})).error,'upgrade_required');
 const legacyDefault=await f.request('/rooms',{mode:'pvp',capabilities,profile:profile('預設雙打')});assert.equal(legacyDefault.room.teamSize,2);
});
