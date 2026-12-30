/** «Avto» bo‘limi: jimliklarni kesish. Ovoz sozlamalari — «Ovoz» bo‘limida. */
import { applyCuts, cuttable, planCuts } from '../features/automontage';
import type { Ctx, Panel } from './context';
import { button, checkbox, h, slider } from './dom';

const seconds = (v: number) => `${v.toFixed(2)} s`;

export class AutoPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private options = { auto: true, thresholdDb: -40, minSilence: 0.5, padding: 0.12 };

  constructor(private ctx: Ctx) {}

  update() {
    const { store } = this.ctx;
    const o = this.options;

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
      button('✂ Jimliklarni kesish', () => void this.cut(), {
        class: 'primary wide', id: 'cutSilence', disabled: !cuttable(store.project).length,
      }),
    );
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
}
