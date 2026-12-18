// The two standards use the same geometry and painted linen. All positions
// below are in native map units, with the origin at the base of the tripod.
function paintLinen(canvas, art) {
  const c = canvas.getContext("2d");
  c.clearRect(0, 0, canvas.width, canvas.height);
  // A repeatable weave keeps the cloth identical when its crest is replaced.
  let seed = 75;
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const fill = (path, color) => {
    c.fillStyle = color;
    c.fill(new Path2D(path));
  };
  function path(points, color, width = 1) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    c.stroke();
  }
  function outline(n) {
    const left = 7 + n,
      right = 107 - n,
      top = 4 + n,
      bottom = 106 - n * 0.58;
    return [
      [left, top],
      [right, top],
      [right, bottom],
      [57, 139 - n * 1.23],
      [left, bottom],
      [left, top],
    ];
  }
  // Loose strands, pale gold trim and a double woven border
  for (let x = 4; x < 110; x++) {
    let end = 140 - Math.abs(57 - x) * 0.66;
    c.fillStyle = ["#bc8c48", "#edcd81", "#d5ad69", "#ac793e", "#eed293", "#d4a860"][Math.floor(rand() * 6)];
    c.fillRect(x, end - 10, 1, 17 + Math.floor(rand() * 6));
  }
  for (let side of [0, 1])
    for (let y = 4; y < 107; y++) {
      let a = 2 + Math.floor(rand() * 3);
      c.fillStyle = ["#d6aa59", "#b08b4b", "#eed18c", "#edd29d", "#c09158"][Math.floor(rand() * 5)];
      c.fillRect(side ? 106 : 7 - a, y, a + 1, 1);
    }
  fill("M6,3H108V106L57,140L6,106Z", "#e2c594");
  const gold = "#eac17b",
    edge = "#774424",
    dark = "#4f2e1b";
  path(outline(0), dark, 2.5);
  path(outline(2), gold, 1.5);
  path(outline(5), edge, 5);
  path(outline(8), "#ae7640", 2);
  path(outline(10), dark, 1.3);
  path(outline(11.7), "#fbe1a3", 1.2);
  for (let side of [1, -1]) {
    c.save();
    if (side == -1) {
      c.translate(114, 0);
      c.scale(-1, 1);
    }
    for (let i = 0; i < 12; i++) {
      let y = 13 + i * 7.6;
      path(
        [
          [12, y - 3],
          [14.1, y],
          [12, y + 3],
          [9.9, y],
          [12, y - 3],
        ],
        "#eac788",
        0.95,
      );
    }
    for (let i = 0; i < 5; i++) {
      let x = 16 + i * 8.5,
        y = 104 + i * 5.7;
      path(
        [
          [x - 3.4, y - 2.3],
          [x + 1, y - 2.2],
          [x + 3.4, y + 2.2],
          [x - 1, y + 2],
          [x - 3.4, y - 2.3],
        ],
        "#e5b970",
        1.2,
      );
    }
    fill("M17 15H38Q36 20 30 20Q35 23 32 26Q27 23 24 22Q27 28 24 31Q20 26 20 33L17 35Z", edge);
    path(
      [
        [18, 16],
        [28, 17],
        [22, 19],
        [21, 24],
        [18, 16],
      ],
      gold,
      0.95,
    );
    path(
      [
        [17, 37],
        [19, 27],
        [26, 23],
        [30, 18],
        [39, 14],
      ],
      "#a16d36",
      1,
    );
    path(
      [
        [17, 86],
        [19, 96],
        [28, 101],
        [31, 106],
        [40, 109],
      ],
      "#a26c36",
      1.2,
    );
    fill("M17 92Q22 96 22 100Q24 96 28 97L26 102Q31 102 32 108L17 99Z", edge);
    c.restore();
  }
  for (let x = 19; x <= 98; x += 7.6)
    path(
      [
        [x - 4, 9],
        [x, 7],
        [x + 4, 9],
        [x, 11],
        [x - 4, 9],
      ],
      gold,
      1,
    );
  fill("M49 117L54 118L57 113L60 118L65 117L57 125Z", edge);
  fill("M54 119L57 117L60 119L57 122Z", gold);
  for (let x of [21, 49, 65, 93]) {
    c.fillStyle = "#6b4323";
    c.fillRect(x - 3, 0, 7, 11);
    c.fillStyle = "#d6aa67";
    c.fillRect(x - 2, 0, 4, 10);
    c.fillStyle = "#e7ca8d";
    c.fillRect(x - 2, 0, 1, 10);
    c.fillStyle = dark;
    c.fillRect(x - 1, 7, 3, 3);
    c.fillStyle = gold;
    c.fillRect(x, 7, 1, 1);
  }

  if (art) {
    const draw = (width, top, layers) => {
      c.save();
      c.translate(57 - width / 2, top);
      c.scale(width / 24, width / 24);
      for (const [color, d] of layers) fill(d, color);
      c.restore();
    };
    const shield = art.layers[0][1];
    for (const [width, color] of [
      [65, "#956232"],
      [63, "#ffdf8d"],
      [61, "#724522"],
    ]) {
      draw(width, 36, [[color, shield]]);
    }
    draw(60, 37, art.layers);
  }

  // Shade across the embroidered crest as well as the border.
  const pix = c.getImageData(0, 0, 114, 156);
  for (let y = 0, i = 0; y < 156; y++)
    for (let x = 0; x < 114; x++, i += 4) {
      const k = y - 0.008 * (x - 57) ** 2,
        q = x / 114;
      const folds =
        0.107 * Math.sin(k * 0.189 + 1) +
        0.066 * Math.cos(k * 0.292 - 1) +
        0.047 * Math.cos(k * 0.093) +
        0.045 * Math.cos(x * 0.207 + 0.2 * k * 0.1);
      const shade =
        0.969 -
        0.2 * Math.exp(-Math.max(0, y - 9) / 5) +
        0.042 * Math.cos(14 * q) +
        folds -
        0.1 * Math.pow(Math.abs(2 * q - 1), 2);
      const fleck = (rand() + rand() + rand() - 1.5) * 16 + ((x % 2) - (y % 2)) * 3;
      for (let j = 0; j < 3; j++) pix.data[i + j] = pix.data[i + j] * shade + fleck;
    }
  c.putImageData(pix, 0, 0);
}

