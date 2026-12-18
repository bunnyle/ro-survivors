// Combat and the equipment screen use the same trigger parameters. Chances
// come from the equipped bonuses, including multiple copies of a card.
export const HIT_DRAIN_FRACTION = 0.10;
export const BLEED_ON_HIT = Object.freeze({ seconds: 3, maxHpPerSecond: 1 });
export const NIGHTMARE_CURSE = Object.freeze({ src: "napalm", mark: .25, markTime: 4, slow: 4 });
export const METEOR_ON_HIT = Object.freeze({ skill: "meteor_storm", level: 5 });

export function createTriggeredSkill(skills, trigger) {
  const skill = skills[trigger.skill].create();
  skill.level = trigger.level;
  return skill;
}
