// Monk, Taekwon and Star Gladiator share the knuckle drops. Common pieces
// drop from regular monsters and rare pieces from MVPs. Each item takes
// the stage's tier, including the T4 copies in standalone-geffen-dungeon.js.
export const MONK_ASSASSIN_WEAPON_DROPS = Object.freeze({
  // Knuckles
  drainliar: [{ id: 1803, rate: 50 }], // Prontera Sewers (also in the Pyramid)
  merman: [{ id: 1805, rate: 50 }], // Byalan Island
  munak: [{ id: 1809, rate: 50 }], // Payon Cave
  moonlight: [{ id: 1812, rate: 100 }], // Payon Cave MVP, rare
  goblin_king: [{ id: 1813, rate: 100 }], // Goblin Camp MVP, rare
  // Katars (1258 already drops from Eddga in Payon Forest)
  thief_bug_female: [{ id: 1252, rate: 50 }], // Prontera Sewers
  marse: [{ id: 1256, rate: 50 }], // Byalan Island
  wolf: [{ id: 1254, rate: 50 }], // Payon Forest
  kobold: [{ id: 1254, rate: 50 }], // Geffen Fields, Goblin Throne
  osiris: [{ id: 1262, rate: 100 }], // Morroc Pyramid MVP, rare
});

// Runs before the game builds its cosmetic registry from the drop table, so a
// dropped knuckle or katar also unlocks its look in the wardrobe.
export function registerMonkAssassinWeaponDrops(table) {
  for (const [monster, entries] of Object.entries(MONK_ASSASSIN_WEAPON_DROPS)) {
    if (!Array.isArray(table[monster])) throw new TypeError(`Missing weapon drop source: ${monster}`);
    for (const entry of entries) {
      if (!table[monster].some(existing => existing.id === entry.id)) table[monster].push({ ...entry });
    }
  }
}
