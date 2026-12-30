// Draws the truss bridge in 3D (WebGL2, no libraries).
// bridge.js owns the engineering model and the controls; this file only draws what it is told to.
(function () {
  'use strict';

  const STRIDE = 16;      // floats per part: start+side, end+up, colour+material, force/order/line/spin
  const WATER = -5.6;     // water level, m below the bottom chord
  const HALF = 3.1;       // half the distance between the two trusses, m
  const DECK = 0.5;       // road surface above the bottom chord, m
  const BAY = 24;         // approach span, m
  const [STEEL, CONCRETE, ROAD, PAINT, GLASS, LAMP, RUBBER, GUSSET, RIBS] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

  /* ---------------------------------------------------------------- shaders */

  // The same sky is painted behind the canvas in CSS, so water and haze must use the same formula.
  const SKY = `
uniform vec3 uSkyTop, uSkyMid, uSkyLow, uGlow, uHill;
uniform vec4 uView;    // width, height, horizon in px from the bottom, 1 / height
uniform vec2 uGlowAt;  // x in px, strength
vec3 sky(vec2 px) {
  float y = abs(px.y - uView.z) * uView.w;
  vec3 c = y < .3 ? mix(uSkyLow, uSkyMid, y / .3) : mix(uSkyMid, uSkyTop, min(1., (y - .3) / .4));
  float r = min(1., length(vec2((px.x - uGlowAt.x) * uView.w, y / .36)));
  return mix(c, uGlow, (1. - r) * (1. - r) * uGlowAt.y);
}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}`;

  const PART_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec4 iA;
layout(location=3) in vec4 iB;
layout(location=4) in vec4 iC;
layout(location=5) in vec4 iD;
uniform mat4 uVP, uSunVP;
uniform float uBuild, uGhost;
out vec3 vWorld, vNormal, vLocal, vSun;
flat out vec3 vHalf, vFace;
flat out vec4 vC, vD;
flat out float vT;
void main() {
  vec3 dir = iB.xyz - iA.xyz;
  float len = max(length(dir), 1e-4);
  dir /= len;
  vec3 up, side;
  if (abs(dir.z) > 1e-3) { up = normalize(vec3(0., 1., 0.) - dir * dir.y); side = cross(dir, up); }
  else { side = vec3(0., 0., 1.); up = cross(side, dir); }
  vec3 size = vec3(len, iB.w, iA.w);
  vec3 fly = vec3(0.);
  vT = iD.y < 0. ? 1. : clamp((uBuild * 1.22 - iD.y) / .22, 0., 1.);
  if (uGhost < .5) {
    float left = pow(1. - vT, 3.);
    fly = vec3(0., 13., sign(iA.z + iB.z) * 5.) * left;
    size *= smoothstep(0., .1, vT);
  }
  vec3 local = aPos * size;
  vWorld = .5 * (iA.xyz + iB.xyz) + dir * local.x + up * local.y + side * local.z + fly;
  vNormal = dir * aNor.x + up * aNor.y + side * aNor.z;
  vLocal = local;
  vHalf = size * .5;
  vFace = abs(aNor);
  vC = iC;
  vD = iD;
  vSun = (uSunVP * vec4(vWorld, 1.)).xyz * .5 + .5;
  gl_Position = uVP * vec4(vWorld, 1.);
}`;

  const DEPTH_FRAGMENT = `#version 300 es
precision mediump float;
void main() {}`;

  const PART_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorld, vNormal, vLocal, vSun;
flat in vec3 vHalf, vFace;
flat in vec4 vC, vD;
flat in float vT;
uniform vec3 uEye, uSunDir, uSunCol, uRimDir, uRimCol, uAmbUp, uAmbDown;
uniform vec3 uTension, uCompression, uQuiet;
uniform vec3 uInk, uPaper, uTensionInk, uCompressionInk;
uniform float uForce, uSweep, uFog, uShadowOn, uClip, uGhost;
uniform vec4 uHead;
uniform vec2 uTexel;
uniform sampler2DShadow uShadow;
out vec4 frag;
${SKY}
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
vec3 film(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
float grain(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
}
float lit() {
  if (uShadowOn < .5 || any(lessThan(vSun, vec3(0.))) || any(greaterThan(vSun, vec3(1.)))) return 1.;
  float z = vSun.z - .0011;
  return .25 * (texture(uShadow, vec3(vSun.xy + uTexel * vec2(-.6, -1.4), z)) + texture(uShadow, vec3(vSun.xy + uTexel * vec2(1.4, -.6), z))
              + texture(uShadow, vec3(vSun.xy + uTexel * vec2(-1.4, .6), z)) + texture(uShadow, vec3(vSun.xy + uTexel * vec2(.6, 1.4), z)));
}
void main() {
  if (vWorld.y < uClip) discard;
  float mat = floor(vC.w + .5);
  bool plate = mat == 7. && vFace.z > .5;
  bool ends = mat == 6. && vFace.x > .5;

  // distance to the nearest edge of this face, in pixels
  vec3 rate = vec3(length(vec2(dFdx(vLocal.x), dFdy(vLocal.x))), length(vec2(dFdx(vLocal.y), dFdy(vLocal.y))), length(vec2(dFdx(vLocal.z), dFdy(vLocal.z)))) + 1e-6;
  vec3 gap = (vHalf - abs(vLocal)) / rate + vFace * 1e6;
  if (mat == 6.) gap.yz = vec2(1e6);
  float edge = min(gap.x, min(gap.y, gap.z));
  if (plate) {
    vec2 q = abs(vLocal.xy) / vHalf.xy;
    float cut = 1.5 - q.x - q.y;
    if (cut < 0.) discard;
    edge = min(edge, cut / length(1. / vHalf.xy) / max(rate.x, rate.y));
  }
  float radial = length(vLocal.yz);
  if (ends) edge = min(abs(vHalf.y - radial), abs(vHalf.y * .62 - radial)) / max(rate.y, rate.z);

  if (uGhost > .5) {
    if (gl_FragCoord.x < uSweep || vT > .995) discard;
    float a = (1. - smoothstep(.2, 1.3, edge)) * .5 * (1. - vT) * min(1., vD.z);
    frag = vec4(uInk * a, a);
    return;
  }

  if (gl_FragCoord.x < uSweep) {   // drawing: paper-coloured faces hide what is behind them, edges are ink
    if (vD.z < 0.) discard;
    float share = abs(vD.x) * uForce;
    vec3 fill = mix(uPaper, vD.x > 0. ? uTensionInk : uCompressionInk, smoothstep(.02, .8, share) * .9);
    float w = max(1., vD.z) * .72;
    float line = (1. - smoothstep(w - .5, w + .6, edge)) * min(1., vD.z);
    frag = vec4(mix(fill, uInk, line), 1.);
    return;
  }

  vec3 base = vC.rgb, N = normalize(vNormal), V = normalize(uEye - vWorld);
  float rough = .46, px = max(rate.x, max(rate.y, rate.z)), glow = 0.;
  if (mat == 0. || mat == 7.) {
    float share = abs(vD.x);
    vec3 hot = vD.x > 0. ? uTension : uCompression;
    base *= .86 + .28 * grain(vWorld.xy * 1.3 + vWorld.z);
    base = mix(base, mix(uQuiet, hot, smoothstep(0., .75, share)), uForce);
    glow = share * share * uForce;
  }
  if (plate) {   // bolts
    vec2 q = mod(vLocal.xy + .0875, .175) - .0875;
    float r = length(q) / .048, near = smoothstep(.055, .02, px);
    if (r < 1. && abs(vLocal.x) < vHalf.x - .1 && abs(vLocal.y) < vHalf.y - .09) {
      N = normalize(N + vec3(q / .048 * .9, 0.) * near * (1. - .7 * uForce));
      base *= 1. + .25 * near;
    } else base *= 1. - .35 * near * smoothstep(1.5, 1., r);
  }
  if (mat == 1.) {
    rough = .95;
    base *= .84 + .22 * grain(vWorld.xy * 2.1 + vWorld.zz * 1.7) + .1 * grain(vWorld.zy * 9.);
    float seam = abs(fract(vWorld.y / 1.3) - .5) * 1.3;
    base *= 1. - .22 * (1. - smoothstep(0., .03 + px, abs(seam - .65))) * smoothstep(.2, .05, px) * step(vFace.x, .5);
  }
  if (mat == 2.) {
    rough = .9;
    base *= .8 + .35 * grain(vWorld.xz * 6.) ;
    if (N.y > .5) base = mix(base, vec3(.62, .6, .54), (1. - smoothstep(.05, .05 + px, abs(abs(vWorld.z) - 2.25))) * .8);
  }
  if (mat == 3.) rough = .3;
  if (mat == 8.) {
    rough = .42;
    float near = smoothstep(.09, .03, px);
    if (abs(N.z) > .5) { N = normalize(N + vec3(cos(vLocal.x * 21.) * .55 * near, 0., 0.)); base *= 1. - .16 * near * smoothstep(-.2, -1., sin(vLocal.x * 21.)); }
  }
  if (mat == 6.) {
    rough = .85;
    if (ends) {
      float a = atan(vLocal.y, vLocal.z) + vD.w, rim = 1. - smoothstep(vHalf.y * .6, vHalf.y * .62, radial);
      float hole = smoothstep(.5, .75, cos(a * 6.)) * smoothstep(.12, .0, abs(radial / vHalf.y - .4) - .06);
      base = mix(base, vec3(.42) * (1. - .85 * hole), rim);
      rough = mix(rough, .35, rim);
    }
  }

  float sun = max(dot(N, uSunDir), 0.) * lit();
  float nv = max(dot(N, V), 0.);
  vec3 H = normalize(uSunDir + V);
  float a2 = rough * rough * rough * rough, nh = max(dot(N, H), 0.), d = nh * nh * (a2 - 1.) + 1.;
  float spec = min(6., a2 / (3.1416 * d * d) * (.04 + .96 * pow(1. - max(dot(V, H), 0.), 5.)) * .9);
  vec3 air = mix(uAmbDown, uAmbUp, N.y * .5 + .5);
  vec3 col = base * (uSunCol * sun + air + uRimCol * max(dot(N, uRimDir), 0.)) + uSunCol * spec * sun;
  col += uAmbUp * pow(1. - nv, 4.) * (mat == 4. ? 1.6 : .55 * (1. - rough));
  col *= mix(1., 1.35, (1. - smoothstep(.3, 2., edge)) * (mat == 1. || mat == 2. ? .3 : 1.));   // light catches the edges
  col += (vD.x > 0. ? uTension : uCompression) * glow * .75;
  if (mat == 5.) col = base * 3.;
  if (uHead.w > .01) {   // headlights
    vec3 to = vWorld - vec3(uHead.x, uHead.y, 0.);
    float far = length(to), cone = smoothstep(.8, .99, dot(to / far, normalize(vec3(1., -.1, 0.))));
    col += base * vec3(1.5, 1.15, .7) * cone * uHead.w * 9. / (1. + far * far * .035) * (.25 + max(dot(N, -to / far), 0.));
  }
  vec3 outc = toSrgb(film(col));
  float mist = 1. - exp(-max(0., distance(vWorld, uEye) - uFog) / 95.);
  outc = mix(outc, mix(uHill, sky(gl_FragCoord.xy), .42), mist);
  frag = vec4(outc + (hash(gl_FragCoord.xy) - .5) / 255., 1.);
}`;

  const HILL_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec4 aPos;   // xyz, haze
uniform mat4 uVP;
uniform float uShift, uRise;
out float vHaze, vUp;
void main() {
  vHaze = aPos.w;
  vUp = aPos.y;
  gl_Position = uVP * vec4(aPos.x + uShift, mix(${WATER.toFixed(1)}, aPos.y, uRise), aPos.z, 1.);
}`;
  const HILL_FRAGMENT = `#version 300 es
precision highp float;
in float vHaze, vUp;
uniform float uSweep, uFrom;
out vec4 frag;
${SKY}
void main() {
  if (gl_FragCoord.x < uSweep || 1. / gl_FragCoord.w < uFrom) discard;   // uFrom: a long lens stands behind the nearest hills
  vec3 s = sky(gl_FragCoord.xy);
  float low = 1. - smoothstep(${WATER.toFixed(1)}, ${(WATER + 9).toFixed(1)}, vUp);
  frag = vec4(mix(uHill, s, min(1., vHaze + low * .16)) + (hash(gl_FragCoord.xy) - .5) / 255., 1.);
}`;

  const WATER_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
uniform mat4 uVP;
uniform float uShift;
out vec3 vWorld;
void main() {
  vWorld = vec3(aPos.x + uShift, ${WATER.toFixed(1)}, aPos.y);
  gl_Position = uVP * vec4(vWorld, 1.);
}`;
  const WATER_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vWorld;
uniform sampler2D uMirror;
uniform vec3 uEye, uDeep, uPage;
uniform float uTime, uSweep, uGloss;
out vec4 frag;
${SKY}
vec2 slope(vec2 x) {   // derivative of value noise
  vec2 i = floor(x), f = fract(x), u = f * f * f * (f * (f * 6. - 15.) + 10.), du = 30. * f * f * (f * (f - 2.) + 1.);
  float a = hash(i), b = hash(i + vec2(1., 0.)), c = hash(i + vec2(0., 1.)), d = hash(i + 1.);
  return du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx);
}
void main() {
  if (gl_FragCoord.x < uSweep) discard;
  vec3 v = vWorld - uEye;
  float dist = length(v), graze = abs(v.y) / dist;
  vec2 q = vWorld.xz * vec2(.34, .62);
  vec2 n = slope(q + uTime * vec2(.16, .07)) + .55 * slope(q * 2.3 - uTime * vec2(.11, .19)) + .3 * slope(q * 5.1 + uTime * vec2(.21, -.16)) * smoothstep(120., 30., dist);
  vec2 off = n * vec2(.0042, .017) / (1. + dist * .008);
  vec2 uv = gl_FragCoord.xy / uView.xy;
  vec4 m = texture(uMirror, uv + off) * .5 + texture(uMirror, uv + off * 1.9 + vec2(0., .006)) * .28 + texture(uMirror, uv + off * .4 - vec2(0., .006)) * .22;
  vec3 s = sky(gl_FragCoord.xy + off * uView.xy * 2.5);
  vec3 back = s * (1. - m.a) + m.rgb;
  float fresnel = .05 + .95 * pow(1. - graze, 4.);
  vec3 c = mix(uDeep, back, clamp(fresnel * uGloss, 0., 1.));
  c += uGlow * uGlowAt.y * .06 * smoothstep(.55, 1.3, n.y) * fresnel;
  c = mix(uPage, c, smoothstep(.0, .3, gl_FragCoord.y * uView.w));
  frag = vec4(c + (hash(gl_FragCoord.xy) - .5) / 255., 1.);
}`;

  const GRID_VERTEX = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
  const GRID_FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 uEye, uFwd, uRight, uUp, uInk;
uniform vec4 uLens;
uniform vec2 uSize;
uniform float uSweep, uGrid;
out vec4 frag;
float lines(vec2 p) { vec2 g = abs(fract(p - .5) - .5) / fwidth(p); return 1. - min(min(g.x, g.y), 1.); }
void main() {
  if (gl_FragCoord.x > uSweep) discard;
  vec2 ndc = gl_FragCoord.xy / uSize * 2. - 1. - uLens.zw;
  vec3 d = uFwd + uRight * ndc.x * uLens.x + uUp * ndc.y * uLens.y;
  vec2 p = (uEye - d * uEye.z / d.z).xy;
  float a = (lines(p) * .055 + lines(p / 5.) * .1) * uGrid;
  frag = vec4(uInk * a, a);
}`;

  const FLARE_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec4 aPos;   // xyz, size in px
layout(location=1) in vec4 aCol;
uniform mat4 uVP;
uniform float uScale;
out vec4 vCol;
void main() { vCol = aCol; gl_Position = uVP * vec4(aPos.xyz, 1.); gl_PointSize = aPos.w * uScale; }`;
  const FLARE_FRAGMENT = `#version 300 es
precision highp float;
in vec4 vCol;
uniform float uSweep;
out vec4 frag;
void main() {
  if (gl_FragCoord.x < uSweep) discard;
  float r = length(gl_PointCoord - .5) * 2.;
  float a = max(0., 1. - r);
  frag = vec4(vCol.rgb * (a * a * a * .7 + pow(a, 14.) * 1.4) * vCol.a, 0.);
}`;

  /* ------------------------------------------------------------ matrix kit */

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  function look(eye, target) {
    const back = unit(sub(eye, target)), right = unit(cross([0, 1, 0], back)), up = cross(back, right);
    return { right, up, fwd: back.map(v => -v), V: new Float32Array([right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, -dot(right, eye), -dot(up, eye), -dot(back, eye), 1]) };
  }

  // A camera that orbits the bridge. `fill` is the share of the width the span takes; ox/oy move the picture, like a shift lens.
  function camera({ L, yaw, pitch, fill, fov, tx, ty, ox, oy, aspect }) {
    const tanY = Math.tan(fov / 2), tanX = tanY * aspect;
    const D = L * 0.5 * Math.cos(yaw) / (fill * tanX) + Math.abs(Math.sin(yaw)) * L * 0.36;
    const target = [L * tx, ty, 0];
    const eye = [target[0] - Math.sin(yaw) * Math.cos(pitch) * D, target[1] + Math.sin(pitch) * D, target[2] + Math.cos(yaw) * Math.cos(pitch) * D];
    eye[1] = Math.max(eye[1], WATER + 1.2);
    const cam = look(eye, target);
    const down = cam.fwd[1] - cam.up[1] * (1 + oy) * tanY;                 // the lowest ray in the picture
    const shore = down < 0 ? (WATER - eye[1]) / down : Infinity;           // where it meets the water
    const near = Math.max(0.5, Math.min(D - L * 1.4 - 60, shore * 0.8)), far = D + 3200;
    const P = new Float32Array([1 / tanX, 0, 0, 0, 0, 1 / tanY, 0, 0, -ox, -oy, -(far + near) / (far - near), -1, 0, 0, -2 * far * near / (far - near), 0]);
    const flat = unit([cam.fwd[0], 0, cam.fwd[2]]);
    const horizon = dot(cam.up, flat) / dot(cam.fwd, flat) / tanY + oy;   // height of the horizon, -1 to 1
    const VP = mul(P, cam.V);
    return { ...cam, eye, D, P, VP, tanX, tanY, ox, oy, horizon };
  }
  function project(cam, x, y, z, w, h) {
    const m = cam.VP, k = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / k) * w / 2, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / k) * h / 2];
  }

  /* --------------------------------------------------------------- the parts */

  class Parts {
    constructor(max) { this.data = new Float32Array(max * STRIDE); this.n = 0; }
    add(ax, ay, az, bx, by, bz, up, side, col, mat, order = -1, force = 0, line = 1, spin = 0) {
      if ((this.n + 1) * STRIDE > this.data.length) return;
      const d = this.data, i = this.n++ * STRIDE;
      d[i] = ax; d[i + 1] = ay; d[i + 2] = az; d[i + 3] = side;
      d[i + 4] = bx; d[i + 5] = by; d[i + 6] = bz; d[i + 7] = up;
      d[i + 8] = col[0]; d[i + 9] = col[1]; d[i + 10] = col[2]; d[i + 11] = mat;
      d[i + 12] = force; d[i + 13] = order; d[i + 14] = line; d[i + 15] = spin;
    }
  }

  function pier(P, x, C) {
    P.add(x, -1.55, -HALF - 1, x, -1.55, HALF + 1, 1, 1.7, C.concrete, CONCRETE);
    P.add(x, -2.05, 0, x, WATER - 2, 0, 1.15, 4.6, C.concrete, CONCRETE);
    P.add(x, WATER + 0.8, 0, x, WATER - 2, 0, 2.4, 6.6, C.concrete, CONCRETE);
  }
  function fence(P, x0, y0, x1, y1, posts, C, order) {
    for (const z of [-2.72, 2.72]) {
      P.add(x0, DECK + y0 + 0.02, z, x1, DECK + y1 + 0.02, z, 0.34, 0.24, C.concrete, CONCRETE, order, 0, 0.55);
      for (const h of [0.62, 0.88, 1.14]) P.add(x0, DECK + y0 + h, z, x1, DECK + y1 + h, z, 0.07, 0.07, C.rail, STEEL, order, 0, 0.45);
      for (let i = 0; i < posts; i++) {
        const u = (i + 0.5) / posts, x = x0 + (x1 - x0) * u, y = DECK + y0 + (y1 - y0) * u;
        P.add(x, y + 0.15, z, x, y + 1.18, z, 0.09, 0.09, C.rail, STEEL, order, 0, 0.45);
      }
    }
  }
  // Piers and the approach spans on both sides: fixed, so rebuilt only when the span changes
  function approach(P, L, C) {
    P.n = 0;
    pier(P, 0, C);
    pier(P, L, C);
    for (const x of [0, L]) for (const z of [-HALF, HALF]) P.add(x, -1.06, z, x, -0.2, z, 0.62, 0.5, C.dark, STEEL);
    for (const s of [-1, 1]) {
      for (let j = 0; j < 8; j++) {
        const x0 = (s < 0 ? 0 : L) + s * j * BAY, x1 = x0 + s * BAY, a = Math.min(x0, x1), b = Math.max(x0, x1);
        for (const z of [-1.9, 1.9]) P.add(a, -0.3, z, b, -0.3, z, 1.04, 0.42, C.girder, STEEL, -1, 0, 0.8);
        P.add(a, DECK - 0.13, 0, b, DECK - 0.13, 0, 0.26, 5.7, C.road, ROAD, -1, 0, 0.8);
        fence(P, a, 0, b, 0, j < 4 ? 10 : 0, C, -1);
        pier(P, x1, C);
      }
    }
  }
  // The truss itself, moved by the sag of its joints
  function mainSpan(P, m, C) {
    const { L, h, n, b, t, force, strain } = m, p = L / n;
    const cw = 0.28 + L * 0.0042, dw = cw * 0.74, zd = cw * 0.95;
    const inward = i => 1 - Math.abs(2 * i / (n - 1) - 1);   // 0 at the supports, 1 at midspan
    const BX = i => i * p + b[i][0], BY = i => b[i][1], TX = i => (i + 0.5) * p + t[i][0], TY = i => h + t[i][1];
    const thick = f => 1 + strain * (0.42 + 1.05 * Math.abs(f) - 1);
    const chord = (x0, y0, x1, y1, z, f, o) => {
      const w = cw * thick(f), k = w / 2 / Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) * k, ny = (x1 - x0) * k;
      P.add(x0, y0, z, x1, y1, z, w, zd, C.steel, STEEL, o, f, 1.5);
      for (const s of [-1, 1]) P.add(x0 + nx * s, y0 + ny * s, z, x1 + nx * s, y1 + ny * s, z, 0.05, zd + 0.13, C.steel, STEEL, o, f, 0.7);
    };
    const brace = (x0, y0, x1, y1, z, f, o) => {
      const w = dw * thick(f);
      for (const s of [-1, 1]) P.add(x0, y0, z + s * (zd / 2 - 0.03), x1, y1, z + s * (zd / 2 - 0.03), w, 0.055, C.steel, STEEL, o, f, 1.35);
      P.add(x0, y0, z, x1, y1, z, 0.05, zd - 0.1, C.steel, STEEL, o, f, 0.4);
    };
    for (const z of [HALF, -HALF]) {   // the near truss first: what it hides is then skipped
      let k = 0;
      for (let i = 0; i < n; i++) {
        const u = inward(i);
        chord(BX(i), BY(i), BX(i + 1), BY(i + 1), z, force[k++], 0.06 + 0.24 * u);
        brace(BX(i), BY(i), TX(i), TY(i), z, force[k++], 0.2 + 0.34 * u);
        brace(TX(i), TY(i), BX(i + 1), BY(i + 1), z, force[k++], 0.23 + 0.34 * u);
        if (i < n - 1) chord(TX(i), TY(i), TX(i + 1), TY(i + 1), z, force[k++], 0.36 + 0.3 * inward(i + 0.5));
      }
      const gw = cw * 1.75, gh = cw * 1.15;
      for (const s of [-1, 1]) {
        const gz = z + s * (zd / 2 + 0.03);
        for (let i = 0; i <= n; i++) P.add(BX(i) - gw, BY(i) + cw * 0.35, gz, BX(i) + gw, BY(i) + cw * 0.35, gz, gh * 2, 0.05, C.steel, GUSSET, 0.08 + 0.24 * inward(Math.min(i, n - 1)), 0, 0.8);
        for (let i = 0; i < n; i++) P.add(TX(i) - gw, TY(i) - cw * 0.35, gz, TX(i) + gw, TY(i) - cw * 0.35, gz, gh * 2, 0.05, C.steel, GUSSET, 0.36 + 0.3 * inward(i), 0, 0.8);
      }
    }
    for (let i = 0; i <= n; i++) {   // floor beams
      const x = BX(i), y = BY(i), o = 0.14 + 0.24 * inward(Math.min(i, n - 1));
      P.add(x, y - 0.18, -HALF, x, y - 0.18, HALF, 0.62, 0.05, C.steel, STEEL, o, 0, 0.5);
      for (const dy of [-0.49, 0.13]) P.add(x, y + dy, -HALF, x, y + dy, HALF, 0.06, 0.34, C.steel, STEEL, o, 0, 0.5);
    }
    for (let i = 0; i < n; i++) {
      const o = 0.7 + 0.24 * inward(i), x0 = BX(i), y0 = BY(i), x1 = BX(i + 1), y1 = BY(i + 1);
      for (const z of [-1.9, -0.65, 0.65, 1.9]) P.add(x0, y0 + 0.02, z, x1, y1 + 0.02, z, 0.36, 0.14, C.steel, STEEL, o - 0.1, 0, 0.4);
      P.add(x0, y0 + DECK - 0.13, 0, x1, y1 + DECK - 0.13, 0, 0.26, 5.7, C.road, ROAD, o, 0, 0.7);
      fence(P, x0, y0, x1, y1, Math.max(2, Math.round(p / 2.2)), C, o + 0.04);
    }
    if (h >= 5.2) for (let i = 0; i < n; i++) {   // shallower trusses are open on top, or the truck would not fit
      const o = 0.6 + 0.22 * inward(i), x = TX(i), y = TY(i);
      P.add(x, y, -HALF, x, y, HALF, 0.34, 0.05, C.steel, STEEL, o, 0, 0.6);
      for (const dy of [-0.17, 0.17]) P.add(x, y + dy, -HALF, x, y + dy, HALF, 0.05, 0.26, C.steel, STEEL, o, 0, 0.6);
      if (i < n - 1) for (const s of [-1, 1]) P.add(x, y, s * HALF, TX(i + 1), TY(i + 1), -s * HALF, 0.1, 0.14, C.steel, STEEL, o + 0.04, 0, 0.5);
    }
  }
  function truck(P, W, { x, len, front, rear, hidden }, C, on) {
    const slope = (front - rear) / len, mid = (front + rear) / 2 + DECK;
    const box = (u0, u1, v, up, side, col, mat, z = 0, line = 0.9) => P.add(x + u0, mid + v + u0 * slope, z, x + u1, mid + v + u1 * slope, z, up, side, col, mat, -1, 0, hidden ? -1 : line);
    const e = len / 2, tail = -e, cab = e - 2.35;
    box(tail + 0.1, e - 0.25, 0.82, 0.26, 1.1, C.dark, PAINT, 0, 0.6);
    box(tail, cab - 0.25, 2.32, 2.6, 2.5, C.cargo, RIBS);
    box(cab, e, 1.28, 1.4, 2.42, C.accent, PAINT);
    box(cab, e - 0.42, 2.52, 1.1, 2.36, C.accent, PAINT);
    box(cab + 0.1, e - 1.05, 3.2, 0.3, 2.1, C.accent, PAINT, 0, 0.6);
    box(e - 0.42, e - 0.36, 2.46, 0.8, 2.12, C.glass, GLASS, 0, 0.6);
    for (const z of [-1.19, 1.19]) box(cab + 0.75, e - 0.62, 2.42, 0.72, 0.05, C.glass, GLASS, z, 0.6);
    box(e, e + 0.14, 0.72, 0.42, 2.44, C.dark, PAINT, 0, 0.6);
    box(cab + 0.2, e - 0.3, 0.62, 0.3, 2.2, C.dark, PAINT, 0, 0.5);
    for (const z of [-0.88, 0.88]) {
      box(e, e + 0.05, 1.12, 0.2, 0.36, on ? C.lamp : C.cargo, on ? LAMP : PAINT, z, 0.5);
      box(tail - 0.05, tail, 1.16, 0.16, 0.34, on ? C.tail : C.accent, on ? LAMP : PAINT, z, 0.5);
    }
    const axles = [e - 1.15, tail + 1.05];
    if (len > 8) axles.push(tail + 2.25);
    if (len > 10.5) axles.push(tail + 3.45);
    for (const u of axles) for (const z of [-1.02, 1.02]) W.add(x + u, mid + 0.52 + u * slope, z - 0.21, x + u, mid + 0.52 + u * slope, z + 0.21, 1.04, 1.04, C.tyre, RUBBER, -1, 0, hidden ? -1 : 0.9, x / 0.52);
  }

  /* --------------------------------------------------------------- renderer */

  function cube() {
    const out = [];
    for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      const at = (a, b) => { const p = [0, 0, 0], n = [0, 0, 0]; p[axis] = s / 2; p[u] = a * s / 2; p[v] = b / 2; n[axis] = s; out.push(...p, ...n); };
      at(-1, -1); at(1, -1); at(1, 1); at(-1, -1); at(1, 1); at(-1, 1);
    }
    return new Float32Array(out);
  }
  function wheel(seg = 22) {
    const out = [], at = i => [Math.cos(i / seg * Math.PI * 2) / 2, Math.sin(i / seg * Math.PI * 2) / 2];
    for (let i = 0; i < seg; i++) {
      const a = at(i), b = at(i + 1), put = (x, p, n) => out.push(x, p[0], p[1], ...n);
      const na = [0, a[0] * 2, a[1] * 2], nb = [0, b[0] * 2, b[1] * 2];
      put(-0.5, a, na); put(-0.5, b, nb); put(0.5, b, nb); put(-0.5, a, na); put(0.5, b, nb); put(0.5, a, na);
      put(0.5, [0, 0], [1, 0, 0]); put(0.5, a, [1, 0, 0]); put(0.5, b, [1, 0, 0]);
      put(-0.5, [0, 0], [-1, 0, 0]); put(-0.5, b, [-1, 0, 0]); put(-0.5, a, [-1, 0, 0]);
    }
    return new Float32Array(out);
  }
  function hills() {
    const out = [], seg = 900;
    const wave = (a, s) => Math.sin(a * 3 + s) * 0.5 + Math.sin(a * 7 + s * 2.1) * 0.3 + Math.sin(a * 17 + s * 3.7) * 0.2;
    [[1250, 30, 34, 0.86, 1.3], [760, 17, 20, 0.7, 4.1], [430, 5.5, 6, 0.42, 7.7]].forEach(([r, base, amp, haze, s]) => {
      const ring = [];
      for (let i = 0; i <= seg; i++) {
        const a = i / seg * Math.PI * 2, trees = (Math.sin(i * 12.9898 + s) * 43758.5453 % 1) * r * 0.004;
        ring.push([Math.cos(a) * r, WATER + base + amp * (wave(a, s) * 0.5 + 0.5) + Math.abs(trees), Math.sin(a) * r]);
      }
      for (let i = 0; i < seg; i++) {
        const p = ring[i], q = ring[i + 1];
        out.push(p[0], WATER, p[2], haze, q[0], WATER, q[2], haze, q[0], q[1], q[2], haze, p[0], WATER, p[2], haze, q[0], q[1], q[2], haze, p[0], p[1], p[2], haze);
      }
    });
    return new Float32Array(out);
  }
  const LAND = hills();
  // The highest the hills reach in the picture, in px from its top
  function crest(cam, L, w, h) {
    let top = h;
    for (let i = 8; i < LAND.length; i += 24) {   // one ridge point per piece
      const x = LAND[i] + L / 2, y = LAND[i + 1], z = LAND[i + 2];
      if (cam.VP[3] * x + cam.VP[7] * y + cam.VP[11] * z + cam.VP[15] < cam.D) continue;   // behind the camera, or left out like in the shader
      const at = project(cam, x, y, z, w, h);
      if (at[0] > 0 && at[0] < w) top = Math.min(top, at[1]);
    }
    return top;
  }

  function create(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) return null;
    let R = null;

    function program(vs, fs) {
      const p = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([type, src]) => {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        gl.attachShader(p, sh);
        gl.deleteShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh));
      });
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(p, i); u[a.name] = [gl.getUniformLocation(p, a.name), a.type]; }
      return { p, u };
    }
    function use(prog, values) {
      gl.useProgram(prog.p);
      for (const name in values) {
        const slot = prog.u[name];
        if (!slot) continue;
        const [at, type] = slot, v = values[name];
        if (type === gl.FLOAT) gl.uniform1f(at, v);
        else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, v);
        else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, v);
        else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, v);
        else if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(at, false, v);
        else gl.uniform1i(at, v);
      }
    }
    function mesh(data, layout) {
      const vao = gl.createVertexArray(), vbo = gl.createBuffer(), size = layout.reduce((a, b) => a + b, 0);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      let off = 0;
      layout.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, size * 4, off * 4); off += n; });
      return { vao, vbo, count: data.length / size };
    }
    function batch(shape, max) {   // a shape drawn once per part
      const m = mesh(shape, [3, 3]), parts = new Parts(max), buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, parts.data.byteLength, gl.DYNAMIC_DRAW);
      for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i + 2); gl.vertexAttribPointer(i + 2, 4, gl.FLOAT, false, STRIDE * 4, i * 16); gl.vertexAttribDivisor(i + 2, 1); }
      return {
        parts,
        upload() { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, parts.data, 0, parts.n * STRIDE); },
        draw() { if (!parts.n) return; gl.bindVertexArray(m.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.count, parts.n); }
      };
    }

    function init() {
      R = {
        part: program(PART_VERTEX, PART_FRAGMENT), depth: program(PART_VERTEX, DEPTH_FRAGMENT), hill: program(HILL_VERTEX, HILL_FRAGMENT),
        water: program(WATER_VERTEX, WATER_FRAGMENT), grid: program(GRID_VERTEX, GRID_FRAGMENT), flare: program(FLARE_VERTEX, FLARE_FRAGMENT),
        still: batch(cube(), 900), span: batch(cube(), 1800), wheels: batch(wheel(), 16),
        hills: mesh(LAND, [4]),
        sea: mesh(new Float32Array([-3000, -3000, -3000, 3000, 3000, -3000, 3000, 3000]), [2]),
        flares: mesh(new Float32Array(4 * 8), [4, 4]),
        empty: gl.createVertexArray(), key: '', mw: 0, mh: 0
      };
      // shadow map
      R.shadow = gl.createTexture();
      R.sw = 2048; R.sh = 1024;
      gl.bindTexture(gl.TEXTURE_2D, R.shadow);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, R.sw, R.sh);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      R.shadowBuf = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.shadowBuf);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, R.shadow, 0);
      gl.drawBuffers([gl.NONE]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      R.mirror = gl.createTexture();
      R.mirrorDepth = gl.createRenderbuffer();
      R.mirrorBuf = gl.createFramebuffer();
    }
    function sizeMirror(w, h) {
      if (R.mw === w && R.mh === h) return;
      R.mw = w; R.mh = h;
      gl.bindTexture(gl.TEXTURE_2D, R.mirror);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindRenderbuffer(gl.RENDERBUFFER, R.mirrorDepth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.mirrorBuf);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, R.mirror, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, R.mirrorDepth);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    // Orthographic view from the sun, fitted to the bridge
    function sunView(dir, L, h) {
      const mid = [L / 2, 0, 0], cam = look([mid[0] + dir[0] * 200, mid[1] + dir[1] * 200, mid[2] + dir[2] * 200], mid), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (const x of [-14, L + 14]) for (const y of [-4, h + 1.5]) for (const z of [-4.5, 4.5]) {
        const p = [x, y, z], v = [0, 1, 2].map(r => cam.V[r] * p[0] + cam.V[4 + r] * p[1] + cam.V[8 + r] * p[2] + cam.V[12 + r]);
        v.forEach((q, i) => { lo[i] = Math.min(lo[i], q); hi[i] = Math.max(hi[i], q); });
      }
      const [a, b, c] = [0, 1, 2].map(i => 2 / (hi[i] - lo[i]));
      const O = new Float32Array([a, 0, 0, 0, 0, b, 0, 0, 0, 0, -c, 0, -(hi[0] + lo[0]) * a / 2, -(hi[1] + lo[1]) * b / 2, (hi[2] + lo[2]) * c / 2, 1]);
      return mul(O, cam.V);
    }

    init();
    let alive = true;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); alive = false; });
    canvas.addEventListener('webglcontextrestored', () => { init(); alive = true; canvas.dispatchEvent(new Event('bridge-restored')); });

    function render(f) {
      if (!alive) return;
      const { cam, env, fx, model, colors: C, ink } = f, W = canvas.width, H = canvas.height, L = model.L;
      const sweep = fx.sweep >= 1 ? 1e6 : fx.sweep <= 0 ? -1 : fx.sweep * W, real = fx.sweep < 1;

      const key = `${L}|${C.key}`;
      if (key !== R.key) { R.key = key; approach(R.still.parts, L, C); R.still.upload(); }
      R.span.parts.n = R.wheels.parts.n = 0;
      mainSpan(R.span.parts, model, C);
      if (f.truck) truck(R.span.parts, R.wheels.parts, f.truck, C, env.lamps > 0.5);
      R.span.upload();
      R.wheels.upload();
      const drawParts = () => { R.still.draw(); R.span.draw(); R.wheels.draw(); };

      const sunVP = sunView(env.sunDir, L, model.h);
      const horizon = (cam.horizon * 0.5 + 0.5);
      const skyAt = (w, h) => ({ uSkyTop: env.skyTop, uSkyMid: env.skyMid, uSkyLow: env.skyLow, uGlow: env.glow, uHill: env.hill, uView: [w, h, horizon * h, 1 / h], uGlowAt: [fx.glowX * w, env.glowA] });
      const light = {
        uSunVP: sunVP, uBuild: fx.build, uGhost: 0, uEye: cam.eye, uSunDir: env.sunDir, uSunCol: env.sunCol, uRimDir: env.rimDir, uRimCol: env.rimCol, uAmbUp: env.ambUp, uAmbDown: env.ambDown,
        uTension: C.tension, uCompression: C.compression, uQuiet: env.quiet, uInk: ink.ink, uPaper: ink.paper, uTensionInk: ink.tension, uCompressionInk: ink.compression,
        uForce: fx.force, uFog: cam.D + 22 + L * 0.3, uTexel: [1 / R.sw, 1 / R.sh], uShadow: 0,
        uHead: f.truck ? [f.truck.x + f.truck.len / 2, (f.truck.front + f.truck.rear) / 2 + DECK + 1.1, 1, env.lamps] : [0, 0, 1, 0]
      };

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.depthMask(true);

      if (real) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, R.shadowBuf);
        gl.viewport(0, 0, R.sw, R.sh);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1.5, 2);
        use(R.depth, { uVP: sunVP, uSunVP: sunVP, uBuild: fx.build, uGhost: 0 });
        drawParts();
        gl.disable(gl.POLYGON_OFFSET_FILL);

        const mw = Math.ceil(W * 0.5), mh = Math.ceil(H * 0.5);
        sizeMirror(mw, mh);
        gl.bindFramebuffer(gl.FRAMEBUFFER, R.mirrorBuf);
        gl.viewport(0, 0, mw, mh);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(Math.max(0, Math.floor(sweep / 2) - 8), 0, mw, Math.min(mh, Math.ceil(horizon * mh) + 4));
        const flip = mul(cam.VP, new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * WATER, 0, 1]));
        gl.frontFace(gl.CW);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, R.shadow);
        use(R.part, { ...light, ...skyAt(mw, mh), uVP: flip, uEye: [cam.eye[0], 2 * WATER - cam.eye[1], cam.eye[2]], uClip: WATER, uShadowOn: 0, uSweep: -1 });
        drawParts();
        gl.disable(gl.CULL_FACE);
        use(R.hill, { ...skyAt(mw, mh), uVP: flip, uShift: L / 2, uRise: fx.rise, uSweep: -1, uFrom: cam.D });
        gl.bindVertexArray(R.hills.vao);
        gl.drawArrays(gl.TRIANGLES, 0, R.hills.count);
        gl.enable(gl.CULL_FACE);
        gl.frontFace(gl.CCW);
        gl.disable(gl.SCISSOR_TEST);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      if (fx.grid > 0.01 && sweep > 0) {
        gl.disable(gl.DEPTH_TEST);
        use(R.grid, { uEye: cam.eye, uFwd: cam.fwd, uRight: cam.right, uUp: cam.up, uInk: ink.ink, uLens: [cam.tanX, cam.tanY, cam.ox, cam.oy], uSize: [W, H], uSweep: sweep, uGrid: fx.grid });
        gl.bindVertexArray(R.empty);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.enable(gl.DEPTH_TEST);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, R.shadow);
      use(R.part, { ...light, ...skyAt(W, H), uVP: cam.VP, uClip: -1e6, uShadowOn: 1, uSweep: sweep });
      drawParts();

      if (real) {
        gl.disable(gl.CULL_FACE);
        use(R.hill, { ...skyAt(W, H), uVP: cam.VP, uShift: L / 2, uRise: fx.rise, uSweep: sweep, uFrom: cam.D });
        gl.bindVertexArray(R.hills.vao);
        gl.drawArrays(gl.TRIANGLES, 0, R.hills.count);
        gl.bindTexture(gl.TEXTURE_2D, R.mirror);
        use(R.water, { ...skyAt(W, H), uVP: cam.VP, uShift: L / 2, uSweep: sweep, uEye: cam.eye, uDeep: env.deep, uPage: ink.paper, uGloss: env.gloss, uTime: f.time, uMirror: 0 });
        gl.bindVertexArray(R.sea.vao);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        if (fx.build < 0.999) {   // where the next parts will go
          gl.bindTexture(gl.TEXTURE_2D, R.shadow);
          use(R.part, { ...light, ...skyAt(W, H), uVP: cam.VP, uGhost: 1, uSweep: sweep, uClip: -1e6 });
          R.span.draw();
        }
        if (f.truck && env.lamps > 0.02) {
          const t = f.truck, slope = (t.front - t.rear) / t.len, mid = (t.front + t.rear) / 2 + DECK, k = env.lamps, D = [];
          for (const z of [-0.88, 0.88]) {
            D.push(t.x + t.len / 2 + 0.12, mid + 1.12 + slope * t.len / 2, z, 9000 / cam.D, 1, 0.8, 0.5, k);
            D.push(t.x - t.len / 2 - 0.12, mid + 1.16 - slope * t.len / 2, z, 3600 / cam.D, 1, 0.16, 0.08, k);
          }
          gl.bindVertexArray(R.flares.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, R.flares.vbo);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(D));
          use(R.flare, { uVP: cam.VP, uScale: H / 900 / cam.tanY * 0.25, uSweep: sweep });
          gl.drawArrays(gl.POINTS, 0, 4);
        }
        gl.depthMask(true);
      }
    }
    return { render, gl };
  }

  window.BridgeGL = { create, camera, project, crest, HALF, DECK, WATER };
})();
