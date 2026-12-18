import { test } from "node:test";
import assert from "node:assert/strict";
import { PARTY_DEFAULT_TRIP as trip } from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";
import { createRoom, battleData } from "../ro-survivors-frontend-2026-12-02/extensions/p2p/room.js";
import { command, createClient } from "../ro-survivors-frontend-2026-12-02/extensions/p2p/client.js";
import { encode, decode } from "../ro-survivors-frontend-2026-12-02/extensions/p2p/signal.js";
import { wire, createTransport } from "../ro-survivors-frontend-2026-12-02/extensions/p2p/transport.js";

const avatar = name => ({ name, look:{job:"swordsman", gender:"m"}, x:1, y:2, f:0 });
const offer = [
  "a=ice-ufrag:ABCD", "a=ice-pwd:ABCDEFGHIJKLMNOPQRSTUVWXYZ", "a=setup:actpass",
  "a=fingerprint:sha-256 " + Array(32).fill("AF").join(":"),
  "a=candidate:1 1 udp 1 192.0.2.1 1111 typ host",
  "a=candidate:2 1 udp 1 2001:db8::1 2222 typ srflx",
  "a=candidate:3 1 udp 1 198.51.100.1 3333 typ relay raddr 192.0.2.1 rport 1111",
].join("\r\n");

test("P2P: direct connections use only the built-in STUN server", () => {
  const configs = [];
  class FakePeer {
    constructor(options) { configs.push(options); }
    close() {}
  }
  createTransport({open:assert.fail,close(){}},FakePeer).stop();
  assert.deepEqual(configs,[{iceServers:[{urls:"stun:stun.l.google.com:19302"}]}]);
});

test("P2P: bounded data-only invitation codes, no legacy raw SDP, response tied to offer", async () => {
  const {code,tag} = await encode(offer);
  const decoded = await decode(code);
  assert.match(decoded.description.sdp,/2001:db8::1/);
  assert.match(decoded.description.sdp,/192\.0\.2\.1/);
  assert.doesNotMatch(decoded.description.sdp,/typ relay|198\.51\.100\.1/);
  await assert.rejects(encode(offer.replace(/^a=candidate:[12] .*$/gm,"")),/直連位址/);
  const answer = await encode(offer.replace("actpass","active"),decoded.tag);
  assert.equal((await decode(answer.code,tag)).description.type,"answer");
  await assert.rejects(decode(answer.code,Uint8Array.from([1,2,3,4])));
  for (const invalid of [code.replace("RO3","RO1"),code + "A",code.slice(0,56),"RO3-"+"A".repeat(2000),answer.code])
    await assert.rejects(decode(invalid));
});

test("P2P: the plaza has no capability to transmit account fields, full inventory or links", () => {
  const secrets = { token:"SECRET", key:"SECRET", mkey:"SECRET", password:"SECRET", inventory:["SECRET"] };
  const enter = command({t:"enter",...avatar("Alice"),...secrets,look:{...avatar("Alice").look,...secrets}});
  assert.equal(JSON.stringify(enter).includes("SECRET"),false);
  assert.deepEqual(command({t:"profile",p:{...secrets,level:3,jobLevel:2,gs:17}}),{t:"profile",level:3,jobLevel:2,gs:17});
  assert.deepEqual(command({t:"chat",ch:"local",text:"test",links:[secrets]}),{t:"chat",ch:"local",text:"test"});
  for (const t of ["hello","whisper","tradeReq","partyStart","fetch","req","friendAdd","open"])
    assert.equal(command({t,...secrets}),null);
  assert.equal(command({t:"partyGo",trip:{stage:"ant_nest",diff:{world:1}}}),null);
});

function setup() {
  const room = createRoom();
  function connect(name) {
    const events = [];
    const peer = room.add(m => events.push(m));
    peer.receive({t:"enter",...avatar(name)});
    const last = type => events.findLast(m=>m.t===type);
    return {...peer,events,last,id:last("welcome")?.id};
  }
  const a = connect("Alice"), b = connect("Bob");
  a.receive({t:"partyInvite",id:b.id});
  b.receive({t:"partyReply",ok:true});
  return {room,connect,a,b};
}

