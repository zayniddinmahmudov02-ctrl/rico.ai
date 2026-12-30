/** «Klip» bo‘limi: tanlangan klip, ustki element, ovoz, effekt yoki subtitr sozlamalari. */
import { animated, change as changeKeys } from '../core/keys';
import { removeOverlay, shiftLayer } from '../core/layers';
import { removeItem } from '../core/ops';
import { sourceLength } from '../core/speed';
import { moveClip, place, placeCues, removeClip, setAudioRole } from '../core/timeline';
import {
  defaultTransform, type Asset, type AudioClip, type Clip, type Effect, type EffectId, type EmotionId, type Mood, type MotionType,
  type Overlay, type TransitionType, type Transform,
} from '../core/types';
import { EMOTIONS } from '../face/emotions';
import { timelineMoods, type TimedMood } from '../talk/mood';
import type { Ctx, Panel } from './context';
import { button, checkbox, field, h, select, slider } from './dom';
import { duplicateSelected, mergeSelected, splitSelected } from './actions';
import { retimeCue } from '../features/captions';
import { autoFace, faceWarnings, hasFace, manualFace, talkingClips, talks, voicedClips } from '../face/face';
import { outputSize } from '../render/scene';
import { sticker, STICKER_WIDTH } from '../render/stickers';
import { CROP_MAX, type Size } from '../render/transform';
import { EFFECTS, effectLabel } from '../render/effects';
import { faceThumb, markFace } from './faces';
import { blendField, chromaSection, keySection, localOf, maskSection, section } from './lookSections';
import { audioSection, smartSection, voiceControls } from './smartSections';
import { speedSection } from './speedSection';

export const TRANSITION_OPTIONS: readonly (readonly [TransitionType, string])[] = [
  ['none', 'Yo‘q'], ['fade', 'Eritib o‘tish'], ['black', 'Qora orqali'], ['slide', 'Yonga surish'],
  ['slideUp', 'Yuqoriga surish'], ['wipe', 'Parda'], ['zoom', 'Yaqinlashib'], ['circle', 'Doira'],
  ['white', 'Oq chaqnash'], ['blur', 'Xira o‘tish'], ['spin', 'Aylanib'],
];

const percent = (v: number) => `${Math.round(v * 100)}%`;
const seconds = (v: number) => `${v.toFixed(1)} s`;
const degrees = (v: number) => `${Math.round(v)}°`;
/** −180…180 oralig‘iga keltiradi */
const wrapAngle = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

const CROPS: readonly (readonly [string, string])[] = [
  ['', 'Tanlang…'], ['0', 'Qirqilmagan'], ['1', '1:1'], ['0.8', '4:5'], ['0.5625', '9:16'], ['1.7778', '16:9'],
];

