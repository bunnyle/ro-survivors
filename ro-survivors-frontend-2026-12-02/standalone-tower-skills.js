// A talent grants its skill before manual choices are applied. Both modes
// persist just the manual choices, so dropping a talent frees its slot.
export function towerSkillSelection(available, starts, manual, max) {
  const pool = [...new Set(available)];
  const fixed = [...new Set(starts)].slice(0, max);
  for (const id of fixed) if (!pool.includes(id)) pool.unshift(id);
  const chosen = [...new Set(manual)]
    .filter(id => pool.includes(id) && !fixed.includes(id))
    .slice(0, max - fixed.length);
  const equipped = [...fixed, ...chosen];
  return {pool, fixed, chosen, max, equipped,
    needsConfirmation: equipped.length < max && pool.length > equipped.length};
}
