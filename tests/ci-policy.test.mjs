import test from "node:test";
import assert from "node:assert/strict";
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync,spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {ciPolicy as decidePolicy,ciRouting,pullRequestFiles,UPSTREAM_REPOSITORY} from "../scripts/ci-policy.mjs";
import {ciValidate,UNRELEASED_MAINTENANCE} from "../scripts/ci-validate.mjs";
import {actionsContext} from "../scripts/actions-context.mjs";

// Existing publication fixtures assume a confirmed game-content change.
const ciPolicy=input=>decidePolicy({gameChanged:true,...input});

const upstreamPR={repository:UPSTREAM_REPOSITORY,eventName:"pull_request",ref:"refs/pull/12/merge"};

test("unchanged game content blocks deployment and full game tests on pushes and manual runs",()=>{
  for(const repository of [UPSTREAM_REPOSITORY,"a/fork"]){
    for(const eventName of ["push","workflow_dispatch"]){
      assert.deepEqual(ciPolicy({repository,eventName,ref:"refs/heads/main",gameChanged:false}),{fullTests:false,deploy:false});
    }
  }
});

test("an unknown content comparison cannot authorize a deployment",()=>{
  for(const eventName of ["push","workflow_dispatch"]){
    const input={repository:UPSTREAM_REPOSITORY,eventName,ref:"refs/heads/main"};
    assert.deepEqual(decidePolicy(input),{fullTests:true,deploy:false});
    assert.equal(ciPolicy({...input,gameChanged:null}).deploy,false);
    assert.equal(ciPolicy({...input,gameChanged:"true"}).deploy,false);
    assert.deepEqual(ciPolicy({...input,gameChanged:false,skipFullTests:true}),{fullTests:false,deploy:false});
  }
});

test("README, root Markdown, and documentation text and images keep PR validation lightweight",()=>{
  for(const changedFiles of [["README.md"],["CONTRIBUTING.md","README.zh-TW.md"],["README","LICENSE.txt"],["docs/guide.md","docs/images/github-sync-fork.png"],["docs/guide with\na newline.md"]]){
    assert.deepEqual(ciPolicy({...upstreamPR,changedFiles}),{fullTests:false,deploy:false});
  }
});

test("any code, CI, test, dependency, runtime asset, or unknown path keeps full PR tests",()=>{
  for(const path of ["scripts/ci-policy.mjs",".github/workflows/pages.yml","tests/ci-policy.test.mjs","package.json","package-lock.json","serve_local.py","ro-survivors-frontend-2026-12-02/index.html","ro-survivors-frontend-2026-12-02/README.md","ro-survivors-frontend-2026-12-02/assets/image.png","docs/example.js","other/guide.md","unknown.json","docs/../game.md"]){
    assert.deepEqual(ciPolicy({...upstreamPR,changedFiles:["README.md",path]}),{fullTests:true,deploy:false},path);
  }
});

test("missing, empty, or malformed change lists never skip upstream PR full tests",()=>{
  for(const changedFiles of [undefined,null,[],"README.md",[null],[{}],[""]]){
    assert.deepEqual(ciPolicy({...upstreamPR,changedFiles}),{fullTests:true,deploy:false});
  }
});

test("published content, not the current documentation file list, controls push and manual publication",()=>{
  for(const eventName of ["push","workflow_dispatch"]){
    assert.deepEqual(ciPolicy({...upstreamPR,eventName,ref:"refs/heads/main",changedFiles:["README.md"]}),{fullTests:true,deploy:eventName==="workflow_dispatch"});
  }
});

