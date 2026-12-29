/** Ilova: holat, fayllar, ijro, panellar va eksport. */
import { loadAdFonts } from '../ad/overlay';
import { mixAudio, musicCurve, CURVE_STEP } from '../ad/music';
import { autoKeyframes, emphasisSpans } from '../anim/auto';
import type { FramingMode } from '../anim/frame';
import { defaultMotion, Motion, MOTION_ITEMS } from '../anim/motion';
import { makePose, neutralPose, PARAMS, poseAt, PRESETS, type Keyframe, type ParamId, type Pose } from '../anim/pose';
import { exportMp4, exportProblem } from '../export/mp4';
import { createScene, type Scene } from '../export/scene';
import { drawTestFace, testPoints } from '../face/testFace';
import { GROUPS, makeTemplate, TEMPLATE, type GroupId } from '../face/template';
import { align } from '../speech/align';
import { analyze, mixToMono, type Analysis } from '../speech/audio';
import { stretch } from '../speech/stretch';
import { encodeWav, synthesize } from '../speech/testVoice';
import { parseText, type Word } from '../speech/uzbek';
import { parseProject, serialize } from '../state/project';
import { emptyState, Store, type Asset } from '../state/store';
import { applyAdField, buildAdPanel, syncAdPanel } from './adPanel';
import { Layout, STEPS, type Step } from './layout';
import { Stage, type StageMode } from './stage';
import { TeethPanel } from './teethPanel';
import { loadTeeth } from '../mouth/teeth';
import { Timeline } from './timeline';

/** Sahna va vaqt chizig‘i ilovadan foydalanadigan qism. */
export interface Session {
  store: Store;
  source: HTMLCanvasElement;
  motion: Motion;
  analysis: Analysis | null;
  readonly safeZones: boolean;
  readonly duration: number;
  readonly playhead: number;
  /** telefon joylashuvi */
  readonly compact: boolean;
  redraw(): void;
  seek(t: number): void;
  toast(message: string, error?: boolean): void;
  quickHint(message: string | null): void;
  meshWarnings(warnings: string[]): void;
}

const MAX_IMAGE = 2048;
const SAMPLE_TEXT = 'Assalomu alaykum! Men rico-ai namunaviy yuziman. Bugun o‘zbek tilida gapirishni ko‘rsataman. Juda qiziq, shunday emasmi?';

interface Decoded {
  buffer: AudioBuffer;
  analysis: Analysis;
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const readDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(new Error('Faylni o‘qib bo‘lmadi.'));
  reader.readAsDataURL(blob);
});

