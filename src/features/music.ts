/**
 * O‘zimizning fon musiqalari: shu yerda sintez qilinadi — tashqi fayl ham,
 * birovning ohangi ham yo‘q. Har biri takrorlanadigan 8 takt.
 */
const SR = 48000;

export interface Style {
  id: string;
  label: string;
  bpm: number;
  /** har takt uchun akkord: nota raqamlari (MIDI) */
  chords: number[][];
  /** 16 ta sakkizlik-yarim (1/16) qadamdan iborat naqshlar: `x` — chalinadi */
  kick: string;
  snare: string;
  hat: string;
  bass: string;
  /** akkord notalari bo‘ylab arpejio naqshi: raqam — nota o‘rni */
  arp: string;
  pad: number;
  /** juft qadamlarning kechikishi (swing), qadam ulushida */
  swing?: number;
}

export const STYLES: readonly Style[] = [
  {
    id: 'tong', label: 'Tong (yengil)', bpm: 100, pad: 0.1,
    chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
    kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.', bass: 'x.....x.x.......', arp: '0.1.2.1.0.1.2.1.',
  },
  {
    id: 'shiddat', label: 'Shiddat (energik)', bpm: 128, pad: 0.06,
    chords: [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]],
    kick: 'x...x...x...x...', snare: '....x.......x..x', hat: '..x...x...x...x.', bass: 'x.x.x.x.x.x.x.x.', arp: '012.012.012.2121',
  },
  {
    id: 'sokin', label: 'Sokin (tinch)', bpm: 72, pad: 0.22,
    chords: [[53, 57, 60, 64], [57, 60, 64, 67], [50, 53, 57, 60], [55, 59, 62, 65]],
    kick: '................', snare: '................', hat: '................', bass: 'x...............', arp: '0...1...2...3...',
  },
  {
    id: 'bayram', label: 'Bayram (quvnoq)', bpm: 116, pad: 0.07,
    chords: [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]],
    kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: 'x..x..x.x..x..x.', arp: '2..12..02..1210.',
  },
  {
    id: 'oqshom', label: 'Oqshom (lo-fi)', bpm: 84, pad: 0.14, swing: 0.28,
    chords: [[50, 53, 57, 60], [55, 59, 62, 65], [48, 52, 55, 59], [57, 60, 64, 67]],
    kick: 'x......x..x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: 'x.......x.x.....', arp: '....3.2.....1.0.',
  },
];

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export const loopSeconds = (style: Style) => (8 * 4 * 60) / style.bpm;

/** 48 kHz mono */
export function renderMusic(style: Style): Float32Array {
  const step = 60 / style.bpm / 4;
  const length = Math.round(loopSeconds(style) * SR);
  const out = new Float32Array(length);
  let seed = 7;
  const noise = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2147483648) - 1;

  /** `at` soniyadan `seconds` davomida; oxiri aylanib boshiga qo‘shiladi: takrorlanganda uzilmaydi */
  const add = (at: number, seconds: number, gain: number, sample: (t: number) => number) => {
    const from = Math.round(at * SR);
    const count = Math.round(seconds * SR);
    for (let i = 0; i < count; i++) {
      const t = i / SR;
      // chetlarida shiqillamasin
      const edge = Math.min(1, i / 96, (count - i) / 480);
      out[(from + i) % length] += sample(t) * gain * edge;
    }
  };
  const kick = (at: number) => {
    let phase = 0;
    add(at, 0.22, 0.55, (t) => {
      phase += (48 + 110 * Math.exp(-t * 30)) / SR;
      return Math.sin(2 * Math.PI * phase) * Math.exp(-t * 14);
    });
  };
  const snare = (at: number) => add(at, 0.18, 0.24, (t) => (noise() * 0.8 + Math.sin(2 * Math.PI * 190 * t) * 0.5) * Math.exp(-t * 24));
  const hat = (at: number) => {
    let last = 0;
    add(at, 0.05, 0.11, (t) => {
      const v = noise();
      const high = v - last;
      last = v;
      return high * Math.exp(-t * 90);
    });
  };
  /** yumshoq arra: bir necha garmonika */
  const tone = (at: number, seconds: number, gain: number, midi: number, harmonics: number, decay: number) => {
    const f = hz(midi);
    add(at, seconds, gain, (t) => {
      let v = 0;
      for (let k = 1; k <= harmonics; k++) v += Math.sin(2 * Math.PI * f * k * t) / (k * (1 + (k - 1) * t * 3));
      return v * Math.exp(-t * decay) * Math.min(1, t * 200);
    });
  };

  for (let bar = 0; bar < 8; bar++) {
    const chord = style.chords[bar % style.chords.length];
    const start = bar * 16 * step;
    // fon akkordi: ikkita sal farqli sinus — kengroq eshitiladi
    for (const note of chord) {
      const f = hz(note);
      add(start, 16 * step, style.pad / chord.length * 2, (t) => (Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * f * 1.004 * t)) * 0.5
        * Math.min(1, t * 3, (16 * step - t) * 3));
    }
    for (let i = 0; i < 16; i++) {
      const at = start + i * step + (i % 4 === 2 ? (style.swing ?? 0) * step : 0);
      if (style.kick[i] === 'x') kick(at);
      if (style.snare[i] === 'x') snare(at);
      if (style.hat[i] === 'x') hat(at);
      if (style.bass[i] === 'x') tone(at, step * 2, 0.2, chord[0] - 24, 4, 5);
      const arp = style.arp[i];
      if (arp !== '.') tone(at, step * 3, 0.09, chord[Number(arp) % chord.length] + 12, 3, 9);
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] *= 0.85 / (peak || 1);
  return out;
}
