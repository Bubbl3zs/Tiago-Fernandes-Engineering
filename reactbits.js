// Adapted to plain JavaScript from React Bits (https://reactbits.dev, https://github.com/DavidHDev/react-bits)
// by David Haz: TechText, RubberSegment, SquishSwitch, Magnet, SpotlightCard and FocusLens.
// Licence (MIT + Commons Clause): vendor/LICENSES.txt
(function () {
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const approach = (a, b, dt, seconds) => a + (b - a) * (1 - Math.exp(-dt / seconds));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  // The browser sends a click after a drag. Ignore that one, and only that one.
  const skipClick = el => {
    const skip = e => { if (e.isTrusted) { e.stopImmediatePropagation(); e.preventDefault(); } };
    el.addEventListener('click', skip, true);
    setTimeout(() => el.removeEventListener('click', skip, true), 60);
  };

  /* TechText: the name is drafted between guide lines, then measured letter by letter under the pointer. */
  window.NameType = (function () {
    const el = document.getElementById('name');
    if (!el) return null;
    const stage = el.closest('.stage'), root = document.documentElement, theme = getComputedStyle(root);
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    canvas.setAttribute('aria-hidden', 'true');
    const STIFF = 320, DAMP = 2 * Math.sqrt(STIFF) * 0.6;
    let glyphs = [], rows = [], W = 0, H = 0, pad = 0, dpr = 1, size = 0, raf = 0, last = 0, ready = false, awake = true;
    let intro = 1, dragging = -1, colors = {}, clock = 0, fadeEnds = 0;
    const kicks = [], pointer = { x: 0, y: 0, inside: false }, grab = { x: 0, y: 0 }, frame = { x1: 0, y1: 0, x2: 0, y2: 0, alpha: 0, index: -1 };
    const outlined = () => root.classList.contains('blueprint');
    const readColors = () => { colors = { ink: theme.getPropertyValue('--portfolio-white').trim(), accent: theme.getPropertyValue('--portfolio-red').trim() }; };
    // Letters are drawn in white, then take the ink colour of the moment
    const tint = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = colors.ink;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'source-over';
    };

    function sprite(font, char, x, baseline, box, stroke) {
      const m = Math.ceil(size * 0.02 + 6), left = box.x1 - m, top = box.y1 - m, image = document.createElement('canvas');
      image.width = Math.max(1, Math.ceil((box.x2 - box.x1 + m * 2) * dpr));
      image.height = Math.max(1, Math.ceil((box.y2 - box.y1 + m * 2) * dpr));
      const c = image.getContext('2d', { willReadFrequently: true });   // drawn by the processor: graphics cards leave specks around small letters
      c.setTransform(dpr, 0, 0, dpr, -left * dpr, -top * dpr);
      c.font = font;
      if (stroke) {
        c.lineJoin = 'round';
        c.lineWidth = size > 120 ? 4 : 3;
        c.strokeStyle = '#fff';
        if (!outlined()) c.setLineDash([6, 4]);
        c.strokeText(char, x, baseline);
        c.setLineDash([]);
        c.globalCompositeOperation = 'destination-out';
      }
      c.fillStyle = '#fff';
      c.fillText(char, x, baseline);
      return { image, left, top };
    }

    function layout() {
      const style = getComputedStyle(el), span = el.querySelector('span'), stacked = getComputedStyle(span).display === 'block';
      readColors();
      size = parseFloat(style.fontSize);
      W = el.offsetWidth; H = el.offsetHeight; pad = Math.round(size * 0.45); dpr = Math.min(2, devicePixelRatio || 1);
      canvas.style.cssText = `position:absolute;left:0;top:${-pad}px;width:${W}px;height:${H + pad * 2}px;pointer-events:none`;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round((H + pad * 2) * dpr);
      const font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
      const lines = stacked ? [el.firstChild.textContent.trim(), span.textContent.trim()] : [el.textContent.replace(/\s+/g, ' ').trim()];
      const old = glyphs, step = H / lines.length;
      glyphs = []; rows = [];
      ctx.font = font;
      lines.forEach((text, r) => {
        const m = ctx.measureText(text), base = pad + step * (r + 0.5) + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
        const x0 = stacked ? parseFloat(style.paddingLeft) : (W - m.width) / 2;
        const up = c => ctx.measureText(c).actualBoundingBoxAscent;
        const cap = base - up('H'), mid = base - up('x'), low = base + ctx.measureText('g').actualBoundingBoxDescent;
        rows.push({ left: x0, right: x0 + m.width, guides: [base, mid, cap, low], bands: [[mid, base, true, 0], [cap, mid, true, 1], [cap - size * 0.12, cap, true, 2], [base, low + 2, false, 1]] });
        let prefix = '';
        for (const char of text) {
          prefix += char;
          if (char === ' ') continue;
          const own = ctx.measureText(char), x = x0 + ctx.measureText(prefix).width - own.width;
          const box = { x1: x - own.actualBoundingBoxLeft, x2: x + own.actualBoundingBoxRight, y1: base - own.actualBoundingBoxAscent, y2: base + own.actualBoundingBoxDescent };
          const was = old[glyphs.length] || {};
          glyphs.push({ char, box, row: r, x: was.x || 0, y: was.y || 0, vx: was.vx || 0, vy: was.vy || 0, outline: was.outline ?? (outlined() ? 1 : 0), fill: sprite(font, char, x, base, box, false), dash: sprite(font, char, x, base, box, true) });
          ctx.font = font;
        }
      });
    }

    const at = (x, y, slack = 0) => glyphs.findIndex(g => x >= g.box.x1 + g.x - slack && x <= g.box.x2 + g.x + slack && y >= g.box.y1 + g.y - slack && y <= g.box.y2 + g.y + slack);
    const blit = (art, x, y) => ctx.drawImage(art.image, Math.round((art.left + x) * dpr), Math.round((art.top + y) * dpr));

    function drawIntro(progress) {
      const grow = k => smooth(0.02 + 0.05 * k, 0.26 + 0.05 * k, progress), fade = 1 - smooth(0.82, 1, progress);
      glyphs.forEach((g, i) => {
        const lead = i / (glyphs.length - 1), row = rows[g.row], fill = clamp((progress - 0.26 - 0.3 * lead) / 0.4, 0, 1), rects = [];
        for (const [y0, y1, up, order] of row.bands) {
          const span = (y1 - y0) * smooth(0.26 * order, 0.26 * order + 0.46, fill);
          if (span > 0.5) rects.push([Math.round((up ? y1 - span : y0) * dpr), Math.round(span * dpr)]);
        }
        const x = Math.floor(g.fill.left * dpr) - 2, w = g.fill.image.width + 4;
        ctx.globalAlpha = smooth(0.06 + 0.3 * lead, 0.2 + 0.3 * lead, progress) * (1 - smooth(0.7, 1, fill));
        blit(g.dash, 0, 0);
        ctx.globalAlpha = 1;
        if (outlined()) {
          ctx.globalAlpha = smooth(0.06 + 0.3 * lead, 0.3 + 0.3 * lead, progress);
          blit(g.dash, 0, 0);
          ctx.globalAlpha = 1;
        } else if (rects.length) {
          ctx.save();
          ctx.beginPath();
          for (const [y, h] of rects) ctx.rect(x, y, w, h);
          ctx.clip();
          blit(g.fill, 0, 0);
          ctx.restore();
        }
      });
      tint();
      // The guide lines go behind the letters
      ctx.globalCompositeOperation = 'destination-over';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 1;
      ctx.globalAlpha = fade * 0.75;
      for (const row of rows) row.guides.forEach((y, k) => {
        const from = Math.max(4, row.left - size * 0.1), to = Math.min(W - 4, row.right + size * 0.1);
        ctx.beginPath(); ctx.moveTo(from, Math.round(y) + 0.5); ctx.lineTo(from + (to - from) * grow(k), Math.round(y) + 0.5); ctx.stroke();
      });
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }

    function drawFrame() {
      const g = glyphs[frame.index];
      if (!g || frame.alpha < 0.01) return;
      const crisp = v => (Math.round(v * dpr) + 0.5) / dpr, [x1, y1, x2, y2] = [frame.x1, frame.y1, frame.x2, frame.y2].map(crisp);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.7 * frame.alpha;
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
      ctx.globalAlpha = frame.alpha;
      for (const [x, y] of [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]) ctx.fillRect(Math.round(x) - 3, Math.round(y) - 3, 6, 6);
      ctx.font = '600 14px Barlow, sans-serif';
      ctx.textBaseline = 'bottom';
      const moved = Math.hypot(g.x, g.y) > 1;
      ctx.fillText(moved ? `${Math.round(g.x)}, ${Math.round(-g.y)}` : `${Math.round(g.box.x2 - g.box.x1)} × ${Math.round(g.box.y2 - g.box.y1)} px`, x1, y1 - 7);
      ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    function tick(now) {
      raf = 0;
      const dt = clamp((now - last) / 1000, 0.001, 0.05);
      last = now;
      clock += dt;
      let busy = now < fadeEnds;   // the page is fading between dusk and day
      if (fadeEnds) readColors();
      if (!busy) fadeEnds = 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (intro < 1) {
        intro = Math.min(1, intro + dt / 1.7);
        if (intro < 1) { drawIntro(intro); raf = requestAnimationFrame(tick); return; }
      }
      for (let k = kicks.length - 1; k >= 0; k--) if (kicks[k].at <= clock) { const g = glyphs[kicks[k].i]; if (g) g.vy -= kicks[k].v; kicks.splice(k, 1); }
      const hover = dragging >= 0 ? dragging : awake && pointer.inside ? at(pointer.x, pointer.y, 2) : -1, rest = outlined() ? 1 : 0;
      glyphs.forEach((g, i) => {
        if (i === dragging) {
          g.x = approach(g.x, pointer.x - grab.x, dt, 0.03);
          g.y = approach(g.y, pointer.y - grab.y, dt, 0.03);
          g.vx = g.vy = 0;
          busy = true;
        } else if (Math.abs(g.x) + Math.abs(g.y) > 0.05 || Math.hypot(g.vx, g.vy) > 0.5) {
          g.vx += (-STIFF * g.x - DAMP * g.vx) * dt;
          g.vy += (-STIFF * g.y - DAMP * g.vy) * dt;
          g.x += g.vx * dt;
          g.y += g.vy * dt;
          busy = true;
        } else g.x = g.y = g.vx = g.vy = 0;
        const target = i === hover && i !== dragging ? 1 - rest : rest;
        g.outline = approach(g.outline, target, dt, 0.09);
        if (Math.abs(g.outline - target) > 0.003) busy = true; else g.outline = target;
        if (Math.hypot(g.x, g.y) > 1) { ctx.globalAlpha = Math.min(1, Math.hypot(g.x, g.y) / 24) * 0.5; blit(g.dash, 0, 0); }
        if (g.outline < 0.999) { ctx.globalAlpha = 1 - g.outline; blit(g.fill, g.x, g.y); }
        if (g.outline > 0.001) { ctx.globalAlpha = g.outline; blit(g.dash, g.x, g.y); }
        ctx.globalAlpha = 1;
      });
      tint();
      if (hover >= 0) {
        const g = glyphs[hover], to = [g.box.x1 + g.x - 6, g.box.y1 + g.y - 6, g.box.x2 + g.x + 6, g.box.y2 + g.y + 6];
        ['x1', 'y1', 'x2', 'y2'].forEach((k, i) => { frame[k] = frame.alpha < 0.02 ? to[i] : approach(frame[k], to[i], dt, hover === dragging ? 0.02 : 0.07); if (Math.abs(frame[k] - to[i]) > 0.2) busy = true; });
        frame.index = hover;
      }
      const alpha = hover >= 0 ? 1 : 0;
      frame.alpha = approach(frame.alpha, alpha, dt, 0.09);
      if (Math.abs(frame.alpha - alpha) > 0.01) busy = true;
      drawFrame();
      if (busy || kicks.length) raf = requestAnimationFrame(tick);
    }
    const wake = () => { if (raf || !ready) return; last = performance.now(); raf = requestAnimationFrame(tick); };
    const locate = e => { const b = canvas.getBoundingClientRect(), k = W / b.width || 1; pointer.x = (e.clientX - b.left) * k; pointer.y = (e.clientY - b.top) * k; pointer.inside = true; };

    if (!reduceMotion) {
      stage.addEventListener('pointermove', e => { if (!awake && dragging < 0) return; if (e.pointerType === 'touch' && dragging < 0) return; locate(e); wake(); }, { passive: true });
      stage.addEventListener('pointerleave', () => { pointer.inside = false; wake(); });
      const drop = e => {
        if (dragging < 0) return;
        const i = dragging, g = glyphs[i];
        dragging = -1;
        if (e.type === 'pointerup' && Math.hypot(g.x, g.y) < 5) {   // a click: the letter hops and its neighbours follow
          for (let d = 0; d < glyphs.length; d++) for (const j of d ? [i - d, i + d] : [i]) if (size * 11 * 0.62 ** d > 40 && glyphs[j]) kicks.push({ i: j, at: clock + d * 0.055, v: size * 11 * 0.62 ** d });
        }
        if (e.pointerType === 'touch') pointer.inside = false;
        wake();
      };
      stage.addEventListener('pointerup', drop);
      stage.addEventListener('pointercancel', drop);
    }
    function rebuild() { if (!ready) return; layout(); wake(); }
    const fonts = document.fonts ? Promise.all([document.fonts.load('700 100px "Barlow Condensed"', 'Tiago Fernandes'), document.fonts.load('600 14px Barlow', '0×px')]) : Promise.resolve();
    const start = () => { if (ready) return; ready = true; el.append(canvas); el.classList.add('is-drawn'); layout(); wake(); };
    const whenReady = Promise.race([fonts, new Promise(done => setTimeout(done, 1500))]).then(start, start);
    if (document.fonts) document.fonts.ready.then(rebuild);
    new ResizeObserver(rebuild).observe(el);
    const look = () => `${outlined()}|${root.classList.contains('dark')}`;
    let was = look();
    new MutationObserver(() => {   // the class list also changes with every scroll, so check what changed
      const is = look();
      if (is === was) return;
      if (is.split('|')[0] !== was.split('|')[0]) rebuild();
      was = is;
      fadeEnds = performance.now() + 1000;
      wake();
    }).observe(root, { attributes: true, attributeFilter: ['class'] });

    return {
      whenReady,
      play() { if (!reduceMotion) { intro = 0; wake(); } },
      set awake(on) { if (awake === on) return; awake = on; if (!on) pointer.inside = false; wake(); },
      takes(e) {   // true when the press lands on a letter, so the bridge leaves it alone
        if (!ready || !awake || reduceMotion || intro < 1) return false;
        locate(e);
        const i = at(pointer.x, pointer.y);
        if (i < 0) return false;
        dragging = i;
        grab.x = pointer.x - glyphs[i].x;
        grab.y = pointer.y - glyphs[i].y;
        e.target.setPointerCapture(e.pointerId);
        wake();
        return true;
      }
    };
  })();

  /* RubberSegment: the selected block stretches to its new place, and can be dragged or flicked there. */
  function rubberSegment(root) {
    const items = [...root.querySelectorAll('button')], thumb = document.createElement('div');
    thumb.className = 'segmented-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    items.forEach(() => thumb.append(document.createElement('span')));
    root.append(thumb);
    root.classList.add('is-rubber');
    const edge = { l: 0, r: 0 }, pressed = () => Math.max(0, items.findIndex(b => b.getAttribute('aria-pressed') === 'true'));
    const copyLabels = () => items.forEach((b, i) => { if (thumb.children[i].innerHTML !== b.innerHTML) thumb.children[i].innerHTML = b.innerHTML; });
    let slots = [], inner = 0, index = pressed(), drag = null;
    const paint = () => { thumb.style.clipPath = `inset(0 ${Math.max(0, inner - edge.r)}px 0 ${Math.max(0, edge.l)}px round calc(var(--r) * .65))`; };
    const measure = () => {
      copyLabels();
      const box = thumb.getBoundingClientRect();
      inner = box.width;
      slots = items.map((b, i) => { const r = b.getBoundingClientRect(); thumb.children[i].style.width = `${r.width}px`; return { l: r.left - box.left, r: r.right - box.left }; });
      gsap.killTweensOf(edge);
      Object.assign(edge, slots[index]);
      paint();
    };
    const land = (to, flick) => {
      const b = slots[to], forward = b.l + b.r > edge.l + edge.r, ease = flick ? 'back.out(1.5)' : 'power3.out';
      gsap.to(edge, { [forward ? 'r' : 'l']: forward ? b.r : b.l, duration: flick ? 0.42 : 0.32, ease, onUpdate: paint, overwrite: 'auto' });
      gsap.to(edge, { [forward ? 'l' : 'r']: forward ? b.l : b.r, duration: 0.42, ease: 'back.out(1.2)', onUpdate: paint, overwrite: 'auto' });
    };
    const travel = (from, to) => {
      index = to;
      if (reduceMotion) return measure();
      const a = slots[from], b = slots[to], u = 1 / Math.sqrt(Math.abs(to - from) || 1);
      gsap.killTweensOf(edge);
      gsap.to(edge, { l: b.l + (Math.min(a.l, b.l) - b.l) * u, r: b.r + (Math.max(a.r, b.r) - b.r) * u, duration: 0.13, ease: 'power2.out', onUpdate: paint, onComplete: () => land(to) });
    };
    new MutationObserver(() => { copyLabels(); const to = pressed(); if (to !== index) travel(index, to); }).observe(root, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
    new ResizeObserver(measure).observe(root);
    if (document.fonts) document.fonts.ready.then(measure);
    root.addEventListener('pointerdown', e => {
      const x = e.clientX - thumb.getBoundingClientRect().left;
      if (e.button || x < edge.l || x > edge.r) return;
      drag = { x, off: x - edge.l, w: edge.r - edge.l, live: false, trail: [[e.timeStamp, x]], left: e.clientX - x };
    });
    addEventListener('pointermove', e => {
      if (!drag) return;
      const x = e.clientX - drag.left;
      if (!drag.live && Math.abs(x - drag.x) < 5) return;
      if (!drag.live) { drag.live = true; gsap.killTweensOf(edge); root.dataset.held = ''; }
      drag.trail.push([e.timeStamp, x]);
      if (drag.trail.length > 6) drag.trail.shift();
      const l = x - drag.off, most = inner - drag.w, squeeze = over => over * drag.w * 0.55 / (drag.w + 0.55 * over);
      if (l < 0) { edge.l = 0; edge.r = drag.w - squeeze(-l); }
      else if (l > most) { edge.r = inner; edge.l = most + squeeze(l - most); }
      else { edge.l = l; edge.r = l + drag.w; }
      paint();
    });
    const release = () => {
      if (!drag) return;
      const d = drag;
      drag = null;
      delete root.dataset.held;
      if (!d.live) return;
      const [t0, x0] = d.trail[0], [t1, x1] = d.trail[d.trail.length - 1], v = t1 > t0 ? (x1 - x0) / (t1 - t0) * 1000 : 0, mid = (edge.l + edge.r) / 2 + v * 0.09;
      let to = 0;
      slots.forEach((s, i) => { if (Math.abs((s.l + s.r) / 2 - mid) < Math.abs((slots[to].l + slots[to].r) / 2 - mid)) to = i; });
      index = to;
      land(to, Math.abs(v) > 110);
      skipClick(root);
      setTimeout(() => items[to].click(), 0);
    };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    measure();
  }

  /* SquishSwitch: the knob stretches with its own speed. */
  function squishSwitch(button) {
    const track = button.querySelector('i'), knob = document.createElement('b');
    track.append(knob);
    track.classList.add('is-squish');
    const on = () => button.getAttribute('aria-checked') === 'true';
    let x = 0, v = 0, press = 1, hold = 1, raf = 0, last = 0, drag = null;
    const most = () => track.clientWidth - knob.offsetWidth - 6;
    const paint = () => { const s = 1 + Math.min(0.42, Math.abs(v) / 620); knob.style.transform = `translateX(${x.toFixed(2)}px) scale(${(s * press).toFixed(3)}, ${(press / s).toFixed(3)})`; };
    const tick = now => {
      raf = 0;
      const dt = Math.min(0.032, (now - last) / 1000), goal = drag && drag.live ? drag.at : on() ? most() : 0;
      last = now;
      for (let i = 0; i < 4; i++) { v += (360 * (goal - x) - 30 * v) * dt / 4; x += v * dt / 4; }
      press = approach(press, hold, dt, 0.05);
      paint();
      if (Math.abs(goal - x) > 0.05 || Math.abs(v) > 1 || Math.abs(press - hold) > 0.002 || drag) raf = requestAnimationFrame(tick);
      else { x = goal; v = 0; paint(); }
    };
    const wake = () => { if (reduceMotion) { x = on() ? most() : 0; v = 0; paint(); return; } if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
    button.addEventListener('pointerdown', e => { if (e.button) return; hold = 1.12; drag = { from: e.clientX, start: on() ? most() : 0, at: x, live: false }; wake(); });
    addEventListener('pointermove', e => { if (!drag) return; const d = e.clientX - drag.from; if (Math.abs(d) > 5) drag.live = true; drag.at = clamp(drag.start + d, 0, most()); });
    const up = () => {
      if (!drag) return;
      const d = drag;
      drag = null;
      hold = 1;
      wake();
      if (!d.live) return;
      const want = d.at > most() / 2;
      skipClick(button);
      setTimeout(() => { if (want !== on()) button.click(); }, 0);
    };
    addEventListener('pointerup', up);
    addEventListener('pointercancel', () => { drag = null; hold = 1; wake(); });
    new MutationObserver(wake).observe(button, { attributes: true, attributeFilter: ['aria-checked'] });
    x = on() ? most() : 0;
    paint();
  }

  /* Magnet: a button leans towards a pointer that comes close. */
  function magnet(el, reach = 90, strength = 0.32) {
    if (!finePointer || reduceMotion) return;
    const setX = gsap.quickTo(el, 'x', { duration: 0.7, ease: 'elastic.out(1, .45)' }), setY = gsap.quickTo(el, 'y', { duration: 0.7, ease: 'elastic.out(1, .45)' });
    const most = gsap.utils.clamp(-10, 10);   // never far enough to touch its neighbour
    let near = false;
    addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect(), x = gsap.getProperty(el, 'x'), y = gsap.getProperty(el, 'y');
      const dx = e.clientX - (r.left - x + r.width / 2), dy = e.clientY - (r.top - y + r.height / 2);
      const gap = Math.hypot(Math.max(0, Math.abs(dx) - r.width / 2), Math.max(0, Math.abs(dy) - r.height / 2));
      if (gap < reach) { near = true; const k = strength * (1 - gap / reach); setX(most(dx * k)); setY(most(dy * k)); }
      else if (near) { near = false; setX(0); setY(0); }
    }, { passive: true });
  }

  /* SpotlightCard: light travels along the edge of the card nearest the pointer. */
  function spotlight(area, selector) {
    if (!finePointer) return;
    area.addEventListener('pointermove', e => {
      area.querySelectorAll(selector).forEach(card => {
        const r = card.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        const gap = Math.hypot(Math.max(0, -x, x - r.width), Math.max(0, -y, y - r.height));
        card.style.setProperty('--mx', `${x.toFixed(0)}px`);
        card.style.setProperty('--my', `${y.toFixed(0)}px`);
        card.style.setProperty('--lit', Math.max(0, 1 - gap / 120).toFixed(2));
      });
    }, { passive: true });
    area.addEventListener('pointerleave', () => area.querySelectorAll(selector).forEach(card => card.style.setProperty('--lit', 0)));
  }

  /* FocusLens: a round magnifier for reading a drawing without leaving the page. */
  function lens(link, zoom = 2.4) {
    const img = link.querySelector('img');
    if (!finePointer || !img) return;
    const glass = document.createElement('i');
    glass.className = 'lens';
    link.classList.add('has-lens');
    link.append(glass);
    link.addEventListener('pointermove', e => {
      const box = link.getBoundingClientRect(), r = img.getBoundingClientRect(), nw = img.naturalWidth, nh = img.naturalHeight;
      if (!nw) return;
      const style = getComputedStyle(img), px = parseFloat(style.paddingLeft), py = parseFloat(style.paddingTop), iw = r.width - px * 2, ih = r.height - py * 2;
      const k = Math.min(iw / nw, ih / nh), w = nw * k, h = nh * k, x = e.clientX - r.left - px - (iw - w) / 2, y = e.clientY - r.top - py - (ih - h) / 2;
      const over = x >= 0 && y >= 0 && x <= w && y <= h, d = glass.offsetWidth / 2;
      glass.style.opacity = over ? 1 : 0;
      glass.style.transform = `translate(${e.clientX - box.left - d}px, ${e.clientY - box.top - d}px) scale(${over ? 1 : 0.6})`;
      glass.style.background = `#fff url("${img.currentSrc || img.src}") ${d - x * zoom}px ${d - y * zoom}px / ${w * zoom}px ${h * zoom}px no-repeat`;
    });
    link.addEventListener('pointerleave', () => { glass.style.opacity = 0; });
  }

  window.Bits = { rubberSegment, squishSwitch, magnet, spotlight, lens };
})();
