/** «Matndan video» bo‘limi: personaj yoki ovoz, ssenariy, sahnalarga rasm va mimika. */
import { character, CHARACTERS, DRESS, portraitUrl } from '../characters/catalog';
import type { Dress, EmotionId } from '../core/types';
import { EMOTIONS } from '../face/emotions';
import { applyDress, characterAsset, dressAssets } from '../features/characters';
import { applyScenes, splitScenes } from '../features/script';
import { createScenes, sceneMedia } from '../features/script2video';
import { ACCEPT } from './mediaPanel';
import type { Ctx, Panel } from './context';
import { button, checkbox, field, h, pickFiles, select } from './dom';

const MANNERS = [
  ['narrator/book', 'Hikoya (kitob)'], ['narrator/article', 'Maqola'], ['narrator/news', 'Yangiliklar'],
  ['narrator/tale', 'Ertak'], ['assistant/warm', 'Samimiy suhbat'], ['assistant/cheerful', 'Quvnoq'],
  ['assistant_formal/warm', 'Rasmiy nutq'], ['operator/persuasive', 'Reklama'],
] as const;

/** kiyim rejimi almashganda nutq ohangi ham mos holga o‘tadi */
const DRESS_MANNER: Record<Dress, string> = { rasmiy: 'assistant_formal/warm', norasmiy: 'assistant/warm' };

const MOODS = EMOTIONS.map((e) => [e.id, e.label] as const);

