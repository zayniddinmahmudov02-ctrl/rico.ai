/** «Subtitr» bo‘limi: AI yozuv, uslub, tahrirlash, SRT. */
import { place, placeCues } from '../core/timeline';
import { uid, type FontId, type SubtitleStyle } from '../core/types';
import { cuesFromSrt, distribute, parseSrt, projectSrt, retimeCue } from '../features/captions';
import { transcribe } from '../features/transcribe';
import { subtitleStyle } from '../backdrop/layout';
import { FONTS } from '../render/fonts';
import { SUBTITLE_PRESETS, subtitleHeight } from '../render/overlay';
import { SAFE_ZONE } from './guides';
import type { Ctx, Panel } from './context';
import { button, clock, download, field, h, pickFiles, select, slider } from './dom';

export class SubtitlePanel implements Panel {
  element = h('div', { class: 'panel-body' });

  constructor(private ctx: Ctx) {}

  update() {
    // yozayotgan paytda qayta chizilsa kursor yo‘qoladi
    if (document.activeElement?.tagName === 'TEXTAREA' && this.element.contains(document.activeElement)) return;
    const { store, selection } = this.ctx;
    const { project } = store;
    const style = project.subtitle;
    const cues = placeCues(project, place(project.clips));
    const height = subtitleHeight(subtitleStyle(project), project.aspect === '9:16');
    const covered = project.aspect === '9:16' && (height > 1 - SAFE_ZONE.bottom || height < SAFE_ZONE.top);
    const setStyle = <K extends keyof SubtitleStyle>(key: K, value: SubtitleStyle[K], commit = true) => {
      store.project.subtitle[key] = value;
      if (commit) store.commit();
      else store.preview();
    };
    const color = h('input', { type: 'color', value: style.highlight, id: 'highlight', onInput: () => setStyle('highlight', color.value, false), onChange: () => store.commit() });

    this.element.replaceChildren(...[
      button('✨ Subtitr yozish', () => void this.generate(), { class: 'primary wide', id: 'transcribe' }),
      h('p', { class: 'hint' }, 'O‘zbekcha AI model shu kompyuterda ishlaydi. Birinchi safar ≈174 MB yuklanadi.'),
      h('h3', {}, 'Uslub'),
      h('div', { class: 'chips' }, [
        ...SUBTITLE_PRESETS,
        // motion yoqilgan bo‘lsa, uning animatsiyali subtitriga qaytsa bo‘ladi
        ...(project.motionEdit ? [{ id: `m-${project.motionEdit.style}` as const, label: '✦ Motion' }] : []),
      ].map((p) => button(p.label, () => setStyle('preset', p.id), { class: style.preset === p.id ? 'on' : '', 'data-preset': p.id }))),
      slider('Harf o‘lchami', style.size, {
        min: 0.6, max: 1.8, step: 0.05, reset: 1, format: (v) => `${Math.round(v * 100)}%`,
        input: (v) => setStyle('size', v, false), change: () => store.commit(),
      }),
      field('Shrift', select(Object.entries(FONTS).map(([id, f]) => [id as FontId, f.label] as const), style.font ?? 'tizim',
        (v) => setStyle('font', v), { id: 'subtitleFont' })),
      field('Joylashuv', select([['bottom', 'Pastda'], ['middle', 'O‘rtada'], ['top', 'Yuqorida']], style.position,
        (v) => {
          delete store.project.subtitle.y;
          setStyle('position', v);
        }, { id: 'subPosition' })),
      slider('Balandligi (yuqoridan)', height, {
        min: 0.05, max: 0.95, step: 0.01, format: (v) => `${Math.round(v * 100)}%`,
        input: (v) => setStyle('y', v, false), change: () => store.commit(),
      }),
      covered ? h('p', { class: 'hint' }, 'Reels’da bu balandlik ilova tugmalari yoki tavsif ostida qolishi mumkin.') : null,
      h('label', { class: 'check' }, color, 'Ajratish rangi'),
      h('div', { class: 'row' },
        button('SRT import', () => void this.importSrt(), { id: 'srtImport' }),
        button('SRT eksport', () => this.exportSrt(), { id: 'srtExport', disabled: !cues.length })),
      h('h3', {}, `Matn (${cues.length})`),
      h('div', { class: 'row' },
        button('＋ Qo‘shish', () => this.add(), { id: 'addCue', disabled: !project.clips.length }),
        button('Hammasini o‘chirish', () => store.update((p) => (p.cues = [])), { class: 'danger', disabled: !project.cues.length })),
      h('div', { class: 'list' }, cues.map((c) => {
        const text = h('textarea', { rows: 1, spellcheck: false, 'aria-label': 'Subtitr matni' });
        text.value = c.words.map((w) => w.text).join(' ');
        text.addEventListener('focus', () => this.ctx.player.seek(c.start + 0.01));
        text.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            text.blur();
          }
        });
        text.addEventListener('change', () => {
          const cue = store.project.cues.find((x) => x.id === c.cue.id);
          if (!cue) return;
          retimeCue(cue, text.value);
          if (!cue.words.length) store.project.cues = store.project.cues.filter((x) => x !== cue);
          text.blur();
          store.commit();
        });
        return h('div', { class: `cue-row${selection?.kind === 'cue' && selection.id === c.cue.id ? ' on' : ''}` },
          button(clock(c.start), () => this.ctx.player.seek(c.start + 0.01), { title: 'Shu joyga o‘tish' }),
          text,
          button('×', () => store.update((p) => (p.cues = p.cues.filter((x) => x.id !== c.cue.id))), { title: 'O‘chirish' }));
      })),
    ].filter((n): n is HTMLElement => !!n));
  }

  private async generate() {
    const { store, media } = this.ctx;
    if (store.project.cues.length && !confirm('Mavjud subtitrlar yangisi bilan almashtiriladi. Davom etilsinmi?')) return;
    const cues = await this.ctx.job('Subtitr yozish', (report, signal) => transcribe(store.project, media, report, signal));
    if (!cues) return;
    if (!cues.length) return this.ctx.toast('Nutq topilmadi.', true);
    store.update((p) => (p.cues = cues));
    this.ctx.toast(`${cues.length} ta subtitr yozildi.`);
  }

  private add() {
    const { store, player } = this.ctx;
    const placed = place(store.project.clips);
    const t = player.time;
    const host = placed.find((p) => t >= p.start && t < p.end) ?? placed.at(-1);
    if (!host) return;
    const start = Math.min(Math.max(t, host.start), host.end - 0.3) - host.start + host.clip.in;
    const words = distribute('Yangi subtitr', start, Math.min(start + 2, host.clip.in + host.clip.duration));
    store.update((p) => p.cues.push({ id: uid(), anchor: host.clip.id, words }));
  }

  private async importSrt() {
    const [file] = await pickFiles('.srt');
    if (!file) return;
    const entries = parseSrt(await file.text());
    if (!entries.length) return this.ctx.toast('SRT faylda subtitr topilmadi.', true);
    if (!this.ctx.store.project.clips.length) return this.ctx.toast('Avval video yoki rasm qo‘shing.', true);
    this.ctx.store.update((p) => (p.cues = cuesFromSrt(p, entries)));
    this.ctx.toast(`${entries.length} ta subtitr yuklandi.`);
  }

  private exportSrt() {
    download(new Blob([projectSrt(this.ctx.store.project)], { type: 'application/x-subrip' }), 'rico-ai.srt');
  }
}
