/** Ilova: holat, fayllar, ijro, panellar va eksport. */
import { computeFrame, framing, makeBackdrop, type FramingMode } from '../anim/frame';
import { defaultMotion, Motion, MOTION_ITEMS } from '../anim/motion';
import { makePose, neutralPose, PARAMS, poseAt, PRESETS, type Keyframe, type ParamId, type Pose } from '../anim/pose';
import { EXPORT_H, EXPORT_W, exportMp4, exportProblem } from '../export/mp4';
import { drawTestFace, testPoints } from '../face/testFace';
import { GROUPS, makeTemplate, TEMPLATE, type GroupId } from '../face/template';
import { prepareEyes } from '../gl/layers';
import { Renderer } from '../gl/renderer';
import { buildMesh } from '../mesh/triangulate';
import { align } from '../speech/align';
import { analyze, mixToMono, type Analysis } from '../speech/audio';
import { encodeWav, synthesize } from '../speech/testVoice';
import { parseText, type Word } from '../speech/uzbek';
import { parseProject, serialize } from '../state/project';
import { emptyState, Store, type Asset } from '../state/store';
import { Layout } from './layout';
import { Stage, type StageMode } from './stage';
import { Timeline } from './timeline';

/** Sahna va vaqt chizig‘i ilovadan foydalanadigan qism. */
export interface Session {
  store: Store;
  source: HTMLCanvasElement;
  motion: Motion;
  analysis: Analysis | null;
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
  playhead = 0;
  playing = false;
  stage: Stage;
  timeline: Timeline;

  private audioCtx: AudioContext | null = null;
  private player: AudioBufferSourceNode | null = null;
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

  constructor() {
    this.stage = new Stage($('#stage'), this);
    this.timeline = new Timeline($('#timeline'), $('#inspector'), this);
    this.buildPanels();
    this.bind();
    this.layout = new Layout(() => {
      this.stage.fit();
      this.timeline.fit();
    });
    this.store.subscribe(() => this.onState());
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
    $<HTMLButtonElement>('[data-cmd="undo"]').disabled = !this.store.canUndo;
    $<HTMLButtonElement>('[data-cmd="redo"]').disabled = !this.store.canRedo;
    this.speechInfo();
    this.exportState();
    this.redraw();
  }

