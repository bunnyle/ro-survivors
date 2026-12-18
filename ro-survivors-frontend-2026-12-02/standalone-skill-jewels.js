import { advancedSkillsFor } from "./standalone-advanced-skills.js";
import { glastAdvancement, hasGlastAdvancement } from "./standalone-glast-heim-story.js";

// These skills inherit the buff upgrade list but consume charges or heal instantly.
const untimedBuffs = new Set(["safety_wall", "kaupe", "potion_pitcher"]);

function promotedRecipe(id, definition, advanced) {
  const weapon = definition.create();
  const aspects = weapon.aspects();
  const utils = [];
  if (aspects.includes("cd")) utils.push("haste");
  if (aspects.includes("area")) utils.push("area");
  if (weapon.type === "buff" && aspects.includes("duration") && !untimedBuffs.has(id)) {
    utils.push("duration");
  }
  return { dmg: aspects.includes("dmg") && !advanced?.healing, utils };
}

// Parsing is account-wide. Only the selected character's routes grant crafting
// and equipment bonuses, including the shared and exclusive performer skills.
export function createSkillJewelCatalog({ firstJobs, secondJobs, talents, skills, jobLine }) {
  const recipes = new Map();
  const groups = new Map();

  function add(job, skill, recipe) {
    const what = skill === "basic" ? "basic-" + job : skill;
    if (!groups.has(job)) groups.set(job, new Set());
    groups.get(job).add(what);
    if (!recipes.has(what)) recipes.set(what, { what, skill, ...recipe });
  }

  for (const [job, entries] of Object.entries(firstJobs)) {
    for (const [id, recipe] of Object.entries(entries)) add(job, id, recipe);
  }
  const learned = Object.values(talents).filter(talent => talent.learn);
  for (const { id: job } of secondJobs) {
    for (const talent of learned) {
      if (talent.job !== job) continue;
      const id = talent.learn;
      add(job, id, promotedRecipe(id, skills[id]));
    }
    for (const gender of job === "bard" ? ["m", "f"] : ["m"]) {
      const character = { job, look: { gender } };
      const route = glastAdvancement(character);
      if (!route) continue;
      for (const skill of advancedSkillsFor({ ...character, advancedJob: route.id })) {
        add(route.id, skill.id, promotedRecipe(skill.id, skills[skill.id], skill));
      }
    }
  }

  function unlocked(character) {
    if (!character?.job) return [];
    const jobs = jobLine(character.promotion ?? character.job).filter(job => groups.has(job));
    if (groups.has(character.advancedJob) && hasGlastAdvancement(character)) jobs.push(character.advancedJob);
    return jobs;
  }

  function belongsTo(character, what) {
    return unlocked(character).some(job => groups.get(job)?.has(what));
  }

  return {
    lookup: what => recipes.get(what),
    groupsFor(character, color) {
      return unlocked(character).map(job => ({
        job,
        entries: [...groups.get(job)].map(what => recipes.get(what))
          .filter(recipe => color === "r" ? recipe.dmg : recipe.utils.length),
      })).filter(group => group.entries.length);
    },
    canCraft(character, jewel) {
      if (jewel.color !== "r" && jewel.color !== "y") return true;
      const recipe = recipes.get(jewel.what);
      if (!recipe || !belongsTo(character, jewel.what)) return false;
      return jewel.color === "r" ? recipe.dmg : recipe.utils.includes(jewel.util);
    },
    canUse(character, jewel) {
      if (jewel.color !== "r" && jewel.color !== "y") return true;
      // Already crafted basic-attack rubies are universal, as before.
      if (jewel.color === "r" && recipes.get(jewel.what)?.skill === "basic") return true;
      return belongsTo(character, jewel.what);
    },
  };
}
