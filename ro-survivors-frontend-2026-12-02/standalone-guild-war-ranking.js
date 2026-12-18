// During a rolling update the previous server sends raw captures and a
// separate total. Its total already includes the original owner's first capture.
export function warStanding(row) {
  const legacy = row.openingOwner === undefined && Number.isSafeInteger(row.score);
  return {
    captures: legacy ? row.score : row.captures,
    openingOwner: legacy ? row.bonus === 1 || row.score > row.captures : row.openingOwner === true,
  };
}

// The preparation window, in-battle HUD and settlement share this table.
// The crown identifies the owner at the start of this specific round.
export function warRanking(rows, emblem) {
  const table = document.createElement("table");
  table.className = "war-ranking";
  table.innerHTML = '<thead><tr><th scope="col">公會</th><th scope="col">攻佔次數</th><th scope="col">擊殺</th></tr></thead>';
  const settled = rows.some(row => row.holdBonus != null);
  if (settled) {
    const column = document.createElement("th");
    column.scope = "col";
    column.textContent = "結算分數";
    table.tHead.rows[0].append(column);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const { captures, openingOwner } = warStanding(row);
    const tr = body.insertRow();
    const guild = tr.insertCell();
    if (openingOwner) {
      const crown = document.createElement("span");
      crown.className = "war-crown";
      crown.setAttribute("role", "img");
      crown.setAttribute("aria-label", "原城主");
      crown.title = "原城主，開場已計入 1 次攻佔";
      crown.textContent = "👑";
      guild.append(crown);
    }
    guild.append(emblem(row.emblem), " " + row.name);
    tr.insertCell().textContent = captures;
    tr.insertCell().textContent = row.kills;
    if (settled) {
      const points = tr.insertCell();
      points.className = "war-points";
      points.textContent = row.score;
      if (row.holdBonus) {
        const badge = document.createElement("small");
        badge.textContent = "守城 +" + row.holdBonus;
        points.append(badge);
      }
    }
  }
  return table;
}
