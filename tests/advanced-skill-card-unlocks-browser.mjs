import assert from 'node:assert/strict';
import{spawn}from'node:child_process';
import{readFile,mkdir,writeFile}from'node:fs/promises';
import{fileURLToPath}from'node:url';
import{chromium}from'playwright';
const repo=new URL('../',import.meta.url),server=spawn('python3',['serve_local.py','--no-browser','--port','0'],{cwd:fileURLToPath(repo)});
let browser;
try{
 const url=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Server did not start')),10000);
  server.stdout.on('data',data=>{const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once('error',reject);});
 browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader']});
 const page=await browser.newPage({locale:'zh-TW',serviceWorkers:'block'}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));await page.route('https://**',route=>route.abort());
 const main=await readFile(new URL('ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js',repo),'utf8');
 await page.route('**/build/main-B5fPZH1M.js',route=>route.fulfill({contentType:'text/javascript',body:main+`
  const unlockHero=(job,gender='m')=>({...OI(job,true),job,id:'unlock-audit',name:'技能解鎖驗證',slot:0,
    level:99,jobLevel:100,spec:0,secondarySpec:1,talents:{},advancedJob:glastAdvancement({job,look:{gender}}).id,
    look:{gender,hair:1,hairColor:0,cloth:0},record:II()});
  window.openUnlockTalents=()=>{cl();const hero={...unlockHero('knight'),spec:1,secondarySpec:0};io(hero);LG(hero.id,{onBack(){}});};
  window.readUnlockTalents=()=>yg(st('unlock-audit')).advancedSkills;
  window.verifyAdvancedCardUnlocks=async()=>{
    Gt.hide();document.getElementById('splash').classList.add('hidden');
    await Zi(unlockHero('knight'),undefined,An,'prontera');await W.world3d.whenReady();Es.ticker.stop();
    const game=W,rows=[];
    const configure=hero=>{
      for(const weapon of game.weapons)if(weapon.id!==game.basicAttack)weapon.destroy(game);
      game.weapons=game.weapons.filter(weapon=>weapon.id===game.basicAttack);game.slots=[];
      game.banished.clear();game.classDef=Oc(hero);game.loadout=yg(hero);game.recomputeStats();
    };
    const advancedPicks=picks=>picks.filter(pick=>isAdvancedSkill(pick.id)).map(pick=>pick.id).sort();
    const equal=(actual,expected,label)=>{if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error(label+': '+JSON.stringify(actual));};
    for(const job of ['knight','crusader','wizard','sage','hunter','bard','priest','monk','assassin','rogue','blacksmith','alchemist']){
      for(const gender of job==='bard'?['m','f']:['m']){
        const hero=unlockHero(job,gender),skills=advancedSkillsFor(hero);
        configure(hero);
        equal(advancedPicks(game.freshChoices()),[],job+' zero-point fresh cards');
        equal(advancedPicks(game.rollChoices()),[],job+' zero-point actual roll');
        if(!game.loadout.advancedCatalog.length||!game.startStats().ext.advancedJob)throw Error('Zero points removed promotion bonuses');
        for(const skill of skills){
          const learned={...hero,spec:skill.branch,secondarySpec:(skill.branch+1)%3,talents:{[skill.id+'.mastery']:1}};
          configure(learned);equal(advancedPicks(game.freshChoices()),[skill.id],skill.id+' first-point unlock');
          equal(advancedPicks(game.rollChoices()),[skill.id],skill.id+' actual unlock roll');
          if(game.weapons.some(weapon=>weapon.id===skill.id))throw Error('Talent point equipped a skill without choosing its card');
          configure({...learned,talents:{[skill.id+'.mastery']:5}});
          equal(advancedPicks(game.freshChoices()),[skill.id],skill.id+' five-rank card');
          io({...learned,talents:{}});const reset=st(hero.id);configure(reset);
          equal(advancedPicks(game.freshChoices()),[],skill.id+' reset saved card pool');
        }
        const legacySkill=skills.find(skill=>skill.branch===2);
        const legacy={...hero,talents:{[legacySkill.id+'.mastery']:2}};io(legacy);configure(st(hero.id));
        equal(advancedPicks(game.freshChoices()),[legacySkill.id],job+' invested legacy mastery');
        configure({...hero,advancedJob:undefined,talents:{[skills[0].id+'.mastery']:1}});
        equal(advancedPicks(game.freshChoices()),[],job+' unpromoted card pool');
        const chosen=skills[0],invested={...hero,talents:{[chosen.id+'.mastery']:1}};
        configure(invested);game.addWeapon(chosen.id);const snapshot=game.snapshot();
        configure(hero);game.restore(snapshot);
        if(game.skillLevel(chosen.id)!==1||!game.slots.includes(chosen.id))throw Error('Legacy owned run skill was lost');
        equal(advancedPicks(game.freshChoices()),[],job+' resume did not add unlearned new cards');
        if(!game.upgradeChoices().some(pick=>pick.id===chosen.id&&!pick.isNew))throw Error('Legacy acquired skill lost upgrade cards');
        rows.push({job:hero.advancedJob,zeroPointCards:0,verifiedUnlocks:skills.length,legacyRunPreserved:true});
      }
    }
    return rows;
  };
 `}));
 await page.goto(url,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.verifyAdvancedCardUnlocks&&!document.querySelector('#sp-play').disabled,null,{timeout:90000});
 const rows=await page.evaluate(()=>window.verifyAdvancedCardUnlocks());assert.equal(rows.length,13);
 await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>window.openUnlockTalents());
 await page.locator('#charpanel [data-tab="talents"]').click();const node=page.locator('[data-t="advanced_spiral.mastery"]');
 await node.hover();assert.match(await page.locator('.tooltip:visible').textContent(),/投入 1 點天賦/);
 await node.click();assert.deepEqual(await page.evaluate(()=>window.readUnlockTalents()),['advanced_spiral']);
 await node.click({button:'right'});assert.deepEqual(await page.evaluate(()=>window.readUnlockTalents()),[]);
 assert.deepEqual(errors,[]);const output=new URL('test-results/advanced-skill-card-unlocks/',repo);await mkdir(output,{recursive:true});
 await writeFile(new URL('verification.json',output),JSON.stringify({passed:true,routes:rows},null,2)+'\n');
 console.log('13 routes / 78 skill nodes verified: zero-point exclusion, first-point unlock, reset, actual rolls, and legacy run upgrades.');
}finally{await browser?.close();server.kill();}
