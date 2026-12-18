const shapes = [
  ["北星","M11 4h2v3h2v2h3v1h2v2h-4v2h-2v3h-1v2h-2v-2h-1v-3H8v-2H4v-2h2V9h3V7h2z"],
  ["王冠","M5 8h2v2h2v1h1V8h1V6h2v2h1v3h1v-1h2V8h2v5h-2v2H7v-2H5zm3 8h8v2H8z"],
  ["雙翼","M4 6h2v2h3v2h2v6H9v-2H7v-2H5v-2H4zm16 0h-2v2h-3v2h-2v6h2v-2h2v-2h2v-2h1zM11 17h2v2h-2z"],
  ["花紋","M10 5h4v4h2V7h2v5h-3v2h2v2h-4v3h-2v-3H7v-2h2v-2H6V7h2v2h2z"],
];
const colors = [
  ["蔚藍","#315bb4","#dcf6ff"], ["緋紅","#a8354b","#fff1c7"],
  ["翡翠","#167457","#e3ffcb"], ["紫羅蘭","#7641a1","#ffe4fd"], ["琥珀","#86511f","#ffe479"],
];

// The South Gate flags and UI badges share one built-in 24 × 24 design.
// Only the catalogue index ever comes from the network.
export function guildEmblemArt(index) {
  if (!Number.isInteger(index) || index < 0 || index >= colors.length * shapes.length) return null;
  const [shape, path] = shapes[index % shapes.length];
  const [color, base, ink] = colors[Math.floor(index / shapes.length)];
  return {
    label: color + shape,
    layers: [
      ["#283756", "M1 2h22v13h-2v3h-3v2h-3v2H9v-2H6v-2H3v-3H1z"],
      [base, "M2 3h20v11h-2v3h-3v2h-3v2h-4v-2H7v-2H4v-3H2z"],
      [ink, path],
    ],
  };
}

export function emblem(index) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("role", "img");
  svg.classList.add("guild-crest");
  const art = guildEmblemArt(index);
  if (art) {
    svg.setAttribute("aria-label", art.label);
    for (const [color, path] of art.layers) {
      const layer = document.createElementNS(svg.namespaceURI, "path");
      layer.setAttribute("fill", color);
      layer.setAttribute("d", path);
      svg.append(layer);
    }
  }
  return svg;
}
