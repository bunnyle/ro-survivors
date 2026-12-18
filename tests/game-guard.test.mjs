import {test} from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {readFile} from "node:fs/promises";
import {createGuard, limiter} from "../server/game-guard/guard.mjs";

const origin = "https://irons163.github.io";
const dest = "https://xaidating.com/auth/callback?client=ro-survivors";
const user = {email:"demo@example.test", password:"12345678"};
const url = action => action + "?redirect_to=" + encodeURIComponent(dest);
const proof = {gotrue_meta_security:{captcha_token:"proof"}};

async function fixture(t) {
  const calls = [];
  let outcome = {success:true, hostname:"irons163.github.io", action:"signup"};
  const server = createGuard({secret:"test-only", key:"sb_publishable_fixture", request: async (target, init) => {
    if (target.startsWith("https://challenges.cloudflare.com/")) {
      assert.equal(init.body.get("secret"), "test-only");
      assert.equal(init.body.get("response"), "proof");
      if (outcome === null) throw Error("timeout");
      return Response.json(outcome);
    }
    calls.push({target, headers:init.headers, body:JSON.parse(init.body)});
    return Response.json({ok:true});
  }}).listen(0, "127.0.0.1");
  t.after(() => {server.closeAllConnections(); server.close();});
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const send = (path, body, headers={}) => fetch(base + (body ? "/auth/v1/" : "/") + path, {
    method: !body ? "GET" : path==="user" ? "PUT" : "POST", body:JSON.stringify(body),
    headers: {origin, "x-ro-client-ip":"127.0.0.1", authorization:"Bearer fixture", ...headers},
  });
  return {send, calls, result:value=>{outcome=value;}};
}

test("mail requires a fresh proof bound to the allowed host and action, fails closed", async t => {
  const {send, calls, result} = await fixture(t);
  assert.equal((await send(url("signup"), user)).status, 403);
  for (const extra of [{success:false},{hostname:"unknown-ai-game.github.io"},{hostname:"example.test"},{action:"otp"}]) {
    result({success:true,hostname:"irons163.github.io",action:"signup",...extra});
    assert.equal((await send(url("signup"), {...user,...proof})).status, 403);
  }
  result(null);
  assert.equal((await send(url("signup"), {...user,...proof})).status, 503);
  assert.equal(calls.length,0);
  for (const action of ["signup","otp","resend"]) {
    result({success:true,hostname:"irons163.github.io",action});
    const path = url(action)+(action==="otp"?"-reset-password":"");
    assert.equal((await send(path,{...user,...proof,create_user:true})).status,200);
    const {target,body,headers}=calls.at(-1);
    assert.ok(target.endsWith("/auth/v1/"+path));
    assert.equal(body.gotrue_meta_security,undefined);
    assert.equal(headers.authorization,undefined);
    if(action==="otp") assert.equal(body.create_user,false);
    if(action!=="signup") assert.equal(body.password,undefined);
  }
});

test("server enforces Unicode length and byte limit on signup, password login and password changes",async t=>{
  const {send,calls}=await fixture(t);
  for (const path of [url("signup"),"user","token?grant_type=password"]) {
    for(const password of ["1234567","😀".repeat(7),"界".repeat(25),null]) {
      assert.equal((await send(path,{...user,password,...proof})).status,422);
    }
    assert.equal((await send(path,{...user,password:"😀".repeat(8),...proof})).status,200);
  }
  assert.equal(calls.length,3);
  assert.deepEqual(calls[1].body,{password:"😀".repeat(8)});
  assert.equal(calls[1].headers.authorization,"Bearer fixture");
  assert.equal((await send("token?grant_type=refresh_token",{refresh_token:"test"})).status,200);
  assert.deepEqual(calls.at(-1).body,{refresh_token:"test"});
});

test("mail quotas follow a normalized address across IPs, REST buckets are independent", async t=>{
  const {send,calls}=await fixture(t);
  for(let i=0;i<6;i++){
    const res=await send(url("signup"),{...user,...proof,email:i%2?user.email.toUpperCase():user.email},{"x-ro-client-ip":"192.0.2."+i});
    assert.equal(res.status,i<5?200:429);
    if(i===5) assert.ok(res.headers.get("retry-after"));
  }
  for(const [name,max] of [["ro_request_friend",10],["ro_find_friend",24],["ro_cloud_commit",48]]){
    for(let i=0;i<=max;i++) {
      const res=await send("limit",undefined,{"x-ro-path":"/rest/v1/rpc/"+name});
      assert.equal(res.status,i<max?204:429);
      if (i===max) assert.equal((await res.json()).code,"PT429");
    }
  }
  assert.equal(calls.length,5);
});

test("limiter has a hard memory bound and reclaims expired entries",()=>{
  let time=0;
  const limit=limiter(()=>time,1);
  assert.equal(limit("first",1),0);
  assert.equal(limit("first",1),60);
  assert.ok(limit("second",1)>0);
  time=60001;
  assert.equal(limit("second",1),0);
});

test("the SQL catalog matches the released game",async()=>{
  // Supply the minimum browser globals needed for the bundled registry.
  const originals=new Map();
  const set=(key,value)=>{
    originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
    Object.defineProperty(globalThis,key,{configurable:true,value});
  };
  try {
    set("document",{createElement:()=>({relList:{supports:()=>true},getContext:()=>({})}),addEventListener(){},querySelectorAll:()=>[]});
    set("window",{addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})});
    set("localStorage",{getItem(){},setItem(){}});
    set("location",new URL("http://localhost/"));
    const {bg:items,bG:cards}=await import("../ro-survivors-frontend-2026-12-02/build/soul_linker-JI7_ZzFw.js");
    const sql=await readFile(new URL("../server/game-security.sql",import.meta.url),"utf8");
    for(const [label,ids] of Object.entries({
      items:Object.keys(items),cards:Object.keys(cards),
      rare_items:Object.keys(items).filter(id=>items[id].rare),
      rare_cards:Object.keys(cards).filter(id=>cards[id].tier>=4),
    })) assert.ok(sql.includes(label+" constant integer[] := '{"+ids.join(",")+"}';"),label);
  } finally {
    for (const [key,descriptor] of originals) {
      if(descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  }
});
