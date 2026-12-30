// The bridge on the front page: engineering model, controls and camera.
// Forces come from statics (method of sections). Sag comes from a stiffness solution of the same truss.
// bridge-gl.js draws it in 3D; bridge-flat.js is a simpler drawing for browsers without WebGL2.
(function () {
  const canvas = document.getElementById('bridge');
  if (!canvas) return;
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  const stage = canvas.closest('.stage');
  const overlay = $('bridge-ink');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const EA = 200e6 * 0.015; // kN: steel (200 GPa), every member 150 cm²

  // pos is the truck's place on the span, 0 to 1; below 0 or above 1 it is still on the approach
  const s = { span: 40, height: 6, panels: 8, load: 300, pos: -0.2, auto: !reduceMotion, view: 'steel', yaw: -0.5, pitch: 0.2 };
  if (reduceMotion) s.pos = 0.42;

  /* ------------------------------------------------------------ engineering */

  // One truss carries half the truck. Tension is positive, compression negative.
  function solve({ span: L, height: h, panels: n, load, pos }) {
    const p = L / n;
    const P = pos < 0 || pos > 1 ? 0 : load / 2;
    const at = clamp(pos, 0, 1) * L;
    const k = Math.min(n - 1, Math.floor(at / p));
    const f = at / p - k;
    const node = Array(n + 1).fill(0); // the deck passes the load to the two nearest joints
    node[k] = P * (1 - f);
    node[k + 1] = P * f;
    const Rb = P * at / L;
    const Ra = P - Rb;
    const moment = x => node.reduce((m, w, i) => (i * p < x ? m - w * (x - i * p) : m), Ra * x);
    const sin = h / Math.hypot(h, p / 2);
    const members = [];
    let V = Ra;
    for (let i = 0; i < n; i++) {
      V -= node[i];
      const b0 = [i * p, 0], b1 = [(i + 1) * p, 0], t = [(i + 0.5) * p, h];
      members.push({ a: b0, b: b1, F: moment((i + 0.5) * p) / h });
      members.push({ a: b0, b: t, F: -V / sin });
      members.push({ a: t, b: b1, F: V / sin });
      if (i < n - 1) members.push({ a: t, b: [(i + 1.5) * p, h], F: -moment((i + 1) * p) / h });
    }
    const forces = members.map(m => m.F);
    return { members, node, Ra, Rb, p, maxT: Math.max(0, ...forces), maxC: Math.min(0, ...forces), angle: Math.atan2(h, p / 2) * 180 / Math.PI };
  }

  // Movement of every joint for 1 kN on each bottom joint (direct stiffness method).
  // Returns move[dof][k]; dof 2j is sideways and 2j+1 is up for joint j: bottom joints first, then top.
  function stiffness({ span: L, height: h, panels: n }) {
    const p = L / n, N = 2 * (2 * n + 1), joint = [];
    for (let i = 0; i <= n; i++) joint.push([i * p, 0]);
    for (let i = 0; i < n; i++) joint.push([(i + 0.5) * p, h]);
    const K = Array.from({ length: N }, () => new Float64Array(N));
    const B = Array.from({ length: N }, () => new Float64Array(n + 1));
    const link = (a, b) => {
      const dx = joint[b][0] - joint[a][0], dy = joint[b][1] - joint[a][1], l = Math.hypot(dx, dy);
      const g = [-dx / l, -dy / l, dx / l, dy / l], d = [2 * a, 2 * a + 1, 2 * b, 2 * b + 1];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) K[d[r]][d[c]] += EA / l * g[r] * g[c];
    };
    for (let i = 0; i < n; i++) {
      link(i, i + 1);
      link(i, n + 1 + i);
      link(n + 1 + i, i + 1);
      if (i < n - 1) link(n + 1 + i, n + 2 + i);
    }
    for (let k = 1; k < n; k++) B[2 * k + 1][k] = -1;
    for (const d of [0, 1, 2 * n + 1]) { // pin on the left, roller on the right
      for (let j = 0; j < N; j++) K[d][j] = K[j][d] = 0;
      K[d][d] = 1;
    }
    for (let c = 0; c < N; c++) for (let r = c + 1; r < N; r++) {
      const f = K[r][c] / K[c][c];
      if (!f) continue;
      for (let j = c; j < N; j++) K[r][j] -= f * K[c][j];
      for (let k = 0; k <= n; k++) B[r][k] -= f * B[c][k];
    }
    for (let r = N - 1; r >= 0; r--) for (let k = 0; k <= n; k++) {
      let v = B[r][k];
      for (let j = r + 1; j < N; j++) v -= K[r][j] * B[j][k];
      B[r][k] = v / K[r][r];
    }
    return B;
  }
  let flex = { key: '' };
  function sagOf(r) {
    const key = `${s.span}|${s.height}|${s.panels}`, n = s.panels;
    if (flex.key !== key) {
      const move = stiffness(s);
      let worst = 0; // heaviest truck at the worst joint decides how much the sag is enlarged
      for (let k = 1; k < n; k++) for (let j = 0; j <= n; j++) worst = Math.max(worst, -move[2 * j + 1][k] * 300);
      const zoom = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].filter(z => worst * z <= s.span * 0.032).pop() || 1;
      flex = { key, move, zoom };
    }
    const at = dof => r.node.reduce((sum, w, k) => sum + w * flex.move[dof][k], 0);
    const joints = Array.from({ length: 2 * n + 1 }, (_, j) => [at(2 * j), at(2 * j + 1)]);
    return { b: joints.slice(0, n + 1), t: joints.slice(n + 1), zoom: flex.zoom, max: Math.max(0, ...joints.slice(0, n + 1).map(j => -j[1])) };
  }

  /* ------------------------------------------------------- light and colour */

  // Reads #rrggbb and, for the registered theme colours, rgb(r, g, b)
  const rgb = c => (c[0] === '#' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : c.match(/[\d.]+/g).slice(0, 3).map(Number)).map(v => v / 255);
  const lin = h => rgb(h).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const unit = v => v.map(x => x / Math.hypot(...v));
  const DUSK = {
    skyMid: rgb('#28524a'), skyLow: rgb('#d08a57'), glow: rgb('#ffc98c'), glowA: [1], hill: rgb('#101d19'), deep: rgb('#0b1512'), gloss: [1.15], lamps: [1],
    sunDir: unit([0.88, 0.34, 0.33]), sunCol: [2.5, 1.2, 0.52], rimDir: unit([0.35, 0.62, -0.7]), rimCol: [0.9, 0.4, 0.17], ambUp: [0.13, 0.24, 0.24], ambDown: [0.13, 0.085, 0.06],
    steel: lin('#5f9482'), rail: lin('#7f9a8f'), girder: lin('#43594f'), concrete: lin('#6f7771'), road: lin('#2c312f'), cargo: lin('#dcdad2'), accent: lin('#ff6f1f'),
    dark: lin('#1b2022'), glass: lin('#0d1518'), tyre: lin('#121415'), lamp: [1.4, 1.15, 0.8], tail: [1.3, 0.08, 0.04], quiet: lin('#3a4a44')
  };
  const DAY = {
    skyMid: rgb('#d5e3e2'), skyLow: rgb('#f3ead9'), glow: rgb('#fff6e0'), glowA: [0.9], hill: rgb('#7f9b8f'), deep: rgb('#a9bfb8'), gloss: [1.0], lamps: [0],
    sunDir: unit([0.5, 0.72, 0.52]), sunCol: [2.3, 2.12, 1.8], rimDir: unit([-0.3, 0.6, -0.7]), rimCol: [0.35, 0.38, 0.4], ambUp: [0.62, 0.72, 0.78], ambDown: [0.3, 0.32, 0.29],
    steel: lin('#40695b'), rail: lin('#7f978c'), girder: lin('#4a6158'), concrete: lin('#b9bcb4'), road: lin('#565c59'), cargo: lin('#f4f2ec'), accent: lin('#e2600f'),
    dark: lin('#2a3032'), glass: lin('#1c2b31'), tyre: lin('#202324'), lamp: [0.9, 0.9, 0.85], tail: [0.6, 0.05, 0.04], quiet: lin('#a7b4ad')
  };
  let day = root.classList.contains('dark') ? 0 : 1;
  let ink = {};
  function readColors() {
    const c = getComputedStyle(root), v = name => c.getPropertyValue(name).trim();
    ink = { css: { ink: v('--portfolio-white'), paper: v('--portfolio-navy'), muted: v('--portfolio-muted'), accent: v('--portfolio-red'), tension: v('--tension'), compression: v('--compression'), steel: v('--steel'), deck: v('--deck'), deckSide: v('--deck-side') } };
    ink.ink = rgb(ink.css.ink);
    ink.paper = rgb(ink.css.paper);
    ink.tension = rgb(ink.css.tension);
    ink.compression = rgb(ink.css.compression);
    ink.tensionLin = lin(ink.css.tension);
    ink.compressionLin = lin(ink.css.compression);
  }

  /* ----------------------------------------------------------------- camera */

  // fill: share of the width the span takes. fov: vertical angle, radians. ox/oy: shift of the picture, -1 to 1.
  const WIDE = {
    hero: { yaw: -0.44, pitch: 0.014, fill: 0.77, fov: 0.46, tx: 0.5, ty: 1.5, ox: 0, oy: 0.11 },
    drawn: { yaw: 0, pitch: 0, fill: 0.62, fov: 0.05, tx: 0.5, ty: 1.5, ox: 0.02, oy: 0.14 },
    built: { yaw: 0.66, pitch: 0.17, fill: 0.58, fov: 0.5, tx: 0.5, ty: 1, ox: 0.02, oy: 0.08 },
    ready: { yaw: 0.3, pitch: 0.08, fill: 0.68, fov: 0.5, tx: 0.5, ty: 1, ox: 0, oy: 0.1 },
    enter: { yaw: -0.3, pitch: 0.06, fill: 1.25, fov: 0.56, tx: 0.16, ty: 1.4, ox: 0.06, oy: 0.14 },
    leave: { yaw: 0.26, pitch: 0.05, fill: 1.15, fov: 0.56, tx: 0.78, ty: 1.4, ox: -0.02, oy: 0.14 },
    turn: { yaw: -0.5, pitch: 0.2, fill: 0.5, fov: 0.46, tx: 0.5, ty: 1, ox: 0, oy: 0.26 }
  };
  const TALL = {
    hero: { yaw: -0.98, pitch: 0.03, fill: 1.5, fov: 0.72, tx: 0.5, ty: 2, ox: 0, oy: -0.02 },
    drawn: { yaw: 0, pitch: 0, fill: 0.8, fov: 0.05, tx: 0.5, ty: 1, ox: 0, oy: -0.1 },
    built: { yaw: 0.98, pitch: 0.22, fill: 1.35, fov: 0.72, tx: 0.5, ty: 1, ox: 0, oy: -0.12 },
    ready: { yaw: 0.8, pitch: 0.14, fill: 1.4, fov: 0.72, tx: 0.5, ty: 1, ox: 0, oy: -0.12 },
    enter: { yaw: -0.72, pitch: 0.09, fill: 2.3, fov: 0.72, tx: 0.2, ty: 1.4, ox: 0, oy: -0.12 },
    leave: { yaw: 0.72, pitch: 0.09, fill: 2.3, fov: 0.72, tx: 0.78, ty: 1.4, ox: 0, oy: -0.12 },
    turn: { yaw: -0.7, pitch: 0.16, fill: 0.98, fov: 0.6, tx: 0.5, ty: 1, ox: 0, oy: 0.51 }
  };
  for (const set of [WIDE, TALL]) for (const name in set) set[name].rise = 1;   // height of the hills: 1 is full height
  const controls = $('try');
  const roomForIntro = () => stage.querySelector('.hero-text').offsetTop - $('name').offsetTop - $('name').offsetHeight;
  const scene = name => {
    const W = canvas.clientWidth, H = canvas.clientHeight, tall = W / Math.max(1, H) < 0.8, look = (tall ? TALL : WIDE)[name];
    if (name === 'hero') return tall || !gl ? whole(look, roomForIntro(), W) : underName(look);
    if (name === 'turn') {   // above the controls; where those fill the window, at the top of it, so the bridge and the sliders share the screen
      const room = H - controls.offsetHeight + 48;
      return tall || room < H * 0.36 ? whole({ ...TALL.turn, fill: Math.min(TALL.turn.fill, H / W) }, H * 0.28, W) : whole(look, room, W);
    }
    return whole(look, H * 0.5, W);
  };
  // A visitor's own bridge can be short and tall. Step back until it fits, but never further than makes it look as tall as the 40 by 6 m one.
  function whole(look, room, W) {
    const tallness = (s.height + 4) / s.span;
    return { ...look, fill: Math.min(look.fill, Math.max(look.fill * 0.25 / tallness, room / (1.15 * tallness * W))), ty: look.ty + (s.height - 6) / 2 };
  }
  // On the front page the big name stands on the bridge, whatever the shape of the screen:
  // a short, wide one gets a smaller bridge that sits lower
  let seat = { key: '' };
  function underName(look) {
    const W = canvas.clientWidth, H = canvas.clientHeight, name = $('name'), feet = name.offsetTop + name.offsetHeight, room = roomForIntro();
    const key = [W, H, feet, room, s.span, s.height].join();
    if (seat.key === key) return seat.look;
    const next = { ...look, fill: clamp((room + 80) * s.span / (1.25 * (s.height + 7) * W), 0.3, look.fill), oy: 0 };
    const cam = BridgeGL.camera({ L: s.span, aspect: W / H, ...next });
    next.oy = (BridgeGL.project(cam, s.span / 2, s.height, BridgeGL.HALF, W, H)[1] - feet - name.offsetHeight * 0.06) * 2 / H;
    // The hills stay below the feet of the letters
    const seen = BridgeGL.camera({ L: s.span, aspect: W / H, ...next }), horizon = (0.5 - seen.horizon * 0.5) * H;
    next.rise = clamp((horizon - feet) / (horizon - BridgeGL.crest(seen, s.span, W, H)), 0.05, 1);
    seat = { key, look: next };
    return next;
  }

  // `story` is driven by the scroll (motion.js). hand = 1 gives the bridge to the visitor's own controls.
  const story = { hand: 1, sweep: 0, build: 1, force: 0, dims: 0, grid: 0, truck: 0, truckOn: 1, scrub: 0, ...WIDE.turn };
  let rest = 'hero';                            // framing for the visitor's own view; 'turn' once the scroll story runs
  const user = { sweep: 0, force: 0, dims: 0 };
  const intro = { yaw: 0, dolly: 0 };           // opening camera move
  const nudge = { x: 0, y: 0, tx: 0, ty: 0 };   // a look around that springs back
  const drift = { x: 0, y: 0, tx: 0, ty: 0 };   // the picture leans a little with the pointer
  const blueprint = () => root.classList.contains('blueprint');

  function currentLook() {
    const home = scene(rest), hand = story.hand, look = {};
    const mine = { ...home, yaw: s.yaw, pitch: s.pitch, sweep: user.sweep, force: user.force, dims: user.dims, build: 1, grid: 0 };
    for (const k in mine) look[k] = lerp(story[k], mine[k], hand);
    if (blueprint()) { look.sweep = 1; look.grid = 0; }
    look.yaw = clamp(look.yaw + nudge.x + drift.x + intro.yaw, -1.25, 1.25);
    look.fill *= 1 - intro.dolly;
    look.pitch = clamp(look.pitch + nudge.y + drift.y, -0.03, 0.95);
    return look;
  }

  /* ------------------------------------------------- dimensions and forces */

  const part = (k, a, b) => { const t = clamp((k - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // Dimensions are ink on a layer over the picture, repainted only when something on it has changed
  const g = overlay && overlay.getContext('2d');
  let inked = '';
  function dimensions(cam, dims, r, W, H) {
    const dpr = Math.min(W < 760 ? 2 : 1.5, devicePixelRatio || 1), c = ink.css, L = s.span, h = s.height, small = W < 620;
    const key = dims < 0.01 ? '' : [W, H, dpr, dims, L, h, s.panels, cam.VP.join(), c.ink, c.paper, c.accent].join('|');
    if (key === inked) return;
    inked = key;
    overlay.style.visibility = key ? 'visible' : 'hidden';   // an empty layer this size still costs time
    if (overlay.width !== Math.round(W * dpr) || overlay.height !== Math.round(H * dpr)) { overlay.width = Math.round(W * dpr); overlay.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!key) return;
    const to = (x, y) => BridgeGL.project(cam, x, y, BridgeGL.HALF, W, H);
    const line = (a, b, color) => { g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.strokeStyle = color; g.lineWidth = 1.25; g.stroke(); };
    const head = (at, dx, dy, size, color) => {
      const l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
      g.beginPath(); g.moveTo(at[0], at[1]);
      g.lineTo(at[0] - ux * size - uy * size * 0.34, at[1] - uy * size + ux * size * 0.34);
      g.lineTo(at[0] - ux * size + uy * size * 0.34, at[1] - uy * size - ux * size * 0.34);
      g.closePath(); g.fillStyle = color; g.fill();
    };
    const text = (str, x, y) => {
      g.font = `600 ${small ? 13 : 15}px Barlow, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const w = g.measureText(str).width + 14;
      x = clamp(x, w / 2 + 6, W - w / 2 - 6);
      g.fillStyle = c.paper;
      g.beginPath(); g.roundRect(x - w / 2, y - 12, w, 24, blueprint() ? 0 : 4); g.fill();
      g.fillStyle = c.ink; g.fillText(str, x, y + 0.5);
    };
    // A dimension line that grows out from its middle
    const dimension = (a, b, k, str, tx = 0, ty = 0) => {
      if (k <= 0) return;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], p = [lerp(m[0], a[0], k), lerp(m[1], a[1], k)], q = [lerp(m[0], b[0], k), lerp(m[1], b[1], k)];
      line(p, q, c.accent);
      head(p, p[0] - q[0], p[1] - q[1], 9, c.accent);
      head(q, q[0] - p[0], q[1] - p[1], 9, c.accent);
      if (k > 0.35) { g.globalAlpha = part(k, 0.35, 0.8); text(str, m[0] + tx, m[1] + ty); g.globalAlpha = 1; }
    };
    const p = r.p, low = -3.6, top = h + 1.5, i = Math.max(0, Math.ceil(s.panels / 2) - 1);
    const a = part(dims, 0, 0.5), b = part(dims, 0.2, 0.65), d = part(dims, 0.4, 0.85), e = part(dims, 0.6, 1);
    for (const x of [0, L]) line(to(x, -0.5), [lerp(to(x, -0.5)[0], to(x, low - 0.5)[0], a), lerp(to(x, -0.5)[1], to(x, low - 0.5)[1], a)], c.muted);
    dimension(to(0, low), to(L, low), a, `${L} m span`);
    if (b > 0) {
      line(to(p / 2, h), [lerp(to(p / 2, h)[0], to(-2.1, h)[0], b), lerp(to(p / 2, h)[1], to(-2.1, h)[1], b)], c.muted);
      dimension(to(-1.7, 0), to(-1.7, h), b, `${h} m`, small ? 0 : -34);
    }
    if (d > 0) {
      for (const x of [(i + 0.5) * p, (i + 1.5) * p]) line(to(x, h + 0.3), to(x, h + 0.3 + 1.6 * d), c.muted);
      dimension(to((i + 0.5) * p, top), to((i + 1.5) * p, top), d, `${+p.toFixed(1)} m panels`, 0, -22);
    }
    if (e > 0) {
      const angle = r.angle * Math.PI / 180, rad = Math.min(p * 0.42, h * 0.5);
      g.beginPath();
      for (let j = 0; j <= 20; j++) { const t = angle * e * j / 20, q = to(p + Math.cos(t) * rad, Math.sin(t) * rad); if (j) g.lineTo(...q); else g.moveTo(...q); }
      g.strokeStyle = c.accent; g.lineWidth = 1.25; g.stroke();
      if (!small) { g.globalAlpha = part(e, 0.4, 1); const q = to(p + Math.cos(angle / 2) * rad * 1.75, Math.sin(angle / 2) * rad * 1.5); text(`${r.angle.toFixed(0)}°`, q[0], q[1]); g.globalAlpha = 1; }
    }
  }

  // Forces are page elements. They move with every frame, and moving five small ones
  // costs far less than repainting a layer the size of the screen.
  const tags = document.createElement('div'), tag = {};
  tags.className = 'tags';
  tags.setAttribute('aria-hidden', 'true');
  for (const id of ['load', 'left', 'right', 'pull', 'push']) {
    const box = document.createElement('div');
    box.className = `is-${id}`;
    box.innerHTML = '<i></i><span></span>';
    tag[id] = { box, arrow: box.firstChild, label: box.lastChild };
    tags.append(box);
  }
  overlay.after(tags);
  const style = (el, name, value) => { const key = `_${name}`; if (el[key] !== value) { el[key] = value; el.style.setProperty(name, value); } };
  let wordsAt = 0;
  function forces(cam, force, r, W, H, now) {
    const show = force > 0.05 && r.Ra + r.Rb > 0 ? part(force, 0.3, 1) : 0;
    style(tags, 'visibility', show ? 'visible' : 'hidden');
    style(tags, 'opacity', show.toFixed(2));
    if (!show) return;
    const small = W < 620, k = small ? 0.16 : 0.24, placed = [], fresh = reduceMotion || now - wordsAt > 95;   // new numbers ten times a second
    if (fresh) wordsAt = now; else moving = true;
    const to = (x, y, z) => BridgeGL.project(cam, x, y, z, W, H);
    g.font = `600 ${small ? 13 : 15}px Barlow, sans-serif`;
    const label = (id, str, x, y, step = 0) => {   // step: which way to move when another label is in the way
      const { box, label: el } = tag[id], away = x < -40 || x > W + 40;
      if (box.hidden !== away) box.hidden = away;
      if (away) return;
      if (fresh || !el.textContent) { if (el.textContent !== str) el.textContent = str; }
      const w = g.measureText(el.textContent).width + 14;
      x = clamp(x, w / 2 + 6, W - w / 2 - 6);
      while (step && placed.some(o => Math.abs(o[0] - x) < (o[2] + w) / 2 + 2 && Math.abs(o[1] - y) < 26)) y += step;
      placed.push([x, y, w]);
      style(el, 'transform', `translate(${(x - w / 2).toFixed(1)}px, ${(y - 12).toFixed(1)}px)`);
    };
    const arrow = (id, at, len, str) => {   // len > 0 points down
      const [x, y] = to(...at);
      style(tag[id].arrow, 'transform', `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(1, ${Math.sign(len)})`);
      style(tag[id].arrow, '--len', `${Math.abs(Math.round(len))}px`);
      label(id, str, x, y - len - Math.sign(len) * 14);
    };
    arrow('load', [s.pos * s.span, 0.5 + 4.1 - r.dip, 0], 26 + s.load * k * 0.3, `${s.load} kN`);
    // the supports are at the edge of a phone screen, where the readings below the bridge say the same
    for (const [id, x, R] of [['left', 0, r.Ra], ['right', s.span, r.Rb]]) {
      if (small || R < 0.5) tag[id].box.hidden = true;
      else arrow(id, [x, -2.3, BridgeGL.HALF + 1.2], -(18 + R * k), `${R.toFixed(0)} kN`);
    }
    for (const [id, F, dy] of [['pull', r.maxT, 26], ['push', r.maxC, -26]]) {
      const m = r.members.findIndex(e => e.F === F);
      if (m < 0 || Math.abs(F) < 1) { tag[id].box.hidden = true; continue; }
      const q = to(...r.mids[m], BridgeGL.HALF);
      label(id, `${Math.abs(F).toFixed(0)} kN ${id}`, q[0], q[1] + dy, Math.sign(dy) * 4);
    }
  }

  /* -------------------------------------------------------------- the frame */

  const gl = window.BridgeGL && BridgeGL.create(canvas);
  let flat = null;
  if (!gl) {   // no WebGL2: the simpler drawing takes over
    stage.classList.add('is-flat');
    const file = document.createElement('script');
    file.src = 'bridge-flat.js';
    file.onload = () => { flat = window.BridgeFlat.create(canvas); invalidate(); };
    document.head.append(file);
  }
  let quality = 1, onScreen = true, last = 0, queued = false, moving = false, fadeEnds = 0;
  const pace = { frames: -150, late: 0, time: 0, full: 0, adapt: true };   // the first frames are loading time and don't count
  let reading = false, readAt = 0;   // the readings below the bridge: are they on screen, and when were they last written
  const put = (id, value) => { const el = $(id); if (el && el.textContent !== value) el.textContent = value; };
  const styled = {};
  const css = (name, value) => { if (styled[name] !== value) { styled[name] = value; stage.style.setProperty(name, value); } };
  const mixEnv = t => { const e = {}; for (const k in DUSK) e[k] = DUSK[k].map((v, i) => lerp(v, DAY[k][i], t)); for (const k of ['glowA', 'gloss', 'lamps']) e[k] = e[k][0]; return e; };
  const toCss = c => `rgb(${c.map(v => Math.round(v * 255)).join(' ')})`;

  function frame(now) {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const gapMs = now - last, dt = Math.min(0.05, gapMs / 1000);
    last = now;
    if (!W || !H) return;
    const steady = moving;
    moving = false;

    const scrub = story.hand < 0.5 && story.scrub;
    if (scrub) s.pos = story.truck;
    else if (s.auto) {
      const off = Math.max(0, -s.pos, s.pos - 1);   // hurry along the approaches, so the bridge is rarely empty
      s.pos += dt * (4 + s.span * 0.05) / s.span * (1 + Math.min(2.4, off * 14));
      if (s.pos > 1.55) s.pos = -0.55;
      moving = true;
    }
    const settle = (o, k, target, rate) => { o[k] += (target - o[k]) * (1 - Math.exp(-dt * rate)); if (Math.abs(target - o[k]) > 0.0004) moving = true; else o[k] = target; };
    settle(nudge, 'x', nudge.tx, 9); settle(nudge, 'y', nudge.ty, 9);
    settle(drift, 'x', drift.tx, 3); settle(drift, 'y', drift.ty, 3);
    const box = { day };
    settle(box, 'day', root.classList.contains('dark') ? 0 : 1, 4);
    day = box.day;
    if (fadeEnds) { readColors(); moving = true; if (now > fadeEnds) fadeEnds = 0; }

    const look = currentLook();
    const r = solve(s), sag = sagOf(r), k = lerp(1, sag.zoom, look.force);
    const shift = list => list.map(j => [j[0] * k, j[1] * k]);
    const b = shift(sag.b), t = shift(sag.t), p = r.p;
    const dipAt = x => { if (x <= 0 || x >= s.span) return 0; const i = Math.min(s.panels - 1, Math.floor(x / p)); return lerp(b[i][1], b[i + 1][1], x / p - i); };
    r.dip = -dipAt(s.pos * s.span);
    const place = pt => { const low = pt[1] < 0.01, i = Math.round(low ? pt[0] / p : pt[0] / p - 0.5), d = low ? b[i] : t[i]; return [pt[0] + d[0], pt[1] + d[1]]; };
    r.mids = r.members.map(m => { const u = place(m.a), v = place(m.b); return [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]; });
    const peak = Math.max(1, r.maxT, -r.maxC);

    const len = 6.4 + (s.load - 50) / 550 * 6.6, x = s.pos * s.span, visible = story.hand > 0.5 || story.truckOn > 0.5;
    const truck = visible ? { x, len, front: dipAt(x + len / 2), rear: dipAt(x - len / 2), hidden: !(blueprint() || story.hand > 0.5) } : null;

    if (gl) {
      const dpr = Math.min(devicePixelRatio || 1, W < 760 ? 2 : 1.5) * quality;
      const w = Math.round(W * dpr), h = Math.round(H * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      const cam = BridgeGL.camera({ L: s.span, aspect: W / H, ...look });
      const env = mixEnv(day);
      env.skyTop = ink.paper;
      const glowX = clamp(0.72 - 0.55 * (look.yaw + 0.44), -0.4, 1.4) + look.ox / 2;
      const colors = { key: day.toFixed(3), tension: ink.tensionLin, compression: ink.compressionLin };
      for (const name of ['steel', 'rail', 'girder', 'concrete', 'road', 'cargo', 'accent', 'dark', 'glass', 'tyre', 'lamp', 'tail']) colors[name] = env[name];
      gl.render({
        cam, env, colors, ink, truck, time: now / 1000 % 3600,
        fx: { sweep: look.sweep, force: look.force, build: look.build, grid: look.grid, rise: look.rise, glowX },
        model: { L: s.span, h: s.height, n: s.panels, b, t, strain: look.force, force: r.members.map(m => m.F / peak) }
      });
      dimensions(cam, Math.max(look.dims, 0), r, W, H);
      forces(cam, look.force, r, W, H, now);
      const horizon = (0.5 - cam.horizon * 0.5) * H;
      css('--horizon', `${horizon.toFixed(1)}px`);
      css('--vh', `${H}px`);
      css('--glow-x', `${(glowX * W).toFixed(1)}px`);
      css('--sweep', `${(clamp(look.sweep, 0, 1) * 100).toFixed(2)}%`);
      css('--sky-mid', toCss(env.skyMid));
      css('--sky-low', toCss(env.skyLow));
      css('--glow', env.glow.map(v => Math.round(v * 255)).join(' '));
      css('--glow-a', env.glowA.toFixed(2));
      stage.classList.toggle('is-scanning', look.sweep > 0.002 && look.sweep < 0.998);
      if (look.sweep < 1 && !reduceMotion) moving = true;   // water
      // If many frames arrive late, draw fewer pixels, in up to three steps.
      // If that makes nothing faster, the pixels were not the reason (a 30 Hz screen, say): go back to the sharp picture.
      if (steady && gapMs < 200 && pace.adapt && ++pace.frames > 0) {
        pace.time += gapMs;
        if (gapMs > 24) pace.late++;
        if (pace.frames >= 80) {
          const mean = pace.time / pace.frames;
          if (quality === 1) pace.full = mean;
          if (pace.late / pace.frames > 0.15) {
            if (quality > 0.62) quality *= 0.85;
            else { pace.adapt = false; if (mean > pace.full * 0.9) quality = 1; }
          }
          pace.frames = pace.late = pace.time = 0;
        }
      }
    } else if (flat) flat.render(s, r, ink.css, rest === 'hero' ? [H * 0.36, H * 0.84] : rest === 'turn' ? [72, Math.max(H * 0.34, H - controls.offsetHeight + 40)] : [H * 0.14, H * 0.62]);

    // While the truck drives, ten new readings a second are plenty
    if (!reading || (s.auto && now - readAt < 95)) return;
    readAt = now;
    put('out-tension', `${r.maxT.toFixed(0)} kN`);
    put('out-compression', `${Math.abs(r.maxC).toFixed(0)} kN`);
    put('out-left', `${r.Ra.toFixed(0)} kN`);
    put('out-right', `${r.Rb.toFixed(0)} kN`);
    put('out-angle', `${r.angle.toFixed(0)}°`);
    put('out-sag', `${(sag.max * 1000).toFixed(1)} mm`);
    put('sag-zoom', String(sag.zoom));
    if (s.auto) { const v = Math.round(clamp(s.pos, 0, 1) * 100); if ($('in-pos').value !== String(v)) { $('in-pos').value = v; fillTrack($('in-pos')); } put('val-pos', `${v}%`); }
  }
  function invalidate() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(now => {
      queued = false;
      if (!onScreen) return;
      if (now - last > 250) last = now - 16;
      frame(now);
      if (moving) invalidate();
    });
  }
  function tween(o, key, to, ms) {
    const from = o[key], start = performance.now(), id = (o[`_${key}`] = {});
    if (reduceMotion || !ms) { o[key] = to; invalidate(); return; }
    const step = now => {
      if (o[`_${key}`] !== id) return;
      const u = clamp((now - start) / ms, 0, 1);
      o[key] = lerp(from, to, u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
      invalidate();
      if (u < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* --------------------------------------------------------------- controls */

  function setAuto(on) {
    s.auto = on;
    $('truck-toggle').textContent = on ? 'Stop truck' : 'Drive truck';
    if (on && (s.pos >= 1 || s.pos < 0)) s.pos = -0.15;
    invalidate();
  }
  function setView(view) {
    s.view = view;
    document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    tween(user, 'force', view === 'forces' ? 1 : 0, 600);
    tween(user, 'sweep', view === 'drawing' ? 1 : 0, 1000);
    tween(user, 'dims', view === 'drawing' ? 1 : 0, view === 'drawing' ? 1500 : 300);
    canvas.dispatchEvent(new CustomEvent('bridge-view', { detail: view }));
  }
  function fillTrack(input) { input.style.setProperty('--fill', `${(input.value - input.min) / (input.max - input.min) * 100}%`); }

  const inputs = {
    'in-span': ['val-span', v => { s.span = v; return `${v} m`; }],
    'in-height': ['val-height', v => { s.height = v; return `${v} m`; }],
    'in-panels': ['val-panels', v => { s.panels = v; return `${v}`; }],
    'in-load': ['val-load', v => { s.load = v; return `${v} kN`; }],
    'in-pos': ['val-pos', v => { s.pos = v / 100; return `${v}%`; }]
  };
  if (reduceMotion) { $('in-pos').value = s.pos * 100; $('val-pos').textContent = `${Math.round(s.pos * 100)}%`; }   // parked on the bridge
  Object.entries(inputs).forEach(([id, [out, set]]) => {
    fillTrack($(id));
    $(id).addEventListener('input', e => {
      if (id === 'in-pos') setAuto(false);
      readAt = 0;
      $(out).textContent = set(Number(e.target.value));
      fillTrack(e.target);
      invalidate();
    });
  });
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
  $('truck-toggle').addEventListener('click', () => setAuto(!s.auto));

  // Drag or arrow keys: free turning when the bridge is yours, a look around that springs back while the story runs
  const turn = (dx, dy) => {
    if (story.hand > 0.5) {
      s.yaw = clamp(s.yaw + dx, -1.1, 1.1);
      s.pitch = clamp(s.pitch + dy, 0.01, 0.9);
    } else {
      nudge.tx = clamp(nudge.tx + dx, -0.7, 0.7);
      nudge.ty = clamp(nudge.ty + dy, -0.05, 0.5);
    }
    invalidate();
  };
  let grab = null;
  const letGo = () => { nudge.tx = nudge.ty = 0; invalidate(); };
  canvas.addEventListener('pointerdown', e => {
    if (e.button || (window.NameType && NameType.takes(e))) return;
    grab = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!grab) return;
    turn((e.clientX - grab[0]) * 0.006, (e.clientY - grab[1]) * 0.004);
    grab = [e.clientX, e.clientY];
  });
  ['pointerup', 'pointercancel'].forEach(t => canvas.addEventListener(t, () => { grab = null; letGo(); }));
  canvas.addEventListener('keydown', e => {
    const step = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, 0.06], ArrowDown: [0, -0.06] }[e.key];
    if (step) { e.preventDefault(); turn(...step); }
  });
  canvas.addEventListener('keyup', e => { if (e.key.startsWith('Arrow')) letGo(); });
  canvas.addEventListener('blur', letGo);
  if (!reduceMotion && matchMedia('(pointer: fine)').matches) stage.addEventListener('pointermove', e => {
    drift.tx = (e.clientX / innerWidth - 0.5) * -0.05;
    drift.ty = (e.clientY / innerHeight - 0.5) * 0.02;
    invalidate();
  }, { passive: true });

  new ResizeObserver(invalidate).observe(canvas);
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) invalidate(); }).observe(canvas);
  new IntersectionObserver(([e]) => { reading = e.isIntersecting; readAt = 0; if (reading) invalidate(); }).observe(controls);
  const palette = () => `${blueprint()}|${root.classList.contains('dark')}`;
  let shown = palette();
  new MutationObserver(() => {   // the class list also changes with every scroll, so check what changed
    if (palette() === shown) return;
    shown = palette();
    fadeEnds = performance.now() + 1000;   // follow the page while it fades between dusk and day
    readColors();
    invalidate();
  }).observe(root, { attributes: true, attributeFilter: ['class'] });
  canvas.addEventListener('bridge-restored', invalidate);

  function restAt(name) { rest = name; s.yaw = scene(name).yaw; s.pitch = scene(name).pitch; invalidate(); }
  window.Bridge = { restAt, setView, solve, stiffness, sagOf, state: s, story, scene, invalidate, user, intro, get live() { return Boolean(gl); }, get quality() { return quality; } };
  readColors();
  restAt('hero');
  setAuto(s.auto);
  setView('steel');
})();
