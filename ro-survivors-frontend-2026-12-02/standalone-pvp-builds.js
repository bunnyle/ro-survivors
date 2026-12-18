export const PVP_BUILD_LEVEL = 99;
export const PVP_BUILD_KEY = "ro-survivors.pvp-builds.v1";
export const PVP_BUILD_SLOTS = 3;
export const PVP_ATTRIBUTES = Object.freeze(["str","agi","vit","int","dex","luk"]);
const record=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const copy=value=>JSON.parse(JSON.stringify(value));

// The native adapter supplies the real stat costs, job caps and talent prerequisites.
// PVP builds have their own storage and never pass through character-save mutation.
export function createPvpBuilds({adapter,storage=globalThis.localStorage,now=Date.now}) {
  let readError=false;
  function normalize(value,job=value?.job){
    if(!record(value)||value.v!==1||value.job!==job||!adapter.jobs().includes(job)||!record(value.stats)||!record(value.talents))return null;
    if(!PVP_ATTRIBUTES.every(key=>Number.isInteger(value.stats[key])&&value.stats[key]>=1&&value.stats[key]<=99))return null;
    const stats=Object.fromEntries(PVP_ATTRIBUTES.map(key=>[key,value.stats[key]]));
    if(adapter.statLeft(stats)<0||![null,0,1,2].includes(value.spec)||!adapter.validSpec(job,value.spec))return null;
    const weapons=adapter.weapons(job),weapon=weapons.find(w=>w.id===value.weapon);
    if(!weapon||typeof value.shield!=="boolean"||value.shield&&weapon.twoHanded)return null;
    if(Object.keys(value.talents).some(key=>["__proto__","constructor","prototype"].includes(key)))return null;
    const talents=adapter.normalizeTalents(job,value.talents,value.spec);
    const keys=Object.keys(value.talents);
    if(keys.length!==Object.keys(talents).length||keys.some(key=>!Number.isInteger(value.talents[key])||value.talents[key]<=0||talents[key]!==value.talents[key]))return null;
    return {v:1,job,stats,talents,spec:value.spec,weapon:weapon.id,shield:value.shield};
  }
  function blank(job){
    if(!adapter.jobs().includes(job))throw Error("不支援這個 PVP 職業。");
    const weapon=adapter.weapons(job)[0];
    return {v:1,job,stats:Object.fromEntries(PVP_ATTRIBUTES.map(key=>[key,1])),talents:{},spec:null,weapon:weapon.id,shield:!weapon.twoHanded&&adapter.defaultShield(job)};
  }
  function read(){
    try{
      const raw=storage.getItem(PVP_BUILD_KEY),data=raw?JSON.parse(raw):null;
      readError=false;return data?.v===1&&record(data.jobs)?data:{v:1,jobs:{}};
    }catch{readError=true;return {v:1,jobs:{}};}
  }
  function entry(value,job){
    const build=normalize(value?.build,job);
    return build?{build,at:Number.isFinite(value.at)?value.at:0}:null;
  }
  function memory(job){
    const data=read(),saved=Object.hasOwn(data.jobs,job)?data.jobs[job]:null;
    return {last:entry(saved?.last,job),slots:Array.from({length:PVP_BUILD_SLOTS},(_,i)=>entry(saved?.slots?.[i],job)),draft:normalize(saved?.draft,job),readError};
  }
  function write(job,change){
    const data=read(),previous=memory(job);
    if(readError)throw Error("無法讀取 PVP 配置，請檢查瀏覽器的儲存權限。");
    const value={last:previous.last,slots:previous.slots,draft:previous.draft};change(value);
    data.jobs[job]=value;
    try{storage.setItem(PVP_BUILD_KEY,JSON.stringify(data));}
    catch{throw Error("PVP 配置儲存失敗，請檢查瀏覽器空間或儲存權限。");}
  }
  const requireBuild=build=>{const valid=normalize(build);if(!valid)throw Error("配點無效：請檢查剩餘點數、技能前置與專精分支。");return valid;};
  return Object.freeze({adapter,blank,normalize,memory,
    current(job){const m=memory(job);return copy(m.draft??m.last?.build??blank(job));},
    apply(build){const valid=requireBuild(build);write(valid.job,m=>{m.draft=valid;});return copy(valid);},
    save(slot,build){if(!Number.isInteger(slot)||slot<0||slot>=PVP_BUILD_SLOTS)throw Error("無效的配置格。");const valid=requireBuild(build);write(valid.job,m=>{m.slots[slot]={build:valid,at:now()};});},
    remember(build){const valid=requireBuild(build);write(valid.job,m=>{m.last={build:valid,at:now()};});},
    character(character,build){return adapter.character(character,requireBuild(build));},
  });
}
