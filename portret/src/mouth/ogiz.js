/* Og'iz ichi: tish va til. Kutubxonasiz, AIsiz. Tasvirlar: USC ICT-FaceKit (MIT). */
(function (root) {
  'use strict';
  const META = {
    ayol:  { w: 1200, h: 960, archLeft: 82, archRight: 1118, upperEdge: 510, lowerEdge: 507, incisor: 170, tongueTop: 412 },
    erkak: { w: 1200, h: 960, archLeft: 49, archRight: 1151, upperEdge: 533, lowerEdge: 487, incisor: 170, tongueTop: 412 }
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const image = src => new Promise((ok, fail) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => fail(new Error('Rasm topilmadi: ' + src));
    im.src = src;
  });

  /** gender: 'erkak' yoki 'ayol' */
  async function load(base, gender) {
    const dir = base + '/' + gender + '/';
    const [upper, lower, tongue] = await Promise.all(
      ['yuqori_tish.png', 'pastki_tish.png', 'til.png'].map(f => image(dir + f)));
    return { upper, lower, tongue, meta: META[gender] };
  }

  function curve(ctx, p) {
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], d = p[i + 2] || c;
      ctx.bezierCurveTo(b.x + (c.x - a.x) / 6, b.y + (c.y - a.y) / 6,
                        c.x - (d.x - b.x) / 6, c.y - (d.y - b.y) / 6, c.x, c.y);
    }
  }

  function yAtCentre(p) {
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      if (a.x <= 0 && b.x >= 0 && b.x !== a.x) return a.y + (b.y - a.y) * (-a.x / (b.x - a.x));
    }
    return p[Math.floor(p.length / 2)].y;
  }

  /**
   * Yuz deformatsiyasidan KEYIN chaqiring.
   * upperLip, lowerLip: ichki lab nuqtalari [{x,y}], ikkalasi ham chapdan o'ngga,
   * birinchi va oxirgi nuqta og'iz burchagi.
   */
  function draw(ctx, set, o) {
    if (o.upperLip.length < 3 || o.lowerLip.length < 3) return;
    const L = o.upperLip[0], R = o.upperLip[o.upperLip.length - 1];
    const cx = (L.x + R.x) / 2, cy = (L.y + R.y) / 2;
    const angle = Math.atan2(R.y - L.y, R.x - L.x);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const local = p => ({ x: (p.x - cx) * cos + (p.y - cy) * sin, y: -(p.x - cx) * sin + (p.y - cy) * cos });
    const up = o.upperLip.map(local), low = o.lowerLip.map(local);
    const width = Math.hypot(R.x - L.x, R.y - L.y);
    const top = yAtCentre(up), bottom = yAtCentre(low), gap = bottom - top;
    if (gap < Math.max(1, width * 0.012)) return;            // og'iz yopiq

    const m = set.meta;
    const s = width * 1.04 * (o.teethScale || 1) / (m.archRight - m.archLeft);
    const crown = m.incisor * s;
    const upperY = top + Math.min(crown * 0.62, gap * 0.55) + (o.teethShift || 0) * crown;
    const lowerY = Math.max(bottom - Math.min(crown * 0.38, gap * 0.24), upperY - crown * 0.2);
    const free = Math.max(0, lowerY - upperY);
    const rest = lowerY - Math.max(crown * 0.12, free * 0.6);
    const tongueY = rest + (upperY - crown * 0.25 - rest) * clamp(o.tongueUp || 0, 0, 1);

    const path = () => {
      ctx.beginPath();
      ctx.moveTo(up[0].x, up[0].y);
      curve(ctx, up);
      const back = low.slice().reverse();
      ctx.lineTo(back[0].x, back[0].y);
      curve(ctx, back);
      ctx.closePath();
    };
    const put = (im, anchor, y) => ctx.drawImage(im, -m.w / 2 * s, y - anchor * s, m.w * s, m.h * s);
    const box = () => ctx.fillRect(-width, top - width, width * 2, gap + width * 2);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.save();
    path();
    ctx.clip();

    const bg = ctx.createLinearGradient(0, top, 0, bottom);
    bg.addColorStop(0, '#1b0709');
    bg.addColorStop(1, '#3d1418');
    ctx.fillStyle = bg;
    box();

    put(set.tongue, m.tongueTop, tongueY);
    put(set.lower, m.lowerEdge, lowerY);
    put(set.upper, m.upperEdge, upperY);

    for (const side of [-1, 1]) {                              // burchak soyalari
      const g = ctx.createRadialGradient(side * width / 2, 0, 0, side * width / 2, 0, width * 0.27);
      g.addColorStop(0, 'rgba(12,2,4,0.85)');
      g.addColorStop(1, 'rgba(12,2,4,0)');
      ctx.fillStyle = g;
      box();
    }
    ctx.lineCap = 'round';
    for (const [pts, alpha] of [[up, 0.05], [low, 0.025]]) {   // lab soyasi (silliq)
      ctx.strokeStyle = 'rgba(20,3,5,' + alpha + ')';
      for (let k = 14; k >= 1; k--) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        curve(ctx, pts);
        ctx.lineWidth = crown * 0.6 * k / 14;
        ctx.stroke();
      }
    }
    const light = clamp(o.brightness == null ? 0.9 : o.brightness, 0.4, 1);
    ctx.fillStyle = 'rgba(0,0,0,' + (1 - light) + ')';
    box();
    ctx.restore();

    path();                                                   // chetni yumshatish
    ctx.lineWidth = Math.max(1, width * 0.014);
    ctx.strokeStyle = 'rgba(70,22,26,0.35)';
    ctx.stroke();
    ctx.restore();
  }

  /** Rasm yorug'ligiga moslash: og'iz atrofidagi teri sohasidan bir marta hisoblang. */
  function brightnessFrom(imageData) {
    const d = imageData.data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return clamp(0.45 + (sum / (d.length / 4)) / 255 * 0.75, 0.65, 1);
  }

  root.Ogiz = { load, draw, brightnessFrom };
})(globalThis);
