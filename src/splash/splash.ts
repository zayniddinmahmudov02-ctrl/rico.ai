/**
 * Kirish animatsiyasi: to‘ti uchib kelib «Rico AI» yozuvi ustiga qo‘nadi va «Open window»
 * bosilishini kutadi; keyin qichqiradi, ekran shisha kabi parchalanadi va ostidan ilova
 * ochiladi. To‘ti logotip o‘rniga uchib boradi.
 *
 * Uchib kelish 1 soniya, har bir qanot qoqishi ovoz bilan. Tugmaning bosilishi brauzer to‘sib
 * turgan ovozni ham ochadi, shuning uchun ovoz to‘silgan bo‘lsa tugma uchishdan oldin chiqadi.
 *
 * Qo‘nguncha bosish — tezlatadi, Enter/Probel — tugma o‘rnida, Esc — darhol yopadi.
 * O‘chirish: localStorage 'rico.splash' = 'off' (brauzer sinovlari shunday qiladi).
 */
import { drawParrot, drawTail, type Pose } from './parrot';
import { createSound } from './sound';

/** vaqtlar, soniyada */
const TAKEOFF = 0.25;
const LAND = TAKEOFF + 1;
const CALL_1 = LAND + 0.25;
const CALL_2 = LAND + 0.55;
const CALL_END = LAND + 1;
const SHATTER = LAND + 1.1;
const FLIGHT = 1.15;
/** uchib kelayotganda bir soniyadagi qanot qoqishlari */
const BEATS = 10;
/** tugma bosilgach ovoz ochilishini va loyiha yuklanishini kutishning chegaralari */
const WAIT_SOUND = 0.3;
const WAIT_READY = 5;

const TEXT = 'Rico AI';
const FONT = "Sora, 'Segoe UI', system-ui, sans-serif";

type Point = { x: number; y: number };
type Shard = {
  points: Point[];
  center: Point;
  velocity: Point;
  spin: number;
  tumble: number;
  delay: number;
  box: { x: number; y: number; w: number; h: number };
};

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeBack = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
/** so‘nuvchi tebranish: qo‘nish zarbi */
const bounce = (u: number) => (u < 0 ? 0 : Math.exp(-7 * u) * Math.sin(17 * u));
/** bir marta ochilib yopiladi */
const pulse = (t: number, from: number, length: number) =>
  t < from || t > from + length ? 0 : Math.sin((Math.PI * (t - from)) / length) ** 0.5;
/** takrorlanadigan «tasodifiy» son: yoriqlar har kadrda bir joyda qoladi */
const random = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const bezier = (a: Point, b: Point, c: Point, d: Point, t: number): Point => {
  const u = 1 - t;
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return {
    x: k[0] * a.x + k[1] * b.x + k[2] * c.x + k[3] * d.x,
    y: k[0] * a.y + k[1] * b.y + k[2] * c.y + k[3] * d.y,
  };
};

export function runSplash(ready: Promise<unknown>) {
  const root = document.querySelector<HTMLElement>('#splash');
  if (!root) return;
  if (localStorage.getItem('rico.splash') === 'off') return root.remove();
  try {
    play(root, ready);
  } catch (e) {
    console.warn('Kirish animatsiyasi ishga tushmadi', e);
    root.remove();
  }
}

