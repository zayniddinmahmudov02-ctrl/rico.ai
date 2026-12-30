/** «Matndan video» bo‘limi: personaj yoki o‘z rasmingiz, ovoz, ssenariy, montaj va taqdimotchi modeli. */
import { character, CHARACTERS, DRESS, portraitUrl } from '../characters/catalog';
import type { Asset, Dress, EmotionId, Project } from '../core/types';
import { EMOTIONS } from '../face/emotions';
import { hasFace } from '../face/face';
import { applyDress, characterAsset, dressAssets } from '../features/characters';
import { applyScenes } from '../features/script';
import { createScenes, pairScript, sceneMedia, scriptSentences, type SceneInput } from '../features/script2video';
import { myVoices } from '../voice/picker';
import { AvatarControls } from './avatarControls';
import { ACCEPT } from './mediaPanel';
import type { Ctx, Panel } from './context';
import { button, checkbox, field, h, pickFiles, select } from './dom';
import { photoThumb } from './faces';

const MANNERS = [
  ['narrator/book', 'Hikoya (kitob)'], ['narrator/article', 'Maqola'], ['narrator/news', 'Yangiliklar'],
  ['narrator/tale', 'Ertak'], ['assistant/warm', 'Samimiy suhbat'], ['assistant/cheerful', 'Quvnoq'],
  ['assistant_formal/warm', 'Rasmiy nutq'], ['operator/persuasive', 'Reklama'],
] as const;

/** kiyim rejimi almashganda nutq ohangi ham mos holga o‘tadi */
const DRESS_MANNER: Record<Dress, string> = { rasmiy: 'assistant_formal/warm', norasmiy: 'assistant/warm' };

const MOODS = EMOTIONS.map((e) => [e.id, e.label] as const);

/** «O‘z rasmim» uchun tanlasa bo‘ladigan rasmlar. */
const photosOf = (project: Project): Asset[] => sceneMedia(project).filter((a) => a.kind === 'image' && !a.character);

