/** «Ovoz» bo‘limi: fon musiqasi, matn ovozi, musiqa va effektlar balandligi. */
import { emptyProject, type AudioClip, type MixSettings, type Project } from '../core/types';
import { addAsset } from '../features/edit';
import type { Ctx, Panel } from './context';
import { button, checkbox, h, pickFiles, slider } from './dom';

type VolumeKey = 'voiceVolume' | 'musicVolume' | 'sfxVolume';

/** Umumiy balandlik surgichi («Ovoz» va «Motion» bo‘limlarida). Sudrab bo‘lingach eshitiladi. */
export function volumeSlider(ctx: Ctx, key: VolumeKey, label: string): HTMLElement {
  const { store } = ctx;
  return slider(label, store.project.mix[key], {
    min: 0, max: 2, step: 0.05, reset: emptyProject().mix[key], format: (v) => `${Math.round(v * 100)}%`,
    input: (v) => {
      store.project.mix[key] = v;
      store.preview();
    },
    change: () => store.commit(),
  });
}

/** Fondagi musiqa bitta: yangisi oldingilarining o‘rnini oladi. */
function setMusic(project: Project, assetId: string): void {
  const asset = project.assets.find((a) => a.id === assetId);
  if (!asset) return;
  project.audio = project.audio.filter((a) => a.role !== 'music');
  addAsset(project, asset);
}

export class AudioPanel implements Panel {
  element = h('div', { class: 'panel-body' });

  constructor(private ctx: Ctx) {}

  update() {
    const { store } = this.ctx;
    const { project } = store;
    const { mix } = project;
    const music = project.audio.filter((a) => a.role === 'music');
    const setMix = <K extends keyof MixSettings>(key: K, value: MixSettings[K]) => store.update((p) => (p.mix[key] = value));

    this.element.replaceChildren(
      h('h3', {}, 'Musiqa'),
      ...music.map((item) => this.track(item)),
      button(music.length ? '⇄ Musiqani almashtirish' : '＋ Musiqa qo‘shish', () => void this.pick(), {
        class: music.length ? 'wide' : 'wide primary', id: 'addMusic',
      }),
      h('p', { class: 'hint' }, !music.length
        ? 'Kompyuteringizdagi musiqa faylini tanlang. U video oxirigacha takrorlanadi.'
        : project.clips.length
          ? 'Kesish va asta boshlanishini sozlash uchun vaqt chizig‘ida musiqani tanlang.'
          : 'Musiqa video yoki rasm qo‘shilgach eshitiladi.'),
      h('h3', {}, 'Balandlik'),
      volumeSlider(this.ctx, 'voiceVolume', 'Matn ovozi (nutq)'),
      volumeSlider(this.ctx, 'sfxVolume', 'Ovoz effektlari'),
      volumeSlider(this.ctx, 'musicVolume', 'Musiqa'),
      h('p', { class: 'hint' }, project.motionEdit
        ? 'Surgichni qo‘yib yuborganda o‘zgarish eshitiladi. Ikki marta bosish — asl qiymat.'
        : 'Ovoz effektlari «Motion» bo‘limida tur tanlanganda qo‘shiladi.'),
      h('h3', {}, 'Nutq va musiqa'),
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
      h('p', { class: 'hint' }, 'Nutq −18 dBFS, musiqa −20 dBFS darajaga keltiriladi; yuqoridagi surgichlar va har klip balandligi ustiga qo‘shimcha qo‘llanadi.'),
    );
  }

  private track(item: AudioClip): HTMLElement {
    const { store } = this.ctx;
    const name = store.project.assets.find((a) => a.id === item.assetId)?.name ?? 'Musiqa';
    return h('div', { class: 'row end track', title: name },
      h('span', { class: 'grow' }, `🎵 ${name}`),
      button('🗑', () => {
        this.ctx.select(null);
        store.update((p) => (p.audio = p.audio.filter((a) => a.id !== item.id)));
      }, { class: 'danger', title: 'Musiqani olib tashlash', 'aria-label': `${name} — olib tashlash` }));
  }

  private async pick() {
    const files = await pickFiles('audio/*');
    if (!files.length) return;
    const [asset] = await this.ctx.importFiles(files, false);
    if (!asset) return;
    if (asset.kind !== 'audio') return this.ctx.toast('Bu musiqa fayli emas.', true);
    this.ctx.store.update((p) => setMusic(p, asset.id));
  }
}
