// Old stage modules also expose individual installers. Stage all writes so a
// missing source never leaves half a monster pack installed.
export function addGearDrops(table, sources, drops = {}, extras = {}) {
  const pending = new Map();
  for (const [id, source] of Object.entries(sources)) {
    if (Object.hasOwn(table, id)) continue;
    if (!Object.hasOwn(table, source) || !Array.isArray(table[source])) {
      throw new TypeError(`Missing gear source: ${source}`);
    }
    pending.set(id, Object.hasOwn(extras, id) ? [...table[source], ...extras[id]] : table[source]);
  }
  for (const [id, rows] of Object.entries(drops)) {
    if (!Object.hasOwn(table, id)) pending.set(id, rows);
  }
  for (const [id, rows] of pending) table[id] = rows.map(row => ({ ...row }));
}