  /** Rasm yoki ovoz almashganda (yuklash, bekor qilish, loyiha ochish) qayta o‘qiydi. */
  private async syncAssets(): Promise<void> {
    const { image, audio } = this.store.state;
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
      }
    } catch (e) {
      this.fail(e);
    }
    $('#empty').hidden = !!this.store.state.image;
    this.speechInfo();
    this.exportState();
    this.redraw();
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

  // ---------- Fayllar ----------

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
    this.store.commit();
    await this.assetsReady;
    this.setMode('edit');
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
    this.store.commit();
    this.timeline.fit();
    this.setMode('preview');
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
    this.store.reset(state);
    await this.assetsReady;
    this.timeline.selected = null;
    this.timeline.fit();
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
    this.startedFrom = this.playhead;
    this.startedAt = ctx.currentTime;
    if (this.audioBuffer) {
      this.player = ctx.createBufferSource();
      this.player.buffer = this.audioBuffer;
      this.player.connect(ctx.destination);
      this.player.start(0, this.playhead);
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
    $('#play').textContent = '▶';
    this.redraw();
  }

  private tick() {
    const ctx = this.context();
    const latency = ctx.outputLatency || 0;
    this.playhead = this.startedFrom + Math.max(0, ctx.currentTime - this.startedAt - latency);
    if (this.playhead >= this.duration) {
      this.playhead = this.duration;
      this.pause();
    }
    this.timeline.follow(this.playhead);
    this.dirty = true;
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
    return this.activeKey()?.values ?? this.store.state.base;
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
    } else this.store.state.base = neutralPose();
    this.store.commit();
  }

  // ---------- Ko‘rinish ----------

  setMode(mode: StageMode) {
    this.stage.setMode(mode);
    for (const b of document.querySelectorAll<HTMLElement>('#modes button')) b.classList.toggle('on', b.dataset.mode === mode);
    if (mode === 'edit') this.pause();
    this.layout?.follow(mode);
    this.redraw();
  }

  private selectPanel(name: string) {
    const layout = this.layout!;
    // telefonda ochiq bo‘limni qayta bosish uni yig‘adi — rasmga joy ochiladi
    if (layout.mobile && layout.panel === name) {
      document.body.classList.toggle('collapsed');
      return;
    }
    layout.show(name);
    if (layout.mobile) this.setMode(name === 'points' ? 'edit' : 'preview');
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
    $('#result').hidden = true;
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
    const { image: _image, audio: _audio, ...edit } = this.store.state;
    const state = structuredClone(edit);
    const analysis = this.analysis;
    const source = document.createElement('canvas');
    source.width = this.source.width;
    source.height = this.source.height;
    source.getContext('2d', { willReadFrequently: true })!.drawImage(this.source, 0, 0);

    const canvas = document.createElement('canvas');
    canvas.width = EXPORT_W;
    canvas.height = EXPORT_H;
    const bar = $<HTMLProgressElement>('#progress progress');
    const label = $('#progress span');
    $('#progress').hidden = false;
    bar.value = 0;
    label.textContent = 'Tayyorlanmoqda…';
    let renderer: Renderer | null = null;
    // eksport davomida telefon ekrani o‘chib qolmasin
    const lock = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      renderer = new Renderer(canvas);
      const mesh = buildMesh(state.points, { width: source.width, height: source.height, ring: state.ring });
      renderer.setImage(source);
      renderer.setMesh(mesh, prepareEyes(source, state.points));
      const fit = framing(source.width, source.height, state.points, state.framing, EXPORT_W, EXPORT_H);
      if (fit.contain) renderer.setBackdrop(makeBackdrop(source));
      const r = renderer;
      const started = performance.now();
      const blob = await exportMp4({
        audio,
        canvas,
        signal: this.abort.signal,
        drawFrame: (t) => {
          const frame = computeFrame(mesh, state, this.motion, analysis, t);
          r.render(frame.deformed, frame.mouth, fit.view);
        },
        onProgress: (done, total) => {
          bar.value = done / total;
          label.textContent = `${done} / ${total} kadr`;
        },
      });
      this.resultUrl = URL.createObjectURL(blob);
      $<HTMLVideoElement>('#result video').src = this.resultUrl;
      $<HTMLAnchorElement>('#result a').href = this.resultUrl;
      $('#result').hidden = false;
      this.resultFile = new File([blob], 'rico-ai.mp4', { type: 'video/mp4' });
      $('#share').hidden = !navigator.canShare?.({ files: [this.resultFile] });
      this.toast(`Tayyor: ${(blob.size / 1e6).toFixed(1)} MB, ${((performance.now() - started) / 1000).toFixed(0)} s ichida.`);
      return blob;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') this.toast('Eksport to‘xtatildi.');
      else this.fail(e);
      return null;
    } finally {
      lock?.release().catch(() => {});
      renderer?.dispose();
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
      resetPose: () => this.resetPose(),
      play: () => (this.playing ? this.pause() : this.play()),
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
      if (!el) return;
      const { cmd, mode, panel, preset, solo } = el.dataset;
      if (cmd) run(() => this.command(cmd));
      if (mode) this.setMode(mode as StageMode);
      if (panel) this.selectPanel(panel);
      if (preset) this.applyPreset(preset as (typeof PRESETS)[number]['id']);
      if (solo) this.setHidden(GROUPS.map((g) => g.id).filter((id) => id !== solo));
    });

    document.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      const state = this.store.state;
      if (el.id === 'scrub') {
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

    document.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement;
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
      if (e.code === 'Space' && !target.matches('button, input[type="checkbox"]')) {
        e.preventDefault();
        run(() => this.command('play'));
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
