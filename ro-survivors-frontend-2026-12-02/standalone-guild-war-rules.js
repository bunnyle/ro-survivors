import {towerSkillSelection} from "./standalone-tower-skills.js";
import {WAR_JOBS,WAR_CARDS,WAR_ACTIONS,WAR_MONSTERS,WAR_VISUALS,WAR_WEAPONS,WAR_TALENTS} from "./standalone-guild-war-catalog.js";
export {WAR_JOBS,WAR_CARDS,WAR_ACTIONS,WAR_MONSTERS,WAR_WEAPONS,WAR_TALENTS};

export const HOUR = 3600000;
// prt_throne uses two 32-unit walk cells per terrain tile. Keep the
// battlefield inside the palace, separate from the exterior story map.
export const WAR_STAGE = "prt_castle";
export const WAR_MAP = "prt_throne";
export const CELL = 32;
export const CENTER = Object.freeze({id:0,x:70*CELL,y:50*CELL});
export const HALL = Object.freeze({x0:50*CELL,x1:90*CELL-1,y0:15*CELL,y1:100*CELL-1});
export const WAR_PROTOCOL = 5;
export const targetNid = id => id<0 ? -2*id : id*2+1;
export const METAL_HP = 142000;
export const METAL_PROTECTION_MS = 30000;
export const WAR_RESTART_MS = 10000;
export const PVP_RATIO = 0.10;
export const RESPAWN = 7000;
export const MAX_PERSONAL_LEVELS=5;
export const MAX_EXTRA_CHESTS=2;
export const guaranteedChests=level=>Math.floor(level/5);
export const chestLimit=level=>guaranteedChests(level)+MAX_EXTRA_CHESTS;
// Same requirements as expedition gems. The catalog check compares the
// server-side curve with the native engine without importing it on the server.
export function warXpNext(level){
  const xp=6+level*7+level*level*.8;
  return Math.max(4,Math.ceil(xp*Math.min(1,.35+.65*(level-1)/24)));
}
export const SLOTS = {
  weapon:["武器",2],headgear:["頭飾",1],shield:["盾牌",1],armor:["鎧甲",1],
  garment:["披肩",1],shoes:["鞋子",1],accessory:["飾品",2],
};
// All issued variants keep their original index when filtered by job.
export const STANDARD = {
  weapon:Object.values(WAR_WEAPONS).map(({name,attack,twoHanded})=>{
    const [effect,stats]=attack==="atk_rod"||attack==="atk_book" ? ["魔法攻擊 +20%",{magic:.20}]
      : ["atk_bow","atk_gun","atk_shuriken","atk_instrument","atk_whip"].includes(attack)
        ? ["普攻速度 +10%",{basicAttackSpeed:.10}] : ["攻擊 +35",{power:35}];
    return ["制式"+name,(twoHanded?"雙手":"單手")+" · "+effect,stats];
  }),
  headgear:[["騎兵頭盔","生命 +80",{maxHp:80}],["戰術頭巾","急速 +6%",{haste:.06}],
    ["斥候護額","生命 +80",{maxHp:80}],["法術頭冠","生命 +80",{maxHp:80}]],
  shield:[["守衛圓盾","減傷 6%",{damageReduction:.06}],["斥候小盾","閃避 +6%",{flee:.06}]],
  armor:[["守城重甲","生命 +180，移速 −5%",{maxHp:180,speedMult:-.05}],["突擊輕甲","傷害 +7%",{damageMult:.07}],
    ["遊擊皮甲","生命 +120",{maxHp:120}],["守護法袍","生命 +120",{maxHp:120}]],
  garment:[["守衛披風","每秒恢復 4 HP",{regen:4}],["風行斗篷","移速 +8%",{speedMult:.08}]],
  shoes:[["鋼鐵戰靴","護甲 +5",{armor:5}],["追擊短靴","移速 +7%",{speedMult:.07}],
    ["斥候長靴","護甲 +5",{armor:5}],["施法長靴","護甲 +5",{armor:5}]],
  accessory:[["雙獅徽章","暴擊 +8%",{critChance:.08}],["星紋指環","範圍 +12%",{areaMult:.12}]],
};
// This display equipment is only used to load sprite sheets. Never pass it
// to the combat loadout or grant the talents shown by a mount or falcon.
export function warAppearance(job, look, weaponIndex) {
  const {gender,hair,hairColor,cloth}=look;
  const source=look.equip ?? {};
  const issued=WAR_WEAPONS[weaponIndex];
  const equip={
    weapon:WAR_VISUALS.weapon[weaponIndex].includes(source.weapon) ? source.weapon : issued.id,
  };
  if(!issued.twoHanded)equip.shield=WAR_VISUALS.shield.includes(source.shield) ? source.shield : 2101;
  for(const slot of ["headTop","headMid","headLow"]) {
    if(WAR_VISUALS.headgear.includes(source[slot]))equip[slot]=source[slot];
  }
  if(WAR_VISUALS.cartJobs.includes(job) && Number.isInteger(source.cart) &&
      source.cart>=0 && source.cart<WAR_VISUALS.cartCount) equip.cart=source.cart;
  if(job==="hunter" && source.falcon===true)equip.falcon=true;
  const result={job,gender,hair,hairColor,cloth,equip};
  if(look.advancedOutfit===true)result.advancedOutfit=true;
  if((job==="knight" || job==="crusader") && look.peco===true)result.peco=true;
  return result;
}