const palette = {
  wood: ["#59301d", "#9d6235", "#52301a", "#804725", "#be8550", "#6f4023", "#784524", "#452919"],
  metal: ["#493d2d", "#f5d597", "#92805c", "#544831", "#c6b386", "#ac9974", "#685836", "#443221"],
  iron: ["#1f2027", "#59616b", "#9da4a4", "#383c44", "#767f89", "#475165", "#282b34", "#24272c"],
  rope: ["#93643d", "#e7c789", "#b78951", "#7b5633", "#b98548", "#ba935c", "#e9cd91", "#674529"],
};
function standGeometry() {
  const positions = [],
    tone = [];
  function rod(a, b, r1, r2, style, segments = 8) {
    const sub = b.map((n, i) => n - a[i]),
      unit = (v) => v.map((k) => k / Math.hypot(...v)),
      cross = ([x, y, z], [i, j, k]) => [y * k - z * j, z * i - x * k, x * j - y * i];
    const d = unit(sub),
      h = unit(cross(d, Math.abs(d[1]) > 0.85 ? [0, 0, 1] : [0, 1, 0])),
      v = cross(d, h);
    function point(pos, r, i) {
      const t = ((i + 0.5) * 2 * Math.PI) / segments;
      return pos.map((x, j) => x + r * (Math.cos(t) * h[j] + Math.sin(t) * v[j]));
    }
    for (let i = 0; i < segments; i++) {
      const A = point(a, r1, i),
        B = point(a, r1, i + 1),
        C = point(b, r2, i),
        D = point(b, r2, i + 1);
      const color = parseInt(palette[style][i % 8].slice(1), 16),
        rgb = [color >> 16, (color >> 8) & 255, color & 255].map((k) => k / 255);
      for (const [q, fac] of [
        [A, 0.84],
        [B, 0.84],
        [C, 1],
        [C, 1],
        [D, 1],
        [B, 0.84],
        [a, 0.7],
        [B, 0.7],
        [A, 0.7],
        [b, 1.1],
        [C, 1.1],
        [D, 1.1],
      ]) {
        positions.push(...q);
        tone.push(...rgb.map((x) => x * fac));
      }
    }
  }
  rod([0, 0, -2], [0, 168, -2], 3.7, 2.9, "wood");
  for (let i = 0; i < 3; i++) {
    const t = (i * 2 * Math.PI) / 3;
    const at = (t0) => [Math.sin(t) * 26 * t0, 37 * (1 - t0) + 1, Math.cos(t) * 26 * t0 - 2];
    rod(at(0), at(1), 3.7, 2.85, "wood");
    rod(at(0.86), at(1), 3.25, 3.05, "iron");
    rod(at(0.84), at(0.89), 3.5, 3.5, "metal");
  }
  for (let j = 0; j < 4; j++) rod([0, 31 + j * 2, -2], [0, 33 + j * 2, -2], 5.2, 5.2, "rope");
  rod([-45, 147, 1], [45, 147, 1], 2.7, 2.7, "wood");
  for (let k of [-1, 1]) {
    rod([42 * k, 147, 1], [46 * k, 147, 1], 3.3, 3.3, "metal");
    rod([46 * k, 147, 1], [50 * k, 147, 1], 2.9, 0.1, "iron");
    rod([k * 3, 155, -1], [k * 29, 148, 1], 0.64, 0.64, "rope");
    for (let x of [7, 26]) rod([k * x - 1.8, 147, 1], [k * x + 1.8, 147, 1], 3.1, 3.1, "rope");
  }
  rod([0, 148, -2], [0, 157, -2], 3.2, 3.2, "wood");
  for (let j = 0; j < 4; j++) rod([0, 151 + j * 1.4, -2], [0, 152 + j * 1.4, -2], 3.8, 3.8, "rope");
  rod([0, 157, -2], [0, 160, -2], 4.8, 4.8, "metal");
  rod([0, 160, -2], [0, 169, -2], 2.5, 5.6, "iron", 6);
  rod([0, 169, -2], [0, 184, -2], 5.6, 0.12, "iron", 6);
  return { position: [3, positions], tint: [3, tone] };
}