export class ScriptPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private picks: (string | null)[] = [];
  private replace = true;
  // boshqaruvlar bir marta yaratiladi: qayta chizish matndagi kursorni va bosishni buzmasin
  private text = h('textarea', { id: 'script', rows: 7, spellcheck: false, placeholder: 'Ssenariyni yozing.\nBo‘sh qator — yangi sahna.' });
  private spoken = h('textarea', {
    id: 'voiceText', rows: 4, spellcheck: false,
    placeholder: 'Talaffuz boshqacha bo‘lsa: VIZU-Deutsch → Vizu Doych, A1 → A bir.\nBo‘sh qolsa, ekran matni o‘qiladi.',
  });
  private voice = select([
    ...CHARACTERS.map((c) => [c.id, `${c.name} — ${c.age} yosh`] as [string, string]),
    ['f1', 'Ayol ovozi (rasmsiz)'], ['m1', 'Erkak ovozi (rasmsiz)'],
  ], 'f1', (v) => this.ctx.store.update((p) => (p.script.voice = v)), { id: 'voice' });
  private manner = select(MANNERS, 'narrator/book', (v) => this.ctx.store.update((p) => (p.script.manner = v)), { id: 'manner' });
  private source = h('div', { class: 'dress', role: 'group', 'aria-label': 'Kim gapiradi' });
  private photos = h('div', { class: 'photos' });
  private title = h('h3');
  private cards = h('div', { class: 'characters', role: 'group', 'aria-label': 'Personajlar' });
  private dress = h('div', { class: 'dress', role: 'group', 'aria-label': 'Kiyim' });
  private place = button('＋ Personaj rasmini vaqt chizig‘iga', () => void this.addPortrait(), { class: 'wide', id: 'addCharacter' });
  private heading = h('h3');
  private scenes = h('div', { class: 'list' });
  private create = button('✨ Video yaratish', () => void this.generate(), { class: 'primary wide', id: 'createVideo' });
  private avatar: AvatarControls;
  private consent = h('div', { class: 'consent' });
  private montage = h('div', { class: 'montage' });
  private mine: ReturnType<typeof myVoices>;
  /** kartochkalar va rasmlar qaysi holat uchun chizilgan */
  private drawn = '';
  private drawnPhotos = '';

  constructor(private ctx: Ctx) {
    this.mine = myVoices(ctx, this.voice);
    this.avatar = new AvatarControls(ctx);
    this.text.addEventListener('input', () => {
      ctx.store.project.script.text = this.text.value;
      this.renderScenes();
    });
    this.text.addEventListener('change', () => ctx.store.commit());
    this.spoken.addEventListener('input', () => {
      ctx.store.project.script.voiceText = this.spoken.value;
      this.renderScenes();
    });
    this.spoken.addEventListener('change', () => ctx.store.commit());
    this.element.append(
      h('h3', {}, 'Kim gapiradi'),
      this.source,
      this.photos,
      this.title,
      this.cards,
      this.dress,
      this.place,
      h('h3', {}, 'Ssenariy'),
      field('Ekran matni (subtitrda shu chiqadi)', this.text),
      field('Ovoz matni (ixtiyoriy — ovoz shuni o‘qiydi)', this.spoken),
      h('p', { class: 'hint' }, 'Emotsiya matn mazmunidan o‘zi tanlanadi. O‘zingiz belgilash uchun gap oldiga [tabassum], [hayrat], [kulgi]… yozing — bu belgilar ovozda ham, subtitrda ham chiqmaydi.'),
      field('Ovoz', this.voice),
      this.mine.button,
      field('O‘qish uslubi', this.manner),
      button('＋ Rasm yoki video yuklash', () => void this.upload(), { class: 'wide', id: 'sceneUpload' }),
      this.heading,
      h('p', { class: 'hint' }, 'Har sahna — bitta klip. Matn kattaligiga qarab ko‘pi bilan 3, 4 yoki 6 ta bo‘ladi: ortig‘i qo‘shni sahna bilan birlashadi.'),
      this.scenes,
      this.avatar.element,
      this.montage,
      checkbox('Vaqt chizig‘i almashtirilsin', this.replace, (v) => (this.replace = v)),
      this.consent,
      this.create,
      h('p', { class: 'hint' }, 'Ovoz shu kompyuterda yaratiladi. Birinchi safar ≈290 MB model yuklanadi (ovoz va harflar vaqti). Raqamlar o‘zi so‘zga aylantiriladi.'),
    );
  }

  update() {
    const { script } = this.ctx.store.project;
    if (document.activeElement !== this.text && this.text.value !== script.text) this.text.value = script.text;
    const spoken = script.voiceText ?? '';
    if (document.activeElement !== this.spoken && this.spoken.value !== spoken) this.spoken.value = spoken;
    this.voice.value = script.voice;
    this.mine.sync();
    this.manner.value = script.manner;
    if (!this.manner.value) this.manner.value = MANNERS[0][0];
    this.renderPhotos();
    this.renderCharacters();
    this.renderScenes();
    this.renderMontage();
  }

  private renderMontage() {
    const { script } = this.ctx.store.project;
    const toggle = (label: string, key: 'slides' | 'music', id: string) => {
      const box = checkbox(label, script[key] ?? true, (v) => this.ctx.store.update((p) => (p.script[key] = v)));
      box.id = id;
      return box;
    };
    this.montage.replaceChildren(
      toggle('Narx, daraja va sayt uchun grafik kadr', 'slides', 'montageSlides'),
      toggle('Sokin fon musiqasi (nutqda pasayadi)', 'music', 'montageMusic'),
    );
  }

  /** «Personaj rasmi» yoki «O‘z rasmim»: yuklangan rasmga faqat ovoz va mimika beriladi. */
  private renderPhotos() {
    const { project } = this.ctx.store;
    const { photo } = project.script;
    const own = photo !== undefined;
    const images = photosOf(project);
    const chosen = images.find((a) => a.id === photo);
    this.title.textContent = own ? 'Kimning ovozi' : 'Personaj';
    this.photos.hidden = !own;
    this.dress.hidden = own;
    const state = [photo, hasFace(chosen?.face), ...images.map((a) => `${a.id}:${a.face?.selected}:${!!this.ctx.media.get(a.id)?.bitmap}`)].join('|');
    if (state === this.drawnPhotos) return;
    this.drawnPhotos = state;
    this.source.replaceChildren(...([[false, 'Personaj rasmi'], [true, 'O‘z rasmim']] as const).map(([mode, label]) =>
      button(label, () => this.setSource(mode), {
        class: mode === own ? 'on' : '', 'data-source': mode ? 'rasm' : 'personaj', 'aria-pressed': String(mode === own),
      })));
    this.photos.replaceChildren(
      ...(images.length ? [h('div', { class: 'faces', role: 'group', 'aria-label': 'Qaysi rasm gapirsin' }, images.map((a) =>
        button(photoThumb(this.ctx, a), () => this.usePhoto(a.id), {
          class: a === chosen ? 'face on' : 'face', title: a.name, 'data-photo': a.id, 'aria-label': a.name, 'aria-pressed': String(a === chosen),
        })))] : []),
      button('＋ Rasm yuklash', () => void this.uploadPhoto(), { class: chosen ? 'wide' : 'wide primary', id: 'photoUpload' }),
      chosen && !hasFace(chosen.face)
        ? h('p', { class: 'warn', role: 'alert' }, '⚠ Bu rasmda yuz topilmadi. Old tomondan olingan, yuzi aniq ko‘ringan rasm tanlang.')
        : h('p', { class: 'hint' }, 'Rasmingiz tanlangan ovozda gapiradi. Old tomondan olingan, og‘zi yopiq, yelkasi ko‘ringan rasm yaxshi chiqadi.'),
    );
  }

  private setSource(own: boolean) {
    const { store } = this.ctx;
    if (own === (store.project.script.photo !== undefined)) return;
    const images = photosOf(store.project);
    this.usePhoto(own ? (images.findLast((a) => hasFace(a.face)) ?? images.at(-1))?.id ?? '' : undefined);
  }

  private usePhoto(id: string | undefined) {
    // sahnaga avval tanlangan rasm yangi tanlovning o‘rnini bosib qo‘ymasin
    this.picks = [];
    this.ctx.store.update((p) => {
      if (id === undefined) delete p.script.photo;
      else p.script.photo = id;
    });
  }

  private async uploadPhoto() {
    const files = await pickFiles('image/*', true);
    if (!files.length) return;
    const image = (await this.ctx.importFiles(files, false)).find((a) => a.kind === 'image');
    if (image) this.usePhoto(image.id);
  }

  private renderCharacters() {
    const { script } = this.ctx.store.project;
    const dress = script.dress ?? 'norasmiy';
    this.place.hidden = script.photo !== undefined || !character(script.voice);
    const state = `${script.voice}|${dress}`;
    if (state === this.drawn) return;
    this.drawn = state;
    this.cards.replaceChildren(...CHARACTERS.map((c) => button([
      h('img', {
        src: portraitUrl(c, dress, import.meta.env.BASE_URL), alt: '', loading: 'lazy', width: 48, height: 60,
        // rasm topilmasa buzuq belgi o‘rniga ismning bosh harfi
        onError: (e: Event) => (e.target as Element).replaceWith(h('span', { class: 'initial' }, c.name[0])),
      }),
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

  /** Personaj tanlash: ovozi va rasmi birga keladi («O‘z rasmim»da — faqat ovozi). Qayta bosilsa — oddiy ovoz. */
  private choose(id: string) {
    this.ctx.store.update((p) => {
      p.script.voice = p.script.voice === id ? character(id)!.voice.base : id;
      // sahnaga avval tanlangan rasm personaj o‘rnini bosib qo‘ymasin
      if (p.script.photo === undefined) this.picks = [];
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

  /** ekran va ovoz matnidan sahnalar; `matched` — gaplar birma-bir juftlandi */
  private inputs(): { inputs: SceneInput[]; matched: boolean; seconds: number } {
    const { script } = this.ctx.store.project;
    const { scenes, matched, seconds } = pairScript(script.text, script.voiceText);
    return { inputs: scenes.map((s, i) => ({ ...s, assetId: this.picks[i] ?? null })), matched, seconds };
  }

  /** personaj bo‘lmagan, lekin gapiradigan rasmlar: ular uchun ruxsat so‘raladi */
  private ownPhotos(inputs: SceneInput[]): Asset[] {
    const { project } = this.ctx.store;
    const { photo } = project.script;
    const used = new Set(inputs.map((s) => s.assetId ?? photo));
    return photosOf(project).filter((a) => used.has(a.id) && (a.id === photo || hasFace(a.face)));
  }

  private renderConsent(inputs: SceneInput[]) {
    const own = this.ownPhotos(inputs);
    const given = new Set(this.ctx.store.project.script.consent ?? []);
    if (!own.length) return this.consent.replaceChildren();
    const box = checkbox('Yuklangan rasm o‘zimniki yoki undagi odamdan ruxsat olganman', own.every((a) => given.has(a.id)), (v) =>
      this.ctx.store.update((p) => {
        const ids = new Set(p.script.consent ?? []);
        for (const a of own) {
          if (v) ids.add(a.id);
          else ids.delete(a.id);
        }
        p.script.consent = [...ids];
      }));
    box.id = 'consent';
    this.consent.replaceChildren(box);
  }

  private renderScenes() {
    const { project } = this.ctx.store;
    const { inputs, matched, seconds } = this.inputs();
    const { voice, photo, manner, moods = {} } = project.script;
    const media = sceneMedia(project).filter((a) => !a.character);
    const usual = photo === undefined ? character(voice)?.name ?? 'Avtomatik' : media.find((a) => a.id === photo)?.name ?? 'Rasm tanlanmagan';
    const options: [string, string][] = [['', usual], ...media.map((a) => [a.id, a.name] as [string, string])];
    // ro‘yxatdagi tanlovsiz qiymat: matndagi belgidan yoki avtomatik
    const sentences = scriptSentences(inputs, manner);
    const length = Math.round(seconds);
    this.heading.textContent = `Sahnalar (${inputs.length})${inputs.length ? ` · ≈${length} s` : ''}`;
    this.create.disabled = !inputs.length;
    this.renderConsent(inputs);
    this.scenes.replaceChildren(
      ...(matched ? [] : [h('p', { class: 'warn', role: 'alert' }, '⚠ Ekran va ovoz matnidagi gaplar soni har xil — juftliklarni tekshiring.')]),
      ...(inputs.length && length > 60
        ? [h('p', { class: 'warn', role: 'alert' }, `⚠ Matn uzun: video ≈${length} s chiqadi. 60 soniyaga sig‘ishi uchun matnni qisqartiring.`)] : []),
      ...(inputs.length && length < 20 ? [h('p', { class: 'hint' }, `Video 20 soniyadan qisqa chiqadi (≈${length} s).`)] : []),
      ...inputs.map((scene, i) => {
        const picked = options.some(([id]) => id === this.picks[i]) ? this.picks[i]! : '';
        return h('div', { class: 'scene' },
          h('b', {}, `${i + 1}-sahna`),
          select(options, picked, (v) => (this.picks[i] = v || null), { 'aria-label': `${i + 1}-sahna rasmi` }),
          ...sentences[i].map((s, k) => {
            const said = scene.pairs?.[k]?.said;
            const label = EMOTIONS.find((e) => e.id === s.emotion)!.label;
            return h('div', { class: 'line' },
              h('p', {}, s.text),
              said && said !== s.text && project.script.voiceText?.trim() ? h('p', { class: 'said' }, `🔊 ${said}`) : null,
              select([['', `${s.source === 'belgi' ? 'Matndan' : 'Avto'}: ${label}`], ...MOODS], moods[s.text] ?? '', (v) => this.pickMood(s.text, v), {
                'aria-label': `${i + 1}-sahna, ${k + 1}-gap emotsiyasi`,
              }));
          }));
      }),
    );
  }

  /** gap uchun emotsiya: bo‘sh qiymat — avtomatik */
  private pickMood(text: string, id: string) {
    this.ctx.store.update((p) => {
      const moods = { ...p.script.moods };
      if (id) moods[text] = id as EmotionId;
      else delete moods[text];
      p.script.moods = moods;
    });
  }

  private async upload() {
    const files = await pickFiles(ACCEPT, true);
    if (files.length) await this.ctx.importFiles(files, false);
  }

  private async generate() {
    const { store, media, player } = this.ctx;
    const { inputs } = this.inputs();
    const { photo } = store.project.script;
    if (photo !== undefined && !photosOf(store.project).some((a) => a.id === photo) && inputs.some((s) => !store.project.assets.some((a) => a.id === s.assetId))) {
      return this.ctx.toast('Avval gapiradigan rasmni yuklang («O‘z rasmim»).', true);
    }
    const given = new Set(store.project.script.consent ?? []);
    if (this.ownPhotos(inputs).some((a) => !given.has(a.id))) {
      return this.ctx.toast('Avval rasmni ishlatishga ruxsatingiz borligini tasdiqlang.', true);
    }
    if (this.replace && store.project.clips.length && !confirm('Vaqt chizig‘idagi kliplar va subtitrlar almashtiriladi. Davom etilsinmi?')) return;
    const { slides = true, music = true } = store.project.script;
    const made = await this.ctx.job('Matndan video', (report, signal) =>
      createScenes(store.project, media, inputs, report, signal, { models: this.avatar.models(), slides, music }));
    if (!made?.scenes.length) return;
    player.pause();
    store.update((p) => applyScenes(p, made.scenes, this.replace, made.music));
    player.seek(0);
    const rough = made.scenes.some((b) => !b.voice.align) ? ['Moslash modeli ochilmadi — subtitr vaqtlari taxminiy.'] : [];
    const notes = [...made.warnings, ...rough];
    this.ctx.toast(`Video tayyor: ${made.scenes.length} ta kadr.${notes.length ? ` ${notes.join(' ')}` : ''}`, notes.length > 0);
  }
}