// The same role-specific variant index is used for headgear, armor and boots.
// Variant 1 is the common alternative for each of these slots.
const HEAVY=0, SCOUT=2, CASTER=3;
function armorSet(job){
  const base=WAR_JOBS[job].base??job;
  if(["swordsman","merchant"].includes(base))return HEAVY;
  if(base==="mage"||["soul_linker","acolyte","priest"].includes(job))return CASTER;
  return SCOUT;
}
export function gearOptions(job,slot,gender){
  if(slot==="weapon")return [...STANDARD.weapon.keys()].filter(i=>{
    const w=WAR_WEAPONS[i];
    return w.jobs.includes(job)&&(!w.gender||w.gender===gender);
  });
  if(["headgear","armor","shoes"].includes(slot))return [armorSet(job),1];
  return [...STANDARD[slot].keys()];
}
export function warSlots(weapon){
  if(!WAR_WEAPONS[weapon].twoHanded)return SLOTS;
  const {shield,...rest}=SLOTS;
  return rest;
}
export function skillFits(id,weapon){
  const action=WAR_ACTIONS[id],w=WAR_WEAPONS[weapon];
  return !(action.shield&&w.twoHanded)&&(!action.weapons||action.weapons.includes(w.id));
}
export function equipWeapon(build,weapon){
  build.gear.weapon=weapon;
  if(WAR_WEAPONS[weapon].twoHanded){
    delete build.gear.shield;
    build.cards=build.cards.filter(id=>WAR_CARDS[id].slot!=="shield");
  }else build.gear.shield??=0;
}
export function freshBuild(job) {
  const def=WAR_JOBS[job], weapon=Object.values(WAR_WEAPONS).findIndex(w=>w.id===def.weapon);
  const gear={weapon};
  for(const slot of Object.keys(warSlots(weapon)))if(slot!=="weapon")gear[slot]=gearOptions(job,slot)[0];
  if(gear.armor===SCOUT)Object.assign(gear,{headgear:1,armor:1,garment:1,shoes:1});
  if(gear.armor===CASTER)Object.assign(gear,{headgear:1,accessory:1});
  return {skills:[],gear,cards:[],talents:{},spec:null};
}