/** fetch ishlatilmaydi: data: manzil qo‘lda o‘giriladi. */
function dataUrlBytes(url: string): ArrayBuffer {
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export class App implements Session {
  store = new Store();
  source = document.createElement('canvas');
  motion = new Motion(1);
  analysis: Analysis | null = null;
  audioBuffer: AudioBuffer | null = null;
  musicBuffer: AudioBuffer | null = null;
  safeZones = false;
  playhead = 0;
  playing = false;
  stage: Stage;
  timeline: Timeline;

  private audioCtx: AudioContext | null = null;
  private player: AudioBufferSourceNode | null = null;
  private musicPlayer: AudioBufferSourceNode | null = null;
  private musicCache = new WeakMap<Asset, Promise<AudioBuffer>>();
  private loadedMusic: Asset | null = null;
  private startedAt = 0;
  private startedFrom = 0;
  private dirty = true;
  private decodeCache = new WeakMap<Asset, Promise<Decoded>>();
  private loadedImage: Asset | null = null;
  private loadedAudio: Asset | null = null;
  private syncToken = 0;
  private assetsReady: Promise<void> = Promise.resolve();
  private abort: AbortController | null = null;
  private resultUrl = '';
  private resultFile: File | null = null;
  private layout?: Layout;
  private scrubbing = false;
  private toastTimer = 0;
  /** oxirgi "ko‘rinish" qadami — "Nuqtalar"dan qaytganda shu ochiladi */
  private lastStep: Step = 'voice';
  /** yuklangan rasmga qo‘yilgan dastlabki andoza: undan farq qilsa nuqtalar moslangan */
  private templatePoints = '';
  private resultOpen = false;
  /** ijro: sekin (0.5×) va takrorlash */
  slow = false;
  looping = false;
  private rate = 1;
  private slowCache: { from: AudioBuffer; buffer: AudioBuffer } | null = null;
  /** klaviatura bilan yurilyaptimi (Tab) — Probel tugmani bosadi; aks holda ijro */
  private keyboardNav = false;

  constructor() {
    this.stage = new Stage($('#stage'), this);
    this.timeline = new Timeline($('#timeline'), $('#inspector'), this);
    this.buildPanels();
    new TeethPanel($('.panel[data-panel="face"]'), this);
    this.bind();
    this.layout = new Layout(() => {
      this.stage.fit();
      this.timeline.fit();
    });
    this.store.subscribe(() => this.onState());
    this.goStep('image');
    this.onState();
    const loop = () => {
      requestAnimationFrame(loop);
      if (this.playing) this.tick();
      if (!this.dirty) return;
      this.dirty = false;
      this.draw();
    };
    requestAnimationFrame(loop);
  }

  get duration(): number {
    if (this.audioBuffer) return this.audioBuffer.duration;
    const { phones, keyframes } = this.store.state;
    return Math.max(5, (phones.at(-1)?.end ?? 0) + 0.5, ...keyframes.map((k) => k.t + k.transition + 1));
  }

  get compact() {
    return this.layout?.mobile === true;
  }

  get step(): Step {
    return this.layout?.step ?? 'image';
  }

  redraw() {
    this.dirty = true;
  }

  // ---------- Holat ----------

  private onState() {
    this.assetsReady = this.syncAssets();
    const s = this.store.state;
    const text = $<HTMLTextAreaElement>('#text');
    if (text !== document.activeElement) text.value = s.text;
    $<HTMLSelectElement>('#framing').value = s.framing;
    $<HTMLInputElement>('#ring').value = String(s.ring);
    $('#ringOut').textContent = s.ring.toFixed(2);
    for (const m of MOTION_ITEMS) {
      const input = $<HTMLInputElement>(`#motions [data-motion="${m.id}"]`);
      input.value = String(s.motion[m.id]);
      input.parentElement!.querySelector('output')!.textContent = s.motion[m.id].toFixed(1);
    }
    syncAdPanel($('#adPanel'), s.ad, this.stage.chin);
    $<HTMLButtonElement>('[data-cmd="musicRemove"]').disabled = !s.music;
    $('#musicInfo').textContent = s.music ? s.music.name : 'Musiqa tanlanmagan';
    this.syncSteps();
    $<HTMLButtonElement>('[data-cmd="undo"]').disabled = !this.store.canUndo;
    $<HTMLButtonElement>('[data-cmd="redo"]').disabled = !this.store.canRedo;
    this.speechInfo();
    this.exportState();
    this.redraw();
  }

  /** Rasm yoki ovoz almashganda (yuklash, bekor qilish, loyiha ochish) qayta o‘qiydi. */
  private async syncAssets(): Promise<void> {
    const { image, audio, music } = this.store.state;
    const token = ++this.syncToken;
    try {
      if (image !== this.loadedImage) {
        if (image) {
          const img = new Image();
          img.src = image.dataUrl;
          await img.decode();
          if (token !== this.syncToken) return;
          this.source.width = img.naturalWidth;
          this.source.height = img.naturalHeight;
          this.source.getContext('2d', { willReadFrequently: true })!.drawImage(img, 0, 0);
          this.stage.setImage();
        }
        this.loadedImage = image;
        // ruxsat har bir rasm uchun alohida tasdiqlanadi
        $<HTMLInputElement>('#consent').checked = false;
        this.clearResult();
      }
      if (audio !== this.loadedAudio) {
        this.pause();
        const decoded = audio ? await this.decode(audio) : null;
        if (token !== this.syncToken) return;
        this.loadedAudio = audio;
        this.audioBuffer = decoded?.buffer ?? null;
        this.analysis = decoded?.analysis ?? null;
        this.playhead = Math.min(this.playhead, this.duration);
        this.timeline.fit();
        this.clearResult();
      }
      if (music !== this.loadedMusic) {
        this.pause();
        const buffer = music ? await this.decodeMusic(music) : null;
        if (token !== this.syncToken) return;
        this.loadedMusic = music;
        this.musicBuffer = buffer;
      }
    } catch (e) {
      this.fail(e);
    }
    $('#empty').hidden = !!this.store.state.image;
    this.fileInfo();
    this.syncSteps();
    this.speechInfo();
    this.exportState();
    this.redraw();
  }

  /** Rasm va ovoz qadamidagi fayl nomlari; bor bo‘lsa tugma "almashtirish"ga aylanadi. */
  private fileInfo() {
    const { image, audio } = this.store.state;
    const imageBtn = $('#imageBtn');
    imageBtn.textContent = image ? 'Boshqa rasm tanlash' : 'Rasm yuklash';
    imageBtn.classList.toggle('accent', !image);
    $('#imageInfo').textContent = image ? `✓ ${image.name} · ${this.source.width}×${this.source.height}` : '';
    const audioBtn = $('#audioBtn');
    audioBtn.textContent = audio ? 'Boshqa ovoz tanlash' : 'Ovoz yuklash';
    audioBtn.classList.toggle('accent', !audio);
    $('#audioInfo').textContent = audio && this.audioBuffer ? `✓ ${audio.name} · ${this.audioBuffer.duration.toFixed(1)} s` : '';
  }

  /** Qadamlar qatori: joriysi, bajarilganlari va keyingi tavsiya etilgani. */
  private syncSteps() {
    const s = this.store.state;
    const done: Record<Step, boolean> = {
      image: !!s.image,
      voice: !!s.audio && s.phones.length > 0,
      points: !!s.image && JSON.stringify(s.points) !== this.templatePoints,
      animate: s.keyframes.length > 0,
      export: !!this.resultUrl,
    };
    const next = (['image', 'points', 'voice', 'export'] as const).find((id) => !done[id]);
    for (const b of document.querySelectorAll<HTMLElement>('#steps [data-step]')) {
      const id = b.dataset.step as Step;
      b.classList.toggle('done', done[id]);
      b.classList.toggle('next', id === next && id !== this.step);
      b.classList.toggle('on', id === this.step);
      if (id === this.step) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    }
  }

  private context(): AudioContext {
    if (!this.audioCtx) {
      // iPhone’da "jim" tugmasi yoqilgan bo‘lsa ham ovoz eshitilsin
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'playback';
      this.audioCtx = new AudioContext();
    }
    return this.audioCtx;
  }

  private decode(asset: Asset): Promise<Decoded> {
    let job = this.decodeCache.get(asset);
    if (!job) {
      job = this.context().decodeAudioData(dataUrlBytes(asset.dataUrl)).then((buffer) => {
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
        return { buffer, analysis: analyze(mixToMono(channels), buffer.sampleRate) };
      }, () => {
        throw new Error('Bu ovoz faylini brauzer o‘qiy olmadi (WAV, MP3, M4A yoki OGG sinab ko‘ring).');
      });
      this.decodeCache.set(asset, job);
    }
    return job;
  }

  private decodeMusic(asset: Asset): Promise<AudioBuffer> {
    let job = this.musicCache.get(asset);
    if (!job) {
      job = this.context().decodeAudioData(dataUrlBytes(asset.dataUrl)).catch(() => {
        throw new Error('Bu musiqa faylini brauzer o‘qiy olmadi (WAV, MP3, M4A yoki OGG sinab ko‘ring).');
      });
      this.musicCache.set(asset, job);
    }
    return job;
  }

  // ---------- Fayllar ----------

  async loadMusic(file: File) {
    if (file.size > 30 * 1024 * 1024) throw new Error('Musiqa fayli 30 MB dan katta.');
    const asset: Asset = { name: file.name, dataUrl: await readDataUrl(file) };
    if (!/^data:(audio|video)\//.test(asset.dataUrl)) {
      asset.dataUrl = asset.dataUrl.replace(/^data:[^;,]*/, 'data:audio/mpeg');
    }
    await this.decodeMusic(asset);
    this.store.state.music = asset;
    this.store.commit();
    await this.assetsReady;
    this.toast('Musiqa qo‘shildi — nutq paytida pasayadi.');
  }

  /** Musiqa balandligi vaqt bo‘yicha (ko‘rish va eksportda bir xil). */
  private musicGain(): Float32Array {
    const { phones, ad } = this.store.state;
    const segments = this.analysis?.segments.length
      ? this.analysis.segments
      : phones.map((p): [number, number] => [p.start, p.end]);
    return musicCurve(segments, this.duration, ad.music);
  }

  async loadImage(file: File) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('PNG, JPG yoki WEBP rasm tanlang.');
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_IMAGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > 4_000_000) dataUrl = canvas.toDataURL('image/jpeg', 0.95);

    const state = this.store.state;
    state.image = { name: file.name, dataUrl };
    state.points = makeTemplate(canvas.width / 2, canvas.height * 0.42, Math.min(canvas.width, canvas.height) * 0.2);
    this.templatePoints = JSON.stringify(state.points);
    this.store.commit();
    await this.assetsReady;
    this.goStep('points');
    this.stage.startQuickFit();
  }

  async loadAudio(file: File) {
    if (file.size > 60 * 1024 * 1024) throw new Error('Ovoz fayli 60 MB dan katta.');
    const asset: Asset = { name: file.name, dataUrl: await readDataUrl(file) };
    if (!/^data:(audio|video)\//.test(asset.dataUrl)) {
      asset.dataUrl = asset.dataUrl.replace(/^data:[^;,]*/, 'data:audio/mpeg');
    }
    const decoded = await this.decode(asset);
    if (decoded.buffer.duration > 600) throw new Error('Ovoz 10 daqiqadan uzun.');
    const state = this.store.state;
    state.audio = asset;
    state.phones = [];
    state.words = [];
    this.playhead = 0;
    this.store.commit();
    await this.assetsReady;
    if (state.text.trim()) this.computeTiming();
    if (this.step !== 'voice') this.goStep('voice');
    this.toast(`Ovoz yuklandi: ${decoded.buffer.duration.toFixed(1)} s`);
  }

  async loadSample() {
    this.pause();
    const canvas = document.createElement('canvas');
    drawTestFace(canvas);
    const voice = synthesize(SAMPLE_TEXT);
    const wav = new Blob([encodeWav(voice.samples, voice.sampleRate)], { type: 'audio/wav' });
    const audio: Asset = { name: 'namuna.wav', dataUrl: await readDataUrl(wav) };
    await this.decode(audio);
    const state = this.store.state;
    Object.assign(state, emptyState(), {
      image: { name: 'sinov-yuzi.png', dataUrl: canvas.toDataURL('image/png') },
      audio, points: testPoints(), text: SAMPLE_TEXT, motion: defaultMotion(),
    });
    this.playhead = 0;
    this.store.commit();
    await this.assetsReady;
    this.computeTiming();
    const at = (word: string) => {
      const i = state.words.findIndex((w) => w.text.toLowerCase().startsWith(word));
      return this.store.state.phones.find((p) => p.word === i)?.start ?? 0;
    };
    const key = (id: number, t: number, preset: (typeof PRESETS)[number]['id']): Keyframe => ({
      id, t, preset, values: makePose(PRESETS.find((p) => p.id === preset)!.values), transition: 0.35,
    });
    this.store.state.keyframes = [
      key(1, 0.05, 'tabassum'), key(2, Math.max(0, at('bugun') - 0.15), 'oddiy'),
      key(3, Math.max(0, at('juda') - 0.2), 'xursand'), key(4, Math.max(0, at('shunday') - 0.1), 'hayron'),
    ];
    this.templatePoints = '';
    this.store.commit();
    this.timeline.fit();
    this.goStep('animate');
  }

  save() {
    if (!this.store.state.image) return this.toast('Saqlash uchun avval rasm yuklang.', true);
    const url = URL.createObjectURL(new Blob([serialize(this.store.state)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rico-loyiha.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async openProject(file: File) {
    const state = parseProject(await file.text());
    if (state.audio) await this.decode(state.audio);
    this.pause();
    this.playhead = 0;
    this.loadedImage = null;
    this.templatePoints = '';
    this.store.reset(state);
    await this.assetsReady;
    this.timeline.selected = null;
    this.timeline.fit();
    this.goStep(state.image ? 'animate' : 'image');
    this.toast('Loyiha ochildi.');
  }

  // ---------- Nutq ----------

  computeTiming() {
    const state = this.store.state;
    const words = parseText(state.text);
    if (!words.length) return this.toast('Avval matn yozing.', true);
    const result = align(words, this.analysis ?? estimate(words));
    state.phones = result.phones;
    state.words = result.words;
    this.timeline.selected = null;
    this.store.commit();
    if (!this.analysis) this.toast('Ovoz yo‘q — vaqt taxminiy hisoblandi.');
  }

  private speechInfo() {
    const { phones, words, text } = this.store.state;
    const parts: string[] = [];
    if (phones.length) parts.push(`${words.length} so‘z, ${phones.length} tovush`);
    if (this.analysis) parts.push(`ovozda ${this.analysis.segments.length} ta bo‘lak`);
    if (/[\u0400-\u04FF]/.test(text)) parts.push('Diqqat: kirill harflari o‘qilmaydi');
    $('#speechInfo').textContent = parts.join(' · ');
  }

  // ---------- Ijro ----------

  play() {
    if (this.playing) return;
    if (this.playhead >= this.duration - 0.05) this.playhead = 0;
    const ctx = this.context();
    void ctx.resume();
    this.rate = this.slow ? 0.5 : 1;
    this.startedFrom = this.playhead;
    this.startedAt = ctx.currentTime;
    if (this.audioBuffer) {
      this.player = ctx.createBufferSource();
      this.player.buffer = this.slow ? this.slowAudio(this.audioBuffer) : this.audioBuffer;
      this.player.connect(ctx.destination);
      this.player.start(0, this.playhead / this.rate);
    }
    const left = this.duration - this.playhead;
    // sekin ijroda fon musiqasi chalinmaydi — faqat nutq va lablar
    if (this.musicBuffer && !this.slow && left > CURVE_STEP * 2) {
      const gain = ctx.createGain();
      gain.gain.setValueCurveAtTime(this.musicGain().slice(Math.floor(this.playhead / CURVE_STEP)), ctx.currentTime, left);
      this.musicPlayer = ctx.createBufferSource();
      this.musicPlayer.buffer = this.musicBuffer;
      this.musicPlayer.loop = true;
      this.musicPlayer.connect(gain).connect(ctx.destination);
      this.musicPlayer.start(0, this.playhead % this.musicBuffer.duration);
    }
    this.playing = true;
    if (this.stage.mode !== 'preview') this.setMode('preview');
    $('#play').textContent = '❚❚';
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.player?.stop();
    this.player?.disconnect();
    this.player = null;
    this.musicPlayer?.stop();
    this.musicPlayer?.disconnect();
    this.musicPlayer = null;
    $('#play').textContent = '▶';
    this.redraw();
  }

  private tick() {
    const ctx = this.context();
    const latency = ctx.outputLatency || 0;
    this.playhead = this.startedFrom + Math.max(0, ctx.currentTime - this.startedAt - latency) * this.rate;
    if (this.playhead >= this.duration) {
      this.pause();
      this.playhead = this.looping ? 0 : this.duration;
      if (this.looping) this.play();
    }
    this.timeline.follow(this.playhead);
    this.dirty = true;
  }

  /** Tonni saqlab ikki marta sekinlashtirilgan nusxa (bir marta hisoblanadi). */
  private slowAudio(from: AudioBuffer): AudioBuffer {
    if (this.slowCache?.from !== from) {
      const channels = Array.from({ length: from.numberOfChannels }, (_, i) => from.getChannelData(i));
      const data = stretch(mixToMono(channels), from.sampleRate, 0.5);
      const buffer = this.context().createBuffer(1, data.length, from.sampleRate);
      buffer.copyToChannel(data, 0);
      this.slowCache = { from, buffer };
    }
    return this.slowCache.buffer;
  }

  private toggle(button: string, on: boolean) {
    const el = $(button);
    el.setAttribute('aria-pressed', String(on));
    el.classList.toggle('on', on);
  }

  seek(t: number) {
    const was = this.playing;
    this.pause();
    this.playhead = Math.min(this.duration, Math.max(0, t));
    if (was) this.play();
    this.redraw();
  }

  private draw() {
    try {
      this.stage.render(this.playhead);
    } catch (e) {
      this.fail(e);
    }
    this.timeline.render(this.playhead);
    $('#clock').textContent = `${this.playhead.toFixed(2)} / ${this.duration.toFixed(2)}`;
    if (!this.playing) this.syncSliders();
    const scrub = $<HTMLInputElement>('#scrub');
    if (!this.scrubbing) {
      scrub.max = String(this.duration);
      scrub.value = String(this.playhead);
    }
    const point = TEMPLATE[this.stage.selected];
    $('#selectedPoint').textContent = point
      ? `Tanlangan: ${GROUPS.find((g) => g.id === point.group)!.label}`
      : 'Nuqta tanlanmagan';
  }

  // ---------- Mimika ----------

  /** Slayderlar tahrirlaydigan holat: joriy vaqtdagi kalit kadr yoki asosiy holat. */
  private activeKey(): Keyframe | undefined {
    return [...this.store.state.keyframes].sort((a, b) => a.t - b.t).filter((k) => k.t <= this.playhead + 1e-6).at(-1);
  }

  private targetPose(): Pose {
    const key = this.activeKey();
    if (key) delete key.auto; // qo‘lda tahrirlandi
    return key?.values ?? this.store.state.base;
  }

  /** ★ so‘zlar va boshi/oxiri bo‘yicha tahrirlanadigan mimika holatlarini yaratadi. */
  autoFace() {
    const state = this.store.state;
    if (!state.phones.length) return this.toast('Avval "Ovoz" qadamida matn yozib, vaqtni hisoblang.', true);
    state.keyframes = autoKeyframes(state.base, state.keyframes, state.phones, state.words, this.duration);
    // qosh va irg‘ash endi kadrlarda — avtomatik harakatdagisi ikki marta qo‘shilmasin
    state.motion.nod = 0;
    state.motion.brow = 0;
    this.timeline.selected = null;
    this.setMode('preview');
    this.store.commit();
    const stars = emphasisSpans(state.phones, state.words).length;
    this.toast(stars
      ? `Avto mimika: ${stars} ta urg‘u va boshi/oxirida tabassum. Vaqt chizig‘ida tahrirlang.`
      : 'Tabassum qo‘shildi. Qosh va bosh harakati uchun vaqt chizig‘ida so‘zni bosib ★ qo‘ying va qayta bosing.');
  }

  private syncSliders() {
    const key = this.activeKey();
    const values = key?.values ?? this.store.state.base;
    $('#target').textContent = key
      ? `Tahrirlanyapti: ${key.t.toFixed(2)} s dagi holat`
      : 'Tahrirlanyapti: asosiy holat (birinchi holatgacha)';
    for (const p of PARAMS) {
      const input = $<HTMLInputElement>(`#sliders [data-param="${p.id}"]`);
      if (input !== document.activeElement) input.value = String(values[p.id]);
      input.parentElement!.querySelector('output')!.textContent = values[p.id].toFixed(2);
    }
  }

  applyPreset(id: (typeof PRESETS)[number]['id']) {
    const preset = PRESETS.find((p) => p.id === id)!;
    const key = this.activeKey();
    if (key) {
      key.preset = id;
      key.values = makePose(preset.values);
      delete key.auto;
    } else this.store.state.base = makePose(preset.values);
    this.setMode('preview');
    this.store.commit();
  }

  addKeyframe() {
    const state = this.store.state;
    const t = Math.round(this.playhead * 100) / 100;
    let key = state.keyframes.find((k) => Math.abs(k.t - t) < 0.05);
    if (!key) {
      key = {
        id: state.keyframes.reduce((m, k) => Math.max(m, k.id), 0) + 1,
        t, preset: 'oddiy', values: poseAt(t, state.base, state.keyframes), transition: 0.35,
      };
      state.keyframes.push(key);
      state.keyframes.sort((a, b) => a.t - b.t);
    }
    this.timeline.selected = { type: 'key', id: key.id };
    this.seek(key.t + key.transition);
    this.setMode('preview');
    this.store.commit();
    this.toast('Holat qo‘shildi — tayyor holat tanlang yoki slayderlarni suring.');
  }

  private resetPose() {
    const key = this.activeKey();
    if (key) {
      key.values = neutralPose();
      key.preset = 'oddiy';
      delete key.auto;
    } else this.store.state.base = neutralPose();
    this.store.commit();
  }

  // ---------- Ko‘rinish ----------

  /** Markaziy oyna rejimi; kerak bo‘lsa mos qadamga o‘tiladi. */
  setMode(mode: StageMode) {
    const step = STEPS.find((s) => s.id === this.step)!;
    if (step.mode !== mode) return this.goStep(mode === 'edit' ? 'points' : this.lastStep);
    this.stage.setMode(mode);
    this.redraw();
  }

  goStep(step: Step) {
    const def = STEPS.find((s) => s.id === step)!;
    const layout = this.layout!;
    if (def.mode === 'preview') this.lastStep = step;
    layout.setStep(step);
    this.stage.setMode(def.mode);
    if (def.mode === 'edit') this.pause();
    // nuqtalardan boshqa joyda chap panel yopiq — oyna kengayadi
    this.stage.fit();
    this.syncSteps();
    this.resultView();
    this.redraw();
  }

  /** Tayyor video "Eksport" qadamida markazda katta ko‘rinadi. */
  private resultView() {
    const show = !!this.resultUrl && this.resultOpen && this.step === 'export';
    $('#result').hidden = !show;
    $('#openResult').hidden = !this.resultUrl || show;
    document.body.classList.toggle('result', show);
  }

  private selectPanel(name: string) {
    const layout = this.layout!;
    // telefonda ochiq bo‘limni qayta bosish uni yig‘adi — rasmga joy ochiladi
    if (layout.mobile && layout.panel === name) {
      document.body.classList.toggle('collapsed');
      return;
    }
    layout.show(name);
    this.redraw();
  }

  quickHint(message: string | null) {
    const el = $('#quickHint');
    el.hidden = !message;
    el.querySelector('span')!.textContent = message ?? '';
  }

  meshWarnings(warnings: string[]) {
    const el = $('#warnings');
    el.hidden = !warnings.length;
    el.textContent = warnings.join(' ');
  }

  toast(message: string, error = false) {
    const el = $('#toast');
    el.textContent = message;
    el.className = error ? 'on error' : 'on';
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (el.className = ''), error ? 6000 : 3200);
  }

  private fail(e: unknown) {
    console.error(e);
    this.toast(e instanceof Error ? e.message : String(e), true);
  }

  // ---------- Eksport ----------

  private exportState() {
    const s = this.store.state;
    const consent = $<HTMLInputElement>('#consent').checked;
    const why = !s.image ? 'Avval rasm yuklang.' : !s.audio ? 'Avval ovoz yuklang.' : !consent ? 'Ruxsat belgisini qo‘ying.' : '';
    $<HTMLButtonElement>('#exportBtn').disabled = !!why || !!this.abort;
    $('#exportWhy').textContent = why;
  }

  private clearResult() {
    if (this.resultUrl) URL.revokeObjectURL(this.resultUrl);
    this.resultUrl = '';
    this.resultFile = null;
    this.resultOpen = false;
    this.resultView();
    this.syncSteps();
  }

  async export(): Promise<Blob | null> {
    await this.assetsReady;
    if (this.abort || !$<HTMLInputElement>('#consent').checked) return null;
    const audio = this.audioBuffer;
    if (!this.store.state.image || !audio) return null;
    this.pause();
    this.clearResult();
    this.abort = new AbortController();
    this.exportState();

    // eksport davomidagi tahrirlar videoga ta’sir qilmasligi uchun nusxa
    const { image: _image, audio: _audio, music: _music, ...edit } = this.store.state;
    const state = structuredClone(edit);
    const analysis = this.analysis;
    const source = document.createElement('canvas');
    source.width = this.source.width;
    source.height = this.source.height;
    source.getContext('2d', { willReadFrequently: true })!.drawImage(this.source, 0, 0);

    const curve = this.musicBuffer ? this.musicGain() : null;
    const music = this.musicBuffer;
    const length = this.duration;

    const bar = $<HTMLProgressElement>('#progress progress');
    const label = $('#progress span');
    $('#progress').hidden = false;
    bar.value = 0;
    label.textContent = 'Tayyorlanmoqda…';
    let scene: Scene | null = null;
    // eksport davomida telefon ekrani o‘chib qolmasin
    const lock = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      await loadAdFonts(state.ad);
      await loadTeeth(state.teeth.gender); // tish va til rasmlari (createScene sinxron)
      const sound = music && curve ? await mixAudio(audio, music, curve) : audio;
      if (this.abort.signal.aborted) throw new DOMException('Eksport to‘xtatildi.', 'AbortError');
      scene = createScene(source, state, this.motion, analysis, length);
      const started = performance.now();
      const blob = await exportMp4({
        audio: sound,
        canvas: scene.canvas,
        signal: this.abort.signal,
        drawFrame: scene.draw,
        onProgress: (done, total) => {
          bar.value = done / total;
          label.textContent = `${Math.floor((done / total) * 100)}% · ${done} / ${total} kadr`;
        },
      });
      this.resultUrl = URL.createObjectURL(blob);
      $<HTMLVideoElement>('#result video').src = this.resultUrl;
      $<HTMLAnchorElement>('#result a').href = this.resultUrl;
      this.resultFile = new File([blob], 'rico-ai.mp4', { type: 'video/mp4' });
      $('#share').hidden = !navigator.canShare?.({ files: [this.resultFile] });
      $('#resultInfo').textContent = `1080×1920 · 30 kadr/s · ${length.toFixed(1)} s · ${(blob.size / 1e6).toFixed(1)} MB`;
      this.resultOpen = true;
      if (this.step !== 'export') this.goStep('export');
      this.resultView();
      this.syncSteps();
      // telefonda bo‘lim yig‘iladi — video kattaroq ko‘rinadi
      if (this.compact) document.body.classList.add('collapsed');
      this.toast(`Tayyor: ${(blob.size / 1e6).toFixed(1)} MB, ${((performance.now() - started) / 1000).toFixed(0)} s ichida.`);
      return blob;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') this.toast('Eksport to‘xtatildi.');
      else this.fail(e);
      return null;
    } finally {
      lock?.release().catch(() => {});
      scene?.dispose();
      this.abort = null;
      $('#progress').hidden = true;
      this.exportState();
    }
  }

  // ---------- Panellar va hodisalar ----------

  private buildPanels() {
    const groups = $('#groups');
    for (const g of GROUPS) {
      const li = document.createElement('li');
      li.innerHTML = `<input type="checkbox" checked data-group="${g.id}" aria-label="${g.label}"><i style="background:${g.color}"></i><button data-solo="${g.id}">${g.label}</button>`;
      groups.append(li);
    }
    for (const p of PRESETS) {
      const b = document.createElement('button');
      b.textContent = p.label;
      b.dataset.preset = p.id;
      $('#presets').append(b);
    }
    const sliders = $('#sliders');
    let section = '';
    for (const p of PARAMS) {
      if (p.section !== section) {
        section = p.section;
        const h = document.createElement('h3');
        h.textContent = section;
        sliders.append(h);
      }
      const label = document.createElement('label');
      label.title = 'Ikki marta bosish — nolga qaytarish';
      label.innerHTML = `<span>${p.label}<output>0.00</output></span><input type="range" min="${p.min}" max="${p.max}" step="0.01" data-param="${p.id}">`;
      sliders.append(label);
    }
    for (const m of MOTION_ITEMS) {
      const label = document.createElement('label');
      label.innerHTML = `<span>${m.label}<output></output></span><input type="range" min="0" max="2" step="0.1" data-motion="${m.id}">`;
      $('#motions').append(label);
    }
    buildAdPanel($('#adPanel'));
    this.timeline.buildLegend($('#legend'));
    // shrift kech yuklansa, subtitr qayta chiziladi
    document.fonts.addEventListener('loadingdone', () => this.redraw());
    void loadAdFonts(this.store.state.ad);
    void exportProblem().then((problem) => {
      if (problem) this.toast(problem, true);
    });
  }

  private setHidden(hidden: GroupId[]) {
    this.stage.hidden = new Set(hidden);
    for (const box of document.querySelectorAll<HTMLInputElement>('[data-group]')) {
      box.checked = !this.stage.hidden.has(box.dataset.group as GroupId);
    }
    this.setMode('edit');
    this.redraw();
  }

  private command(cmd: string) {
    const step = Math.PI / 90;
    const actions: Record<string, () => unknown> = {
      image: () => $('#fileImage').click(),
      audio: () => $('#fileAudio').click(),
      open: () => $('#fileProject').click(),
      sample: () => this.loadSample(),
      save: () => this.save(),
      undo: () => this.store.undo(),
      redo: () => this.store.redo(),
      quick: () => {
        if (!this.store.state.image) return this.toast('Avval rasm yuklang.', true);
        this.setMode('edit');
        this.stage.startQuickFit();
      },
      zoomIn: () => this.stage.zoom(1.35),
      zoomOut: () => this.stage.zoom(1 / 1.35),
      zoomFit: () => this.stage.fit(),
      bigger: () => this.stage.transformTemplate(1.04),
      smaller: () => this.stage.transformTemplate(1 / 1.04),
      rotL: () => this.stage.transformTemplate(1, -step),
      rotR: () => this.stage.transformTemplate(1, step),
      allGroups: () => this.setHidden([]),
      timing: () => this.computeTiming(),
      addKey: () => this.addKeyframe(),
      autoFace: () => this.autoFace(),
      music: () => $('#fileMusic').click(),
      musicRemove: () => {
        this.store.state.music = null;
        this.store.commit();
      },
      captionAuto: () => {
        this.store.state.ad.captions.y = null;
        this.store.commit();
      },
      resetPose: () => this.resetPose(),
      play: () => (this.playing ? this.pause() : this.play()),
      toStart: () => {
        this.seek(0);
        this.timeline.follow(0);
      },
      loop: () => {
        this.looping = !this.looping;
        this.toggle('#loopBtn', this.looping);
      },
      slow: () => {
        this.slow = !this.slow;
        this.toggle('#slowBtn', this.slow);
        // ijro ketayotgan bo‘lsa yangi tezlikda davom etadi
        if (this.playing) this.seek(this.playhead);
      },
      legend: () => {
        const open = $('#legend').hidden;
        $('#legend').hidden = !open;
        $('#legendBtn').setAttribute('aria-expanded', String(open));
      },
      closeResult: () => {
        this.resultOpen = false;
        this.resultView();
      },
      openResult: () => {
        this.resultOpen = true;
        this.resultView();
      },
      tlIn: () => this.timeline.zoom(1.4),
      tlOut: () => this.timeline.zoom(1 / 1.4),
      tlFit: () => this.timeline.fit(true),
      more: () => $('#menu').classList.toggle('open'),
      share: () => this.resultFile && navigator.share({ files: [this.resultFile] }).catch((e) => {
        if (e.name !== 'AbortError') this.fail(e);
      }),
      cancelQuick: () => {
        this.stage.cancelQuickFit();
        this.redraw();
      },
      zoomFace: () => {
        this.setMode('edit');
        this.stage.zoomFace();
      },
      nudgeL: () => this.stage.nudge(-1, 0),
      nudgeR: () => this.stage.nudge(1, 0),
      nudgeU: () => this.stage.nudge(0, -1),
      nudgeD: () => this.stage.nudge(0, 1),
      export: () => this.export(),
      cancel: () => this.abort?.abort(),
    };
    return actions[cmd]?.();
  }

  private bind() {
    const run = (job: () => unknown) => {
      try {
        const result = job();
        if (result instanceof Promise) result.catch((e) => this.fail(e));
      } catch (e) {
        this.fail(e);
      }
    };

    document.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('button');
      // menyu tashqarisiga yoki ichidagi buyruqqa bosilsa yopiladi
      if (el?.dataset.cmd !== 'more') $('#menu').classList.remove('open');
      if (el?.dataset.cmd !== 'legend' && !(e.target as HTMLElement).closest('#legend')) {
        $('#legend').hidden = true;
        $('#legendBtn').setAttribute('aria-expanded', 'false');
      }
      if (!el) return;
      const { cmd, step, panel, preset, solo } = el.dataset;
      // sichqoncha bilan bosilgan tugmada fokus qolmaydi — Probel ijroni boshqaradi
      if (e.detail > 0) el.blur();
      if (cmd) run(() => this.command(cmd));
      if (step) {
        if (this.compact && step === this.step) document.body.classList.toggle('collapsed');
        else this.goStep(step as Step);
      }
      if (panel) this.selectPanel(panel);
      if (preset) this.applyPreset(preset as (typeof PRESETS)[number]['id']);
      if (solo) this.setHidden(GROUPS.map((g) => g.id).filter((id) => id !== solo));
    });

    document.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      const state = this.store.state;
      if (el.dataset.ad) {
        applyAdField(el, state.ad);
        if (this.stage.mode !== 'preview') this.setMode('preview');
        this.redraw();
      } else if (el.id === 'scrub') {
        if (this.stage.mode !== 'preview') this.setMode('preview');
        this.seek(Number(el.value));
      } else if (el.id === 'text') {
        state.text = el.value;
        this.speechInfo();
      } else if (el.id === 'ring') {
        state.ring = Number(el.value);
        $('#ringOut').textContent = state.ring.toFixed(2);
        this.redraw();
      } else if (el.dataset.param) {
        this.targetPose()[el.dataset.param as ParamId] = Number(el.value);
        el.parentElement!.querySelector('output')!.textContent = Number(el.value).toFixed(2);
        this.setMode('preview');
        this.redraw();
      } else if (el.dataset.motion) {
        state.motion[el.dataset.motion as keyof typeof state.motion] = Number(el.value);
        el.parentElement!.querySelector('output')!.textContent = Number(el.value).toFixed(1);
        this.redraw();
      }
    });

    document.addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.type === 'file') {
        const file = el.files?.[0];
        el.value = '';
        if (!file) return;
        if (el.id === 'fileImage') run(() => this.loadImage(file));
        if (el.id === 'fileAudio') run(() => this.loadAudio(file));
        if (el.id === 'fileProject') run(() => this.openProject(file));
        if (el.id === 'fileMusic') run(() => this.loadMusic(file));
      } else if (el.dataset.ad) {
        const was = this.playing;
        this.store.commit();
        // musiqa balandligi o‘zgarsa, ijro yangi qiymat bilan davom etadi
        if (was && el.dataset.ad.startsWith('music')) this.seek(this.playhead);
      } else if (el.id === 'safeZones') {
        this.safeZones = el.checked;
        this.setMode('preview');
        this.redraw();
      } else if (el.id === 'framing') {
        this.store.state.framing = el.value as FramingMode;
        this.setMode('preview');
        this.store.commit();
      } else if (el.id === 'consent') this.exportState();
      else if (el.id === 'moveAll') this.stage.moveAll = el.checked;
      else if (el.id === 'groupDrag') this.stage.groupDrag = el.checked;
      else if (el.id === 'showMesh') {
        this.stage.showMesh = el.checked;
        this.redraw();
      } else if (el.dataset.group) {
        const id = el.dataset.group as GroupId;
        if (el.checked) this.stage.hidden.delete(id);
        else this.stage.hidden.add(id);
        this.redraw();
      } else if (el.id === 'text' || el.id === 'ring' || el.dataset.param || el.dataset.motion) {
        this.store.commit();
      }
    });

    document.addEventListener('dblclick', (e) => {
      const input = (e.target as HTMLElement).closest('label')?.querySelector<HTMLInputElement>('[data-param]');
      if (!input) return;
      this.targetPose()[input.dataset.param as ParamId] = 0;
      input.value = '0';
      this.store.commit();
    });

    document.addEventListener('pointerdown', () => (this.keyboardNav = false), true);
    document.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement;
      if (e.code === 'Tab') this.keyboardNav = true;
      const typing = target.matches('textarea, input[type="text"], input[type="number"], select');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.code === 'KeyS') {
        e.preventDefault();
        return this.save();
      }
      if (typing) return;
      if (mod && (e.code === 'KeyZ' || e.code === 'KeyY')) {
        e.preventDefault();
        if (e.code === 'KeyY' || e.shiftKey) this.store.redo();
        else this.store.undo();
        return;
      }
      if (target.matches('input[type="range"]') && e.code.startsWith('Arrow')) return;
      if (e.code === 'Space') {
        // Tab bilan tanlangan tugma/belgi Probel bilan bosiladi; qolgan hamma holatda — ijro
        if (this.keyboardNav && target.matches('button, a, input[type="checkbox"], summary')) return;
        e.preventDefault();
        target.blur?.();
        if (!e.repeat) run(() => this.command('play'));
      } else if (e.code === 'Home') {
        e.preventDefault();
        this.command('toStart');
      } else if (e.code === 'Escape') {
        this.stage.cancelQuickFit();
        this.redraw();
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        if (this.timeline.deleteSelected()) e.preventDefault();
      } else if (e.code.startsWith('Arrow')) {
        const k = e.shiftKey ? 10 : 1;
        const [dx, dy] = e.code === 'ArrowLeft' ? [-1, 0] : e.code === 'ArrowRight' ? [1, 0] : e.code === 'ArrowUp' ? [0, -1] : [0, 1];
        // vaqt chizig‘ida tanlov bo‘lsa strelka uni, aks holda nuqtani suradi
        const moved = this.timeline.selected
          ? dx !== 0 && this.timeline.nudge(dx * (e.shiftKey ? 0.05 : 0.01))
          : this.stage.nudge(dx * k, dy * k);
        if (moved) e.preventDefault();
      }
    });
    $('#overlay').addEventListener('pointerdown', () => {
      this.timeline.selected = null;
      (document.activeElement as HTMLElement | null)?.blur();
    });
    $('#timeline').addEventListener('pointerdown', () => (document.activeElement as HTMLElement | null)?.blur());
    const scrub = $('#scrub');
    scrub.addEventListener('pointerdown', () => (this.scrubbing = true));
    for (const type of ['pointerup', 'pointercancel', 'change']) scrub.addEventListener(type, () => (this.scrubbing = false));

    const stage = $('#stage');
    const over = (on: boolean) => stage.classList.toggle('drop', on);
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      over(true);
    });
    window.addEventListener('dragleave', (e) => !e.relatedTarget && over(false));
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      over(false);
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      if (file.type.startsWith('image/')) run(() => this.loadImage(file));
      else if (file.name.endsWith('.json')) run(() => this.openProject(file));
      else run(() => this.loadAudio(file));
    });
  }
}

/** Ovoz bo‘lmaganda matndan taxminiy vaqt. */
function estimate(words: Word[]): Analysis {
  const segments: [number, number][] = [];
  let t = 0.2;
  let start = t;
  words.forEach((w, i) => {
    t += w.phones.reduce((s, p) => s + p.weight, 0) * 0.095;
    if (w.punct || i === words.length - 1) {
      segments.push([start, t]);
      t += w.punct === '.' ? 0.5 : 0.25;
      start = t;
    }
  });
  const duration = t + 0.2;
  return {
    duration, segments, energy: new Float32Array(Math.ceil(duration * 100)).fill(0.8),
    peaks: new Float32Array(1), peakStep: 0.0025,
  };
}
