// Simple canvas drawing of the truss, used only when the browser has no WebGL2.
window.BridgeFlat = {
  create(canvas) {
    const ctx = canvas.getContext('2d');
    const WIDTH = 5;
    return {
      render(s, r, colors, [top, bottom]) {   // the part of the picture the bridge may use, in pixels from the top
        const W = canvas.clientWidth, H = canvas.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
        if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        const L = s.span, h = s.height, half = WIDTH / 2, pier = Math.min(4, h * 0.7), below = pier + 2;
        const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw), cp = Math.cos(s.pitch), sp = Math.sin(s.pitch);
        const tall = (h + below) * cp + (L * Math.abs(sy) + WIDTH * cy) * sp;
        const k = Math.min(W * 0.84 / (L * cy + WIDTH * Math.abs(sy)), (bottom - top) / tall), lens = L * 3;
        const to = (x, y, z) => {
          const px = x - L / 2, x1 = px * cy + z * sy, z1 = -px * sy + z * cy;
          const y2 = (y - h / 2) * cp - z1 * sp, z2 = (y - h / 2) * sp + z1 * cp, q = k * lens / (lens - z2);
          return [W / 2 + x1 * q, (top + bottom) / 2 - (y2 + below * cp / 2) * q];
        };
        const line = (a, b, color, width) => { ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.stroke(); };
        const drawing = s.view === 'drawing';
        const poly = (pts, fill) => {
          ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.closePath();
          ctx.fillStyle = drawing ? colors.paper : fill; ctx.fill();
          if (drawing) { ctx.strokeStyle = colors.ink; ctx.lineWidth = 1; ctx.stroke(); }
        };
        const box = (x0, x1, y0, y1, z0, z1, top, front, side) => {
          const xs = sy > 0 ? x0 : x1;
          poly([to(xs, y0, z0), to(xs, y1, z0), to(xs, y1, z1), to(xs, y0, z1)], side);
          poly([to(x0, y0, z1), to(x1, y0, z1), to(x1, y1, z1), to(x0, y1, z1)], front);
          poly([to(x0, y1, z0), to(x1, y1, z0), to(x1, y1, z1), to(x0, y1, z1)], top);
        };
        const peak = Math.max(1, r.maxT, -r.maxC);
        const truss = z => r.members.forEach(m => {
          const a = to(m.a[0], m.a[1], z), b = to(m.b[0], m.b[1], z), share = Math.abs(m.F) / peak;
          if (drawing) line(a, b, colors.ink, 1.4);
          else if (s.view === 'steel') line(a, b, colors.steel, Math.max(2.5, k * 0.32));
          else line(a, b, share < 0.02 ? colors.muted : m.F > 0 ? colors.tension : colors.compression, 1.5 + share * Math.max(5, k * 0.5));
        });
        [[-1.4, 0.7], [L - 0.7, L + 1.4]].forEach(([a, b]) => box(a, b, -pier, -0.6, -half - 0.6, half + 0.6, colors.deck, colors.deckSide, colors.deckSide));
        truss(-half);
        box(0, L, -0.6, 0, -half, half, colors.deck, colors.deckSide, colors.deckSide);
        if (s.pos >= 0 && s.pos <= 1) {
          const x = s.pos * L, tl = Math.min(4.2, L / 7);
          const parts = [
            () => box(x - tl / 2, x + tl * 0.18, 0.4, 2.7, -1.1, 1.1, colors.ink, colors.muted, colors.muted),
            () => box(x + tl * 0.24, x + tl / 2, 0.4, 2.1, -1.1, 1.1, colors.accent, colors.accent, colors.accent)
          ];
          if (sy > 0) parts.reverse();
          parts.forEach(fn => fn());
        }
        for (let i = 0; i < s.panels; i++) line(to((i + 0.5) * r.p, h, -half), to((i + 0.5) * r.p, h, half), drawing ? colors.ink : colors.steel, drawing ? 1 : 2);
        truss(half);
      }
    };
  }
};
