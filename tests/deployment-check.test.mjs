import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

function fixture(run){
  const root=mkdtempSync(join(tmpdir(),"ro-deployment-"));
  const files={
    "index.html":'<link rel="stylesheet" href="style.css"><script type="module" src="main.js"></script>',
    "app-manifest.json":"{}","status.json":"{}","assets/manifest.json":"{}",
    "package.json":'{"type":"module"}',"main.js":'import "./dependency.js";',
    "dependency.js":"export const value=1;","style.css":"body{color:navy}",
  };
  for(const [name,body] of Object.entries(files)){
    mkdirSync(dirname(join(root,name)),{recursive:true});writeFileSync(join(root,name),body);
  }
  writeFileSync(join(root,"sw.js"),TEMPLATE);
  const check=()=>spawnSync("python3",[fileURLToPath(new URL("../scripts/check-deployment.py",import.meta.url)),"--root",root],{encoding:"utf8"});
  try{run({root,check});}finally{rmSync(root,{recursive:true,force:true});}
}
const TEMPLATE="const SHELL = 'ro-shell-__SHELL__';\nconst ASSETS = 'ro-assets-__ASSETS__';\nconst PRECACHE = JSON.parse(atob('__PRECACHE__'));\nconst RELEASE = '__RELEASE__';\n";
const render=root=>{
  const result=spawnSync("python3",[fileURLToPath(new URL("../scripts/precache.py",import.meta.url)),"--root",root],{encoding:"utf8"});
  assert.equal(result.status,0,result.stderr);
  const shell=result.stdout.match(/ro-shell-([0-9a-f]{12})/)[1],assets=result.stdout.match(/ro-assets-([0-9a-f]{12})/)[1];
  return {shell,assets,precache:JSON.parse(Buffer.from(result.stdout.match(/atob\('([^']+)'\)/)[1],"base64"))};
};

test("lightweight checks accept a complete shell and ignore external fonts without fetching them",()=>fixture(({root,check})=>{
  writeFileSync(join(root,"index.html"),readFileSync(join(root,"index.html"),"utf8")+'<link rel="stylesheet" href="https://invalid.example/font.css">');
  const result=check();assert.equal(result.status,0,result.stderr);
}));

test("sw.js is filled in with every shell file and its byte size, but not status or itself",()=>fixture(({root})=>{
  mkdirSync(join(root,"build"));writeFileSync(join(root,"build","chunk.js"),"export{};");
  writeFileSync(join(root,"standalone-new.js"),"export{};");writeFileSync(join(root,"legal.html"),"legal");
  const {precache}=render(root);
  assert.ok(precache.every(([, , hash]) => /^[a-f0-9]{64}$/.test(hash)));
  assert.deepEqual(precache.map(([name, size]) => [name, size]),[
    ["app-manifest.json",2],["build/chunk.js",9],["dependency.js",21],["index.html",85],["main.js",25],
    ["package.json",17],["standalone-new.js",9],["style.css",16],
  ]);
}));

test("a same-size change to a shell file or an asset gets a new cache version",()=>fixture(({root})=>{
  const before=render(root);
  writeFileSync(join(root,"dependency.js"),"export const value=2;");
  const code=render(root);
  assert.notEqual(code.shell,before.shell);assert.equal(code.assets,before.assets);
  writeFileSync(join(root,"assets/manifest.json"),"[]");
  const asset=render(root);
  assert.equal(asset.shell,code.shell);assert.notEqual(asset.assets,code.assets);
}));

test("sw.js carries the release.json version, or none without a release",()=>fixture(({root})=>{
  const release=()=>{
    const result=spawnSync("python3",[fileURLToPath(new URL("../scripts/precache.py",import.meta.url)),"--root",root],{encoding:"utf8"});
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout.match(/const RELEASE = ("[^"\n]*");/)[1]);
  };
  assert.equal(release(),"");
  writeFileSync(join(root,"release.json"),JSON.stringify({version:" 1.4.0 ",changes:[]}));
  assert.equal(release(),"1.4.0");
}));

test("committed cache versions are rejected so branches stop conflicting on sw.js",()=>fixture(({root,check})=>{
  writeFileSync(join(root,"sw.js"),TEMPLATE.replace("ro-shell-__SHELL__","ro-shell-0123456789ab"));
  const result=check();assert.equal(result.status,1);assert.match(result.stderr,/ro-shell-__SHELL__ exactly once/);
}));

test("a missing deployable file fails before publication",()=>fixture(({root,check})=>{
  rmSync(join(root,"style.css"));const result=check();assert.equal(result.status,1);assert.match(result.stderr,/Missing local resource/);
}));

test("invalid required JSON fails lightweight validation",()=>fixture(({root,check})=>{
  writeFileSync(join(root,"status.json"),"{invalid}");assert.equal(check().status,1);
}));

test("a broken index or corrupt pack cannot become a new offline release",()=>fixture(({root,check})=>{
  const index = join(root, "assets/startup-packs.json");
  writeFileSync(join(root, "standalone-startup-assets.js"), "export {};");
  assert.match(check().stderr, /Missing startup-packs\.json/);
  for (const body of ["null", "{invalid}", '{"version":2,"startup":null}']) {
    writeFileSync(index, body);
    const result = check();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Invalid startup-packs\.json/);
    assert.doesNotMatch(result.stderr, /Traceback/);
  }
  const file = "packs/startup-0000000000000000.bin";
  mkdirSync(join(root, "assets/packs"));
  writeFileSync(join(root, "assets", file), "corrupt");
  writeFileSync(index, JSON.stringify({version:2, startup:{packs:[{file, sha256:"0".repeat(64)}]}}));
  const result = check();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Corrupt startup pack/);
}));

test("manifestHash uses browser key ordering and rejects a stale index before publication",()=>fixture(({root,check})=>{
  const digest = data => createHash("sha256").update(data).digest("hex");
  const manifest = '{"items":{"20":{"name":"物品"},"3":{},"01":{},"1":{}}}';
  const manifestHash = digest(JSON.stringify(JSON.parse(manifest)));
  const sha256 = digest("pack"), file = "packs/startup-" + sha256.slice(0,16) + ".bin";
  mkdirSync(join(root,"assets/packs"));
  writeFileSync(join(root,"assets",file),"pack");
  writeFileSync(join(root,"assets/manifest.json"),manifest);
  writeFileSync(join(root,"assets/startup-packs.json"),JSON.stringify({
    version:2, manifestHash, startup:{entries:1,packs:[{file,sha256}]},
  }));
  assert.equal(check().status,0);
  writeFileSync(join(root,"assets/manifest.json"),manifest.replace("物品","物件"));
  const result = check();
  assert.equal(result.status,1);
  assert.match(result.stderr,/manifestHash.*build:startup/);
}));

test("relative static and dynamic imports must exist",()=>{
  for(const body of ['import "./missing.js";','const load=()=>import("./missing.js");'])fixture(({root,check})=>{
    writeFileSync(join(root,"main.js"),body);const result=check();assert.equal(result.status,1);assert.match(result.stderr,/missing.js/);
  });
});

test("an existing imported module must also be available offline",()=>fixture(({root,check})=>{
  mkdirSync(join(root,"extra"));writeFileSync(join(root,"extra","dependency.js"),"export const value=1;");
  writeFileSync(join(root,"main.js"),'import "./extra/dependency.js";');
  const result=check();assert.equal(result.status,1);assert.match(result.stderr,/missing from offline precache: extra\/dependency.js/);
}));

test("syntax errors are caught even when the cache manifest is up to date",()=>fixture(({root,check})=>{
  writeFileSync(join(root,"dependency.js"),"export const value=;");const result=check();assert.equal(result.status,1);assert.match(result.stderr,/JavaScript syntax error/);
}));

test("root-relative resources are rejected to preserve fork Pages subpaths",()=>fixture(({root,check})=>{
  writeFileSync(join(root,"index.html"),'<script src="/main.js"></script>');const result=check();assert.equal(result.status,1);assert.match(result.stderr,/not portable/);
}));