function play(root: HTMLElement, ready: Promise<unknown>) {
  const canvas = root.querySelector('canvas')!;
  const g = canvas.getContext('2d')!;
  const invite = root.querySelector<HTMLElement>('.splash-open')!;
  const sound = createSound();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const abort = new AbortController();

  let loaded = false;
  void ready.finally(() => (loaded = true));
  let fontReady = false;
  void document.fonts.load(`800 100px ${FONT}`, TEXT).finally(() => (fontReady = true));

  let t = still ? CALL_1 - 0.1 : 0;
  let last = 0;
  let waited = 0;
  let waiting = false;
  let pressed = false;
  let waitedSound = 0;
  let waitedReady = 0;
  let called = 0;
  let flapped = -1;
  /** ovoz to‘silgani uchun tugma uchishdan oldin chiqqan */
  let gated = false;
  let frame = 0;
  let width = 0;
  let height = 0;
  let ratio = 1;
  let broken: { image: HTMLCanvasElement; shards: Shard[]; from: Point; scale: number } | null = null;

  const finish = () => {
    cancelAnimationFrame(frame);
    abort.abort();
    sound.close();
    root.remove();
  };

  // ---------- joylashuv ----------

  function layout() {
    const size = Math.min(width * 0.18, height * 0.17, 150);
    g.font = `800 ${size}px ${FONT}`;
    const left = (width - g.measureText(TEXT).width) / 2;
    const base = height * 0.6;
    const letter = g.measureText('A');
    // to‘ti «A» harfining ustiga qo‘nadi
    const perch = { x: left + g.measureText('Rico ').width + letter.width / 2, y: base - letter.actualBoundingBoxAscent };
    return { size, left, base, perch, scale: size / 180 };
  }

  type Layout = ReturnType<typeof layout>;

  // ---------- fon va yozuv (parchalanadigan qism) ----------

  function scene({ size, left, base, scale }: Layout, dip: number, tail: Point | null) {
    const back = g.createRadialGradient(width / 2, height * 0.45, 0, width / 2, height * 0.45, Math.hypot(width, height) * 0.6);
    back.addColorStop(0, '#0c9a6e');
    back.addColorStop(0.55, '#076b4d');
    back.addColorStop(1, '#043527');
    g.fillStyle = back;
    g.fillRect(0, 0, width, height);

    // suzib yuruvchi oq doiralar
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 14; i++) {
      g.beginPath();
      g.arc(random(i) * width, (random(i + 40) * height + Math.sin(t * 0.8 + i) * 14), 14 + random(i + 80) * 60, 0, Math.PI * 2);
      g.fill();
    }

    // qo‘nib turgan to‘tining dumi yozuv ortida osiladi
    if (tail) {
      g.save();
      g.translate(tail.x, tail.y);
      g.scale(scale, scale);
      drawTail(g);
      g.restore();
    }

    g.font = `800 ${size}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const shown = t + waited; // tugma uchishdan oldin kutilsa ham yozuv to‘liq chiqadi
    for (let i = 0; i < TEXT.length; i++) {
      const p = still ? 1 : clamp((shown - 0.05 - i * 0.06) / 0.4);
      if (!p || TEXT[i] === ' ') continue;
      const w = g.measureText(TEXT[i]).width;
      const x = left + g.measureText(TEXT.slice(0, i)).width + w / 2;
      g.save();
      g.translate(x, base + dip + (1 - p) * size * 0.3);
      g.scale(easeBack(p), easeBack(p));
      g.globalAlpha = clamp(p * 2);
      g.shadowColor = 'rgba(0,30,20,0.35)';
      g.shadowBlur = size * 0.16;
      g.shadowOffsetY = size * 0.06;
      g.fillStyle = i >= 5 ? '#8ff0cb' : '#ffffff';
      g.fillText(TEXT[i], 0, 0);
      g.restore();
    }

    g.globalAlpha = still ? 1 : clamp((shown - 0.6) / 0.5);
    g.font = `600 ${Math.max(12, size * 0.17)}px ${FONT}`;
    g.letterSpacing = '0.32em';
    g.fillStyle = '#c3fae8';
    g.fillText('VIDEO MUHARRIR', width / 2, base + dip + size * 0.56);
    g.letterSpacing = '0px';
    g.globalAlpha = 1;
  }

  // ---------- to‘ti ----------

  function bird({ size, perch, scale }: Layout, dip: number) {
    let at = { ...perch };
    let lean = 0;
    let wing: number | null = null;
    let squash = 0;
    let near = 1; // uzoqdan kelayotganda kichikroq
    if (t < LAND) {
      const from = { x: -200 * scale, y: height * 0.45 };
      const path = (k: number) => bezier(
        from,
        { x: width * 0.22, y: height * 0.22 },
        { x: perch.x - size * 1.3, y: perch.y - size * 0.8 },
        perch,
        k,
      );
      const p = 1 - (1 - clamp((t - TAKEOFF) / (LAND - TAKEOFF))) ** 1.6;
      const beat = (t - TAKEOFF) * Math.PI * 2 * BEATS;
      // suzib-suzib uchadi; qo‘nishga yaqin chayqalish so‘nadi
      const free = 1 - clamp((p - 0.8) / 0.2);
      at = path(p);
      at.y += (Math.sin(p * Math.PI * 3) * height * 0.07 + Math.cos(beat) * size * 0.025) * free;
      near = mix(0.5, 1, p);
      lean = -0.22 * Math.sin(Math.PI * p) - 0.18 * clamp((p - 0.6) / 0.4) * (1 - clamp((p - 0.92) / 0.08));
      wing = 0.12 + 0.88 * Math.cos(beat);
    } else {
      at.y += dip;
      squash = 0.17 * bounce(t - LAND);
      // tugma kutilayotganda — sabrsiz hakkalash
      if (waiting && !still) at.y -= Math.abs(Math.sin(waited * 4)) * size * 0.05;
    }
    const call = Math.max(pulse(t, CALL_1, 0.22), pulse(t, CALL_2, CALL_END - CALL_2));
    const blink = (t + waited) % 1.9 > 1.78 ? 0.1 : 1;
    const pose: Pose = { wing, beak: call, tilt: -0.2 * call + (waiting && !still ? Math.sin(waited * 2.2) * 0.09 : 0), eye: call > 0.5 ? 0.45 : blink };
    return { at, lean, squash, pose, scale: scale * near };
  }

  function drawBird(at: Point, scale: number, pose: Pose, lean = 0, squash = 0) {
    g.save();
    g.translate(at.x, at.y);
    g.rotate(lean);
    g.scale(scale * (1 + squash * 0.6), scale * (1 - squash));
    if (pose.wing !== null) drawTail(g); // uchayotganda dum gavda bilan birga
    drawParrot(g, pose);
    g.restore();
  }

  /** Tumshuqdan tarqaladigan ovoz to‘lqinlari. */
  function waves(at: Point, scale: number) {
    const from = { x: at.x + 118 * scale, y: at.y - 160 * scale };
    g.strokeStyle = '#ffffff';
    g.lineCap = 'round';
    for (const [start, length] of [[CALL_1, 0.35], [CALL_2, 0.5], [CALL_2 + 0.12, 0.45]]) {
      const p = (t - start) / length;
      if (p <= 0 || p >= 1) continue;
      g.globalAlpha = 1 - p;
      g.lineWidth = 7 * scale * (1 - p) + 1;
      g.beginPath();
      g.arc(from.x, from.y, (20 + 190 * easeOut(p)) * scale, -0.6, 0.6);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  // ---------- parchalar ----------

  /** Zarba nuqtasidan tarqalgan «o‘rgimchak to‘ri»: nurlar va halqalar. */
  function web(center: Point) {
    const spokes = 15;
    const unit = Math.max(0.6, Math.min(width, height) / 700);
    const far = Math.hypot(Math.max(center.x, width - center.x), Math.max(center.y, height - center.y));
    const radii = [0];
    for (let r = 55 * unit; radii.at(-1)! < far * 1.1; r *= 1.75) radii.push(r);
    const points = radii.map((r, j) => Array.from({ length: spokes }, (_, i) => {
      const angle = ((i + (random(i + 1) - 0.5) * 0.7 + (random(j * spokes + i) - 0.5) * 0.3) / spokes) * Math.PI * 2;
      const length = r * (0.82 + random(j * 57 + i * 13) * 0.36);
      return { x: center.x + Math.cos(angle) * length, y: center.y + Math.sin(angle) * length };
    }));
    return { points, spokes, far, radii };
  }

  function cracks(center: Point, progress: number) {
    const { points, spokes, far, radii } = web(center);
    const reach = far * easeOut(progress);
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 1.6;
    g.beginPath();
    for (let j = 1; j < points.length && radii[j - 1] < reach; j++) {
      const part = clamp((reach - radii[j - 1]) / (radii[j] - radii[j - 1]));
      for (let i = 0; i < spokes; i++) {
        const a = points[j - 1][i];
        const b = points[j][i];
        g.moveTo(a.x, a.y);
        g.lineTo(mix(a.x, b.x, part), mix(a.y, b.y, part));
        const next = points[j][(i + 1) % spokes];
        if (part === 1 && random(i * 7 + j) > 0.25) {
          g.moveTo(b.x, b.y);
          g.lineTo(next.x, next.y);
        }
      }
    }
    g.stroke();
  }

  function cut(center: Point): Shard[] {
    const { points, spokes, far } = web(center);
    const shards: Shard[] = [];
    const add = (...corners: Point[]) => {
      const xs = corners.map((p) => p.x);
      const ys = corners.map((p) => p.y);
      const x = Math.max(0, Math.floor(Math.min(...xs)));
      const y = Math.max(0, Math.floor(Math.min(...ys)));
      const box = { x, y, w: Math.min(width, Math.ceil(Math.max(...xs))) - x, h: Math.min(height, Math.ceil(Math.max(...ys))) - y };
      if (box.w <= 0 || box.h <= 0) return;
      const middle = { x: xs.reduce((a, b) => a + b) / corners.length, y: ys.reduce((a, b) => a + b) / corners.length };
      const dx = middle.x - center.x;
      const dy = middle.y - center.y;
      const distance = Math.hypot(dx, dy) || 1;
      const n = shards.length;
      const speed = 220 + random(n + 3) * 520;
      shards.push({
        points: corners,
        center: middle,
        velocity: { x: (dx / distance) * speed, y: (dy / distance) * speed - 180 * random(n + 5) },
        spin: (random(n + 7) - 0.5) * 9,
        tumble: 3 + random(n + 11) * 8,
        delay: (distance / far) * 0.22,
        box,
      });
    };
    for (let j = 1; j < points.length; j++) {
      for (let i = 0; i < spokes; i++) {
        const k = (i + 1) % spokes;
        if (j === 1) add(center, points[1][i], points[1][k]);
        else {
          add(points[j - 1][i], points[j][i], points[j][k]);
          add(points[j - 1][i], points[j][k], points[j - 1][k]);
        }
      }
    }
    return shards;
  }

  function shatter(view: Layout) {
    const center = { x: view.perch.x, y: view.perch.y };
    // to‘tisiz kadr: fon, dum, yozuv va yoriqlar — shu rasm bo‘laklarga bo‘linadi
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    scene(view, 0, null);
    cracks(center, 1);
    const image = document.createElement('canvas');
    image.width = canvas.width;
    image.height = canvas.height;
    image.getContext('2d')!.drawImage(canvas, 0, 0);
    broken = { image, shards: cut(center), from: view.perch, scale: view.scale };
    root.style.background = 'none';
    root.style.pointerEvents = 'none';
    sound.crash();
  }

  function fly() {
    const { image, shards, from, scale } = broken!;
    const u = t - SHATTER;
    g.clearRect(0, 0, width, height);

    for (const shard of shards) {
      const s = Math.max(0, u - shard.delay);
      const alpha = 1 - clamp((s - 0.45) / 0.4);
      if (!alpha) continue;
      const { center, box } = shard;
      g.save();
      g.globalAlpha = alpha;
      g.translate(center.x + shard.velocity.x * s, center.y + shard.velocity.y * s + 900 * s * s);
      g.rotate(shard.spin * s);
      g.scale(Math.cos(shard.tumble * s), 1);
      g.beginPath();
      for (const p of shard.points) g.lineTo(p.x - center.x, p.y - center.y);
      g.closePath();
      if (s) {
        g.strokeStyle = 'rgba(255,255,255,0.8)';
        g.lineWidth = 3;
        g.stroke();
      }
      g.clip();
      g.drawImage(
        image,
        box.x * ratio, box.y * ratio, box.w * ratio, box.h * ratio,
        box.x - center.x, box.y - center.y, box.w, box.h,
      );
      g.restore();
    }

    feathers(from, u, scale);

    // to‘ti sarlavhadagi logotip o‘rniga uchadi
    const logo = document.querySelector('.logo img')?.getBoundingClientRect();
    const end = logo?.width ? { x: logo.x + logo.width / 2, y: logo.y + logo.height / 2 } : { x: 28, y: 26 };
    const p = easeInOut(clamp(u / FLIGHT));
    const small = 30 / 320;
    const target = { x: end.x, y: end.y + 130 * small };
    const at = bezier(from, { x: from.x + 120, y: from.y - height * 0.35 }, { x: target.x + width * 0.25, y: target.y }, target, p);
    g.globalAlpha = 1 - clamp((p - 0.85) / 0.15);
    g.save();
    g.translate(at.x, at.y);
    const s = mix(scale, small, p);
    g.scale(s, s);
    // logotipga chapga qarab uchadi, qo‘nishda yana o‘ngga buriladi
    g.scale(p > 0.04 && p < 0.9 ? -1 : 1, 1);
    drawTail(g);
    drawParrot(g, { wing: p < 0.9 ? 0.12 + 0.88 * Math.cos(u * Math.PI * 2 * 4.5) : null, beak: 0, tilt: 0, eye: 1 });
    g.restore();
    g.globalAlpha = 1;
  }

  function feathers(from: Point, u: number, scale: number) {
    const colors = ['#20c997', '#ffffff', '#ffc531', '#ff8a3d', '#8ff0cb'];
    for (let i = 0; i < 26; i++) {
      const angle = random(i + 200) * Math.PI * 2;
      const speed = 90 + random(i + 300) * 330;
      const slow = (1 - Math.exp(-3 * u)) / 3;
      const alpha = 1 - clamp((u - 0.4) / 0.7);
      if (!alpha) continue;
      g.save();
      g.globalAlpha = alpha;
      g.translate(
        from.x + Math.cos(angle) * speed * slow * 2 + Math.sin(u * 7 + i) * 10,
        from.y - 60 * scale + Math.sin(angle) * speed * slow * 2 + 140 * u * u,
      );
      g.rotate(angle + u * (random(i + 400) - 0.5) * 12);
      g.fillStyle = colors[i % colors.length];
      g.beginPath();
      g.ellipse(0, 0, (16 + random(i + 500) * 18) * scale * 1.6, 6 * scale * 1.6, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }

  // ---------- kadr ----------

  function draw() {
    const view = layout();
    const dip = view.size * 0.09 * bounce(t - LAND);
    const shaking = t > CALL_2 ? clamp((t - CALL_2) / (SHATTER - CALL_2)) : 0;

    const b = bird(view, dip);
    g.clearRect(0, 0, width, height);
    g.save();
    g.translate((random(t * 91) - 0.5) * shaking * 14, (random(t * 53) - 0.5) * shaking * 14);
    scene(view, dip, b.pose.wing === null ? b.at : null);
    const spread = clamp((t - (CALL_2 + 0.1)) / (SHATTER - CALL_2 - 0.1));
    if (spread && !still) cracks({ x: view.perch.x, y: view.perch.y }, spread);
    if (still || t > TAKEOFF) drawBird(b.at, b.scale, b.pose, b.lean, b.squash);
    waves(b.at, b.scale);
    g.restore();
  }

  function tick(now: number) {
    frame = requestAnimationFrame(safeTick);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
    last = now;
    if (!fontReady && waitedReady < 1) {
      waitedReady += dt;
      return;
    }

    ratio = Math.min(2, devicePixelRatio || 1);
    width = innerWidth;
    height = innerHeight;
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    if (!broken && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w;
      canvas.height = h;
    }
    g.setTransform(ratio, 0, 0, ratio, 0, 0);

    const perched = t >= LAND + 0.2 && t < CALL_1;
    // uchishdan oldin brauzer ovozni ochishga ulgursin; ochilmasa — tugma kutiladi
    const starting = !still && !gated && t >= TAKEOFF && t < TAKEOFF + 0.1 && sound.blocked;
    if (starting && waitedSound >= WAIT_SOUND) {
      gated = true;
      waitedSound = 0;
    }
    const atGate = gated && t < LAND;
    waiting = (atGate || perched) && !pressed;
    invite.hidden = !waiting;
    // brauzer ovozni ochishga ulgursin, aks holda birinchi qichqiriq eshitilmaydi
    const unlocking = (atGate || perched) && pressed && sound.blocked && waitedSound < WAIT_SOUND;
    const holdForApp = !loaded && !broken && t >= SHATTER && waitedReady < WAIT_READY;
    if (waiting) waited += dt;
    else if (unlocking || (starting && !gated)) waitedSound += dt;
    else if (holdForApp) waitedReady += dt;
    else t += dt;

    // har bir pastga zarbda bitta pirillash — kadr kechiksa ham rasm bilan bir vaqtda
    const beat = Math.floor((t - TAKEOFF) * BEATS);
    if (!still && !waiting && !unlocking && !(starting && !gated) && t >= TAKEOFF && t < LAND && beat > flapped) {
      flapped = beat;
      const { at } = bird(layout(), 0);
      const close = clamp((t - TAKEOFF) / (LAND - TAKEOFF));
      // yaqinlashgan sari balandroq, ovoz qush turgan tomondan keladi
      sound.flap(1 / BEATS, mix(0.45, 1, close), Math.max(-1, Math.min(1, (at.x / width) * 2 - 1)));
    }

    if (called === 0 && t >= CALL_1) {
      called = 1;
      sound.squawk(0.2, 1150);
    }
    if (called === 1 && t >= CALL_2) {
      called = 2;
      sound.squawk(0.46, 980);
    }

    if (still) {
      draw();
      if (t >= CALL_END + 0.3 && loaded) {
        cancelAnimationFrame(frame);
        root.style.pointerEvents = 'none';
        root.animate({ opacity: [1, 0] }, { duration: 350, fill: 'forwards' }).finished.finally(finish);
      }
      return;
    }

    if (!broken && t >= SHATTER && !holdForApp) shatter(layout());
    if (broken) {
      fly();
      if (t >= SHATTER + FLIGHT) finish();
    } else draw();
  }

  function safeTick(now: number) {
    try {
      tick(now);
    } catch (e) {
      console.warn('Kirish animatsiyasi to‘xtadi', e);
      finish();
    }
  }
  frame = requestAnimationFrame(safeTick);

  // ---------- boshqaruv ----------

  function hurry() {
    sound.unlock();
    // tugma kutilayotganda bosish uchishni o‘tkazib yubormasin
    if (!waiting && t < LAND) t = LAND;
  }
  function press() {
    sound.unlock();
    pressed = true;
    invite.hidden = true;
  }
  root.addEventListener('pointerdown', hurry, { signal: abort.signal });
  invite.querySelector('button')!.addEventListener('click', press, { signal: abort.signal });
  // animatsiya paytida tugmalar ostidagi ilovaga o‘tmasin (Probel — ijro va h.k.)
  window.addEventListener('keydown', (e) => {
    if (broken || e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') finish();
    else if (waiting && (e.key === 'Enter' || e.key === ' ')) press();
    else hurry();
  }, { capture: true, signal: abort.signal });
}