function withShallowPR(change,verify){
  const directory=mkdtempSync(join(tmpdir(),"ro-ci-pr-"));
  const source=join(directory,"source"),checkout=join(directory,"checkout");
  mkdirSync(source);
  const git=(...args)=>execFileSync("git",args,{cwd:source,encoding:"utf8",stdio:"pipe"});
  const write=(path,body)=>writeFileSync(join(source,path),body);
  try{
    git("init","-b","main");
    git("config","user.name","CI test");
    git("config","user.email","ci-test@example.invalid");
    mkdirSync(join(source,"docs"));
    write("README.md","Original README\n");
    write("game.js","export const value = 1;\n");
    write("docs/old.md","Existing documentation\n");
    git("add",".");git("commit","-m","Base");
    git("checkout","-b","feature");
    change({git,write,source});
    git("checkout","main");
    write("base-only.js","export const unrelated = 1;\n");
    git("add",".");git("commit","-m","Unrelated base update");
    git("merge","--no-ff","feature","-m","Synthetic PR merge");
    execFileSync("git",["clone","--quiet","--no-local","--depth=2","--branch","main",source,checkout],{stdio:"pipe"});
    assert.equal(execFileSync("git",["rev-parse","--is-shallow-repository"],{cwd:checkout,encoding:"utf8"}).trim(),"true");
    verify(checkout);
  }finally{rmSync(directory,{recursive:true,force:true});}
}

test("a depth-two PR checkout detects earlier documentation commits, renames and deletions without base-only changes",()=>{
  withShallowPR(({git,write})=>{
    write("README.md","Updated README\n");git("add",".");git("commit","-m","Earlier README update");
    git("mv","docs/old.md","docs/guide with\na newline.md");git("add",".");git("commit","-m","Rename guide");
  },checkout=>{
    const changedFiles=pullRequestFiles(checkout);
    assert.deepEqual(changedFiles,["README.md","docs/guide with\na newline.md","docs/old.md"]);
    const output=join(checkout,"outputs");
    const result=runScript("ci-validate.mjs",{cwd:checkout,output,eventName:"pull_request",ref:"refs/pull/12/merge",baseRef:"dev"});
    assert.equal(result.status,0,result.stderr);
    assert.equal(readFileSync(output,"utf8"),"full_tests=false\ndeploy=false\ngame_changed=\n");
  });
});

test("an earlier code commit cannot hide behind a documentation-only head commit",()=>{
  withShallowPR(({git,write})=>{
    write("game.js","export const value = 2;\n");git("add",".");git("commit","-m","Earlier code update");
    write("README.md","Updated README\n");git("add",".");git("commit","-m","Latest README update");
  },checkout=>{
    const changedFiles=pullRequestFiles(checkout);
    assert.deepEqual(changedFiles,["README.md","game.js"]);
    assert.deepEqual(ciPolicy({...upstreamPR,changedFiles}),{fullTests:true,deploy:false});
  });
});

test("moving code into documentation or documentation into code still runs full tests",()=>{
  for(const [from,to] of [["game.js","docs/example.md"],["docs/old.md","example.js"]]){
    withShallowPR(({git})=>{
      git("mv",from,to);git("commit","-am","Move file");
    },checkout=>{
      const changedFiles=pullRequestFiles(checkout);
      assert.ok(changedFiles.includes(from));assert.ok(changedFiles.includes(to));
      assert.deepEqual(ciPolicy({...upstreamPR,changedFiles}),{fullTests:true,deploy:false});
    });
  }
});

test("missing PR merge parents fall back to full tests",()=>{
  const directory=mkdtempSync(join(tmpdir(),"ro-ci-no-merge-"));
  try{
    // An empty repository has no merge parents, even inside another checkout.
    execFileSync("git",["init","--quiet",directory]);
    const changedFiles=pullRequestFiles(directory);
    assert.equal(changedFiles,null);
    assert.deepEqual(ciPolicy({...upstreamPR,changedFiles}),{fullTests:true,deploy:false});
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test("upstream PRs receive full tests without a deployment, including PR merge refs",()=>{
  assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY,eventName:"pull_request",ref:"refs/pull/12/merge"}),{fullTests:true,deploy:false});
});

