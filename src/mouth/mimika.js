/* Realistik mimika: faqat matematika. Bir xil vaqt = bir xil kadr (ko'rinish va eksport mos). */
(function (root) {
  'use strict';
  // open: og'iz ochilishi, wide: kengayish (-1 dumaloq, +1 keng), tongue: til ko'tarilishi
  const SHAPES = {
    sil: { open: 0,    wide: 0,    tongue: 0 },
    a:   { open: 1,    wide: 0.15, tongue: 0 },
    e:   { open: 0.6,  wide: 0.6,  tongue: 0.1 },
    i:   { open: 0.32, wide: 0.9,  tongue: 0.15 },
    o:   { open: 0.68, wide: -0.6, tongue: 0 },
    u:   { open: 0.35, wide: -0.9, tongue: 0 },
    bmp: { open: 0,    wide: 0,    tongue: 0 },
    fv:  { open: 0.12, wide: 0.2,  tongue: 0 },
    l:   { open: 0.45, wide: 0.2,  tongue: 1 },
    tdn: { open: 0.25, wide: 0.3,  tongue: 0.8 },
    sz:  { open: 0.15, wide: 0.6,  tongue: 0.3 },
    kg:  { open: 0.4,  wide: 0.1,  tongue: 0 }
  };
  const clamp = v => Math.max(0, Math.min(1, v));
  const smooth = v => { v = clamp(v); return v * v * (3 - 2 * v); };

  /**
   * track: [{start, end, v}] soniyalarda, vaqt bo'yicha tartiblangan.
   * loud: 0..1 ovoz balandligi (bo'lmasa 1).
   */
  function mouthAt(t, track, loud) {
    let open = 0, wide = 0, tongue = 0, total = 0, closed = 0;
    const now = t + 0.035;                                   // lab ovozdan biroz oldin
    for (const seg of track) {
      if (seg.start - 0.07 > now) break;
      const w = smooth((now - seg.start + 0.07) / 0.09) * smooth((seg.end + 0.07 - now) / 0.09);
      if (w <= 0) continue;
      const s = SHAPES[seg.v] || SHAPES.sil;
      open += s.open * w; wide += s.wide * w; tongue += s.tongue * w; total += w;
      if (seg.v === 'bmp') closed = Math.max(closed, smooth(1 - Math.abs(now - (seg.start + seg.end) / 2) / 0.07));
    }
    const n = Math.max(1, total);
    const gain = 0.65 + 0.35 * clamp(loud == null ? 1 : loud);
    return { open: (open / n) * gain * (1 - closed), wide: wide / n, tongue: tongue / n };
  }

  const hash = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  /** 0 = ko'z ochiq, 1 = yumuq. Har 3.6 soniyalik bo'lakda bir marta, tasodifiy joyda. */
  function blinkAt(t) {
    const i = Math.floor(t / 3.6), at = i * 3.6 + 0.5 + hash(i) * 2.4;
    const d = t - at;
    if (d < 0 || d > 0.22) return 0;
    return d < 0.08 ? smooth(d / 0.08) : 1 - smooth((d - 0.08) / 0.14);
  }

  /** stresses: ★ belgili so'zlarning boshlanish vaqtlari. */
  function faceAt(t, stresses, duration) {
    let brow = 0;
    for (const at of stresses) {
      const d = t - at + 0.12;
      if (d > 0 && d < 0.6) brow = Math.max(brow, d < 0.18 ? smooth(d / 0.18) : 1 - smooth((d - 0.18) / 0.42));
    }
    return {
      blink: blinkAt(t),
      brow,                                                   // qosh ko'tarilishi 0..1
      smile: Math.max(smooth(1 - t / 1.2), smooth(1 - (duration - t) / 1.5)) * 0.6 + 0.08,
      headX: Math.sin(t * 0.9) * 0.6 + Math.sin(t * 2.3) * 0.25,   // gradus
      headY: Math.sin(t * 1.3 + 1) * 0.4 + brow * 1.2,
      eyeX: (hash(Math.floor(t / 1.7)) - 0.5) * 0.3,
      breath: Math.sin(t * Math.PI * 2 / 4.2)
    };
  }

  root.Mimika = { SHAPES, mouthAt, faceAt };
})(globalThis);