test("P2P: channel ownership survives map changes, but a namesake cannot inherit a disconnected seat", () => {
  const {room,connect,a,b} = setup();
  try {
    assert.equal(connect("BOB").last("duplicate").t,"duplicate");
    b.receive({t:"partyGo",trip,id:a.id});
    assert.equal(a.last("check"),undefined);
    a.receive({t:"partyGo",trip});
    b.receive({t:"partyReady",ok:true});
    const run = b.last("begin").run;
    a.receive({t:"loaded",run}); b.receive({t:"loaded",run});
    b.receive({t:"packet",run,from:a.id,d:{k:"win",secs:10}});
    assert.equal(a.last("packet"),undefined);
    assert.equal(battleData({k:"win",secs:10},true),true);
    b.drop();
    const c = connect("Bob");
    assert.notEqual(c.id,b.id);
    assert.equal(c.last("party"),undefined);
    c.receive({t:"loaded",run});
    assert.equal(c.last("welcomeRun"),undefined);
    assert.equal(a.last("left").from,b.id);
    assert.deepEqual(a.last("party").members,[]);
    b.receive({t:"enter",...avatar("NewName")});
    assert.equal(b.events.filter(m=>m.t==="welcome").length,1);
  } finally {room.close();}
});

test("P2P: an unapproved start and a substitution of the confirmed trip never launch a battle", () => {
  const sent = [], started = [];
  const player = createClient(m=>{sent.push(m);return true;},assert.fail);
  let view;
  player.attach(Network=>{
    view = new Network(()=>avatar("Bob"),{welcome(){},status(){},party(){},partyCheck(){},partyCheckEnd(){}});
    return {blocked:()=>null,start:(link,room)=>started.push({link,room})};
  });
  player.receive({t:"welcome",id:2,players:[]});
  player.receive({t:"party",leader:1,members:[{id:1,...avatar("Alice")},{id:2,...avatar("Bob")}]});
  const begin = {t:"begin",run:crypto.randomUUID(),trip};
  player.receive(begin);
  assert.equal(started.length,0);
  player.receive({t:"check",trip,ready:[1]});
  view.send({t:"partyReady",ok:true});
  player.receive({...begin,trip:{...trip,stage:"sewer"}});
  assert.equal(started.length,0);
  player.receive(begin);
  assert.equal(started.length,1);
  started[0].link.close();
  assert.equal(sent.at(-1).t,"return");
});

test("P2P: frames round-trip across UTF-8 chunk boundaries and reject oversized or malformed frames", () => {
  const packets = [];
  let closed = 0;
  const channel = { readyState:"open",bufferedAmount:0,send(frame){this.onmessage({data:frame.buffer});} };
  const send = wire(channel,m=>packets.push(m),()=>closed++);
  const message = {t:"packet",d:"廣場".repeat(12000)};
  assert.ok(send(message));
  assert.deepEqual(packets,[message]);
  channel.onmessage({data:new ArrayBuffer(20000)});
  assert.equal(closed,1);
  channel.onmessage({data:Uint8Array.of(1,1,2).buffer});
  assert.equal(closed,2);
});

test("P2P: cancellation closes pending channels and peer connections exactly once", async () => {
  let channels = 0, peers = 0, stops = 0;
  class FakePeer {
    createDataChannel(label) {
      return {label,ordered:true,readyState:"connecting",close(){channels++;}};
    }
    async setLocalDescription() {}
    close(){peers++;}
  }
  const transport = createTransport({open:assert.fail,close(){stops++;}},FakePeer);
  const generating = transport.generate();
  await Promise.resolve();
  transport.stop(); transport.stop();
  await assert.rejects(generating);
  assert.deepEqual([channels,peers,stops],[1,1,1]);
});

test("P2P: three players confirm one trip, transfer battle authority and regroup on the same channels", () => {
  const {room,connect,a,b} = setup();
  try {
    const c = connect("Cara");
    a.receive({t:"partyInvite",id:c.id});
    c.receive({t:"partyReply",ok:true});
    assert.equal(b.last("party").members.length,3);
    a.receive({t:"partyGo",trip});
    b.receive({t:"partyReady",ok:true});
    assert.equal(a.last("begin"),undefined);
    c.receive({t:"partyReady",ok:true});
    const run = a.last("begin").run;
    for (const p of [a,b,c]) {
      assert.equal(p.last("begin").run,run);
      p.receive({t:"loaded",run});
    }
    c.receive({t:"packet",run,d:{k:"hits",h:[[1,10]]}});
    assert.equal(a.last("packet").from,c.id);
    assert.equal(b.last("packet"),undefined);
    a.receive({t:"return",run});
    assert.equal(b.last("left").host,b.id);
    b.receive({t:"packet",run,d:{k:"over",win:true}});
    assert.equal(c.last("packet").from,b.id);
    for(const p of [b,c]) p.receive({t:"return",run});
    for(const [p,username] of [[a,"Alice"],[b,"Bob"],[c,"Cara"]]) p.receive({t:"enter",...avatar(username)});
    assert.ok(a.last("party").members.every(p=>p.online && !p.inRun));
    assert.equal(a.last("party").leader,a.id);
    assert.equal(c.last("welcome").players.length,2);
  } finally {room.close();}
});
