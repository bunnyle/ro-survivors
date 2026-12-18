import test from "node:test";
import assert from "node:assert/strict";
import {mkdirSync,mkdtempSync,readdirSync,readFileSync,readlinkSync,symlinkSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {stagePages} from "../scripts/stage-pages.mjs";
import {GAME_DIRECTORY,gameFingerprint,localGameTree,lastSuccessfulDeployment,contentPlan} from "../scripts/game-content.mjs";

const a="a".repeat(40),b="b".repeat(40),c="c".repeat(40);
const repository="owner/game";
const blob=(path,sha=a,mode="100644")=>({path,sha,mode,type:"blob"});
const base=[blob(`${GAME_DIRECTORY}/index.html`),blob(`${GAME_DIRECTORY}/assets/sprite.png`,b),blob(`${GAME_DIRECTORY}/backup-info/readme.txt`,c)];
const deployment=(id,sha=b,extra={})=>({id,sha,ref:"main",environment:"github-pages",...extra});

test("different commit metadata, root documents, CI, and excluded backups do not change published content",()=>{
  const changed=[...base.slice(0,2),blob(`${GAME_DIRECTORY}/backup-info/readme.txt`,a),blob("README.md",c),blob(".github/workflows/pages.yml",b),blob("docs/ci.md",c)];
  assert.equal(gameFingerprint(changed),gameFingerprint(base));
  assert.equal(gameFingerprint([...base].reverse()),gameFingerprint(base));
});

test("game byte changes, additions, deletions and renames all change the fingerprint",()=>{
  for(const changed of [
    [blob(base[0].path,c),...base.slice(1)],
    [...base,blob(`${GAME_DIRECTORY}/new asset\nfile.png`,c)],
    base.slice(0,1),
    [blob(`${GAME_DIRECTORY}/renamed.html`),...base.slice(1)],
  ])assert.notEqual(gameFingerprint(changed),gameFingerprint(base));
});

test("the script that fills in sw.js at staging is part of the published content",()=>{
  const generator=[...base,blob("scripts/precache.py")];
  assert.notEqual(gameFingerprint(generator),gameFingerprint(base));
  assert.notEqual(gameFingerprint([...base,blob("scripts/precache.py",b)]),gameFingerprint(generator));
  assert.throws(()=>gameFingerprint([blob("scripts/precache.py")]),/empty/);
});

test("executable permissions are ignored but file versus symlink behavior is preserved",()=>{
  assert.equal(gameFingerprint([blob(base[0].path,a,"100755"),...base.slice(1)]),gameFingerprint(base));
  assert.notEqual(gameFingerprint([blob(base[0].path,a,"120000"),...base.slice(1)]),gameFingerprint(base));
});

test("missing, duplicate and unsupported game trees cannot silently authorize publication",()=>{
  for(const entries of [null,[],[blob("README.md")],[...base,base[0]],[{...base[0],type:"commit",mode:"160000"}],[{...base[0],sha:"unknown"}]]){
    assert.throws(()=>gameFingerprint(entries));
  }
});

test("only the latest successful default-branch Pages deployment is a baseline",async()=>{
  const get=async path=>{
    if(path.includes("/deployments?"))return [deployment(5,b,{ref:"feature"}),deployment(4,b,{environment:"preview"}),deployment(3),deployment(2),deployment(1,a)];
    if(path.includes("/3/"))return [{state:"failure"}];
    if(path.includes("/2/"))return [{state:"in_progress"}];
    if(path.includes("/1/"))return [{state:"success"}];
    assert.fail(`Unexpected request: ${path}`);
  };
  assert.equal((await lastSuccessfulDeployment(get,repository,"main")).sha,a);
});

test("the successful baseline can be on a later page of deployment history",async()=>{
  const get=async path=>{
    if(path.endsWith("&page=1"))return Array.from({length:100},(_,i)=>deployment(200-i));
    if(path.endsWith("&page=2"))return [deployment(99,a)];
    return [{state:path.includes("/99/")?"success":"failure"}];
  };
  assert.equal((await lastSuccessfulDeployment(get,repository,"main")).sha,a);
});

test("a fork can compare its published branch against a previous main deployment",async()=>{
  const get=async path=>path.includes("/deployments?")?[deployment(2,a,{ref:"main"})]:[{state:"success"}];
  assert.equal((await lastSuccessfulDeployment(get,repository,null)).sha,a);
});

function publishedTreeGet(entries,extra={}){
  return async path=>{
    if(path.includes("/deployments?"))return [deployment(1)];
    if(path.includes("/statuses?"))return [{state:"success"}];
    if(path.includes("/git/trees/"))return {truncated:false,tree:entries,...extra};
    assert.fail(`Unexpected request: ${path}`);
  };
}

test("a different commit with identical published files is not deployed",async()=>{
  const result=await contentPlan({get:publishedTreeGet(base),repository,entries:[...base,blob("README.md",c)]});
  assert.equal(result.changed,false);
  assert.equal(result.previousSha,b);
});

test("changed game content and rollbacks to older content remain publishable",async()=>{
  const changed=[blob(base[0].path,c),...base.slice(1)];
  for(const [previous,current] of [[base,changed],[changed,base]]){
    assert.equal((await contentPlan({get:publishedTreeGet(previous),repository,entries:current})).changed,true);
  }
});

test("the first publication is allowed when the repository has no successful deployment",async()=>{
  const result=await contentPlan({get:async()=>[],repository,entries:base});
  assert.equal(result.changed,true);
  assert.equal(result.previousSha,null);
});

test("API errors, truncated metadata and malformed responses block publication",async()=>{
  for(const get of [
    async()=>{throw new Error("GitHub HTTP 403");},
    async()=>({}),
    publishedTreeGet(base,{truncated:true}),
    publishedTreeGet(base,{truncated:false,tree:[]}),
    async path=>path.includes("/deployments?")?[deployment(1)]:[],
    async path=>path.includes("/deployments?")?[deployment(1)]:[{state:"inactive"}],
  ])await assert.rejects(contentPlan({get,repository,entries:base}));
});

test("the local Git tree and GitHub tree representations produce the same fingerprint",()=>{
  const directory=mkdtempSync(join(tmpdir(),"ro-game-tree-"));
  const git=(...args)=>execFileSync("git",args,{cwd:directory,encoding:"utf8",stdio:"pipe"});
  try{
    git("init","-b","main");git("config","user.name","CI test");git("config","user.email","ci-test@example.invalid");
    mkdirSync(join(directory,GAME_DIRECTORY,"backup-info"),{recursive:true});
    writeFileSync(join(directory,GAME_DIRECTORY,"index.html"),"game v1");
    writeFileSync(join(directory,GAME_DIRECTORY,"backup-info","notes.txt"),"backup v1");
    git("add",".");git("commit","-m","First game");
    const before=localGameTree(directory);
    const fingerprint=gameFingerprint(before);
    writeFileSync(join(directory,"README.md"),"Docs only");
    writeFileSync(join(directory,GAME_DIRECTORY,"backup-info","notes.txt"),"backup v2");
    git("add",".");git("commit","-m","Docs and excluded backup");
    assert.equal(gameFingerprint(localGameTree(directory)),fingerprint);
    writeFileSync(join(directory,GAME_DIRECTORY,"index.html"),"game v2");
    git("add",".");git("commit","-m","Game change");
    assert.notEqual(gameFingerprint(localGameTree(directory)),fingerprint);
    assert.equal(gameFingerprint(before.map(e=>({...e,size:123,url:"unused"}))),fingerprint);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test("the staged site holds exactly the files the content fingerprint covers",()=>{
  const directory=mkdtempSync(join(tmpdir(),"ro-stage-pages-"));
  try{
    const game=join(directory,GAME_DIRECTORY);
    for(const path of ["assets","backup-info","nested/backup-info"])mkdirSync(join(game,path),{recursive:true});
    for(const path of ["index.html",".nojekyll","assets/sprite.png","backup-info/old.html","nested/backup-info/kept.txt"])writeFileSync(join(game,path),path);
    symlinkSync("index.html",join(game,"start.html"));
    const template="const SHELL = 'ro-shell-__SHELL__';\nconst ASSETS = 'ro-assets-__ASSETS__';\nconst PRECACHE = JSON.parse(atob('__PRECACHE__'));\nconst RELEASE = '__RELEASE__';\n";
    writeFileSync(join(game,"sw.js"),template);
    const staged=stagePages(join(directory,"pages"),{root:directory});
    const files=[];
    const walk=(folder,prefix="")=>{for(const entry of readdirSync(folder,{withFileTypes:true})){
      const path=`${prefix}${entry.name}`;
      if(entry.isDirectory())walk(join(folder,entry.name),`${path}/`);else files.push(path);
    }};
    walk(staged);
    assert.deepEqual(files.sort(),[".nojekyll","assets/sprite.png","index.html","nested/backup-info/kept.txt","start.html","sw.js"]);
    assert.equal(readlinkSync(join(staged,"start.html")),"index.html");
    // Only the published copy gets cache versions; the source keeps its placeholders.
    const worker=readFileSync(join(staged,"sw.js"),"utf8");
    assert.match(worker,/const SHELL = 'ro-shell-[0-9a-f]{12}';/);
    assert.match(worker,/const ASSETS = 'ro-assets-[0-9a-f]{12}';/);
    const digest=createHash("sha256").update("index.html").digest("hex");
    assert.deepEqual(JSON.parse(Buffer.from(worker.match(/atob\('([^']+)'\)/)[1],"base64")),[["index.html",10,digest]]);
    assert.equal(readFileSync(join(game,"sw.js"),"utf8"),template);
    assert.throws(()=>stagePages("",{root:directory}),/Missing Pages staging folder/);
    assert.throws(()=>stagePages(join(directory,"x"),{root:join(directory,"none")}));
  }finally{rmSync(directory,{recursive:true,force:true});}
});