// The game bundle stays out of the server. Use its exported branch thresholds,
// prerequisite ranks and mutually exclusive paths to check the final tree.
export function validWarTalents(job,talents,spec,gender){
  const def=WAR_JOBS[job];
  if(!def||!talents||typeof talents!=="object"||Array.isArray(talents)||
     (spec!==null&&(!def.base||![0,1,2].includes(spec))))return false;
  const totals={},paths=new Map(),entries=Object.entries(talents);
  for(const [id,rank] of entries){
    if(!Object.hasOwn(WAR_TALENTS,id))return false;
    const t=WAR_TALENTS[id];
    if((t.gender&&t.gender!==gender)||(t.job!==job&&t.job!==def.base)||(def.base&&t.job===job&&spec!==t.branch)||
       !Number.isInteger(rank)||rank<1||rank>t.max)return false;
    totals[t.job]=(totals[t.job]??0)+rank;
    if(totals[t.job]>WAR_JOBS[t.job].points)return false;
    for(const req of [t.req,t.req2])if(req&&talents[req]!==WAR_TALENTS[req].max)return false;
    if(t.path){
      const group=t.job+"."+t.branch+"."+t.path.slice(0,t.path.lastIndexOf("."));
      if(paths.has(group)&&paths.get(group)!==t.path)return false;
      paths.set(group,t.path);
    }
  }
  for(const [id] of entries){
    const t=WAR_TALENTS[id];
    let before=0;
    for(const [key,n] of entries){
      const a=WAR_TALENTS[key];
      if(a.job===t.job&&a.branch===t.branch&&a.row<t.row)before+=n;
    }
    if(before<t.points)return false;
  }
  return true;
}
// Ordinary starter-pool skills do not require a learn node. Every other
// spell needs its own learned node, including each advanced mastery.
export function warSkillPool(job,{gear,talents,spec},gender){
  return WAR_JOBS[job].skills.filter(id=>{
    if(!skillFits(id,gear.weapon))return false;
    const key=WAR_ACTIONS[id].talent;
    if(!key)return true;
    const node=WAR_TALENTS[key];
    return talents[key]>0&&(!node.gender||node.gender===gender)&&
      (!WAR_JOBS[node.job].base||spec===node.branch);
  });
}
export function warSkillSelection(job,build,gender){
  const starts=[];
  // Use the same canonical order as the server's locked talent map.
  for(const id of Object.keys(build.talents).sort()){
    const t=WAR_TALENTS[id];
    if(t.start&&build.talents[id]>0&&(!t.startShield||build.gear.shield!==undefined))starts.push(t.start);
  }
  return towerSkillSelection(warSkillPool(job,build,gender),starts,build.skills,WAR_JOBS[job].limit);
}
// Only manual choices cross the wire. The server always derives the fixed slots.
export function warDraft(job, input, gender) {
  if (!Object.hasOwn(WAR_JOBS,job) || !input || Object.keys(input).some(k=>!["skills","gear","cards","talents","spec"].includes(k))) return null;
  const {skills,gear,cards,talents,spec}=input, def=WAR_JOBS[job];
  if(!validWarTalents(job,talents,spec,gender))return null;
  if(!gear||Array.isArray(gear)||!Number.isInteger(gear.weapon)||!WAR_WEAPONS[gear.weapon])return null;
  const slots=warSlots(gear.weapon);
  if(Object.keys(gear).length!==Object.keys(slots).length||
     Object.keys(slots).some(k=>!Object.hasOwn(gear,k)||!gearOptions(job,k,gender).includes(gear[k])))return null;
  if (!Array.isArray(skills) || skills.length>def.limit ||
      warSkillSelection(job,input,gender).chosen.length!==skills.length) return null;
  if (!Array.isArray(cards)||cards.length>9||new Set(cards).size!==cards.length) return null;
  const counts={};
  for(const id of cards){
    if(!Number.isSafeInteger(id)||!Object.hasOwn(WAR_CARDS,id))return null;
    const key=WAR_CARDS[id].slot;
    counts[key]=(counts[key]??0)+1;
    if(!slots[key]||counts[key]>slots[key][1])return null;
  }
  return {skills:[...skills],gear:Object.fromEntries(Object.keys(slots).map(k=>[k,gear[k]])),
    cards:[...cards],talents:Object.fromEntries(Object.entries(talents).sort()),spec};
}
export function warBuild(job,input,gender) {
  const build=warDraft(job,input,gender);
  if(!build)return null;
  build.cards.sort((a,b)=>a-b);
  return build;
}
export function warStats(job,build) {
  const s={};
  const add = values=>{for (const [key,n] of Object.entries(values)) s[key]=(s[key]??0)+n;};
  for (const [slot,variant] of Object.entries(build.gear)) add(STANDARD[slot][variant][2]);
  for (const id of build.cards) add(WAR_CARDS[id].stats);
  if (s.rideword && ["acolyte","priest","monk"].includes(job)) add({int:1,armor:1});
  for(const [id,rank] of Object.entries(build.talents)){
    const hp=WAR_TALENTS[id].hp?.[rank-1];
    if(hp)add({maxHp:hp[0],maxHpPct:hp[1]});
  }
  const mhp=Math.round((1000+(s.maxHp??0)+12*(s.vit??0))*(1+(s.maxHpPct??0)+(s.alarmHp??0)));
  return {...s,mhp,attack:100+(s.power??0)+2*(s.str??0)+2*(s.dex??0),
    speed:180*(1+(s.speedMult??0)+.01*(s.agi??0)),magic:1+(s.magic??0)+(s.timeholderMatk??0)+.02*(s.int??0),
    haste:1+(s.haste??0)+.01*(s.agi??0)};
}