test("upstream pushes only validate while manual runs can publish",()=>{
  for(const eventName of ["push","workflow_dispatch"]){
    assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY,eventName,ref:"refs/heads/main"}),{fullTests:true,deploy:eventName==="workflow_dispatch"});
  }
});

test("an explicitly selected manual fast deployment skips full tests on a release branch",()=>{
  for(const ref of ["refs/heads/main","refs/heads/dev"]){
    assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY,eventName:"workflow_dispatch",ref,skipFullTests:true}),{fullTests:false,deploy:true});
  }
});

test("the fast input cannot skip PR or push tests, or enable a feature-branch deployment",()=>{
  for(const [eventName,ref,deploy] of [["pull_request","refs/pull/8/merge",false],["push","refs/heads/main",false],["workflow_dispatch","refs/heads/feature",false]]){
    assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY,eventName,ref,skipFullTests:true}),{fullTests:true,deploy});
  }
});

test("downstream deploys its default branch, which the default github-pages environment allows",()=>{
  for(const repository of ["irons163/ro-survivors-github-page","another-owner/custom-name"]){
    for(const eventName of ["push","workflow_dispatch"]){
      assert.deepEqual(ciPolicy({repository,eventName,ref:"refs/heads/main"}),{fullTests:false,deploy:true});
    }
    assert.deepEqual(ciPolicy({repository,eventName:"push",ref:"refs/heads/release",defaultBranch:"release"}),{fullTests:false,deploy:true});
  }
});

test("older downstream Auto Sync copies keep deploying the legacy published branch",()=>{
  for(const eventName of ["push","workflow_dispatch"]){
    assert.deepEqual(ciPolicy({repository:"a/fork",eventName,ref:"refs/heads/published"}),{fullTests:false,deploy:true});
  }
});

test("downstream PRs, feature branches and the sync validation branch never publish",()=>{
  const repository="a/fork";
  assert.deepEqual(ciPolicy({repository,eventName:"pull_request",ref:"refs/pull/2/merge"}),{fullTests:false,deploy:false});
  for(const ref of ["refs/heads/dev","refs/heads/feature","refs/heads/codex/sync-validation"]){
    for(const eventName of ["push","workflow_dispatch"]){
      assert.deepEqual(ciPolicy({repository,eventName,ref}),{fullTests:false,deploy:false},ref);
    }
  }
});

test("upstream validates dev pushes and releases only from a manual dev or main run",()=>{
  assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY,eventName:"push",ref:"refs/heads/dev"}),{fullTests:true,deploy:false});
  assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY,eventName:"workflow_dispatch",ref:"refs/heads/dev"}),{fullTests:true,deploy:true});
  assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY,eventName:"push",ref:"refs/heads/published"}),{fullTests:false,deploy:false});
  assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY,eventName:"workflow_dispatch",ref:"refs/heads/published"}),{fullTests:true,deploy:false});
});

test("branch identity is portable and upstream matching is case-insensitive but exact",()=>{
  assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY.toUpperCase(),eventName:"push",ref:"refs/heads/release",defaultBranch:"release"}),{fullTests:true,deploy:false});
  assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY+"-copy",eventName:"push",ref:"refs/heads/main"}),{fullTests:false,deploy:true});
  assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY,eventName:"push",ref:"refs/heads/feature"}),{fullTests:false,deploy:false});
  assert.deepEqual(ciPolicy({repository:UPSTREAM_REPOSITORY,eventName:"workflow_dispatch",ref:"refs/heads/feature"}),{fullTests:true,deploy:false});
});

// Run a script the way a workflow step does: GitHub's environment variables
// and event payload are the only inputs.
function runScript(script,{cwd,output,repository=UPSTREAM_REPOSITORY,eventName,ref,baseRef="",event={}}){
  const eventPath=join(cwd,"event.json");
  writeFileSync(eventPath,JSON.stringify({repository:{default_branch:"main",fork:false},...event}));
  return spawnSync(process.execPath,[fileURLToPath(new URL(`../scripts/${script}`,import.meta.url))],{
    cwd,encoding:"utf8",
    env:{...process.env,GITHUB_OUTPUT:output,GITHUB_EVENT_PATH:eventPath,GITHUB_REPOSITORY:repository,GITHUB_EVENT_NAME:eventName,GITHUB_REF:ref,GITHUB_BASE_REF:baseRef,GITHUB_SHA:"a".repeat(40)},
  });
}

