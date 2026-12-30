/** «Avto» bo‘limi: jimlik va ortiqcha tovushlarni kesish, ritmga montaj, qisqa bo‘laklar. */
import { localAt, sourceLength } from '../core/speed';
import { cutClip, MIN_CLIP, place, placeCues } from '../core/timeline';
import { addMarkers, beatsOf } from '../features/audioItems';
import { applyCuts, cuttable, planCuts, type CutPlan } from '../features/automontage';
import { cutToBeat, fillerWords, steadyVowels, suggestShorts, type Segment } from '../features/smart';
import { SR, type Pcm } from '../media/decode';
import type { Ctx, Panel, Report } from './context';
import { button, checkbox, clock, field, h, select, slider } from './dom';
import { section } from './lookSections';

const seconds = (v: number) => `${v.toFixed(2)} s`;
const mono = (pcm: Pcm) => pcm.left.map((v, i) => (v + pcm.right[i]) / 2);

interface Filler {
  start: number;
  end: number;
  label: string;
  cut: boolean;
}

export class AutoPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private options = { auto: true, thresholdDb: -40, minSilence: 0.5, padding: 0.12 };
  private fillers: Filler[] | null = null;
  /** topilgan joylar qaysi montaj holatiga tegishli */
  private fillersFor = '';
  private every = 2;
  private length = 30;
  private shorts: { clipId: string; list: Segment[] } | null = null;

  constructor(private ctx: Ctx) {}

  /** kesishdan keyin eski ro‘yxat o‘rinsiz bo‘ladi */
  private cutKey(): string {
    return JSON.stringify(this.ctx.store.project.clips.map((c) => [c.id, c.in, c.duration, c.speed]));
  }

  update() {
    const { store } = this.ctx;
    const o = this.options;
    if (this.fillersFor !== this.cutKey()) this.fillers = this.shorts = null;
    const can = cuttable(store.project).length > 0;

    this.element.replaceChildren(
      h('h3', {}, 'Jimliklarni kesish'),
      h('p', { class: 'hint' }, 'Videolardagi nutqsiz joylar olib tashlanadi. Subtitr birga suriladi; natija yoqmasa «Bekor qilish»ni bosing.'),
      checkbox('Chegara avtomatik aniqlansin', o.auto, (v) => {
        o.auto = v;
        this.update();
      }),
      slider('Jimlik chegarasi', o.thresholdDb, {
        min: -60, max: -20, step: 1, disabled: o.auto, format: (v) => (o.auto ? 'avto' : `${v} dB`),
        input: (v) => (o.thresholdDb = v), change: () => {},
      }),
      slider('Eng qisqa jimlik', o.minSilence, {
        min: 0.2, max: 2, step: 0.05, reset: 0.5, format: seconds, input: (v) => (o.minSilence = v), change: () => {},
      }),
      slider('Nutq atrofida zaxira', o.padding, {
        min: 0, max: 0.5, step: 0.01, reset: 0.12, format: seconds, input: (v) => (o.padding = v), change: () => {},
      }),
      button('✂ Jimliklarni kesish', () => void this.cut(), { class: 'primary wide', id: 'cutSilence', disabled: !can }),
      this.fillerSection(can),
      this.beatSection(),
      this.shortSection(),
    );
  }

  private fillerSection(can: boolean): HTMLElement {
    const list = this.fillers;
    return section('fillers', '«eee», «aaa» tovushlarini kesish', [
      button('🔎 Ortiqcha tovushlarni topish', () => void this.findFillers(), { class: 'wide', id: 'findFillers', disabled: !can }),
      list?.length ? h('div', { class: 'pick-list' }, list.map((f) => h('div', { class: 'row' },
        checkbox(`${clock(f.start)} · ${(f.end - f.start).toFixed(1)} s · ${f.label}`, f.cut, (v) => (f.cut = v)),
        button('▶', () => {
          this.ctx.player.seek(Math.max(0, f.start - 0.4));
          void this.ctx.player.play();
          setTimeout(() => this.ctx.player.pause(), (f.end - f.start + 0.8) * 1000);
        }, { title: 'Eshitib ko‘rish' })))) : null,
      list?.length ? button('✂ Belgilanganlarni kesish', () => this.cutFillers(), { class: 'primary wide', id: 'cutFillers' }) : null,
      h('p', { class: 'hint' }, 'Subtitrdagi «eee/aaa» so‘zlari va cho‘zilgan bir xil unlilar qidiriladi. Qo‘shiq va cho‘zib aytilgan so‘z ham tushishi mumkin — kesishdan oldin eshitib ko‘ring.'),
    ]);
  }

  private beatSection(): HTMLElement {
    const { project } = this.ctx.store;
    return section('beatcut', 'Ritmga moslab montaj', [
      field('Har klip necha zarba davom etsin', select([['1', '1'], ['2', '2'], ['4', '4'], ['8', '8']], String(this.every),
        (v) => (this.every = Number(v)), { id: 'beatEvery' })),
      button('🥁 Kliplarni ritmga moslash', () => void this.beatCut(), {
        class: 'wide', id: 'beatCut', disabled: !project.clips.length || (!project.audio.length && !project.markers?.length),
      }),
      h('p', { class: 'hint' }, 'Avval musiqa qo‘shing. Har klip chegarasi zarbaga tushadi, o‘tishlar olib tashlanadi.'),
    ]);
  }

  private shortSection(): HTMLElement {
    const found = this.shorts;
    return section('shorts', 'Uzun videodan qisqa bo‘lak (Reels)', [
      field('Bo‘lak uzunligi', select([['15', '15 soniya'], ['30', '30 soniya'], ['60', '60 soniya']], String(this.length),
        (v) => (this.length = Number(v)), { id: 'shortLength' })),
      button('🎯 Bo‘laklar taklif qilish', () => void this.suggest(), { class: 'wide', id: 'findShorts', disabled: !this.longClip() }),
      found?.list.length ? h('div', { class: 'pick-list' }, found.list.map((s, i) => h('div', { class: 'row' },
        button(`${i + 1}) ${clock(s.start)}–${clock(s.end)} · ${Math.round(s.score * 100)}%`, () => this.preview(found.clipId, s), { title: 'Ko‘rish' }),
        button('Qoldirish', () => this.keep(found.clipId, s), { 'data-short': String(i) })))) : null,
      h('p', { class: 'hint' }, 'Nutq eng zich va jonli joylar tanlanadi. «Qoldirish» shu bo‘lakni qoldirib, formatni 9:16 qiladi (Ctrl+Z qaytaradi).'),
    ]);
  }

  private async cut() {
    const { store, media, player } = this.ctx;
    const { auto, thresholdDb, minSilence, padding } = this.options;
    if (store.project.tracks.main?.locked) return this.ctx.toast('Video yo‘lagi qulflangan — avval qulfni oching.', true);
    const options = { thresholdDb: auto ? null : thresholdDb, minSilence, padding };
    const plans = await this.ctx.job('Jimliklarni kesish', (report, signal) => planCuts(store.project, media, options, report, signal));
    if (!plans) return;
    if (!plans.length) return this.ctx.toast('Kesadigan jimlik topilmadi.');
    player.pause();
    let removed = 0;
    store.update((p) => (removed = applyCuts(p, plans)));
    player.seek(0);
    this.ctx.toast(`Jimliklar kesildi: ${removed.toFixed(1)} s qisqardi.`);
  }

  private async findFillers() {
    const { store, media } = this.ctx;
    const { project } = store;
    const found = await this.ctx.job('Ortiqcha tovushlar', async (report: Report, signal) => {
      const placed = place(project.clips);
      const list: Filler[] = [];
      for (const [start, end] of fillerWords(placeCues(project, placed).flatMap((c) => c.words))) {
        list.push({ start, end, label: 'so‘z', cut: true });
      }
      const clips = cuttable(project);
      const cache = new Map<string, [number, number][]>();
      for (const [i, clip] of clips.entries()) {
        report(i / clips.length, 'Ovoz tahlil qilinmoqda…');
        let ranges = cache.get(clip.assetId);
        if (!ranges) {
          const pcm = await media.pcm(clip.assetId);
          signal.throwIfAborted();
          cache.set(clip.assetId, (ranges = pcm ? steadyVowels(mono(pcm), SR) : []));
        }
        const at = placed.find((p) => p.clip.id === clip.id)!.start;
        for (const [a, b] of ranges) {
          const from = Math.max(a, clip.in);
          const to = Math.min(b, clip.in + sourceLength(clip));
          if (to - from < 0.3) continue;
          const [start, end] = [at + localAt(clip, from), at + localAt(clip, to)].sort((x, y) => x - y);
          // subtitrdan topilgan joy ikkinchi marta qo‘shilmaydi
          if (!list.some((f) => start < f.end && end > f.start)) list.push({ start, end, label: 'cho‘zilgan tovush', cut: true });
        }
      }
      return list.sort((a, b) => a.start - b.start);
    });
    if (!found) return;
    this.fillers = found;
    this.fillersFor = this.cutKey();
    this.update();
    if (!found.length) this.ctx.toast('Ortiqcha tovush topilmadi.');
  }

  private cutFillers() {
    const { store, player } = this.ctx;
    if (store.project.tracks.main?.locked) return this.ctx.toast('Video yo‘lagi qulflangan — avval qulfni oching.', true);
    const chosen = (this.fillers ?? []).filter((f) => f.cut);
    if (!chosen.length) return this.ctx.toast('Hech narsa belgilanmagan.', true);
    const plans: CutPlan[] = [];
    for (const { clip, start, end } of place(store.project.clips)) {
      const holes = chosen
        .map((f) => [Math.max(0, f.start - start), Math.min(end - start, f.end - start)] as const)
        .filter(([a, b]) => b - a > 0.05)
        .sort((x, y) => x[0] - y[0]);
      if (!holes.length) continue;
      const keep: [number, number][] = [];
      let from = 0;
      for (const [a, b] of holes) {
        if (a - from >= MIN_CLIP) keep.push([from, a]);
        from = Math.max(from, b);
      }
      if (clip.duration - from >= MIN_CLIP) keep.push([from, clip.duration]);
      plans.push({ clipId: clip.id, keep });
    }
    player.pause();
    let removed = 0;
    store.update((p) => (removed = applyCuts(p, plans)));
    player.seek(0);
    this.ctx.toast(`${chosen.length} ta joy kesildi: ${removed.toFixed(1)} s qisqardi.`);
  }

  private async beatCut() {
    const { store, media, player } = this.ctx;
    if (store.project.tracks.main?.locked) return this.ctx.toast('Video yo‘lagi qulflangan — avval qulfni oching.', true);
    let beats: number[] | null | undefined = store.project.markers;
    if (!beats?.length) {
      beats = await this.ctx.job('Ritmni topish', (report) => {
        report(null, 'Musiqa tahlil qilinmoqda…');
        return beatsOf(store.project, media);
      });
      if (beats === undefined) return;
    }
    if (!beats?.length) return this.ctx.toast('Musiqada aniq ritm topilmadi.', true);
    player.pause();
    let changed = 0;
    store.update((p) => {
      if (!p.markers?.length) addMarkers(p, beats);
      changed = cutToBeat(p, beats, this.every);
    });
    player.seek(0);
    this.ctx.toast(changed ? `${changed} ta klip ritmga moslandi.` : 'Moslash uchun ritm belgilari yetarli emas.', !changed);
  }

  /** tanlangan yoki eng uzun ovozli video klip */
  private longClip() {
    const { store, selection } = this.ctx;
    const clips = cuttable(store.project);
    return clips.find((c) => c.id === selection?.id) ?? [...clips].sort((a, b) => b.duration - a.duration)[0];
  }

  private async suggest() {
    const { media } = this.ctx;
    const clip = this.longClip();
    if (!clip) return;
    if (clip.duration < this.length * 1.2) return this.ctx.toast(`Klip ${this.length} soniyadan ancha uzun bo‘lishi kerak.`, true);
    const list = await this.ctx.job('Bo‘laklar tanlanmoqda', async (report, signal) => {
      report(null, 'Ovoz tahlil qilinmoqda…');
      const pcm = await media.pcm(clip.assetId);
      signal.throwIfAborted();
      if (!pcm) return [];
      const window = mono(pcm).subarray(Math.round(clip.in * SR), Math.round((clip.in + sourceLength(clip)) * SR));
      // manbadagi vaqt → klip vaqti
      return suggestShorts(window, SR, this.length).map((s) => {
        const [start, end] = [localAt(clip, clip.in + s.start), localAt(clip, clip.in + s.end)].sort((a, b) => a - b);
        return { ...s, start, end };
      });
    });
    if (!list) return;
    this.shorts = { clipId: clip.id, list };
    this.fillersFor = this.cutKey();
    this.update();
    if (!list.length) this.ctx.toast('Mos bo‘lak topilmadi.', true);
  }

  private preview(clipId: string, s: Segment) {
    const host = place(this.ctx.store.project.clips).find((p) => p.clip.id === clipId);
    if (!host) return;
    this.ctx.player.seek(host.start + s.start);
    void this.ctx.player.play();
  }

  private keep(clipId: string, s: Segment) {
    const { store, player } = this.ctx;
    if (store.project.tracks.main?.locked) return this.ctx.toast('Video yo‘lagi qulflangan — avval qulfni oching.', true);
    player.pause();
    this.ctx.select(null);
    store.update((p) => {
      const kept = cutClip(p, clipId, [[s.start, s.end]]);
      p.clips = p.clips.filter((c) => kept.includes(c.id));
      for (const clip of p.clips) clip.transition = { ...clip.transition, type: 'none' };
      p.audio = p.audio.filter((a) => !a.anchor || kept.includes(a.anchor));
      p.cues = p.cues.filter((c) => !c.anchor || kept.includes(c.anchor));
      p.aspect = '9:16';
    });
    player.seek(0);
    this.ctx.toast(`Bo‘lak qoldirildi: ${(s.end - s.start).toFixed(1)} s.`);
  }
}
