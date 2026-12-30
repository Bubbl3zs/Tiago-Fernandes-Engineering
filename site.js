// Switches, menu, skill cable and section tracking.
(function () {
  const root = document.documentElement;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const save = (key, value) => { try { localStorage.setItem(key, value); } catch (e) { /* private mode: the choice still works for this visit */ } };

  // --- Dusk and day: the colours fade (theme.css) while the light on the bridge changes
  const barColor = () => { document.querySelector('meta[name="theme-color"]').content = root.classList.contains('blueprint') ? '#0d447f' : root.classList.contains('dark') ? '#13201c' : '#eceeea'; };
  document.getElementById('theme-toggle').addEventListener('click', () => {
    save('eng_portfolio_theme', root.classList.toggle('dark') ? 'dark' : 'light');
    barColor();
  });

  // --- Blueprint switch
  const KEY = 'eng_portfolio_blueprint';
  const toggle = document.getElementById('blueprint-switch');
  let viewBefore = 'steel';
  function apply(on) {
    root.classList.add('no-fade');   // the sheet unrolls instead
    root.classList.toggle('blueprint', on);
    toggle.setAttribute('aria-checked', String(on));
    barColor();
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('no-fade')));
    if (!window.Bridge) return;
    if (on) { viewBefore = Bridge.state.view; Bridge.setView('drawing'); } else Bridge.setView(viewBefore === 'drawing' ? 'steel' : viewBefore);
  }
  toggle.addEventListener('click', () => {
    const on = !root.classList.contains('blueprint');
    save(KEY, on ? '1' : '0');
    if (document.startViewTransition && !reduceMotion) document.startViewTransition(() => apply(on));
    else apply(on);
  });
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* ignore */ }
  if (saved === '1') apply(true);
  barColor();

  // --- Menu on small screens
  const menuBtn = document.getElementById('menu-btn');
  const nav = document.getElementById('nav');
  function setMenu(open) {
    if (root.classList.contains('menu-open') === open) return;
    root.classList.toggle('menu-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    document.querySelectorAll('main, footer').forEach(el => { el.inert = open; });
    const lenis = window.Motion && Motion.lenis;
    if (lenis) { if (open) lenis.stop(); else lenis.start(); }
    if (open && window.gsap && !reduceMotion) gsap.fromTo(nav.children, { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out', stagger: 0.04, clearProps: 'opacity,transform' });
  }
  menuBtn.addEventListener('click', e => {
    setMenu(!root.classList.contains('menu-open'));
    if (!e.detail && root.classList.contains('menu-open')) nav.querySelector('a').focus();   // opened from the keyboard
  });
  nav.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && root.classList.contains('menu-open')) { setMenu(false); menuBtn.focus(); } });
  matchMedia('(min-width: 1080px)').addEventListener('change', () => setMenu(false));

  // --- Contact
  const copy = document.getElementById('copy-mail');
  copy.addEventListener('click', async () => {
    const address = document.querySelector('.mail').textContent;
    try { await navigator.clipboard.writeText(address); copy.textContent = 'Copied'; } catch (e) { copy.textContent = 'Press Ctrl+C'; getSelection().selectAllChildren(document.querySelector('.mail')); }
    setTimeout(() => { copy.textContent = 'Copy address'; }, 2200);
  });

  // --- Skills: pick one, follow the cable to the work that used it
  const SKILLS = [
    ['Engineering and CAD', ['SolidWorks', 'AutoCAD', '3D Printing', 'Engineering Drawings', 'Technical Sketching']],
    ['Programming', ['Python', 'C / C++', 'MATLAB']],
    ['Hardware and prototyping', ['Arduino', 'Soldering', 'MIG Welding']],
    ['Tools and workflow', ['Git & GitHub', 'Excel']],
    ['Project planning', ['Work Breakdown Structure (WBS)', 'Gantt Charts', 'RACI Role Charts', 'Decision Matrices']],
    ['Professional', ['Team Leadership', 'Meeting Facilitation', 'Technical Report Writing']]
  ];
  // Only finished work counts as evidence for a skill.
  const projects = ((window.PORTFOLIO_CONTENT || {}).projects || []).filter(p => !p.isSample && p.status !== 'In progress' && p.status !== 'Planning');
  const uses = skill => projects.filter(p => (p.skills || []).concat(p.tools || []).includes(skill));
  const board = document.getElementById('skill-board');
  const groups = document.getElementById('skill-groups');
  const result = document.getElementById('skill-result');
  const thread = document.getElementById('skill-thread');
  let selected = null;

  SKILLS.forEach(([title, names]) => {
    const group = document.createElement('div');
    const h = document.createElement('h3');
    h.textContent = title;
    const row = document.createElement('div');
    row.className = 'chips';
    names.forEach(name => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = name;
      b.className = uses(name).length ? 'chip has-work' : 'chip';
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', e => {
        pick(b, name);
        // Stacked layout: the result is below the list, so bring it into view
        if (!e.isTrusted || innerWidth >= 760) return;
        if (window.Motion && Motion.lenis) Motion.lenis.scrollTo(result, { offset: -innerHeight * 0.2 });
        else result.scrollIntoView({ block: 'center' });
      });
      row.append(b);
    });
    group.append(h, row);
    groups.append(group);
  });

  function pick(button, name) {
    if (selected) selected.setAttribute('aria-pressed', 'false');
    selected = button;
    button.setAttribute('aria-pressed', 'true');
    result.replaceChildren();
    const title = document.createElement('h3');
    title.textContent = name;
    result.append(title);
    const found = uses(name);
    if (!found.length) {
      const p = document.createElement('p');
      p.textContent = 'No finished project on this site shows this one yet.';
      result.append(p);
    }
    found.forEach(p => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'skill-project';
      if (p.images && p.images[0]) {
        const img = document.createElement('img');
        img.src = p.images[0];
        img.alt = '';
        card.append(img);
      }
      const label = document.createElement('span');
      label.textContent = p.title;
      const more = document.createElement('small');
      more.textContent = 'Open the case study';
      card.append(label, more);
      card.addEventListener('click', () => window.openProject(p.id));
      result.append(card);
    });
    hang();
  }

  // The cable is a chain of points held at both ends: gravity pulls them, rods keep them the same distance apart
  const cable = { points: [], a: null, b: null, rod: 0, raf: 0, last: 0 };
  const COUNT = 22;
  function anchors() {
    const card = selected && result.querySelector('.skill-project');
    if (!card || innerWidth < 760) return null;
    const o = board.getBoundingClientRect(), a = selected.getBoundingClientRect(), b = card.getBoundingClientRect();
    return { a: [a.right - o.left, a.top + a.height / 2 - o.top], b: [b.left - o.left, b.top + b.height / 2 - o.top] };
  }
  function swing(dt) {
    const p = cable.points, n = p.length - 1, follow = 1 - Math.exp(-dt * 11);
    [[p[0], cable.a], [p[n], cable.b]].forEach(([end, to]) => { end.x += (to[0] - end.x) * follow; end.y += (to[1] - end.y) * follow; });
    for (let i = 1; i < n; i++) {
      const q = p[i], vx = (q.x - q.px) * 0.984, vy = (q.y - q.py) * 0.984;
      q.px = q.x; q.py = q.y;
      q.x += vx; q.y += vy + 2100 * dt * dt;
    }
    for (let k = 0; k < 24; k++) for (let i = 0; i < n; i++) {
      const u = p[i], v = p[i + 1], dx = v.x - u.x, dy = v.y - u.y, d = Math.hypot(dx, dy) || 1, pull = (d - cable.rod) / d;
      const wu = i === 0 ? 0 : i + 1 === n ? 1 : 0.5, wv = i + 1 === n ? 0 : i === 0 ? 1 : 0.5;
      u.x += dx * pull * wu; u.y += dy * pull * wu;
      v.x -= dx * pull * wv; v.y -= dy * pull * wv;
    }
    return p.reduce((most, q, i) => Math.max(most, i && i < n ? Math.hypot(q.x - q.px, q.y - q.py) : 0), Math.hypot(p[0].x - cable.a[0], p[0].y - cable.a[1]) / 20);
  }
  function drawCable() {
    const p = cable.points, f = v => v.toFixed(1), n = p.length - 1;
    let d = `M${f(p[0].x)} ${f(p[0].y)}`;
    for (let i = 1; i < n; i++) d += `Q${f(p[i].x)} ${f(p[i].y)} ${f((p[i].x + p[i + 1].x) / 2)} ${f((p[i].y + p[i + 1].y) / 2)}`;
    d += `L${f(p[n].x)} ${f(p[n].y)}`;
    if (!thread.firstChild) thread.innerHTML = '<path/><circle r="4.5"/><circle r="4.5"/>';
    const [path, c1, c2] = thread.children;
    path.setAttribute('d', d);
    c1.setAttribute('cx', p[0].x); c1.setAttribute('cy', p[0].y);
    c2.setAttribute('cx', p[n].x); c2.setAttribute('cy', p[n].y);
  }
  function hang(still) {
    const ends = anchors();
    if (!ends) { thread.innerHTML = ''; cable.points = []; return; }
    const fresh = !cable.points.length;
    Object.assign(cable, ends);
    const gap = Math.hypot(ends.b[0] - ends.a[0], ends.b[1] - ends.a[1]);
    cable.rod = (gap * 1.05 + 26) / (COUNT - 1);
    if (fresh) cable.points = Array.from({ length: COUNT }, (_, i) => { const u = i / (COUNT - 1), x = ends.a[0] + (ends.b[0] - ends.a[0]) * u, y = ends.a[1] + (ends.b[1] - ends.a[1]) * u; return { x, y, px: x, py: y }; });
    if (fresh || still || reduceMotion) { for (let i = 0; i < 420; i++) swing(1 / 60); drawCable(); return; }
    if (cable.raf) return;
    let calm = 0;
    const step = () => { const speed = swing(1 / 60); drawCable(); calm = speed < 0.06 ? calm + 1 : 0; cable.raf = calm < 12 ? requestAnimationFrame(step) : 0; };
    cable.raf = requestAnimationFrame(step);
  }
  new ResizeObserver(() => hang(true)).observe(board);
  const first = [...groups.querySelectorAll('.has-work')].find(b => b.textContent === 'Arduino') || groups.querySelector('.has-work');
  if (first) first.click();

  // --- Current section: nav highlight and the blueprint title block
  const sheets = [...document.querySelectorAll('[data-sheet]')];
  const controls = document.querySelector('.panel');
  const update = () => {
    root.classList.toggle('on-stage', controls.getBoundingClientRect().top > 64);   // the header is see-through over the bridge
    const line = innerHeight * 0.4;
    let i = 0;
    sheets.forEach((el, n) => { if (el.getBoundingClientRect().top <= line) i = n; });
    if (innerHeight + scrollY >= root.scrollHeight - 4) i = sheets.length - 1;
    document.getElementById('sheet-name').textContent = sheets[i].dataset.sheet;
    document.getElementById('sheet-number').textContent = `${i + 1} of ${sheets.length}`;
    document.querySelectorAll('[data-nav]').forEach(a => {
      if (a.getAttribute('href') === `#${sheets[i].id}`) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  };
  let waiting = false;
  addEventListener('scroll', () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; update(); });
  }, { passive: true });
  addEventListener('resize', update);
  update();
})();