export class ScriptPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private picks: (string | null)[] = [];
  private moods: EmotionId[] = [];
  private replace = true;
  // boshqaruvlar bir marta yaratiladi: qayta chizish matndagi kursorni va bosishni buzmasin
  private text = h('textarea', { id: 'script', rows: 7, spellcheck: false, placeholder: 'Ssenariyni yozing.\nBo‘sh qator — yangi sahna.' });
  private voice = select([
    ...CHARACTERS.map((c) => [c.id, `${c.name} — ${c.age} yosh`] as [string, string]),
    ['f1', 'Ayol ovozi (rasmsiz)'], ['m1', 'Erkak ovozi (rasmsiz)'],
  ], 'f1', (v) => this.ctx.store.update((p) => (p.script.voice = v)), { id: 'voice' });
  private manner = select(MANNERS, 'narrator/book', (v) => this.ctx.store.update((p) => (p.script.manner = v)), { id: 'manner' });
  private cards = h('div', { class: 'characters', role: 'group', 'aria-label': 'Personajlar' });
  private dress = h('div', { class: 'dress', role: 'group', 'aria-label': 'Kiyim' });
  private place = button('＋ Personaj rasmini vaqt chizig‘iga', () => void this.addPortrait(), { class: 'wide', id: 'addCharacter' });
  private heading = h('h3');
  private scenes = h('div', { class: 'list' });
  private create = button('✨ Video yaratish', () => void this.generate(), { class: 'primary wide', id: 'createVideo' });
  /** kartochkalar qaysi holat uchun chizilgan */
  private drawn = '';

  constructor(private ctx: Ctx) {
    this.text.addEventListener('input', () => {
      ctx.store.project.script.text = this.text.value;
      this.renderScenes();
    });
    this.text.addEventListener('change', () => ctx.store.commit());
    this.element.append(
      h('h3', {}, 'Personaj'),
      this.cards,
      this.dress,
      this.place,
      h('h3', {}, 'Ssenariy'),
      this.text,
      h('p', { class: 'hint' }, 'Mimikani matnning o‘zida almashtirish mumkin: [tabassum], [hayrat], [kulgi], [g‘amgin]…'),
      field('Ovoz', this.voice),
      field('O‘qish uslubi', this.manner),
      button('＋ Rasm yoki video yuklash', () => void this.upload(), { class: 'wide', id: 'sceneUpload' }),
      this.heading,
      this.scenes,
      checkbox('Vaqt chizig‘i almashtirilsin', this.replace, (v) => (this.replace = v)),
      this.create,
      h('p', { class: 'hint' }, 'Ovoz shu kompyuterda yaratiladi. Birinchi safar ≈118 MB model yuklanadi. Raqamlar o‘zi so‘zga aylantiriladi.'),
    );
  }

  update() {
    const { script } = this.ctx.store.project;
    if (document.activeElement !== this.text && this.text.value !== script.text) this.text.value = script.text;
    this.voice.value = script.voice;
    this.manner.value = script.manner;
    if (!this.manner.value) this.manner.value = MANNERS[0][0];
    this.renderCharacters();
    this.renderScenes();
  }

  private renderCharacters() {
    const { script } = this.ctx.store.project;
    const dress = script.dress ?? 'norasmiy';
    this.place.hidden = !character(script.voice);
    const state = `${script.voice}|${dress}`;
    if (state === this.drawn) return;
    this.drawn = state;
    this.cards.replaceChildren(...CHARACTERS.map((c) => button([
      h('img', { src: portraitUrl(c, dress, import.meta.env.BASE_URL), alt: '', loading: 'lazy', width: 48, height: 60 }),
      h('b', {}, c.name),
      h('small', {}, `${c.age} yosh`),
    ], () => this.choose(c.id), {
      class: script.voice === c.id ? 'character on' : 'character', 'data-character': c.id,
      'aria-pressed': String(script.voice === c.id), title: `${c.name}, ${c.age} yosh, ${c.gender}`,
    })));
    this.dress.replaceChildren(...DRESS.map(([id, label]) => button(label, () => void this.wear(id), {
      class: id === dress ? 'on' : '', 'data-dress': id, 'aria-pressed': String(id === dress),
    })));
  }

  /** Personaj tanlash: ovozi va rasmi birga keladi. Qayta bosilsa — oddiy ovoz. */
  private choose(id: string) {
    this.ctx.store.update((p) => {
      p.script.voice = p.script.voice === id ? character(id)!.voice.base : id;
      // sahnaga avval tanlangan rasm personaj o‘rnini bosib qo‘ymasin
      this.picks = [];
    });
  }

  private async wear(dress: Dress) {
    const { store, media } = this.ctx;
    if ((store.project.script.dress ?? 'norasmiy') === dress) return;
    let swaps;
    try {
      swaps = await dressAssets(store.project, media, dress);
    } catch (e) {
      return this.ctx.toast(e instanceof Error ? e.message : String(e), true);
    }
    store.update((p) => {
      p.script.dress = dress;
      p.script.manner = DRESS_MANNER[dress];
      applyDress(p, swaps);
    });
  }

  private async addPortrait() {
    const { store, media } = this.ctx;
    const who = character(store.project.script.voice);
    if (!who) return;
    try {
      const asset = await characterAsset(store.project, media, who, store.project.script.dress ?? 'norasmiy');
      store.update((p) => {
        if (!p.assets.some((a) => a.id === asset.id)) p.assets.push(asset);
      });
      this.ctx.addToTimeline(asset.id);
    } catch (e) {
      this.ctx.toast(e instanceof Error ? e.message : String(e), true);
    }
  }

  private renderScenes() {
    const { project } = this.ctx.store;
    const scenes = splitScenes(project.script.text);
    const who = character(project.script.voice);
    const media = sceneMedia(project).filter((a) => !a.character);
    const options: [string, string][] = [['', who ? who.name : 'Avtomatik'], ...media.map((a) => [a.id, a.name] as [string, string])];
    this.heading.textContent = `Sahnalar (${scenes.length})`;
    this.create.disabled = !scenes.length;
    this.scenes.replaceChildren(...scenes.map((text, i) => {
      const picked = options.some(([id]) => id === this.picks[i]) ? this.picks[i]! : '';
      return h('div', { class: 'scene' },
        h('p', {}, `${i + 1}. ${text}`),
        select(options, picked, (v) => (this.picks[i] = v || null), { 'aria-label': `${i + 1}-sahna rasmi` }),
        select(MOODS, this.moods[i] ?? 'neytral', (v) => (this.moods[i] = v), { 'aria-label': `${i + 1}-sahna mimikasi` }));
    }));
  }

  private async upload() {
    const files = await pickFiles(ACCEPT, true);
    if (files.length) await this.ctx.importFiles(files, false);
  }

  private async generate() {
    const { store, media, player } = this.ctx;
    const inputs = splitScenes(store.project.script.text).map((text, i) => ({ text, assetId: this.picks[i] ?? null, emotion: this.moods[i] }));
    if (this.replace && store.project.clips.length && !confirm('Vaqt chizig‘idagi kliplar va subtitrlar almashtiriladi. Davom etilsinmi?')) return;
    const built = await this.ctx.job('Matndan video', (report, signal) => createScenes(store.project, media, inputs, report, signal));
    if (!built?.length) return;
    player.pause();
    store.update((p) => applyScenes(p, built, this.replace));
    player.seek(0);
    this.ctx.toast(`Video tayyor: ${built.length} ta sahna.`);
  }
}
