import assert from "node:assert/strict";

// On each real map, a monster just across a wall from the host but
// a short walk from a teammate must chase the teammate and follow the flow
// field toward them, instead of pressing against the wall toward the host.
export async function verifyPyramidPartyFlow(page, stage = "pyramid") {
  const result = await page.evaluate(async stage => {
    const t = window.__roTest;
    t.close();
    const c = t.make("knight");
    if (stage === "glast_heim") Object.assign(c, { glastRescued:true, advancedJob:"lord_knight" });
    await t.start(c, undefined, { ...t.An, bank: 1 }, stage);
    const w = t.getWorld();
    await w.world3d.whenReady();
    w.god = true;
    const walk = w.walk, cell = w.map.width * 64 / walk.w, host = w.player;
    const centre = index => ({ x: (index % walk.w + .5) * cell, y: (Math.floor(index / walk.w) + .5) * cell });
    const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    // Find a teammate spot and a monster spot on the host's screen where the
    // host is nearer in a straight line but the teammate is nearer on foot.
    // Start from the spawn point; open maps such as Orc Village may need the
    // host moved next to a house or fence first. Then try spots spread over the
    // walkable cells: Labyrinth Forest's narrow paths cover few grid cells, so
    // the evenly spaced grid spots rarely land on them.
    const hostCells = [walk.cellOf(host.x, host.y)], walkable = [];
    for (let h = 0; h < walk.mask.length; h += 211) if (walk.mask[h]) hostCells.push(h);
    for (let h = 0; h < walk.mask.length; h++) if (walk.mask[h]) walkable.push(h);
    const stride = Math.max(1, Math.floor(walkable.length / 800));
    for (let k = 0; k < walkable.length; k += stride) hostCells.push(walkable[k]);
    let pick, fromHost;
    search: for (const h of hostCells) {
      if (h !== hostCells[0]) ({ x: host.x, y: host.y } = centre(h));
      walk.flowCell = -1;
      walk.updateFlow(host.x, host.y);
      if (walk.dist[walk.cellOf(host.x, host.y)] !== 0) continue;
      fromHost = Uint16Array.from(walk.dist);
      for (let g = 0; g < fromHost.length; g += 97) {
        if (fromHost[g] === 65535 || fromHost[g] < 30) continue;
        const guest = centre(g);
        walk.updateFlow(guest.x, guest.y);
        for (let e = 0; e < fromHost.length; e++) {
          const steps = walk.dist[e];
          if (steps === 65535 || steps < 4 || fromHost[e] < steps + 12) continue;
          const enemy = centre(e);
          if (far(enemy, host) < 640 && far(enemy, host) + cell * 2 < far(enemy, guest)) { pick = { guest, enemy, e }; break search; }
        }
      }
    }
    if (!pick) throw Error(`No wall-separated party layout found in the ${stage} map`);
    walk.updateFlow(pick.guest.x, pick.guest.y);
    const fromGuest = Uint16Array.from(walk.dist);

    const guest = { ...pick.guest, dead: false }, enemy = { ...pick.enemy };
    const enemies = w.enemies;
    w.enemies = [];
    w.coop = { allies: () => [guest], midOf: () => 2 };
    w.updateEnemies(0, 0);
    const partyField = walk.flowCell === -2 && walk.dist[walk.cellOf(host.x, host.y)] === 0
      && walk.dist[walk.cellOf(guest.x, guest.y)] === 0;
    const partyTarget = w.chaseTarget(enemy) === guest ? "guest" : "host";
    const netTo = enemy.netTo;
    const dir = walk.flowDir(enemy.x, enemy.y);
    const next = dir && walk.cellOf(enemy.x + dir[0] * cell, enemy.y + dir[1] * cell);
    const towardGuest = !!dir && fromGuest[next] < fromGuest[pick.e];
    // A fallen teammate stops being a target; the field returns to the host.
    guest.dead = true;
    w.coop = { allies: () => [], midOf: () => 1 };
    walk.updateFlow(host.x, host.y);
    const aloneTarget = w.chaseTarget(enemy) === host ? "host" : "other";
    w.coop = null;
    walk.flowCell = -1;
    walk.updateFlow(host.x, host.y);
    const soloTarget = w.chaseTarget(enemy) === host ? "host" : "other";
    w.enemies = enemies;
    t.close();
    return { partyField, partyTarget, netTo, towardGuest, aloneTarget, soloTarget,
      straight: { host: Math.round(far(pick.enemy, host)), guest: Math.round(far(pick.enemy, pick.guest)) },
      steps: { host: fromHost[pick.e], guest: fromGuest[pick.e] } };
  }, stage);
  assert.ok(result.partyField, "the party flow field starts from both members");
  assert.equal(result.partyTarget, "guest", "the monster chases the teammate it can reach first");
  assert.equal(result.netTo, 2, "the chase target is sent to replicas");
  assert.ok(result.towardGuest, "the flow field leads toward the teammate");
  assert.equal(result.aloneTarget, "host");
  assert.equal(result.soloTarget, "host");
  return result;
}
