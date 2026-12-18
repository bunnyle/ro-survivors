export const PVP_MODE = "pvp";
export const PVP_LIMIT = 4;
export const PVP_TEAM_SIZES = Object.freeze([1,2]);
export const PVP_RULES = Object.freeze(["fair","character","duel"]);
export const PVP_FAIR_UI_ENABLED = false;
export const pvpRules = room => room?.pvpRules==="duel" ? "duel" : room?.pvpRules==="character" ? "character" : "fair";
export const pvpCharacterBattle = room => room?.mode==="pvp"&&["character","duel"].includes(pvpRules(room));
export const pvpRulesName = room => pvpRules(room)==="duel" ? "1v1 決鬥" : pvpRules(room)==="character" ? "角色裝備戰" : "公平配點戰";
// Rooms made before the format selector are 2 vs 2.
export const pvpTeamSize = room => room?.teamSize===1 ? 1 : 2;
export const pvpRoomLimit = room => pvpTeamSize(room)*2;
export const pvpFormat = room => `${pvpTeamSize(room)} vs ${pvpTeamSize(room)}`;
export const PVP_SECONDS = 600;
export const PVP_DELAY_MS = 3000;
export const PVP_ELIMINATION_DELAY_MS = 300;
export const PVP_RULES_VERSION = 4;
export const PVP_CAPABILITY = "pvp-orc-v4";
export const PVP_MAP_NAME = "獸人村";
export const PVP_FORWARD_HP = 1.1;
export const PVP_FORWARD_DAMAGE = 1.05;
export const PVP_CHEST_SECONDS = 10;
export const PVP_TIMED_CHEST_LIMIT = Math.ceil(PVP_SECONDS/PVP_CHEST_SECONDS)-1;
export const PVP_TIMED_CHEST_VALUE = 1;
export const PVP_TRIP = Object.freeze({stage:"orc_village",diff:Object.freeze({count:1,damage:1,hp:1,speed:1,events:1,pace:1})});
export const PVP_STATS = Object.freeze(["hp","damage","speed","def","mdef"]);
const stat = n => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1e12;

// Only combat strength crosses arenas. Positions, drops and temporary ailments never do.
export function pvpMonster(enemy) {
  return {id:enemy.def.id,hp:enemy.maxHp,damage:enemy.damage,
    speed:(enemy.def.speed ?? 0)*(enemy.speedMult ?? 1),def:enemy.def.def ?? 0,mdef:enemy.def.mdef ?? 0,
    ...enemy.pvpBase?{base:{...enemy.pvpBase}}:{}};
}
export function validPvpMonster(value) {
  return value && typeof value.id === "string" && /^[a-z0-9_]{1,64}$/.test(value.id)
    && PVP_STATS.every(key=>stat(value[key])) && value.hp > 0
    && (value.base===undefined || value.base!==null&&typeof value.base==="object"&&!Array.isArray(value.base)&&PVP_STATS.every(key=>stat(value.base[key]))&&value.base.hp>0);
}
export function forwardedPvpMonster(value) {
  const base=Object.fromEntries(PVP_STATS.map(key=>[key,(value.base??value)[key]]));
  // Keep lineage, but amplify current strength on every trip, not the first base.
  return {id:value.id,...Object.fromEntries(PVP_STATS.map(key=>[key,value[key]])),hp:Math.min(1e12,value.hp*PVP_FORWARD_HP),damage:Math.min(1e12,value.damage*PVP_FORWARD_DAMAGE),base};
}
export const currentPvpRoom=room=>room?.mode!=="pvp"||room.pvpRulesVersion===PVP_RULES_VERSION&&room.trip?.stage===PVP_TRIP.stage;
export function applyPvpMonster(enemy, value) {
  enemy.maxHp=enemy.hp=value.hp;enemy.damage=value.damage;enemy.speedMult=1;
  enemy.def={...enemy.def,speed:value.speed,def:value.def,mdef:value.mdef};
  if(value.base)enemy.pvpBase=Object.fromEntries(PVP_STATS.map(key=>[key,value.base[key]]));
}
export function pvpWinner(teams) {
  const [a,b]=teams;
  return a.survivors===b.survivors ? a.kills===b.kills ? null : a.kills>b.kills ? 0 : 1 : a.survivors>b.survivors ? 0 : 1;
}