export class ClipPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  /** «Kadr» bo‘limi qayta chizilganda ham ochiq qoladi */
  private frameOpen = false;

  constructor(private ctx: Ctx) {}

  update() {
    if (this.element.contains(document.activeElement) && document.activeElement?.matches('textarea')) return;
    const s = this.ctx.selection;
    const { project } = this.ctx.store;
    let content: (Node | null)[] | null = null;
    if (s?.kind === 'clip') {
      const clip = project.clips.find((c) => c.id === s.id);
      if (clip) content = this.clip(clip);
    } else if (s?.kind === 'audio') {
      const item = project.audio.find((a) => a.id === s.id);
      if (item) content = this.audio(item);
    } else if (s?.kind === 'overlay') {
      const item = project.overlays.find((o) => o.id === s.id);
      if (item) content = this.overlay(item);
    } else if (s?.kind === 'effect') {
      const item = project.effects?.find((e) => e.id === s.id);
      if (item) content = this.effect(item);
    } else if (s?.kind === 'cue') content = this.cue(s.id);
    else if (s?.kind === 'title') content = [h('p', { class: 'hint' }, 'Yozuv chapdagi «Yozuv» bo‘limida tahrirlanadi.')];
    this.element.replaceChildren(...(content ?? [
      h('p', { class: 'hint' }, 'Vaqt chizig‘ida klip, stiker, musiqa yoki subtitrni tanlang.'),
      h('dl', { class: 'keys' },
        ...[['Probel', 'ijro / to‘xtatish'], ['S', 'bo‘lish'], ['[ / ]', 'kursorgacha kesish (oldi / keti)'], ['J', 'birlashtirish'],
          ['Ctrl+C / V / D', 'nusxa olish / qo‘yish / nusxalash'], ['Delete', 'o‘chirish'], ['N', 'magnit'],
          ['← →', 'bitta kadr (Shift — 1 s)'], ['↑ ↓', 'oldingi / keyingi chegara'], ['+ / −', 'yaqinlashtirish'],
          ['K', 'keyframe'], ['M', 'ritm belgisi'],
          ['Ctrl+Z / Ctrl+Y', 'bekor qilish / qaytarish']]
          .flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
    ]).filter((n): n is Node => !!n));
  }

  private live() {
    this.ctx.store.preview();
  }

  private done = () => this.ctx.store.commit();

  private clip(clip: Clip): (Node | null)[] {
    const { store } = this.ctx;
    const { project } = store;
    const index = project.clips.indexOf(clip);
    const asset = project.assets.find((a) => a.id === clip.assetId)!;
    const set = (change: () => void) => {
      change();
      store.commit();
    };
    const talking = talkingClips(project).has(clip.id);
    return [
      h('h3', {}, clip.freeze ? `❄ ${asset.name}` : asset.name),
      ...(asset.kind === 'image' ? this.talk(clip, asset) : []),
      asset.kind === 'image' || clip.freeze
        ? slider('Davomiylik', clip.duration, {
          min: 0.5, max: Math.max(15, Math.ceil(clip.duration)), step: 0.1, format: seconds,
          input: (v) => { clip.duration = v; this.live(); }, change: this.done,
        })
        : h('p', { class: 'hint' }, `Manbadan ${clip.in.toFixed(1)} – ${(clip.in + sourceLength(clip)).toFixed(1)} s (jami ${asset.duration.toFixed(1)} s)`),
      asset.hasAudio && !clip.freeze ? slider('Ovoz balandligi', clip.volume, {
        min: 0, max: 2, step: 0.05, format: percent, reset: 1,
        input: (v) => { clip.volume = v; this.live(); }, change: this.done,
      }) : null,
      field('Kadrga moslash', select([['auto', 'Avtomatik'], ['cover', 'Kadrni to‘ldirish'], ['contain', 'To‘liq, xira fon']], clip.fit,
        (v) => set(() => (clip.fit = v)), { id: 'fit' })),
      this.frameSection(clip, asset),
      asset.kind === 'video' && !clip.freeze ? section('speed', 'Tezlik', speedSection(this.ctx, clip)) : null,
      keySection(this.ctx, clip, clip.color.filter !== 'none'),
      maskSection(this.ctx, clip),
      chromaSection(this.ctx, clip),
      asset.kind === 'video' && !clip.freeze ? smartSection(this.ctx, clip, asset) : null,
      asset.kind === 'video' && asset.hasAudio && !clip.freeze ? audioSection(this.ctx, clip) : null,
      field('Harakat', select<MotionType>([['none', 'Yo‘q'], ['zoomIn', 'Sekin yaqinlashish'], ['zoomOut', 'Sekin uzoqlashish']], clip.motion,
        (v) => set(() => (clip.motion = v)), { id: 'motion', disabled: talking })),
      talking ? h('p', { class: 'hint' }, 'Gapiruvchi rasmda butun video bo‘ylab bitta sekin zoom (1,00 → 1,05) ishlaydi.') : null,
      field('O‘tish (oldingi klipdan)', select(TRANSITION_OPTIONS, clip.transition.type,
        (v) => set(() => (clip.transition.type = v)), { id: 'transition', disabled: index === 0 })),
      clip.transition.type !== 'none' && index > 0 ? slider('O‘tish vaqti', clip.transition.duration, {
        min: 0.2, max: 2, step: 0.1, format: seconds,
        input: (v) => { clip.transition.duration = v; this.live(); }, change: this.done,
      }) : null,
      index > 0 ? button('Bu o‘tishni hamma klipga', () => set(() => {
        for (const c of project.clips.slice(1)) c.transition = { ...clip.transition };
      }), { class: 'wide' }) : null,
      h('div', { class: 'row' },
        button('✂ Bo‘lish', () => splitSelected(this.ctx), { title: 'S' }),
        button('◀ Oldinga', () => set(() => moveClip(project, clip.id, index - 1)), { disabled: index === 0 }),
        button('Keyinga ▶', () => set(() => moveClip(project, clip.id, index + 1)), { disabled: index === project.clips.length - 1 })),
      this.copies(),
      button('🗑 Klipni o‘chirish', () => {
        this.ctx.select(null);
        store.update((p) => removeClip(p, clip.id));
      }, { class: 'wide danger' }),
    ];
  }

  private copies(): Node {
    return h('div', { class: 'row' },
      button('⧉ Nusxalash', () => duplicateSelected(this.ctx), { title: 'Ctrl+D', id: 'clipDuplicate' }),
      button('⛓ Birlashtirish', () => mergeSelected(this.ctx), { title: 'J — bo‘lingan bo‘laklarni qo‘shish', id: 'clipMerge' }));
  }

  private frameSection(clip: Clip, asset: Asset): Node {
    const { project } = this.ctx.store;
    // foni almashtirilgan rasm kadr o‘lchamida chiziladi
    const composed = !!project.backdrop && !!this.ctx.media.get(asset.id)?.cut;
    const size = composed ? outputSize(project.aspect, 540) : asset;
    const details = h('details', { class: 'frame', open: this.frameOpen },
      h('summary', {}, 'Kadr: o‘lcham, burish, qirqish'), ...this.frame(clip, size, false));
    details.addEventListener('toggle', () => (this.frameOpen = details.open));
    return details;
  }

  /** joylashuv, o‘lcham, burish, ko‘zgu va qirqish — asosiy klip va ustki element uchun */
  private frame(owner: { transform?: Transform }, size: Size, item: boolean): Node[] {
    const { store } = this.ctx;
    const base = item ? 0.5 : 1;
    const now = owner.transform ?? defaultTransform(base);
    // asosiy klipda sozlama faqat o‘zgartirilganda yoziladi
    const own = () => (owner.transform ??= defaultTransform(base));
    // keyframe bo‘lsa, kursordagi qiymat ko‘rsatiladi va o‘zgarish shu vaqtga yoziladi
    const keyed = owner as Clip | Overlay;
    const shown = () => animated(keyed, localOf(this.ctx, keyed)).transform;
    const move = (patch: { x?: number; y?: number; scale?: number; rotation?: number }) => {
      own();
      changeKeys(keyed, localOf(this.ctx, keyed), patch);
    };
    const set = (change: (t: Transform) => void) => {
      change(own());
      store.commit();
    };
    const num = (
      id: string, label: string, value: number, min: number, max: number, step: number,
      format: (v: number) => string, apply: (v: number) => void, reset: number,
    ) => {
      const node = slider(label, value, {
        min, max, step, format, reset,
        input: (v) => { apply(v); this.live(); }, change: this.done,
      });
      node.querySelector('input')!.id = id;
      return node;
    };
    const toggle = (label: string, key: 'flipH' | 'flipV', title: string) => button(label, () => set((t) => (t[key] = !t[key])), {
      class: now[key] ? 'on' : '', title, 'aria-pressed': String(now[key]), id: key,
    });
    const cropTo = (value: string) => set((t) => {
      const target = Number(value);
      if (!value) return;
      if (!target) return void (t.crop = { l: 0, t: 0, r: 0, b: 0 });
      // qirqish manbada bajariladi: yonboshlagan tasvirda nisbat teskari olinadi
      const sideways = Math.abs(wrapAngle(t.rotation)) === 90;
      const ratio = (sideways ? 1 / target : target) / (size.width / size.height);
      const side = ratio < 1 ? (1 - ratio) / 2 : 0;
      const top = ratio > 1 ? (1 - 1 / ratio) / 2 : 0;
      t.crop = { l: Math.min(CROP_MAX, side), r: Math.min(CROP_MAX, side), t: Math.min(CROP_MAX, top), b: Math.min(CROP_MAX, top) };
    });
    const edge = (key: keyof Transform['crop'], label: string) =>
      num(`crop-${key}`, label, now.crop[key], 0, CROP_MAX, 0.005, percent, (v) => (own().crop = { ...own().crop, [key]: v }), 0);
    const view = shown();

    return [
      num('scale', item ? 'Kengligi' : 'O‘lcham', view.scale, item ? 0.05 : 0.2, item ? 2 : 4, 0.01, percent, (v) => move({ scale: v }), base),
      num('posX', 'Chapga — o‘ngga', view.x, -1, 1, 0.005, percent, (v) => move({ x: v }), 0),
      num('posY', 'Yuqoriga — pastga', view.y, -1, 1, 0.005, percent, (v) => move({ y: v }), 0),
      num('rotation', 'Burish', view.rotation, -180, 180, 1, degrees, (v) => move({ rotation: v }), 0),
      h('div', { class: 'row' },
        button('⟳ 90°', () => {
          move({ rotation: wrapAngle(shown().rotation + 90) });
          store.commit();
        }, { id: 'rotate90' }),
        toggle('⇋ Ko‘zgu', 'flipH', 'Chap va o‘ng almashadi'),
        toggle('⇅ Ag‘darish', 'flipV', 'Ust va past almashadi')),
      field('Qirqish nisbati', select(CROPS, '', cropTo, { id: 'cropRatio' })),
      edge('l', 'Chapdan qirqish'),
      edge('r', 'O‘ngdan qirqish'),
      edge('t', 'Yuqoridan qirqish'),
      edge('b', 'Pastdan qirqish'),
      button('↺ Kadrni asliga qaytarish', () => {
        owner.transform = item ? defaultTransform(base) : undefined;
        delete keyed.keys;
        store.commit();
      }, { class: 'wide', id: 'resetFrame' }),
    ];
  }

  private overlay(item: Overlay): (Node | null)[] {
    const { store } = this.ctx;
    const { project } = store;
    const asset = item.assetId ? project.assets.find((a) => a.id === item.assetId) : undefined;
    const mark = item.sticker ? sticker(item.sticker) : undefined;
    const video = asset?.kind === 'video';
    const level = project.layers.findIndex((l) => l.id === item.layerId);
    const next = Math.min(...project.overlays
      .filter((o) => o !== item && o.layerId === item.layerId && o.start >= item.start)
      .map((o) => o.start), Infinity);
    const size = asset ?? { width: STICKER_WIDTH, height: mark?.height ?? STICKER_WIDTH };
    const shift = (delta: 1 | -1) => store.update((p) => shiftLayer(p, item.layerId, delta));
    return [
      h('h3', {}, mark ? `Stiker: ${mark.label}` : (asset?.name ?? '—')),
      h('p', { class: 'hint' }, `${level + 1}-qatlam. Ko‘rish oynasida sudrab joylashtiring, burchagidan kattalashtiring.`),
      video ? h('p', { class: 'hint' }, `${item.start.toFixed(2)} – ${(item.start + item.duration).toFixed(2)} s`)
        : slider('Davomiylik', item.duration, {
          min: 0.2, max: Math.max(0.2, Math.min(next - item.start, Math.max(15, Math.ceil(item.duration)))), step: 0.1, format: seconds,
          input: (v) => { item.duration = v; this.live(); }, change: this.done,
        }),
      blendField(this.ctx, item),
      video && asset.hasAudio ? slider('Ovoz balandligi', item.volume, {
        min: 0, max: 2, step: 0.05, format: percent, reset: 1,
        input: (v) => { item.volume = v; this.live(); }, change: this.done,
      }) : null,
      ...this.frame(item, size, true),
      keySection(this.ctx, item, false),
      maskSection(this.ctx, item),
      chromaSection(this.ctx, item),
      h('div', { class: 'row' },
        button('▲ Ustga', () => shift(1), { id: 'layerUp', title: 'Qatlamni yuqoriga', disabled: level >= project.layers.length - 1 }),
        button('▼ Pastga', () => shift(-1), { id: 'layerDown', title: 'Qatlamni pastga', disabled: level <= 0 }),
        button('✂ Bo‘lish', () => splitSelected(this.ctx), { title: 'S' })),
      this.copies(),
      button('🗑 O‘chirish', () => {
        this.ctx.select(null);
        store.update((p) => removeOverlay(p, item.id));
      }, { class: 'wide danger' }),
    ];
  }

  private talk(clip: Clip, asset: Asset): (Node | null)[] {
    const { store, player } = this.ctx;
    const { project } = store;
    const auto = autoFace(asset.face);
    const marked = manualFace(asset.face);
    const ready = hasFace(asset.face);
    const missing = 'Yuz topilmadi — rasm qimirlamaydi. «Yuzni belgilash»da 5 nuqtani bosing.';

    // klip vaqtida ovoz va subtitr bormi
    const placed = place(project.clips);
    const host = placed.find((p) => p.clip.id === clip.id)!;
    const overlaps = (x: { start: number; end: number }) => x.start < host.end - 0.05 && x.end > host.start + 0.05;
    const voiced = voicedClips(project, placed).has(clip.id);
    const titled = placeCues(project, placed).some(overlaps);
    const on = ready ? talks(clip, asset.face, voiced) : !!clip.talk;
    const warning = !on ? null
      : !ready ? missing
        : !voiced ? 'Bu klipda nutq yo‘q — og‘iz ochilmaydi, faqat ko‘z va bosh qimirlaydi.'
          : !titled ? 'Bu klipda subtitr yo‘q — og‘iz ovozga qarab taxminiy qimirlaydi.' : null;
    const warn = (text: string) => h('p', { class: 'warn', role: 'alert' }, `⚠ ${text}`);

    return [
      checkbox('Gapirtirish', on, (v) => {
        clip.talk = v;
        store.commit();
        if (v && !ready) this.ctx.toast(missing, true);
      }),
      auto ? h('p', { class: 'hint', id: 'faceFound' }, '✓ Yuz avtomatik topildi.') : null,
      auto && asset.face!.found!.length > 1 ? this.faces(asset) : null,
      warning ? warn(warning) : null,
      ...(auto ? faceWarnings(auto).map(warn) : []),
      // qo‘lda belgilash faqat yuz topilmaganda
      auto ? null : button(marked ? 'Yuz nuqtalarini tuzatish' : 'Yuzni belgilash', () => markFace(this.ctx, asset), { class: marked ? 'wide' : 'wide primary', id: 'markFace' }),
      ready ? field('Tish va til', select([['erkak', 'Erkak'], ['ayol', 'Ayol']], asset.face!.gender,
        (v) => { asset.face!.gender = v; store.commit(); }, { id: 'gender' })) : null,
      ready ? this.mood(clip, host.start) : null,
      ready && on ? checkbox('Sinov rejimi', player.talker.debug, (v) => player.setDebug(v)) : null,
    ];
  }

  /**
   * Yuz ifodasi: butun klip uchun yoki har gapga alohida. «Avto» — subtitr
   * matnidan tanlanadi.
   */
  private mood(clip: Clip, start: number): Node {
    const { store, player } = this.ctx;
    const { project } = store;
    const placed = place(project.clips);
    const used = new Set((clip.mood ?? []).map((m) => m.emotion));
    const mixed = used.size > 1;
    const emotions: [string, string][] = EMOTIONS.map((e) => [e.id, e.label]);
    const options: [string, string][] = [['', 'Avto (matndan)'], ...emotions];
    if (mixed) options.unshift(['aralash', 'Aralash (har gapda)']);
    /** ifoda ko‘rinadigan joyga o‘tish */
    const show = (at: number) => player.seek(start + Math.max(0, Math.min(clip.duration - 0.05, at)));
    const whole = field('Mimika', select(options, mixed ? 'aralash' : ([...used][0] ?? ''), (v) => {
      if (v === 'aralash') return;
      if (!v) delete clip.mood;
      else clip.mood = [{ at: clip.in, emotion: v as EmotionId, strength: 0.6 }];
      if (v && v !== 'neytral') clip.talk = true;
      store.commit();
      // ifoda klip boshida asta paydo bo‘ladi
      const inside = player.time - start;
      if (inside < 0.6 || inside > clip.duration) show(Math.min(0.9, clip.duration / 2));
    }, { id: 'mood' }));

    const moods = timelineMoods(placed, placeCues(project, placed)).filter((m) => m.clip === clip.id && m.text);
    if (!moods.length) return whole;
    const plain = ({ t: _t, clip: _clip, ...mood }: TimedMood): Mood => mood;
    return h('div', { class: 'moods' }, whole, ...moods.map((mood, i) => h('div', { class: 'line' },
      h('p', {}, mood.text!),
      select(emotions, mood.emotion, (v) => {
        clip.mood = moods.map((m, k) => (k === i ? { ...plain(m), emotion: v as EmotionId, strength: 0.6 } : plain(m)));
        clip.talk = true;
        store.commit();
        show(mood.t - start + 0.6);
      }, { 'aria-label': `${i + 1}-gap emotsiyasi` }))));
  }

  /** Rasmda bir nechta yuz bo‘lsa, gapiradiganini tanlash. */
  private faces(asset: Asset): Node {
    const { store, media } = this.ctx;
    const bitmap = media.get(asset.id)?.bitmap;
    const selected = asset.face!.selected ?? 0;
    return h('div', { class: 'faces', role: 'group', 'aria-label': 'Qaysi yuz gapirsin' }, asset.face!.found!.map((face, i) => {
      return button(faceThumb(bitmap, face), () => {
        asset.face!.selected = i;
        store.commit();
      }, { class: i === selected ? 'face on' : 'face', title: `${i + 1}-yuz`, 'aria-pressed': String(i === selected) });
    }));
  }

  private audio(item: AudioClip): (Node | null)[] {
    const { store } = this.ctx;
    const asset = store.project.assets.find((a) => a.id === item.assetId)!;
    const num = (label: string, key: 'volume' | 'fadeIn' | 'fadeOut', max: number, format: (v: number) => string) =>
      slider(label, item[key], {
        min: 0, max, step: 0.05, format,
        input: (v) => { item[key] = v; this.live(); }, change: this.done,
      });
    return [
      h('h3', {}, `${item.role === 'music' ? '🎵' : item.role === 'sfx' ? '🔔' : '🗣'} ${asset.name}`),
      field('Turi', select<AudioClip['role']>([['music', 'Musiqa'], ['voice', 'Nutq — og‘iz shunga qimirlaydi'], ['sfx', 'Tovush effekti']], item.role,
        (v) => { setAudioRole(store.project, item.id, v); store.commit(); }, { id: 'audioRole' })),
      num('Balandlik', 'volume', 2, percent),
      num('Asta boshlanish', 'fadeIn', 5, seconds),
      num('Asta tugash', 'fadeOut', 5, seconds),
      item.role === 'music' ? checkbox('Video oxirigacha takrorlash', item.loop, (v) => {
        item.loop = v;
        if (!v) item.duration = Math.min(item.duration, asset.duration - item.in);
        store.commit();
      }) : null,
      ...voiceControls(this.ctx, item),
      button('✂ Bo‘lish', () => splitSelected(this.ctx), { class: 'wide', title: 'S' }),
      this.copies(),
      button('🗑 O‘chirish', () => {
        this.ctx.select(null);
        store.update((p) => (p.audio = p.audio.filter((a) => a.id !== item.id)));
      }, { class: 'wide danger' }),
    ];
  }

  private effect(item: Effect): (Node | null)[] {
    const { store } = this.ctx;
    return [
      h('h3', {}, `Effekt: ${effectLabel(item.type)}`),
      field('Turi', select<EffectId>(EFFECTS.map((e) => [e.id, e.label] as const), item.type, (v) => {
        item.type = v;
        store.commit();
      }, { id: 'effectType' })),
      slider('Kuchi', item.strength, {
        min: 0.05, max: 1, step: 0.05, format: percent, reset: 0.6,
        input: (v) => { item.strength = v; this.live(); }, change: this.done,
      }),
      slider('Davomiylik', item.duration, {
        min: 0.2, max: Math.max(10, Math.ceil(item.duration)), step: 0.1, format: seconds,
        input: (v) => { item.duration = v; this.live(); }, change: this.done,
      }),
      h('p', { class: 'hint' }, 'Effekt asosiy videoga qo‘llanadi; stiker, ustki qatlam va yozuvlarga tegmaydi.'),
      this.copies(),
      button('🗑 O‘chirish', () => {
        this.ctx.select(null);
        store.update((p) => removeItem(p, { kind: 'effect', id: item.id }));
      }, { class: 'wide danger' }),
    ];
  }

  private cue(id: string): (Node | null)[] | null {
    const { store } = this.ctx;
    const cue = store.project.cues.find((c) => c.id === id);
    const placed = placeCues(store.project, place(store.project.clips)).find((c) => c.cue.id === id);
    if (!cue || !placed) return null;
    const text = h('textarea', { rows: 3, spellcheck: false, id: 'cueText' });
    text.value = cue.words.map((w) => w.text).join(' ');
    text.addEventListener('change', () => {
      retimeCue(cue, text.value);
      if (!cue.words.length) {
        this.ctx.select(null);
        store.project.cues = store.project.cues.filter((c) => c.id !== id);
      }
      store.commit();
    });
    return [
      h('h3', {}, 'Subtitr'),
      text,
      h('p', { class: 'hint' }, `${placed.start.toFixed(2)} – ${placed.end.toFixed(2)} s`),
      button('🗑 O‘chirish', () => {
        this.ctx.select(null);
        store.update((p) => (p.cues = p.cues.filter((c) => c.id !== id)));
      }, { class: 'wide danger' }),
    ];
  }
}