const context=(input)=>({repository:UPSTREAM_REPOSITORY,ref:"refs/heads/main",baseRef:"",defaultBranch:"main",sha:"a".repeat(40),inputs:{},...input});
const never=()=>assert.fail("not expected for this run");

test("routing keeps each job and check on the same runs as before the workflow was thinned",()=>{
  const route=input=>ciRouting(context(input));
  // Validate: PRs, manual runs, and pushes to a publication branch.
  assert.equal(route({eventName:"pull_request",ref:"refs/pull/3/merge"}).validate,true);
  assert.equal(route({eventName:"workflow_dispatch",ref:"refs/heads/feature"}).validate,true);
  for(const [repository,ref,validate] of [[UPSTREAM_REPOSITORY,"refs/heads/main",true],[UPSTREAM_REPOSITORY,"refs/heads/dev",true],[UPSTREAM_REPOSITORY,"refs/heads/published",false],[UPSTREAM_REPOSITORY,"refs/heads/feature",false],["a/fork","refs/heads/main",true],["a/fork","refs/heads/published",true],["a/fork","refs/heads/dev",false],["a/fork","refs/heads/codex/sync-validation",false]]){
    assert.equal(route({repository,eventName:"push",ref}).validate,validate,`${repository} ${ref}`);
  }
  assert.equal(route({repository:"a/fork",eventName:"push",ref:"refs/heads/release",defaultBranch:"release"}).validate,true);
  // Content comparison: non-PR runs on a publication branch.
  assert.equal(route({eventName:"push",ref:"refs/heads/dev"}).compareContent,true);
  assert.equal(route({eventName:"workflow_dispatch",ref:"refs/heads/feature"}).compareContent,false);
  assert.equal(route({eventName:"pull_request",ref:"refs/pull/3/merge"}).compareContent,false);
  // Maintenance PRs into main or published must keep the live game.
  for(const [baseRef,repository,requireLive] of [["main",UPSTREAM_REPOSITORY,true],["published",UPSTREAM_REPOSITORY,true],["dev",UPSTREAM_REPOSITORY,false],["main","a/fork",false]]){
    assert.equal(route({repository,eventName:"pull_request",ref:"refs/pull/3/merge",baseRef}).requireLive,requireLive,`${repository} ${baseRef}`);
  }
  // Releases: manual upstream runs from main or dev only.
  for(const [repository,eventName,ref,release] of [[UPSTREAM_REPOSITORY,"workflow_dispatch","refs/heads/main",true],[UPSTREAM_REPOSITORY,"workflow_dispatch","refs/heads/dev",true],[UPSTREAM_REPOSITORY,"push","refs/heads/dev",false],[UPSTREAM_REPOSITORY,"workflow_dispatch","refs/heads/feature",false],["a/fork","workflow_dispatch","refs/heads/main",false]]){
    const routing=route({repository,eventName,ref});
    assert.equal(routing.release,release,`${repository} ${eventName} ${ref}`);
    assert.equal(routing.releaseCheck,release);
  }
});

test("Validate compares content before choosing tests and deployment",async()=>{
  for(const changed of [true,false]){
    const result=await ciValidate(context({eventName:"workflow_dispatch"}),{content:async()=>({changed,reason:"test",previousSha:null}),readiness:async()=>[{branch:"main"}],changedFiles:never});
    assert.deepEqual([result.fullTests,result.deploy,result.gameChanged],[changed,changed,changed]);
  }
  const fork=await ciValidate(context({repository:"a/fork",eventName:"push",ref:"refs/heads/published"}),{content:async()=>({changed:true,reason:"test"}),readiness:never,changedFiles:never});
  assert.deepEqual([fork.fullTests,fork.deploy],[false,true]);
});

