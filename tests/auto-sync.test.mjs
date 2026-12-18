import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {autoSyncPlan,recordFailure,shouldDeploy,syncBranchFor,waitingMessage} from "../scripts/auto-sync.mjs";
import {needsPlayer,VALIDATION_BRANCH} from "../scripts/sync-release.mjs";

const release="a".repeat(40),own="b".repeat(40);
const context=input=>({repository:"a/fork",eventName:"schedule",ref:"refs/heads/main",sha:own,defaultBranch:"main",...input});
const probes=({latest=release,status="behind"}={})=>{
  const compared=[];
  return {compared,probes:{
    latestRelease:async()=>{if(latest instanceof Error)throw latest;return latest;},
    compareFork:async branch=>{compared.push(branch);if(status instanceof Error)throw status;return status;},
  }};
};

test("scheduled runs and default-branch manual runs sync the default branch; others rehearse",()=>{
  assert.equal(syncBranchFor(context({})),"main");
  assert.equal(syncBranchFor(context({ref:"refs/heads/release",defaultBranch:"release"})),"release");
  assert.equal(syncBranchFor(context({eventName:"workflow_dispatch",ref:"refs/heads/feature"})),VALIDATION_BRANCH);
});

test("a fork already at or ahead of the release downloads nothing",async()=>{
  const same=probes();
  const identical=await autoSyncPlan(context({sha:release}),same.probes);
  assert.deepEqual([identical.status,identical.download,identical.lookup],["identical",false,false]);
  assert.deepEqual(same.compared,[]);
  const ahead=await autoSyncPlan(context({}),probes({status:"ahead"}).probes);
  assert.deepEqual([ahead.status,ahead.download],["ahead",false]);
});

test("a missing release, an unknown comparison or a behind fork runs the full sync",async()=>{
  for(const input of [{status:"behind"},{status:"diverged"},{status:new Error("HTTP 404")},{status:undefined},{latest:new Error("offline"),status:"ahead"}]){
    const plan=await autoSyncPlan(context({}),probes(input).probes);
    if(input.latest)assert.equal(plan.download,false,"comparison still decides when ls-remote fails");
    else assert.equal(plan.download,true,String(input.status));
  }
  const offline=await autoSyncPlan(context({}),probes({latest:"",status:new Error("offline")}).probes);
  assert.deepEqual([offline.download,offline.marker,offline.lookup],[true,"",false]);
});

test("only scheduled runs look for an earlier report, keyed by release and fork revision",async()=>{
  const scheduled=await autoSyncPlan(context({}),probes().probes);
  assert.equal(scheduled.marker,`auto-sync-blocked-${release}-${own}`);
  assert.equal(scheduled.lookup,true);
  assert.equal(scheduled.redeploy,false);
  const manual=await autoSyncPlan(context({eventName:"workflow_dispatch"}),probes().probes);
  assert.deepEqual([manual.marker,manual.lookup,manual.redeploy],[`auto-sync-blocked-${release}-${own}`,false,true]);
  const rehearsal=await autoSyncPlan(context({eventName:"workflow_dispatch",ref:"refs/heads/feature"}),probes().probes);
  assert.deepEqual([rehearsal.syncBranch,rehearsal.marker,rehearsal.lookup,rehearsal.redeploy],[VALIDATION_BRANCH,"",false,false]);
});

test("Pages runs after an update or a manual default-branch run only",()=>{
  assert.equal(shouldDeploy({updated:true}),true);
  assert.equal(shouldDeploy({updated:false,redeploy:true}),true);
  for(const state of [{},{updated:false},{redeploy:false},null])assert.equal(shouldDeploy(state),false);
  assert.match(waitingMessage(release),/^上游正式版 aaaaaaa 需要你手動處理.*Sync fork/);
});

test("only problems the fork owner must fix leave a marker; transient errors retry",()=>{
  const directory=mkdtempSync(join(tmpdir(),"ro-auto-sync-"));
  try{
    const env={GITHUB_WORKSPACE:directory,GITHUB_OUTPUT:join(directory,"out"),GITHUB_STEP_SUMMARY:join(directory,"summary")};
    recordFailure(new Error("GitHub HTTP 502"),{marker:"k",release},env);
    assert.equal(existsSync(join(directory,".auto-sync-blocked")),false);
    assert.equal(existsSync(env.GITHUB_OUTPUT),false);
    recordFailure(needsPlayer("conflict"),{marker:"",release},env);
    assert.equal(existsSync(join(directory,".auto-sync-blocked")),false);
    recordFailure(needsPlayer("conflict"),{marker:"k",release},env);
    assert.equal(readFileSync(join(directory,".auto-sync-blocked","release"),"utf8"),`${release}\n`);
    assert.equal(readFileSync(env.GITHUB_OUTPUT,"utf8"),"save_marker=true\n");
    assert.match(readFileSync(env.GITHUB_STEP_SUMMARY,"utf8"),/Auto Sync 沒有完成[\s\S]*只會通知這一次/);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

function run(command,directory,state){
  if(state)writeFileSync(join(directory,"ro-auto-sync.json"),JSON.stringify(state));
  const eventPath=join(directory,"event.json");
  writeFileSync(eventPath,JSON.stringify({repository:{default_branch:"main",fork:true}}));
  return spawnSync(process.execPath,[fileURLToPath(new URL("../scripts/auto-sync.mjs",import.meta.url)),command],{
    cwd:directory,encoding:"utf8",
    // TMPDIR can be inside a checkout. Never discover its origin or use a
    // network transport when the fixture exercises the failed sync path.
    env:{...process.env,GIT_DIR:join(directory,".git"),GIT_WORK_TREE:directory,GIT_ALLOW_PROTOCOL:"file",
      RUNNER_TEMP:directory,GITHUB_WORKSPACE:directory,GITHUB_OUTPUT:join(directory,"out"),GITHUB_STEP_SUMMARY:join(directory,"summary"),GITHUB_EVENT_PATH:eventPath,GITHUB_REPOSITORY:"a/fork",GITHUB_EVENT_NAME:"schedule",GITHUB_REF:"refs/heads/main",GITHUB_SHA:own,GH_TOKEN:""},
  });
}

test("the workflow steps share state through the runner's temporary folder",()=>{
  const directory=mkdtempSync(join(tmpdir(),"ro-auto-sync-runner-"));
  try{
    const waiting=run("waiting",directory,{release,syncBranch:"main"});
    assert.equal(waiting.status,0,waiting.stderr);
    assert.match(readFileSync(join(directory,"summary"),"utf8"),/Auto Sync 等待你處理[\s\S]*aaaaaaa/);
    const idle=run("finish",directory,{syncBranch:"main",updated:false,redeploy:false});
    assert.equal(idle.status,0,idle.stderr);
    assert.match(idle.stdout,/No Pages deployment needed/);
    // Outside a fork checkout the sync fails as a transient error: no marker.
    const failed=run("sync",directory,{syncBranch:"main",marker:"k",release});
    assert.equal(failed.status,1);
    assert.equal(existsSync(join(directory,"out")) && readFileSync(join(directory,"out"),"utf8").includes("save_marker"),false);
    assert.match(readFileSync(join(directory,"summary"),"utf8"),/Auto Sync 沒有完成/);
    assert.equal(run("unknown",directory).status,1);
  }finally{rmSync(directory,{recursive:true,force:true});}
});
