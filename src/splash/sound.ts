/** Kirish ovozlari Web Audio bilan yasaladi: tashqi fayl ham, litsenziya ham kerak emas. */

function noise(ctx: BaseAudioContext, seconds: number) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return new AudioBufferSourceNode(ctx, { buffer });
}

const gain = (ctx: BaseAudioContext, value: number) => new GainNode(ctx, { gain: value });
const bandpass = (ctx: BaseAudioContext, frequency: number, Q: number) =>
  new BiquadFilterNode(ctx, { type: 'bandpass', frequency, Q });

/**
 * To‘ti qichqirig‘i: tez ko‘tarilib tushadigan arrasimon ton, chastota va balandlikning
 * tez titrashi (xirillash) va ikki rezonans.
 */
export function squawk(ctx: BaseAudioContext, out: AudioNode, at: number, length: number, pitch: number) {
  const end = at + length;

  const envelope = gain(ctx, 0);
  envelope.gain.setValueAtTime(0, at);
  envelope.gain.linearRampToValueAtTime(1, at + 0.012);
  envelope.gain.setValueAtTime(1, at + length * 0.65);
  envelope.gain.exponentialRampToValueAtTime(0.001, end);
  envelope.connect(out);

  const rough = gain(ctx, 0.65);
  rough.connect(envelope);
  const tremble = new OscillatorNode(ctx, { type: 'square', frequency: 68 });
  tremble.connect(gain(ctx, 0.35)).connect(rough.gain);

  const shaper = new WaveShaperNode(ctx, {
    curve: Float32Array.from({ length: 257 }, (_, i) => Math.tanh(3.5 * (i / 128 - 1))),
  });
  shaper.connect(rough);

  const voice = new OscillatorNode(ctx, { type: 'sawtooth', frequency: pitch * 0.7 });
  voice.frequency.setValueAtTime(pitch * 0.7, at);
  voice.frequency.exponentialRampToValueAtTime(pitch * 1.35, at + length * 0.3);
  voice.frequency.exponentialRampToValueAtTime(pitch * 0.8, end);
  const wobble = new OscillatorNode(ctx, { frequency: 127 });
  wobble.connect(gain(ctx, pitch * 0.3)).connect(voice.frequency);

  const breath = noise(ctx, length);
  breath.connect(bandpass(ctx, 3200, 1.5)).connect(gain(ctx, 0.5)).connect(shaper);

  for (const [frequency, level] of [[1700, 1], [3300, 0.8]] as const) {
    voice.connect(bandpass(ctx, frequency, 2.2)).connect(gain(ctx, level)).connect(shaper);
  }

  for (const source of [voice, wobble, tremble, breath]) {
    source.start(at);
    source.stop(end);
  }
}

/**
 * Bitta qanot qoqishi (`period` soniya): pastga zarbda havoning «pof» etishi va patlar
 * shitiri, tepaga qaytishda sekinroq shitir. `pan`: −1 chapda … 1 o‘ngda.
 */
export function flap(ctx: BaseAudioContext, out: AudioNode, at: number, period: number, level: number, pan: number) {
  const place = new StereoPannerNode(ctx, { pan });
  place.connect(out);
  // har bir qoqish biroz boshqacha, aks holda mashinadek eshitiladi
  const vary = () => 0.85 + Math.random() * 0.3;

  const puff = (from: number, length: number, filter: BiquadFilterNode, volume: number) => {
    const envelope = gain(ctx, 0);
    envelope.gain.setValueAtTime(0, from);
    envelope.gain.linearRampToValueAtTime(volume * level * vary(), from + length * 0.3);
    envelope.gain.exponentialRampToValueAtTime(0.001, from + length);
    const source = noise(ctx, length);
    source.connect(filter).connect(envelope).connect(place);
    source.start(from);
  };

  const air = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1100 * vary(), Q: 1.2 });
  air.frequency.setValueAtTime(air.frequency.value, at);
  air.frequency.exponentialRampToValueAtTime(220, at + period * 0.5);
  puff(at, period * 0.55, air, 2.4);
  puff(at + period * 0.06, period * 0.4, bandpass(ctx, 2600 * vary(), 0.9), 1.1);
  puff(at + period * 0.55, period * 0.35, bandpass(ctx, 4200 * vary(), 1.4), 0.5);
}

/** Shisha parchalanishi: qisqa shovqin va turli balandlikdagi jaranglar. */
export function crash(ctx: BaseAudioContext, out: AudioNode, at: number) {
  const hiss = noise(ctx, 0.5);
  const fade = gain(ctx, 0.5);
  fade.gain.setValueAtTime(0.5, at);
  fade.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
  hiss.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 2500 })).connect(fade).connect(out);
  hiss.start(at);

  for (let i = 0; i < 22; i++) {
    const from = at + Math.random() ** 2 * 0.55;
    const ping = new OscillatorNode(ctx, { frequency: 2200 + Math.random() * 5200 });
    const ring = gain(ctx, 0);
    ring.gain.setValueAtTime(0.16, from);
    ring.gain.exponentialRampToValueAtTime(0.001, from + 0.07 + Math.random() * 0.18);
    ping.connect(ring).connect(out);
    ping.start(from);
    ping.stop(from + 0.3);
  }
}

export function createSound() {
  let ctx: AudioContext | null = null;
  let out: AudioNode | null = null;
  try {
    ctx = new AudioContext();
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -10, ratio: 12, attack: 0.002, release: 0.1 });
    limiter.connect(ctx.destination);
    out = gain(ctx, 0.35);
    out.connect(limiter);
  } catch {
    ctx = null; // ovoz qurilmasi yo‘q — animatsiya ovozsiz o‘tadi
  }
  const unlock = () => void ctx?.resume().catch(() => {});
  unlock();
  // to‘xtab turgan kontekstga rejalashtirilgan ovoz keyinroq, bevaqt chalinadi — shuning uchun tekshiriladi
  const play = (sound: (ctx: AudioContext, out: AudioNode) => void) => {
    if (ctx?.state === 'running') sound(ctx, out!);
  };

  return {
    /** brauzer foydalanuvchi bosmaguncha ovozni to‘sib turibdi */
    get blocked() {
      return !!ctx && ctx.state !== 'running';
    },
    unlock,
    flap: (period: number, level: number, pan: number) => play((c, o) => flap(c, o, c.currentTime + 0.01, period, level, pan)),
    squawk: (length: number, pitch: number) => play((c, o) => squawk(c, o, c.currentTime + 0.01, length, pitch)),
    crash: () => play((c, o) => crash(c, o, c.currentTime + 0.01)),
    close: () => void setTimeout(() => void ctx?.close().catch(() => {}), 1200),
  };
}