test("Validate leaves the game unknown, and deployment off, when no comparison applies",async()=>{
  const result=await ciValidate(context({eventName:"workflow_dispatch",ref:"refs/heads/feature"}),{content:never,readiness:never,changedFiles:never});
  assert.deepEqual([result.fullTests,result.deploy,result.gameChanged],[true,false,null]);
});

test("Validate stops on a failed comparison, unreleased maintenance, or a release that cannot fast-forward",async()=>{
  await assert.rejects(ciValidate(context({eventName:"push"}),{content:async()=>{throw new Error("HTTP 502");},readiness:never,changedFiles:never}),/Game content comparison failed; deployment blocked: HTTP 502/);
  await assert.rejects(ciValidate(context({eventName:"pull_request",ref:"refs/pull/3/merge",baseRef:"main"}),{content:async()=>({changed:true}),readiness:never,changedFiles:()=>["README.md"]}),new RegExp(UNRELEASED_MAINTENANCE));
  const live=await ciValidate(context({eventName:"pull_request",ref:"refs/pull/3/merge",baseRef:"main"}),{content:async()=>({changed:false}),readiness:never,changedFiles:()=>["README.md"]});
  assert.deepEqual([live.fullTests,live.deploy],[false,false]);
  await assert.rejects(ciValidate(context({eventName:"workflow_dispatch",ref:"refs/heads/dev"}),{content:async()=>({changed:true}),readiness:async()=>{throw new Error("main 有發布版本以外的提交");},changedFiles:never}),/main 有發布版本以外的提交/);
});

test("only an explicit manual fast-deployment input skips full tests",async()=>{
  for(const [eventName,value,fullTests] of [["workflow_dispatch","true",false],["workflow_dispatch",true,false],["workflow_dispatch","false",true],["push","true",true]]){
    const result=await ciValidate(context({eventName,inputs:{skip_full_tests:value}}),{content:async()=>({changed:true}),readiness:async()=>[],changedFiles:never});
    assert.equal(result.fullTests,fullTests,`${eventName} ${value}`);
  }
});

test("the runners read GitHub's environment and event payload and write lowercase outputs",()=>{
  const directory=mkdtempSync(join(tmpdir(),"ro-ci-runner-"));
  try{
    const route=join(directory,"route");
    const routed=runScript("ci-policy.mjs",{cwd:directory,output:route,eventName:"workflow_dispatch",ref:"refs/heads/dev"});
    assert.equal(routed.status,0,routed.stderr);
    assert.equal(readFileSync(route,"utf8"),"validate=true\nrelease=true\n");
    const skipped=join(directory,"skipped");
    const fork=runScript("ci-policy.mjs",{cwd:directory,output:skipped,repository:"a/fork",eventName:"push",ref:"refs/heads/feature"});
    assert.equal(fork.status,0,fork.stderr);
    assert.equal(readFileSync(skipped,"utf8"),"validate=false\nrelease=false\n");
    const eventPath=join(directory,"event.json");
    writeFileSync(eventPath,JSON.stringify({repository:{default_branch:"release",fork:true},inputs:{skip_full_tests:"true"},pull_request:{base:{ref:"main"}}}));
    assert.deepEqual(actionsContext({GITHUB_EVENT_PATH:eventPath,GITHUB_REPOSITORY:"a/fork",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/release",GITHUB_SHA:"b"}),
      {repository:"a/fork",eventName:"workflow_dispatch",ref:"refs/heads/release",sha:"b",baseRef:"main",defaultBranch:"release",fork:true,inputs:{skip_full_tests:"true"}});
    assert.equal(actionsContext({GITHUB_EVENT_PATH:join(directory,"missing.json")}).defaultBranch,"main");
  }finally{rmSync(directory,{recursive:true,force:true});}
});
