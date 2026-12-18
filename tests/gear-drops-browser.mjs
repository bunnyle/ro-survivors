// Probe the midpoint of every equally likely outcome, including basic attacks.
export async function verifySkillAffixes(page) {
  return page.evaluate(() => {
    const t = window.__roTest;
    const random = Math.random;
    function checkPool(job, item, tier, quality, skills) {
      const expected = [...skills, "basic"];
      const rolls = expected.map((_, i) => {
        Math.random = () => (i + 0.5) / expected.length;
        try { return t.rollAffixes(quality, tier, item, job).at(-1); }
        finally { Math.random = random; }
      });
      const actual = rolls.map(a => a.skill ?? a.stat);
      if (actual.sort().join() !== expected.sort().join())
        throw Error(`${job} item ${item} T${tier} quality ${quality}: ${actual} expected ${expected}`);
      for (const a of rolls) {
        if (a.stat === "basic" ? a.value !== tier * 5 / 100 : a.value < 0.1 || a.value > 0.2)
          throw Error(`Unexpected affix strength for ${job}: ${a.value}`);
      }
      return rolls;
    }

    // A Crown has no weapon restrictions. Compare with the skills counted by gear score.
    const jobs = [...t.Wt, ...t.za];
    for (const { id } of jobs) checkPool(id, 2235, 4, 4, t.damagingSkills(id));
    const merchant = t.damagingSkills("merchant"), smith = t.damagingSkills("blacksmith");
    for (const tier of [1, 2, 3]) checkPool("blacksmith", 2235, tier, 4, merchant);
    checkPool("blacksmith", 1104, 4, 4, smith.filter(id => !id.startsWith("axe_")));
    checkPool("assassin", 1252, 4, 4, t.damagingSkills("assassin"));
    checkPool("crusader", 1117, 4, 4, t.damagingSkills("crusader").filter(id => !id.startsWith("shield_")));
    if (t.rollAffixes(3, 4, 2235, "blacksmith").some(a => ["skill", "basic"].includes(a.stat)))
      throw Error("Epic gear gained a skill affix");

    const rolls = checkPool("blacksmith", 2235, 4, 5, smith);
    const affix = rolls.find(a => a.skill === "mammonite");
    const item = { ...t.Lh(2235, 0), quality: 5, tier: 4, affixes: [affix] };
    const hero = { ...t.OI("blacksmith"), job: "blacksmith", inventory: [item], equipped: { head_top: item.uid } };
    const { mods } = t.yg(hero);
    if (!affix || mods.mammonite?.dmg !== affix.value || mods.axe_tornado?.dmg)
      throw Error("The rolled Mammonite bonus must apply once and only to Mammonite");
    return { jobs: jobs.length, blacksmithCrownOutcomes: rolls.length, mammonite: affix.value };
  });
}

// Use the fully registered tables, including stage copies and appended weapons.
// Probe both sides of each probability boundary without sampling noise.
export async function verifyGearDrops(page) {
  return page.evaluate(() => {
    const { Xe, Ae, gearDrops, gearRate, dropEnemyGear } = window.__roTest;
    const counts = { mvp: 0, mini: 0, mob: 0 };
    const epsilon = 1e-9;
    try {
      for (const [source, table] of Object.entries(gearDrops)) {
        const def = Xe[source], rolls = def.lootRolls ?? 1;
        counts[def.boss ?? "mob"]++;
        const weights = table.map(({ id, rate }) => {
          const weight = gearRate(id, rate, !!def.boss);
          if (!Ae[id] || !(weight > 0)) throw Error(`Invalid gear ${source}/${id}`);
          return weight;
        });
        for (const multiplier of [1, 2, 2.5]) {
          function check(roll, pick, expected) {
            window.__roGearDropRoll = roll;
            window.__roGearPick = pick;
            const actual = [];
            const world = {
              mobLoot: 0, rollGearQuality: () => 1,
              dropPickup(kind, x, y, value, id, quality, src) {
                if (kind !== "loot" || src !== source) throw Error(`Invalid pickup from ${source}`);
                actual.push(id);
              },
            };
            dropEnemyGear.call(world, { def, x: 0, y: 0 }, 0, multiplier, rolls);
            if (actual.join() !== expected.join() || world.mobLoot !== (def.boss ? 0 : expected.length)) {
              throw Error(`${source} ×${multiplier} roll ${roll} pick ${pick}: expected [${expected}], got [${actual}]`);
            }
          }
          if (!def.boss) {
            const chances = weights.map(w => w * multiplier * 2);
            for (const chance of chances) for (const roll of [chance - epsilon, chance + epsilon]) {
              check(roll, 0, table.filter((_, i) => roll < chances[i]).map(item => item.id));
            }
            continue;
          }
          // Only the six Biolabs MVPs have a fixed chance independent of pool size.
          let chance = 0;
          if (source.startsWith("lab_")) {
            if (rolls !== 2 || def.gearRollChance !== .4) throw Error("Wrong Biolabs odds: " + source);
            chance = .4;
          } else {
            for (const w of weights) chance += (1 - chance) * Math.min(1, w * multiplier);
          }
          if (chance < 1 - epsilon) check(chance + epsilon, 0, []);
          const total = weights.reduce((a, b) => a + b, 0);
          let lower = 0;
          for (const [index, { id }] of table.entries()) {
            const upper = lower + weights[index] / total;
            for (const pick of [lower + epsilon, upper - epsilon]) {
              check(chance - epsilon, pick, Array(rolls).fill(id));
            }
            lower = upper;
          }
        }
      }
      return counts;
    } finally {
      delete window.__roGearDropRoll;
      delete window.__roGearPick;
    }
  });
}
