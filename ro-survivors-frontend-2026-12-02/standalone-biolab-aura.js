// The Bio Lab ACT stores six white wisps. Use its own timing and anchors and
// the boss's current frame as the light source, even while turning or casting.
export const BIOLAB_AURA = "fx_biolab_aura";

export function updateBiolabAura(enemy, time, createWisps) {
  const body = enemy.sprite;
  if (enemy.dead || enemy.removed || !enemy.tierFury) {
    body.furyGlow = 0;
    if (enemy.furyWisps) {
      enemy.furyWisps.destroy();
      enemy.furyWisps = null;
    }
    return;
  }
  const age = time - enemy.furyUntil;
  // Let the casting burst subside before bringing in the sustained glow.
  const fade = Math.max(0, Math.min(1, (age + .18) / .18));
  const opacity = fade * body.alpha;
  if (!opacity && !enemy.furyWisps) return;
  if (!enemy.furyWisps) {
    const wisps = createWisps();
    const idle = body.sheet.action("idle").dirs[0][0].orig;
    const height = Math.max(72, idle.height * body.scale.y);
    const width = Math.max(height * .8, idle.width * body.scale.x * 1.23);
    wisps.scale.set(width / 55, height / 91);
    wisps.soft = true;
    wisps.tint = 0xff833e;
    enemy.view.addChildAt(wisps, enemy.view.getChildIndex(body));
    enemy.furyWisps = wisps;
  }
  const wisps = enemy.furyWisps;
  const pulse = .5 + .5 * Math.sin(age * Math.PI * 2 / 1.2);
  wisps.time = Math.max(0, age * 1000);
  wisps.refresh();
  wisps.alpha = opacity * (.64 + .23 * pulse);
  wisps.position.copyFrom(body.position);
  body.furyGlow = fade * (.72 + .28 * pulse);
}

// The extra pass runs only for enraged sprites. Expand the billboard, keeping
// the original frame bounds so nearby cells in a packed atlas never glow.
export const auraVertex = `
  attribute vec3 iCenter;
  attribute vec4 iRect;
  attribute vec4 iUv;
  attribute vec4 iColor;
  attribute float iBias;
  uniform vec3 camRight, camUp, camBack;
  varying vec4 bounds;
  varying vec2 local, frameSize;
  varying float strength;
  void main() {
    frameSize = abs(iRect.zw);
    vec2 extra = (position.xy * 2.0 - 1.0) * 22.0;
    local = position.xy * frameSize + extra;
    vec2 px = iRect.xy + local * sign(iRect.zw);
    vec3 point = iCenter + camRight * px.x - camUp * px.y + camBack * iBias;
    bounds = iUv;
    strength = iColor.a;
    gl_Position = projectionMatrix * viewMatrix * vec4(point, 1.0);
  }`;

export const auraFragment = `
  uniform sampler2D map;
  varying vec4 bounds;
  varying vec2 local, frameSize;
  varying float strength;
  float coverage(vec2 p) {
    if (p.x < 0.0 || p.y < 0.0 || p.x >= frameSize.x || p.y >= frameSize.y) return 0.0;
    vec2 uv = mix(bounds.xy, bounds.zw, p / frameSize);
    return smoothstep(.02, .32, texture2D(map, uv).a);
  }
  void main() {
    float light = 0.0;
    vec2 ray = vec2(1., 0.);
    for (int i = 0; i < 12; i++) {
      light += coverage(local + 4. * ray) * .48;
      light += coverage(local + 10. * ray) * .34;
      light += coverage(local + 19. * ray) * .18;
      ray = mat2(.8660254, .5, -.5, .8660254) * ray;
    }
    light = min(1., light / 6.);
    if (light < .01) discard;
    vec3 red = mix(vec3(.92, .004, .012), vec3(1., .21, .055), light * light);
    gl_FragColor = vec4(red, strength * smoothstep(0., .98, sqrt(light)));
  }`;
