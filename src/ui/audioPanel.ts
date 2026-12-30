/** «Ovoz» bo‘limi: musiqa, tovush effektlari, ovoz yozish, matndan ovoz, ritm belgilari va balandlik. */
import { sfxWave, SFX_GAIN } from '../motion/sfx';
import type { SfxName } from '../motion/styles';
import { CHARACTERS } from '../characters/catalog';
import { toFrame } from '../core/timeline';
import { emptyProject, type Asset, type AudioClip, type MixSettings, type Project } from '../core/types';
import { addMarkers, addSound, beatsOf } from '../features/audioItems';
import { addAsset } from '../features/edit';
import { renderMusic, STYLES, type Style } from '../features/music';
import { VOICE_RATE } from '../features/script';
import { normalizeForSpeech } from '../features/uznum';
import { encodeWav, SR } from '../media/decode';
import { speak } from '../voice/apply';
import { startRecording, type Recording } from '../voice/record';
import type { Ctx, Panel } from './context';
import { button, checkbox, field, h, pickFiles, select, slider } from './dom';
import { section } from './lookSections';

type VolumeKey = 'voiceVolume' | 'musicVolume' | 'sfxVolume';

const SFX_LABELS: Record<SfxName, string> = {
  whoosh: 'Shamol', swish: 'Silkish', impact: 'Zarba', boom: 'Portlash', riser: 'Ko‘tarilish', pop: 'Pop',
  boing: 'Prujina', click: 'Chiqillash', beep: 'Signal', blip: 'Raqamli', power: 'Quvvat', glitch: 'Glitch',
  zap: 'Elektr', chime: 'Qo‘ng‘iroq', sparkle: 'Jilva', tape: 'Kaseta', punch: 'Musht', type: 'Tugma',
};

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
  private recording: Recording | null = null;
  private meter = h('p', { class: 'hint', id: 'recMeter' }, '0.0 s');
  private playWhile = false;
  private text = '';
  private voice = 'dilnoza';

  /** `music` — «Musiqa» bo‘limi, `sound` — «Ovoz effektlari» (effekt, yozish, matndan ovoz) */
  constructor(private ctx: Ctx, private part: 'music' | 'sound') {}

  update() {
    // matn yozilayotganda qayta chizilmaydi
    if (document.activeElement?.tagName === 'TEXTAREA' && this.element.contains(document.activeElement)) return;
    const { store } = this.ctx;
    const { project } = store;
    const { mix } = project;
    const music = project.audio.filter((a) => a.role === 'music');
    const setMix = <K extends keyof MixSettings>(key: K, value: MixSettings[K]) => store.update((p) => (p.mix[key] = value));
    const text = h('textarea', { rows: 3, id: 'ttsText', placeholder: 'Ovozga o‘qiladigan matn', 'aria-label': 'Matn' });
    text.value = this.text;
    text.addEventListener('input', () => (this.text = text.value));

    const duck = [
      checkbox('Nutq paytida musiqani pasaytirish', mix.duck, (v) => setMix('duck', v)),
      slider('Qancha pasaytirilsin', mix.duckDb, {
        min: 6, max: 24, step: 1, reset: 14, disabled: !mix.duck, format: (v) => `${v} dB`,
        input: (v) => {
          store.project.mix.duckDb = v;
          store.preview();
        },
        change: () => store.commit(),
      }),
    ];
    const normalize = [
      checkbox('Ovoz balandligini tekislash', mix.normalize, (v) => setMix('normalize', v)),
      h('p', { class: 'hint' }, 'Nutq −18 dBFS, musiqa −20 dBFS darajaga keltiriladi; surgichlar va har klip balandligi ustiga qo‘shimcha qo‘llanadi.'),
    ];
    const level = h('p', { class: 'hint' }, 'Surgichni qo‘yib yuborganda o‘zgarish eshitiladi. Ikki marta bosish — asl qiymat.');

    if (this.part === 'music') {
      this.element.replaceChildren(
        ...music.map((item) => this.track(item)),
        button(music.length ? '⇄ Musiqani almashtirish' : '＋ Musiqa qo‘shish', () => void this.pick(), {
          class: music.length ? 'wide' : 'wide primary', id: 'addMusic',
        }),
        section('ready', 'Tayyor musiqalar (o‘zimizniki)', [
          h('div', { class: 'chips' }, STYLES.map((s) => button(s.label, () => void this.ready(s), { 'data-music': s.id }))),
        ], true),
        h('p', { class: 'hint' }, !music.length
          ? 'Kompyuteringizdagi musiqa faylini yoki tayyor musiqani tanlang. U video oxirigacha takrorlanadi.'
          : project.clips.length
            ? 'Kesish va asta boshlanishini sozlash uchun vaqt chizig‘ida musiqani tanlang.'
            : 'Musiqa video yoki rasm qo‘shilgach eshitiladi.'),
        section('beats', `Ritm belgilari${project.markers?.length ? ` · ${project.markers.length}` : ''}`, [
          button('🥁 Musiqadan ritmni topish', () => void this.beats(), { class: 'wide', id: 'detectBeats', disabled: !project.audio.length }),
          h('div', { class: 'row' },
            button('＋ Belgi (M)', () => store.update((p) => addMarkers(p, [toFrame(this.ctx.player.time)])), { id: 'addMarker' }),
            button('Tozalash', () => store.update((p) => delete p.markers), { id: 'clearMarkers', disabled: !project.markers?.length })),
          h('p', { class: 'hint' }, 'Kliplar va elementlar belgilarga yopishadi. «Media → Avto» bo‘limida ritmga moslab montaj qilish mumkin.'),
        ]),
        h('h3', {}, 'Balandlik'),
        volumeSlider(this.ctx, 'musicVolume', 'Musiqa'),
        ...duck,
        ...normalize,
        level,
      );
      return;
    }

    this.element.replaceChildren(
      section('sfx', 'Tovush effektlari', [
        h('div', { class: 'chips' }, (Object.keys(SFX_GAIN) as SfxName[]).map((name) =>
          button(SFX_LABELS[name], () => void this.effect(name), { 'data-sfx': name }))),
        h('p', { class: 'hint' }, 'Effekt kursor turgan joyga qo‘shiladi.'),
      ], true),
      section('record', 'Ovoz yozish', this.recording ? [
        this.meter,
        h('div', { class: 'row' },
          button('■ To‘xtatish', () => this.recording?.stop(), { class: 'primary', id: 'recStop' }),
          button('Bekor qilish', () => this.recording?.cancel(), { id: 'recCancel' })),
      ] : [
        button('🎤 Yozishni boshlash', () => void this.record(), { class: 'wide', id: 'recStart' }),
        checkbox('Yozish paytida video o‘ynasin (naushnik taqing)', this.playWhile, (v) => (this.playWhile = v)),
        h('p', { class: 'hint' }, 'Ovoz kursor turgan joydan qo‘yiladi. Shovqinni keyin «Sozlash» bo‘limida tozalash mumkin.'),
      ]),
      section('tts', 'Matndan ovoz', [
        text,
        field('Ovoz', select([
          ...CHARACTERS.map((c) => [c.id, `${c.name} (${c.gender}, ${c.age})`] as const),
          ['f1', 'Oddiy ayol ovozi'], ['m1', 'Oddiy erkak ovozi'],
        ], this.voice, (v) => (this.voice = v), { id: 'ttsVoice' })),
        button('🗣 Ovozga o‘qish', () => void this.speech(), { class: 'wide', id: 'ttsRun' }),
        h('p', { class: 'hint' }, 'O‘zbekcha ovoz modeli shu kompyuterda ishlaydi; birinchi safar yuklab olinadi.'),
      ]),
      h('h3', {}, 'Balandlik'),
      volumeSlider(this.ctx, 'voiceVolume', 'Matn ovozi (nutq)'),
      volumeSlider(this.ctx, 'sfxVolume', 'Ovoz effektlari'),
      ...normalize,
      level,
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

  /** shu nomli tayyor fayl loyihada bo‘lsa o‘shani, bo‘lmasa yangisini yaratadi */
  private async made(name: string, samples: () => Float32Array | Promise<Float32Array>, rate = SR): Promise<Asset | null> {
    const found = this.ctx.store.project.assets.find((a) => a.name === name && a.kind === 'audio');
    if (found && this.ctx.media.get(found.id)) return found;
    const file = new File([encodeWav(await samples(), rate)], name, { type: 'audio/wav' });
    const [asset] = await this.ctx.importFiles([file], false);
    return asset ?? null;
  }

  private async ready(style: Style) {
    const asset = await this.made(`${style.label}.wav`, () => renderMusic(style));
    if (!asset) return;
    this.ctx.store.update((p) => setMusic(p, asset.id));
    this.ctx.toast(`Musiqa qo‘yildi: ${style.label}`);
  }

  private async effect(name: SfxName) {
    const t = toFrame(this.ctx.player.time);
    if (this.ctx.store.project.tracks.sfx?.locked) return this.ctx.toast('Effektlar yo‘lagi qulflangan.', true);
    const asset = await this.made(`Effekt - ${SFX_LABELS[name]}.wav`, () => sfxWave(name));
    if (!asset) return;
    let id = '';
    this.ctx.store.update((p) => (id = addSound(p, asset, 'sfx', t).id));
    this.ctx.select({ kind: 'audio', id });
  }

  private async record() {
    const { player } = this.ctx;
    const at = toFrame(player.time);
    player.pause();
    try {
      this.recording = await startRecording((seconds, level) => {
        this.meter.textContent = `⏺ ${seconds.toFixed(1)} s ${'▮'.repeat(Math.round(level * 16))}`;
      });
    } catch (e) {
      return this.ctx.toast(e instanceof Error ? e.message : String(e), true);
    }
    this.update();
    if (this.playWhile) void player.play();
    const blob = await this.recording.done;
    this.recording = null;
    player.pause();
    this.update();
    if (!blob || !blob.size) return;
    const [asset] = await this.ctx.importFiles([new File([blob], `Ovoz yozuvi ${new Date().toLocaleTimeString('uz')}.webm`, { type: blob.type })], false);
    if (!asset || asset.kind !== 'audio') return;
    let id = '';
    this.ctx.store.update((p) => (id = addSound(p, asset, 'voice', at).id));
    this.ctx.select({ kind: 'audio', id });
  }

  private async speech() {
    const said = this.text.trim();
    if (!said) return this.ctx.toast('Avval matn yozing.', true);
    const t = toFrame(this.ctx.player.time);
    const voice = this.voice;
    const samples = await this.ctx.job('Matndan ovoz', async (report, signal) => {
      const items = [{ text: normalizeForSpeech(said), role: 'narrator', manner: 'book' }];
      return (await speak(items, voice, report, signal))[0];
    });
    if (!samples?.length) return;
    const asset = await this.made(`Matn - ${said.slice(0, 24).replace(/[\\/:*?"<>|]+/g, ' ')} (${voice}).wav`, () => samples, VOICE_RATE);
    if (!asset) return;
    let id = '';
    this.ctx.store.update((p) => (id = addSound(p, asset, 'voice', t).id));
    this.ctx.select({ kind: 'audio', id });
  }

  private async beats() {
    const { store, media, selection } = this.ctx;
    if (!store.project.audio.length) return this.ctx.toast('Avval musiqa qo‘shing.', true);
    const times = await this.ctx.job('Ritmni topish', (report) => {
      report(null, 'Musiqa tahlil qilinmoqda…');
      return beatsOf(store.project, media, selection?.id);
    });
    if (times === undefined) return;
    if (!times) return this.ctx.toast('Avval musiqa qo‘shing.', true);
    if (!times.length) return this.ctx.toast('Bu ovozda aniq ritm topilmadi.', true);
    store.update((p) => {
      delete p.markers;
      addMarkers(p, times);
    });
    this.ctx.toast(`${times.length} ta ritm belgisi qo‘yildi.`);
  }
}
