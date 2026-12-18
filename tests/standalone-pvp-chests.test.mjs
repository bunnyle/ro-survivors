import test from "node:test";
import assert from "node:assert/strict";
import {createPvpMatch} from "../server/pvp-match.mjs";
import {createPvpTimedChests} from "../ro-survivors-frontend-2026-12-02/standalone-pvp-chests.js";
import {PVP_SECONDS,PVP_TIMED_CHEST_VALUE} from "../ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js";

function service(){
 let time=1000000;const messages=[],members=new Map([1,2,3,4].map((mid,i)=>[mid,{mid,team:Math.floor(i/2),running:true,online:true}])),room={members,hosts:{0:1,1:3},phase:"running"};
 const match=createPvpMatch(room,{now:()=>time,send:(m,p)=>messages.push({to:m.mid,...p}),broadcast:(r,p)=>messages.push(p),live:m=>m?.online});
 return {room,match,messages,advance(ms){time+=ms;match.tick();},start(){match.tick();time=match.view().startAt;match.tick();},ack(mid,id){match.handle(members.get(mid),{t:"pvpChestAck",id});}};
}
test("each team receives one timed chest at ten seconds, with no preparation or countdown drops",()=>{
 const f=service();f.match.tick();f.advance(2999);assert.equal(f.messages.some(m=>m.t==="pvpChest"),false);
 f.advance(1);f.advance(9999);assert.equal(f.messages.some(m=>m.t==="pvpChest"),false);f.advance(1);
 assert.deepEqual(f.messages.filter(m=>m.t==="pvpChest"),[{to:1,t:"pvpChest",d:{id:1}},{to:3,t:"pvpChest",d:{id:1}}]);
});
test("timed chest receipts are host-only, retry once per second, and follow a captain handoff",()=>{
 const f=service();f.start();f.advance(10000);f.ack(2,1);assert.deepEqual(f.match.view().teams[0].chests,[1]);
 f.ack(1,1);assert.deepEqual(f.match.view().teams[0].chests,[]);const before=f.messages.length;f.advance(1000);assert.deepEqual(f.messages.slice(before).filter(m=>m.t==="pvpChest"),[{to:3,t:"pvpChest",d:{id:1}}]);
 f.room.hosts[1]=4;f.match.welcome(f.room.members.get(4));f.advance(1);assert.deepEqual(f.messages.at(-1),{to:4,t:"pvpChest",d:{id:1}});f.ack(4,1);f.advance(8999);
 assert.deepEqual(f.match.view().teams.map(t=>t.chests),[[2],[2]]);
});
test("missed clock steps catch up deterministically and finished matches create no final chest",()=>{
 const f=service();f.start();f.advance(35000);assert.deepEqual(f.match.view().teams.map(t=>t.chests),[[1,2,3],[1,2,3]]);
 f.advance(555000);for(const team of f.match.view().teams)assert.deepEqual(team.chests,Array.from({length:59},(_,i)=>i+1));
 const before=f.messages.length;f.advance(10000);assert.ok(f.match.view().result);assert.equal(f.messages.slice(before).some(m=>m.t==="pvpChest"),false);assert.equal(f.match.view().duration,PVP_SECONDS);
});
function clientFixture(){
 let next=1,blocked=false,drops=true;const acknowledgements=[],snapshots=[];
 const game={pickups:[],player:{x:300,y:400,dead:false},dropPickup(kind,x,y,value){if(drops)this.pickups.push({kind,x,y,value,dead:false});},tryOpenChest(){assert.fail("delivery must not open a card or bypass the native cost");}};
 const coop={isHost:true,started:true,link:{online:true},knownPk:new Set(),mates:new Map()};const client={online:true,sendPvp:p=>{acknowledgements.push(p);return true;}};
 let manager;manager=createPvpTimedChests({game,coop,client,publish(){const pn=[];for(const p of game.pickups){p.nid??=next++;if(!coop.knownPk.has(p.nid)){pn.push(p.nid);coop.knownPk.add(p.nid);}}snapshots.push({ptc:manager.receipts(),pn});return !blocked;}});
 return {game,coop,client,manager,acknowledgements,snapshots,block:value=>blocked=value,drop:value=>drops=value};
}
test("duplicate deliveries produce one native pickup and publish its team receipt before acknowledging",()=>{
 const f=clientFixture();f.manager.receive(1);f.manager.receive(1);f.manager.update();assert.equal(f.game.pickups.length,1);assert.equal(f.game.pickups[0].value,PVP_TIMED_CHEST_VALUE);assert.deepEqual(f.snapshots,[{ptc:[1],pn:[1]}]);assert.deepEqual(f.acknowledgements,[{t:"pvpChestAck",id:1}]);
 f.manager.receive(1);f.manager.update();assert.equal(f.game.pickups.length,1);assert.equal(f.snapshots.length,1);
});
test("a replica's receipt survives captain handoff and even an already-opened pickup never respawns",()=>{
 const f=clientFixture();f.coop.isHost=false;f.manager.restore([1]);f.manager.receive(1);f.manager.update();assert.equal(f.game.pickups.length,0);assert.equal(f.acknowledgements.length,0);
 f.coop.isHost=true;f.manager.update();assert.equal(f.game.pickups.length,0);assert.deepEqual(f.acknowledgements,[{t:"pvpChestAck",id:1}]);
});
test("failed transport resends the same pickup and its spawn row, never a second box",()=>{
 const f=clientFixture();f.block(true);f.manager.receive(1);f.manager.update();assert.equal(f.game.pickups.length,1);assert.equal(f.acknowledgements.length,0);assert.deepEqual(f.manager.receipts(),[]);
 f.block(false);f.manager.update();assert.equal(f.game.pickups.length,1);assert.deepEqual(f.snapshots.at(-1),{ptc:[1],pn:[1]});assert.equal(f.acknowledgements.length,1);
});
test("invalid IDs, offline clients and failed pickup creation cannot consume a delivery",()=>{
 const f=clientFixture();for(const id of [0,-1,60,NaN,1.5])f.manager.receive(id);f.manager.update();assert.equal(f.game.pickups.length,0);
 f.manager.receive(1);f.client.online=false;f.manager.update();assert.equal(f.game.pickups.length,0);f.client.online=true;f.drop(false);f.manager.update();assert.equal(f.acknowledgements.length,0);f.drop(true);f.manager.update();assert.equal(f.game.pickups.length,1);
});

test('opened timed pickups are marked gone and stay filtered during stale captain resyncs',()=>{
 const f=clientFixture();f.manager.receive(1);f.manager.update();f.manager.consume(1);assert.equal(f.game.pickups[0].dead,true);assert.deepEqual(f.manager.opened(),[1]);assert.equal(f.manager.permitsPickup(1),false);
 const replica=clientFixture();replica.manager.restoreOpened(f.manager.opened());assert.equal(replica.manager.permitsPickup(1),false);assert.equal(replica.manager.permitsPickup(2),true);assert.equal(replica.game.pickups.length,0);
});
