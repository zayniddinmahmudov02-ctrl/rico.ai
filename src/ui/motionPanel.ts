/** «Motion» bo‘limi: faqat tur tanlanadi — animatsiya, ovoz, subtitr va grafika o‘zi qo‘shiladi. */
import { place, placeCues } from '../core/timeline';
import type { MotionStyleId } from '../core/types';
import { speechSpans, transcribe } from '../features/transcribe';
import { applyMotion } from '../motion/apply';
import { drawMotionCue } from '../motion/captions';
import { drawGraphics } from '../motion/graphics';
import { motionFrame, soundHits, type Beat } from '../motion/plan';
import { MOTION_STYLES, motionStyle, type MotionStyle } from '../motion/styles';
import { volumeSlider } from './audioPanel';
import type { Ctx, Panel } from './context';
import { button, h } from './dom';

/** namuna kadri uchun qisqa «video»: ikki so‘z va bir nechta urg‘u */
const BEATS: Beat[] = [
  { t: 0, kind: 'intro', n: 0 }, { t: 2, kind: 'beat', n: 1 }, { t: 4, kind: 'cut', n: 2 }, { t: 6, kind: 'beat', n: 3 },
];
const WORDS = [{ text: 'Yangi', start: 0.2, end: 1.1 }, { text: 'video', start: 1.2, end: 7 }];
const CUE = { cue: { id: 'namuna', anchor: null, words: WORDS }, words: WORDS, start: 0.2, end: 7 };
const STILL = 2.45;
const LOOP = 7;

function drawSample(canvas: HTMLCanvasElement, style: MotionStyle, t: number) {
  const ctx = canvas.getContext('2d')!;
  const { width, height } = canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const back = ctx.createLinearGradient(0, 0, width, height);
  back.addColorStop(0, '#4a5c82');
  back.addColorStop(1, '#1d2438');
  ctx.fillStyle = back;
  ctx.fillRect(0, 0, width, height);
  // odam silueti: bezaklar tasvirni qanchalik yopishi ko‘rinsin
  ctx.fillStyle = '#8d9abb';
  ctx.beginPath();
  ctx.arc(width / 2, height * 0.4, width * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(width / 2, height, width * 0.32, height * 0.38, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  const scale = Math.min(width, height) / 1080;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const [w, h] = [width / scale, height / scale];
  drawGraphics(ctx, w, h, t, { style, beats: BEATS, total: LOOP });
  if (t >= CUE.start) {
    const subtitle = { preset: `m-${style.id}` as const, size: 1.6, position: 'bottom' as const, highlight: style.accent };
    drawMotionCue(ctx, w, h, t, CUE, t >= WORDS[1].start ? 1 : 0, subtitle, 0.77);
  }
}

export class MotionPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private status = h('div', { class: 'motion-status' });
  private cards: { id: MotionStyleId; element: HTMLButtonElement }[] = [];

  constructor(private ctx: Ctx) {
    const grid = h('div', { class: 'motion-grid' });
    for (const style of MOTION_STYLES) {
      const canvas = h('canvas', { width: 270, height: 270, 'aria-hidden': 'true' });
      const card = button([canvas, h('b', {}, style.label), h('span', {}, style.note)], () => this.choose(style.id), {
        class: 'motion-card', 'data-motion': style.id,
      });
      drawSample(canvas, style, STILL);
      let frame = 0;
      card.addEventListener('pointerenter', () => {
        const start = performance.now();
        const loop = (now: number) => {
          drawSample(canvas, style, (Math.max(0, now - start) / 1000) % LOOP);
          frame = requestAnimationFrame(loop);
        };
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(loop);
      });
      card.addEventListener('pointerleave', () => {
        cancelAnimationFrame(frame);
        drawSample(canvas, style, STILL);
      });
      this.cards.push({ id: style.id, element: card });
      grid.append(card);
    }
    this.element.append(this.status, grid);
  }

  update() {
    const { store } = this.ctx;
    const { project } = store;
    const style = motionStyle(project.motionEdit?.style);
    for (const card of this.cards) {
      card.element.classList.toggle('on', card.id === style?.id);
      card.element.setAttribute('aria-pressed', String(card.id === style?.id));
    }

    if (!style) {
      this.status.replaceChildren(
        h('p', { class: 'hint' }, 'Turini tanlang: kamera animatsiyasi, ovoz effektlari, subtitr va motion grafikalar o‘zi qo‘shiladi.'),
      );
      return;
    }

    const placed = place(project.clips);
    const cues = placeCues(project, placed);
    const motion = motionFrame(project, placed, cues)!;
    const speech = !cues.length && speechSpans(project).length > 0;
    this.status.replaceChildren(...[
      h('p', { id: 'motionSummary' }, h('b', {}, style.label), project.clips.length
        ? ` yoqildi: ${motion.beats.length} ta animatsiya, ${soundHits(motion, cues).length} ta ovoz effekti.`
        : ' tanlandi. Video yoki rasm qo‘shsangiz, o‘zi qo‘llanadi.'),
      h('div', { class: 'row' },
        button('▶ Ko‘rish', () => this.preview(), { id: 'motionPlay', disabled: !project.clips.length }),
        button('✕ O‘chirish', () => store.update((p) => applyMotion(p, null)), { id: 'motionOff', class: 'danger' })),
      volumeSlider(this.ctx, 'sfxVolume', 'Ovoz effektlari balandligi'),
      speech ? button('✨ Subtitr yozish', () => void this.subtitles(), { class: 'primary wide', id: 'motionSubtitles' }) : null,
      speech ? h('p', { class: 'hint' }, 'Nutq matnga aylanadi va shu turning subtitri bilan chiqadi.') : null,
      !speech && !cues.length ? h('p', { class: 'hint' }, 'Animatsiyali subtitr uchun «Matn» yoki «Qahramonlar» bo‘limida matn qo‘shing.') : null,
    ].filter((n): n is HTMLElement => !!n));
  }

  private choose(id: MotionStyleId) {
    this.ctx.store.update((p) => applyMotion(p, id));
    // tanlangan zahoti natija ko‘rinsin
    if (this.ctx.store.project.clips.length) this.preview();
  }

  private preview() {
    const { player } = this.ctx;
    player.pause();
    player.seek(0);
    void player.play();
  }

  private async subtitles() {
    const { store, media, player } = this.ctx;
    player.pause();
    const cues = await this.ctx.job('Subtitr yozish', (report, signal) => transcribe(store.project, media, report, signal));
    if (!cues) return;
    if (!cues.length) return this.ctx.toast('Nutq topilmadi.', true);
    store.update((p) => (p.cues = cues));
    this.ctx.toast(`${cues.length} ta subtitr yozildi.`);
  }
}