// Small departures from a flat plane give the fabric folds and a curved hem.
function clothGeometry() {
  const position = [],
    uv = [],
    indices = [];
  const cols = 22,
    rows = 27;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        v = j / rows;
      const x = (u - 0.5) * 78 + v * 0.95 * Math.sin(9 * v);
      const y = 148 - 133 * v - (1 - (2 * u - 1) ** 2) * 2.2;
      const wave = 1.65 * Math.sin(u * 13 + 2 * v) + 1.24 * Math.sin(20 * v + 1.88 * Math.cos(5 * u));
      position.push(x, y, 4.5 + wave * Math.min(1, v * 7) + v * v * 5);
      uv.push(u, 1 - v);
      if (i < cols && j < rows) {
        const a = j * (cols + 1) + i,
          b = a + cols + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  return { position: [3, position], uv: [2, uv], indices };
}

export function createBannerPair(world, three, centerX, z, cellSize) {
  const { Geometry, Attribute, Material, Mesh, DoubleSide, Texture } = three;
  const canvas = document.createElement("canvas");
  canvas.width = 114;
  canvas.height = 156;
  const texture = new Texture(canvas);
  texture.magFilter = 1003; // NearestFilter preserves the pixel-art crest at close range.
  const meshes = [],
    resources = [texture];

  function pair(name, { indices, ...attributes }, vertex, fragment, options = {}) {
    const geometry = new Geometry();
    resources.push(geometry);
    for (const [key, [size, data]] of Object.entries(attributes)) {
      geometry.setAttribute(key, new Attribute(new Float32Array(data), size));
    }
    if (indices) geometry.setIndex(indices);
    const material = new Material({
      side: DoubleSide,
      vertexShader: vertex,
      fragmentShader: fragment,
      ...options,
    });
    resources.push(material);
    for (const side of [-1, 1]) {
      const x = centerX + side * (90 / 32) * cellSize;
      const mesh = new Mesh(geometry, material);
      mesh.name = "guild-banner-" + name;
      mesh.position.set(x, world.heightAt(x, z) + 0.8, z);
      mesh.rotation.y = -side * 0.28;
      mesh.scale.set(0.98, 1.095, 1.07);
      meshes.push(mesh);
      world.scene.add(mesh);
    }
  }

  function destroy() {
    for (const mesh of meshes) world.scene.remove(mesh);
    for (const resource of resources) resource.dispose();
  }

  const project = "gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);";
  try {
    pair(
      "shadow",
      { position: [3, [-44, 0, -31, 44, 0, -31, -44, 0, 31, 44, 0, 31]], indices: [0, 1, 2, 1, 3, 2] },
      `varying vec2 st;
       void main() { st = position.xz / vec2(44.,31.); ${project} }`,
      `varying vec2 st;
       void main() {
         float f = 1. - smoothstep(.16,.94,length(st));
         gl_FragColor = vec4(.12,.055,.021,.68*f);
       }`,
      { transparent: true, depthWrite: false },
    );
    pair(
      "stand",
      standGeometry(),
      `attribute vec3 tint; varying vec3 col;
       void main() { col = tint; ${project} }`,
      "varying vec3 col; void main() { gl_FragColor = vec4(col,1.); }",
    );
    pair(
      "cloth",
      clothGeometry(),
      `varying vec2 st;
       void main() { st = uv; ${project} }`,
      `varying vec2 st; uniform sampler2D skin;
       void main() {
         vec4 t = texture2D(skin, st);
         if (t.a < .46) discard;
         gl_FragColor = vec4(t.rgb, 1.);
       }`,
      { uniforms: { skin: { value: texture } } },
    );
  } catch (error) {
    destroy();
    throw error;
  }

  return {
    paint(art) {
      paintLinen(canvas, art);
      texture.needsUpdate = true;
    },
    destroy,
  };
}
