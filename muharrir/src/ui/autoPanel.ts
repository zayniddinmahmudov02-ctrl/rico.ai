/** «Avto» bo‘limi: jimliklarni kesish, musiqani pasaytirish, ovozni tekislash. */
import type { MixSettings } from '../core/types';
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
    const { mix } = store.project;
    const o = this.options;
    const setMix = <K extends keyof MixSettings>(key: K, value: MixSettings[K]) => store.update((p) => (p.mix[key] = value));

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
      h('h3', {}, 'Ovoz'),
      checkbox('Nutq paytida musiqani pasaytirish', mix.duck, (v) => setMix('duck', v)),
      slider('Qancha pasaytirilsin', mix.duckDb, {
        min: 6, max: 24, step: 1, reset: 14, disabled: !mix.duck, format: (v) => `${v} dB`,
        input: (v) => {
          store.project.mix.duckDb = v;
          store.preview();
        },
        change: () => store.commit(),
      }),
      checkbox('Ovoz balandligini tekislash', mix.normalize, (v) => setMix('normalize', v)),
      h('p', { class: 'hint' }, 'Nutq −18 dBFS, musiqa −20 dBFS darajaga keltiriladi; har klip balandligi ustiga qo‘shimcha qo‘llanadi.'),
    );
  }

  private async cut() {
    const { store, media, player } = this.ctx;
    const { auto, thresholdDb, minSilence, padding } = this.options;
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
