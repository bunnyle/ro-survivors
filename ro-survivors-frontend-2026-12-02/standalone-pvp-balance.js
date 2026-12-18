import {PVP_SECONDS} from "./standalone-pvp-protocol.js";
const age=seconds=>Math.max(0,Math.min(PVP_SECONDS,Number.isFinite(seconds)?seconds:0));

export function pvpNaturalGrowth(seconds){
  const elapsed=age(seconds),progress=elapsed/PVP_SECONDS;
  const late=Math.max(0,(elapsed-120)/(PVP_SECONDS-120))**1.25;
  return {hp:1+progress+late*.5,damage:1+progress*.5+late*.25};
}

// A world movement factor, not part of the monster transferred to the opponent.
// Existing monsters accelerate too; a round trip never applies it twice.
export const pvpSpeedGrowth=seconds=>1+Math.max(0,(age(seconds)-180)/(PVP_SECONDS-180))*.5;

// Keep Orc Village's opening calibration, then replace its overlapping ramp,
// climb and reference-stage curves with the one gradual PvP strength curve.
// Infinity is runtime-only: the script is never part of a network packet.
export function pvpBattleScript(script,openingCurve={hp:1,dmg:1}){
  const ramp=script.ramp;
  return {...script,mobHp:(script.mobHp??1)*openingCurve.hp,mobAtk:(script.mobAtk??1)*openingCurve.dmg,bosses:[],rare:undefined,runLength:PVP_SECONDS,hpGrowth:Infinity,climb:undefined,hpClimb:undefined,mobCurve:undefined,
    ramp:ramp?{hp:ramp.hp*(ramp.early?.hp??1),damage:ramp.damage,gems:ramp.gems,full:Infinity}:undefined};
}

// Keep the native opening two minutes, then ease to twice the opening EXP at
// the map's original ramp end (7:30 for Orc Village), rather than four times.
export function pvpGemGrowth(script,seconds){
  const ramp=script.ramp;if(!ramp||!ramp.gems)return 1;
  const elapsed=age(seconds),opening=Math.min(120,ramp.full);
  const native=t=>(ramp.gems+(1-ramp.gems)*Math.min(1,t/ramp.full))/ramp.gems;
  if(elapsed<=opening)return native(elapsed);
  const early=native(opening),progress=Math.min(1,(elapsed-opening)/Math.max(1,ramp.full-opening));
  return early+(2-early)*progress;
}

// Evaluate on kill, including after replica-to-host handoff. Native netSpawn
// does not carry gemMult; reconstructing it avoids reward changes on handoff.
export const pvpGemReward=(script,seconds,forwarded=false,referenceRatio=1)=>(script.ramp?.gems??1)*(script.gemExp??1)*referenceRatio*pvpGemGrowth(script,seconds)*(forwarded?.5:1);
