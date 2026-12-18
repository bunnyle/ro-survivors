import assert from "node:assert/strict";

// Knights and Crusaders ride their Peco once they take the first talent of
// their first tree (騎乘術 / 神聖大嘴鳥), and the riding sprites load.
export async function verifyMount(page) {
  const report = await page.evaluate(async () => {
    const t = window.__roTest, check = (ok, message) => { if (!ok) throw Error(message); };
    const out = {};
    for (const job of ["knight", "crusader"]) {
      const id = `${job}.0.p0`;
      check(t.It[id], `${id} is missing from the talent tree`);
      const plain = t.make(job, `mount-plain-${job}`);
      check(t.Cn(plain) === job, `A ${job} without ${id} rides a Peco`);
      const rider = t.make(job, `mount-${job}`);
      rider.talents[id] = 1; t.io(rider);
      const saved = t.st(`mount-${job}`);
      check(t.Cn(saved) === `${job}_peco`, `Taking ${id} does not put the ${job} on a Peco`);
      const sheets = await t.Ta(t.Cn(saved), saved.look, t.Qs(saved));
      check(sheets.body?.actions?.idle, `The ${job} riding sprite does not load`);
      out[job] = t.Cn(saved);

      // A Peco hides both shield layers without unequipping the shield.
      for (const gender of ["m", "f"]) {
        const sword = t.Lh(1101), shield = t.Lh(2103);
        const c = { ...saved, look: { ...saved.look, gender }, inventory: [sword, shield],
          equipped: { weapon: sword.uid, shield: shield.uid }, talents: { ...saved.talents } };
        const defense = equipped => {
          const stats = { def: 0, ext: {} };
          t.yg({ ...c, equipped }).applyStats(stats);
          return stats.def;
        };
        for (const mounted of [true, false]) {
          if (!mounted) delete c.talents[id];
          const body = t.Cn(c), equip = t.Qs(c);
          check(equip.shield === shield.itemId && t.yg(c).shield, `${body} lost its equipped shield`);
          const bonus = defense(c.equipped) - defense({ weapon: sword.uid });
          check(bonus > 0 && Math.abs(bonus - t.kn(shield).def) < .001, `${body} lost shield defense`);
          for (const advancedOutfit of [false, true]) {
            const parts = await t.Ta(body, { ...c.look, advancedOutfit }, equip);
            for (let dir = 0; dir < 8; dir++) {
              for (const frame of parts.body.actions.ready.dirs[dir].keys()) {
                const { layers } = t.RE(parts, "ready", dir, frame, 0);
                const layer = layers.find(l => l.role === "shieldFront" || l.role === "shieldBack");
                const pose = `${body}/${gender}/${advancedOutfit ? "advanced" : "normal"}/${dir}/${frame}`;
                if (mounted) check(!layer, `Unexpected shield on ${pose}`);
                else check(layer?.x === 0 && layer.y === 0, `Missing or misplaced shield on ${pose}`);
                check(layers.some(l => l.role === "weapon"), `Missing sword on ${pose}`);
              }
            }
          }
        }
      }
    }
    return out;
  });
  assert.deepEqual(report, { knight: "knight_peco", crusader: "crusader_peco" });
  return report;
}
