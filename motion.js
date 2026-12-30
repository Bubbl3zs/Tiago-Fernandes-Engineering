// Page motion: GSAP (ScrollTrigger, SplitText) and Lenis.
// Everything here is an extra. Without it, or with "reduce motion" switched on, the page is complete and still.
(function () {
  const root = document.documentElement, B = window.Bridge;
  const $ = (q, el = document) => el.querySelector(q);
  const $$ = (q, el = document) => [...el.querySelectorAll(q)];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const live = () => root.classList.add('is-live');

  // The bridge story as stills: each scene is cut in as the page scrolls past it.
  // For "reduce motion" and for browsers that can't run the moving one.
  function stills() {
    if (!B) return;
    const SCENES = [[0, 'hero', 'hero', 'steel'], [45, 'drawn', 'drawn', 'drawing'], [125, 'built', 'built', 'steel'], [205, 'loaded', 'ready', 'forces'], [290, 'yours', 'turn', 'steel']];
    const stage = $('.stage'), panel = $('.story-panel');
    let now = null, chosen = 'steel';
    const show = () => {
      const t = 100 * scrollY / stage.offsetHeight, next = SCENES.filter(scene => t >= scene[0]).pop() || SCENES[0];
      if (next === now) return;
      if (now && now[1] === 'yours') chosen = B.state.view;
      now = next;
      root.dataset.still = now[1];
      if (now[1] === 'loaded' && !(B.state.pos > 0.05 && B.state.pos < 0.8)) B.state.pos = 0.1;   // a load needs its truck
      B.restAt(now[2]);
      B.setView(now[1] === 'yours' ? chosen : now[3]);
    };
    root.classList.add('story');
    $('[data-scene="loaded"] p').textContent = 'Blue members are being pulled, orange members are being pushed.';
    new ResizeObserver(() => { $('.hero').style.setProperty('--panel', `${panel.offsetHeight}px`); show(); }).observe(panel);
    addEventListener('scroll', show, { passive: true });
    show();
  }

  if (!window.gsap || !window.ScrollTrigger || !window.SplitText) { stills(); return live(); }
  gsap.registerPlugin(ScrollTrigger, SplitText);
  gsap.config({ nullTargetWarn: false });
  ScrollTrigger.config({ ignoreMobileResize: true });

  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const clamp = gsap.utils.clamp;
  const HEADER = 64;
  const fontsReady = Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise(done => setTimeout(done, 1500))]);

  /* ------------------------------------------------------------- scrolling */

  const lenis = window.Lenis && !reduceMotion ? new Lenis({ autoRaf: true, lerp: 0.12 }) : null;
  if (lenis) lenis.on('scroll', ScrollTrigger.update);

  // Short hops glide. Long ones cut, so a link from the top doesn't race through the whole bridge story.
  const placeOf = target => (target.id === 'top' ? 0 : target.getBoundingClientRect().top + scrollY - HEADER);
  const jump = y => { if (lenis) lenis.scrollTo(y, { immediate: true, force: true }); else scrollTo(0, y); ScrollTrigger.update(); };
  function travel(target) {
    const goal = placeOf(target);
    if (!lenis) return jump(goal);
    if (Math.abs(goal - scrollY) < innerHeight * 2.2 || !document.startViewTransition) return lenis.scrollTo(goal, { duration: 1.1, force: true });
    root.dataset.cut = goal > scrollY ? 'down' : 'up';
    document.startViewTransition(() => jump(goal)).finished.finally(() => delete root.dataset.cut);
  }
  document.addEventListener('click', e => {
    const link = e.target.closest('a[href^="#"]');
    if (!link || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const target = document.getElementById(link.getAttribute('href').slice(1));
    if (!target) return;
    e.preventDefault();
    travel(target);
    history.pushState(null, '', link.getAttribute('href'));
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  });

  /* ------------------------------------------- header: the page as a beam */

  // The line under the header is a simply supported beam. A truck carries your place on the page
  // and the line sags under it by the textbook formula: d(x) = P b x (L² - b² - x²) / 6 E I L
  (function beam() {
    const header = $('header'), rail = document.createElement('div');
    rail.className = 'beam';
    rail.setAttribute('aria-hidden', 'true');
    rail.innerHTML = '<svg><path/></svg><svg class="beam-truck" viewBox="0 0 30 14" width="30" height="14"><path d="M0 1h18v9H0zM19.5 3.5h5.2L29 7.4V10h-9.5z"/><circle cx="5" cy="11.3" r="2.7"/><circle cx="14" cy="11.3" r="2.7"/><circle cx="25" cy="11.3" r="2.7"/></svg>';
    header.append(rail);
    const path = $('path', rail), truck = $('.beam-truck', rail), SAG = 9;
    let W = 0;
    const draw = p => {
      if (!W) return;
      const a = clamp(18, W - 18, p * W), b = W - a;
      const y = x => (x <= a ? b * x * (W * W - b * b - x * x) : a * (W - x) * (W * W - a * a - (W - x) ** 2)) * 8 / W ** 4 * SAG;
      let d = 'M0 1';
      for (let i = 1; i <= 48; i++) d += `L${(i / 48 * W).toFixed(1)} ${(1 + y(i / 48 * W)).toFixed(2)}`;
      path.setAttribute('d', d);
      truck.style.transform = `translate(${(a - 15).toFixed(1)}px, ${(y(a) - 13).toFixed(2)}px) rotate(${(Math.atan2(y(a + 6) - y(a - 6), 12)).toFixed(4)}rad)`;
    };
    const place = () => draw(scrollY / Math.max(1, root.scrollHeight - innerHeight));
    const size = () => { W = rail.clientWidth; place(); };
    new ResizeObserver(size).observe(rail);
    addEventListener('scroll', place, { passive: true });
    size();
  })();

  /* ---------------------------------------------------- the bridge story */

  if (B && B.live && !reduceMotion) {
    root.classList.add('story');
    const s = B.story, hero = $('.hero'), stage = $('.stage'), panel = $('.story-panel'), name = $('#name'), brand = $('.brand'), text = $('.hero-text');
    B.restAt('turn');

    // Captions rise out of a mask when their scene starts and leave when it ends
    const captions = [['drawn', 58, 112], ['built', 130, 198], ['loaded', 216, 286]].map(([id, from, to]) => {
      const el = $(`[data-scene="${id}"]`), title = SplitText.create($('h2', el), { type: 'words', mask: 'words', wordsClass: 'w' });
      return { from, to, on: false, el, words: title.words, p: $('p', el) };
    });
    const hideCaption = c => {
      c.on = false;
      gsap.killTweensOf([c.words, c.p]);
      gsap.set(c.el, { visibility: 'hidden' });
      gsap.set(c.words, { yPercent: 125 });
      gsap.set(c.p, { opacity: 0, y: 14 });
    };
    const showCaption = (c, on) => {
      if (c.on === on) return;
      c.on = on;
      gsap.killTweensOf([c.words, c.p]);
      if (on) {
        gsap.set(c.el, { visibility: 'visible' });
        gsap.to(c.words, { yPercent: 0, duration: 0.8, ease: 'power4.out', stagger: 0.05 });
        gsap.to(c.p, { opacity: 1, y: 0, duration: 0.6, ease: 'power2.out', delay: 0.22 });
      } else {
        gsap.to(c.words, { yPercent: -125, duration: 0.42, ease: 'power3.in', stagger: 0.02, onComplete: hideCaption, onCompleteParams: [c] });
        gsap.to(c.p, { opacity: 0, duration: 0.25 });
      }
    };

    // Where the big name has to go so that it lands on the small one in the header
    const dock = () => {
      const box = name.getBoundingClientRect(), k = box.width / name.offsetWidth || 1, letters = document.createRange(), to = brand.getBoundingClientRect();
      letters.selectNodeContents(name.firstChild);
      const left = (letters.getBoundingClientRect().left - box.left) / k, right = ($('span', name).getBoundingClientRect().right - box.left) / k;
      const scale = to.width / (right - left);
      return { scale, x: to.left - left * scale, y: to.top + to.height / 2 - name.offsetTop - name.offsetHeight / 2 * scale };
    };

    // The timeline is counted in hundredths of a screen height. The last stretch is as long as the controls are tall,
    // so they start to rise exactly when the truck has left the bridge.
    const END = 290;
    function build(wide, length) {
      const at = n => B.scene(n);
      let docked = null;
      const goal = key => () => (docked || (docked = dock()))[key];
      const tl = gsap.timeline({
        defaults: { immediateRender: false, ease: 'power2.inOut' },
        scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom bottom', scrub: true, invalidateOnRefresh: true, onRefreshInit: () => { docked = null; } },
        onUpdate: sync
      });
      const leg = (from, to, start, span, ease) => tl.fromTo(s, from, { ...to, duration: span, ...(ease && { ease }) }, start);
      function sync() {
        const t = tl.time();
        s.scrub = t > 204 && t < 300;
        s.truckOn = t < 100 || t > 204 ? 1 : 0;
        captions.forEach(c => showCaption(c, t >= c.from && t < c.to));
        if (window.NameType) NameType.awake = t < 3;
        B.invalidate();
      }
      tl.set({}, {}, length);

      // The name moves up into the header, and the introduction steps aside
      if (wide) {
        tl.fromTo(name, { x: 0, y: 0, scale: 1, transformOrigin: '0 0' }, { x: goal('x'), y: goal('y'), scale: goal('scale'), duration: 34 }, 2);
        tl.fromTo(name, { opacity: 1 }, { opacity: 0, duration: 3, ease: 'none' }, 33);
        tl.fromTo(brand, { opacity: 0 }, { opacity: 1, duration: 3, ease: 'none' }, 32);
      } else {
        tl.fromTo(name, { y: 0, opacity: 1 }, { y: -60, opacity: 0, duration: 24, ease: 'power1.in' }, 4);
        tl.fromTo(brand, { opacity: 0 }, { opacity: 1, duration: 8, ease: 'none' }, 24);
      }
      gsap.set(brand, { opacity: 0 });
      tl.fromTo(stage, { '--top-shade': 0 }, { '--top-shade': 0.72, duration: 14, ease: 'none' }, 30);   // keeps the menu readable over the bridge
      tl.fromTo(text, { opacity: 1, y: 0 }, { opacity: 0, y: -30, duration: 16, ease: 'power1.in' }, 2);
      tl.fromTo(text, { visibility: 'visible' }, { visibility: 'hidden', duration: 0.1 }, 18);

      // Drawn: a line sweeps across and leaves a measured drawing
      leg(at('hero'), at('drawn'), 14, 58);
      leg({ grid: 0 }, { grid: 1 }, 40, 30);
      leg({ sweep: 0 }, { sweep: 1 }, 36, 42, 'power1.inOut');
      leg({ dims: 0 }, { dims: 1 }, 68, 30, 'none');
      // Built: the line goes back over an empty site, then the parts arrive
      leg({ dims: 1 }, { dims: 0 }, 108, 9, 'none');
      leg({ build: 1 }, { build: 0 }, 110, 0.01);
      leg(at('drawn'), at('built'), 112, 48);
      leg({ sweep: 1 }, { sweep: 0 }, 118, 40, 'power1.inOut');
      leg({ grid: 1 }, { grid: 0 }, 118, 30);
      leg({ build: 0 }, { build: 1 }, 134, 62, 'none');
      leg(at('built'), at('ready'), 160, 40, 'none');
      // Loaded: the scroll drives the truck and the members answer
      leg(at('ready'), at('enter'), 200, 24);
      leg({ force: 0 }, { force: 1 }, 210, 14, 'none');
      leg({ truck: -0.1 }, { truck: 1.08 }, 210, 76, 'none');
      leg(at('enter'), at('leave'), 224, 60, 'none');
      leg({ force: 1 }, { force: 0 }, 290, 10, 'none');
      // Yours
      leg(at('leave'), at('turn'), 286, 30);
      leg({ hand: 0 }, { hand: 1 }, 304, 18, 'none');
      sync();
    }
    let context = null, shape = '';
    function fit() {
      const tail = Math.max(36, Math.round(100 * panel.offsetHeight / stage.offsetHeight)), wide = innerWidth / innerHeight > 0.8;
      hero.style.setProperty('--panel', `${panel.offsetHeight}px`);
      const opening = B.scene('hero'), now = [wide, tail, opening.fill.toFixed(3), opening.oy.toFixed(3), B.state.span, B.state.height].join();
      if (shape === now) return;
      shape = now;
      const again = context;
      if (context) context.revert();
      Object.assign(s, opening, { hand: 0 });
      captions.forEach(hideCaption);
      context = gsap.context(() => build(wide, END + tail));
      if (again) ScrollTrigger.refresh();
    }
    fit();
    new ResizeObserver(fit).observe(panel);
    new ResizeObserver(fit).observe(stage);
    $$('.sliders input').forEach(input => input.addEventListener('change', fit));   // another bridge needs another opening view

    // Opening: the name is drafted while the camera settles and the light comes up
    (window.NameType ? NameType.whenReady : fontsReady).then(() => {
      live();
      if (scrollY > innerHeight * 0.3) return;
      if (window.NameType) NameType.play();
      gsap.fromTo(['#bridge', '.sky'], { opacity: 0 }, { opacity: 1, duration: 1.3, ease: 'power1.out', clearProps: 'opacity' });
      gsap.fromTo(B.intro, { yaw: 0.34, dolly: 0.2 }, { yaw: 0, dolly: 0, duration: 2.4, ease: 'power3.out', onUpdate: B.invalidate });
      gsap.fromTo('.hero-text p, .hero-links > *', { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.8, ease: 'power3.out', stagger: 0.07, delay: 0.75, clearProps: 'opacity,transform' });
    });
  } else { stills(); live(); }

  /* ------------------------------------------------------------ sections */

  if (window.Bits) {
    $$('.segmented').forEach(Bits.rubberSegment);
    Bits.squishSwitch($('#blueprint-switch'));
    Bits.magnet($('.mail'), 80, 0.12);
    Bits.spotlight($('#projects-grid'), '.project');
  }

  // The photo drifts a little behind its frame
  let photoDrift = null;
  function driftPhoto() {
    if (photoDrift) { photoDrift.scrollTrigger.kill(); photoDrift.kill(); photoDrift = null; }
    const img = $('.is-featured .project-photo img');
    if (img && !reduceMotion) photoDrift = gsap.fromTo(img, { scale: 1.14, yPercent: -5 }, { scale: 1.14, yPercent: 5, ease: 'none', scrollTrigger: { trigger: img.closest('.project'), start: 'top bottom', end: 'bottom top', scrub: true } });
  }

  if (!reduceMotion) {
    root.classList.add('moves');
    // A line is drawn across the page, then the heading rises from under it
    $$('.band').forEach(band => ScrollTrigger.create({ trigger: band, start: 'top 84%', once: true, onEnter: () => band.classList.add('is-in') }));
    fontsReady.then(() => {
      $$('.band-head h2, .finale h2').forEach(h => SplitText.create(h, {
        type: 'lines', mask: 'lines', linesClass: 'l', autoSplit: true,
        onSplit: self => gsap.from(self.lines, { yPercent: 125, duration: 1.1, ease: 'power4.out', stagger: 0.09, scrollTrigger: { trigger: h, start: 'top 90%', once: true } })
      }));
      const statement = SplitText.create('.statement', { type: 'words' });
      gsap.fromTo(statement.words, { opacity: 0.16 }, { opacity: 1, ease: 'none', stagger: 0.5, scrollTrigger: { trigger: '.statement', start: 'top 78%', end: 'bottom 45%', scrub: true } });
      // The last truck of the day drives onto the far bridge as you reach the end of the page
      gsap.fromTo('#far-truck', { x: 150 }, { x: 790, ease: 'none', scrollTrigger: { trigger: '.finale', start: 'top 70%', end: 'bottom bottom', scrub: 0.5 } });
      driftPhoto();
      ScrollTrigger.refresh();
      if (location.hash.length > 1) { const target = document.getElementById(location.hash.slice(1)); if (target && scrollY < innerHeight) jump(placeOf(target)); }
    });
  }

  // A year marker runs across the studies as they scroll into view, then follows the pointer
  if (!reduceMotion) (function timeline() {
    const grid = $('#historical-grid'), clock = { year: 0 };
    let from = 0, to = 0, yearWidth = 0, scrolled = 0, hover = null;
    const read = () => { const axis = $('.gantt-axis', grid); from = Number(axis.dataset.from); to = Number(axis.dataset.to); yearWidth = axis.clientWidth / (to - from); };
    const show = () => {
      grid.style.setProperty('--at', `${((clock.year - from) / (to - from) * 100).toFixed(3)}%`);
      const flag = $('.gantt-now', grid);
      if (flag) flag.textContent = Math.round(clock.year);
      $$('.gantt-axis span', grid).forEach(label => { label.style.opacity = Math.abs(label.textContent - clock.year) * yearWidth < 50 ? 0 : 1; });   // the fixed years make way for the marker
      $$('.gantt-bar', grid).forEach(bar => {
        const a = Number(bar.dataset.from), b = Number(bar.dataset.to), done = clamp(0, 1, (clock.year - a) / (b - a || 1));
        bar.style.setProperty('--done', `${(done * 100).toFixed(1)}%`);
        bar.closest('.gantt-row').classList.toggle('is-building', done > 0 && done < 1);
      });
    };
    const aim = duration => gsap.to(clock, { year: hover ?? from + (to - from) * scrolled, duration, ease: 'power2.out', overwrite: true, onUpdate: show });
    read();
    clock.year = from;
    grid.classList.add('is-timed');
    show();
    ScrollTrigger.create({ trigger: grid, start: 'top 78%', end: 'top 18%', onUpdate: st => { scrolled = st.progress; aim(0.5); }, onRefresh: st => { scrolled = st.progress; read(); aim(0.5); } });
    if (finePointer) {
      grid.addEventListener('pointermove', e => {
        const track = $('.gantt-track', grid).getBoundingClientRect(), u = (e.clientX - track.left) / track.width;
        const next = scrolled > 0.98 && u >= 0 && u <= 1 ? from + (to - from) * u : null;
        if (next === null && hover === null) return;
        hover = next;
        aim(hover === null ? 0.8 : 0.25);
      }, { passive: true });
      grid.addEventListener('pointerleave', () => { if (hover !== null) { hover = null; aim(0.8); } });
    }
  })();

  // Hold the pointer over a certificate to see it
  if (finePointer) (function certificates() {
    const area = $('#certifications-grid'), peek = document.createElement('div');
    peek.className = 'cert-peek';
    peek.setAttribute('aria-hidden', 'true');
    document.body.append(peek);
    const time = reduceMotion ? 0.01 : 0.55;
    const moveX = gsap.quickTo(peek, 'x', { duration: time, ease: 'power3' }), moveY = gsap.quickTo(peek, 'y', { duration: time, ease: 'power3' }), lean = gsap.quickTo(peek, 'rotation', { duration: 0.6, ease: 'power3' });
    let row = null, lastX = 0, lastY = 0, warmed = false;
    const rest = gsap.delayedCall(0.07, () => lean(0)).pause();
    const hide = () => { if (!row) return; row = null; gsap.to(peek, { opacity: 0, scale: 0.94, duration: 0.18, ease: 'power2.in', overwrite: 'auto' }); };
    area.addEventListener('pointermove', e => {
      const next = e.target.closest('li[data-preview]');
      if (!next) return hide();
      const x = Math.min(e.clientX + 30, innerWidth - peek.offsetWidth - 24), y = clamp(76, Math.max(76, innerHeight - peek.offsetHeight - 16), e.clientY - peek.offsetHeight * 0.55);
      if (!row) { gsap.set(peek, { x, y, rotation: 0 }); gsap.fromTo(peek, { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.28, ease: 'power3.out', overwrite: 'auto' }); }
      if (next !== row) {
        const img = new Image(), down = e.clientY >= lastY;
        img.src = next.dataset.preview;
        img.alt = '';
        peek.append(img);
        gsap.fromTo(img, { clipPath: down ? 'inset(100% 0 0% 0)' : 'inset(0% 0 100% 0)' }, { clipPath: 'inset(0% 0 0% 0)', duration: row && !reduceMotion ? 0.5 : 0.01, ease: 'power3.out', onComplete: () => { while (peek.firstChild !== img && img.isConnected) peek.firstChild.remove(); } });
        row = next;
        lastY = e.clientY;
      }
      moveX(x);
      moveY(y);
      if (!reduceMotion) { lean(clamp(-6, 6, (e.clientX - lastX) * 0.5)); rest.restart(true); }
      lastX = e.clientX;
    }, { passive: true });
    area.addEventListener('pointerleave', hide);
    area.addEventListener('pointerenter', () => { if (warmed) return; warmed = true; $$('li[data-preview]', area).forEach(li => { new Image().src = li.dataset.preview; }); });
  })();

  /* ------------------------------------------- projects and case studies */

  // Filtering and sorting: cards that stay glide to their new place, new ones rise in
  const projectsBefore = grid => (reduceMotion ? null : new Map($$('.project', grid).map(card => [card.dataset.flipId, card.getBoundingClientRect()])));
  function projectsAfter(grid, before) {
    $$('.project', grid).forEach((card, i) => {
      const was = before.get(card.dataset.flipId), now = card.getBoundingClientRect();
      if (!was) gsap.from(card, { opacity: 0, y: 24, duration: 0.45, ease: 'power3.out', delay: 0.1 + i * 0.04, clearProps: 'opacity,transform' });
      else if (was.left !== now.left || was.top !== now.top) gsap.from(card, { x: was.left - now.left, y: was.top - now.top, duration: 0.5, ease: 'power3.out', clearProps: 'transform' });
    });
    driftPhoto();
    ScrollTrigger.refresh();
  }
  // A case study grows out of its photo and shrinks back into it
  let caseMove = null;
  const finishCase = () => { if (caseMove) caseMove.progress(1); };
  const frameOf = img => (img && (img.closest('.project-photo') || img)) || null;
  const seen = img => { const r = img && frameOf(img).getBoundingClientRect(); return Boolean(r && r.width > 0 && r.top < innerHeight && r.bottom > HEADER); };
  function flight(from, to, options) {   // from and to are the two images, before and after
    const frame = document.createElement('div'), copy = new Image();
    const box = img => { const r = frameOf(img).getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
    const drift = img => ({ scale: gsap.getProperty(img, 'scale'), yPercent: gsap.getProperty(img, 'yPercent') });
    frame.style.cssText = 'position:fixed;z-index:60;overflow:hidden;pointer-events:none;border-radius:var(--r)';
    copy.style.cssText = 'width:100%;height:100%;max-width:none;object-fit:cover;object-position:50% 25%';
    copy.src = from.src;
    copy.alt = '';
    frame.append(copy);
    document.body.append(frame);
    gsap.set(frame, box(from));
    gsap.set(copy, drift(from));
    return gsap.timeline({ onComplete: () => frame.remove() }).to(frame, { ...box(to), ...options }, 0).to(copy, { ...drift(to), ...options }, 0);
  }
  function openCase(modal, source) {
    if (reduceMotion) return;
    const sheet = $('.sheet', modal), photo = $('.case-photo', modal), parts = $$('.case-head > *', modal);
    const tl = gsap.timeline({ onComplete: () => { caseMove = null; gsap.set([sheet, parts, photo], { clearProps: 'opacity,transform,visibility' }); } });
    if (photo && seen(source)) {
      tl.add(flight(source, photo, { duration: 0.62, ease: 'power3.inOut' }), 0);
      gsap.set(photo, { visibility: 'hidden' });
      tl.set(photo, { visibility: 'visible' }, 0.6);
      tl.fromTo(sheet, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power1.out' }, 0.16);
    } else tl.fromTo(sheet, { opacity: 0, y: 48 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' }, 0);
    tl.fromTo(modal, { '--shade': 0 }, { '--shade': 1, duration: 0.35, ease: 'none' }, 0);
    tl.fromTo(parts, { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.55, ease: 'power3.out', stagger: 0.06 }, photo ? 0.42 : 0.15);
    caseMove = tl;
  }
  function closeCase(modal, target, done) {
    finishCase();
    if (reduceMotion) return done();
    const sheet = $('.sheet', modal), photo = $('.case-photo', modal), frame = frameOf(target);
    const flies = photo && seen(target) && photo.getBoundingClientRect().bottom > innerHeight * 0.2;
    const tl = gsap.timeline({ onComplete: () => { caseMove = null; done(); gsap.set([sheet, frame, photo], { clearProps: 'opacity,transform,visibility' }); gsap.set(modal, { clearProps: '--shade' }); } });
    if (flies) {
      tl.add(flight(photo, target, { duration: 0.44, ease: 'power3.inOut' }), 0);
      gsap.set([frame, photo], { visibility: 'hidden' });
    }
    tl.to(sheet, { opacity: 0, y: flies ? 0 : 40, duration: 0.24, ease: 'power2.in' }, 0).to(modal, { '--shade': 0, duration: 0.3, ease: 'none' }, 0);
    caseMove = tl;
  }

  window.Motion = { lenis, projectsBefore, projectsAfter, openCase, closeCase, finishCase };
})();
