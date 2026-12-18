import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createPvpBuilds,PVP_BUILD_KEY,PVP_ATTRIBUTES} from '../ro-survivors-frontend-2026-12-02/standalone-pvp-builds.js';
const source=readFileSync(new URL('../ro-survivors-frontend-2026-12-02/build/soul_linker-JI7_ZzFw.js',import.meta.url),'utf8');
const nativeTalent=source.slice(source.indexOf('function gm('),source.indexOf('function NQ('));
const nativeStat=name=>source.match(new RegExp(`function ${name}\\([^]*?\\}(?=function)`))[0];
function fixture(storage=new Map()){
 const catalog={basic:{id:'basic',job:'swordsman',branch:0,row:0,maxRank:5},second:{id:'second',job:'knight',branch:0,row:0,maxRank:5},gate:{id:'gate',job:'swordsman',branch:0,row:2,maxRank:5,req:'basic'}};
 const ctx={Js:catalog,JT:5,cK:4,XK:{1:50,2:50},$n:id=>({rank:id==='knight'?2:1}),Wd:id=>id==='knight'?['swordsman','knight']:[id],HP:PVP_ATTRIBUTES.map(id=>({id})),nU:1,iU:48};
 vm.createContext(ctx);vm.runInContext(['NP','lU','dU','cU'].map(nativeStat).join('')+nativeTalent,ctx);
 const adapter={jobs:()=>['swordsman','knight','mage'],validSpec:(job,spec)=>job==='knight'||spec===null,
  statLeft:stats=>ctx.cU(99,stats),weapons:()=>[{id:1,twoHanded:false},{id:2,twoHanded:true}],defaultShield:()=>false,
  normalizeTalents:(job,points,spec)=>ctx.IQ(Object.entries(points),job,50,spec??(job==='knight'?-1:undefined)),
  character:(original,build)=>({id:original.id,stats:{...build.stats},talents:{...build.talents}})};
 const io={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
 return {builds:createPvpBuilds({adapter,storage:io,now:()=>12345}),ctx,adapter,io,storage};
}
test('PVP uses the actual native Lv 99 budget and rejects overspending, invalid talents, branches and weapons',()=>{
 const {builds,ctx}=fixture(),build=builds.blank('swordsman');assert.equal(ctx.dU(99),1273);assert.equal(ctx.cU(99,build.stats),1273);
 assert.ok(builds.normalize({...build,stats:{...build.stats,str:99}}));
 assert.equal(builds.normalize({...build,stats:Object.fromEntries(PVP_ATTRIBUTES.map(k=>[k,99]))}),null);
 for(const patch of [{stats:{...build.stats,str:0}},{stats:{...build.stats,str:1.5}},{talents:{basic:6}},{talents:{gate:1}},{talents:{unknown:1}},{spec:1},{weapon:99},{weapon:2,shield:true}])assert.equal(builds.normalize({...build,...patch}),null);
 const knight=builds.blank('knight');assert.equal(builds.normalize({...knight,talents:{second:1}}),null);assert.ok(builds.normalize({...knight,spec:0,talents:{basic:5,second:5}}));
});
test('three manual slots persist independently of the draft, last actual battle, and other jobs',()=>{
 const {builds,storage,adapter,io}=fixture(),blank=builds.blank('swordsman');
 for(let slot=0;slot<3;slot++)builds.save(slot,{...blank,stats:{...blank.stats,str:20+slot},talents:{basic:1}});
 assert.equal(builds.memory('swordsman').last,null);
 builds.apply({...blank,stats:{...blank.stats,str:30}});assert.equal(builds.memory('swordsman').last,null);
 builds.remember({...blank,stats:{...blank.stats,str:40}});
 const reloaded=createPvpBuilds({adapter,storage:io});
 assert.equal(reloaded.current('swordsman').stats.str,30);
 assert.equal(reloaded.memory('swordsman').last.build.stats.str,40);
 assert.deepEqual(reloaded.memory('swordsman').slots.map(s=>s.build.stats.str),[20,21,22]);
 assert.equal(reloaded.memory('mage').last,null);assert.ok(reloaded.memory('mage').slots.every(s=>s===null));
 assert.equal(storage.size,1);assert.ok(storage.has(PVP_BUILD_KEY));
 assert.throws(()=>builds.save(3,blank));assert.throws(()=>builds.save(-1,blank));
});
test('invalid or failed saves do not replace prior slots or alter original character objects',()=>{
 const {builds,storage,adapter}=fixture(),blank=builds.blank('swordsman');builds.save(0,blank);const before=storage.get(PVP_BUILD_KEY);
 assert.throws(()=>builds.save(0,{...blank,talents:{gate:1}}));assert.equal(storage.get(PVP_BUILD_KEY),before);
 const broken=createPvpBuilds({adapter,storage:{getItem:key=>storage.get(key),setItem(){throw Error('Quota');}}});
 assert.throws(()=>broken.save(0,{...blank,stats:{...blank.stats,str:20}}),/儲存失敗/);assert.equal(storage.get(PVP_BUILD_KEY),before);
 const original={id:'real',stats:{str:99},talents:{basic:5},inventory:[{id:'rare'}]},snapshot=structuredClone(original);
 const fighter=builds.character(original,blank);fighter.stats.str=5;assert.deepEqual(original,snapshot);
});
