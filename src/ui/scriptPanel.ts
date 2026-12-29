/** «Matndan video» bo‘limi: ssenariy, ovoz, sahnalarga rasm tanlash. */
import { applyScenes, splitScenes } from '../features/script';
import { createScenes, sceneMedia } from '../features/script2video';
import { ACCEPT } from './mediaPanel';
import type { Ctx, Panel } from './context';
import { button, checkbox, field, h, pickFiles, select } from './dom';

const MANNERS = [
  ['narrator/book', 'Hikoya (kitob)'], ['narrator/article', 'Maqola'], ['narrator/news', 'Yangiliklar'],
  ['narrator/tale', 'Ertak'], ['assistant/warm', 'Samimiy suhbat'], ['assistant/cheerful', 'Quvnoq'],
  ['operator/persuasive', 'Reklama'],
] as const;

export class ScriptPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private picks: (string | null)[] = [];
  private replace = true;
  // boshqaruvlar bir marta yaratiladi: qayta chizish matndagi kursorni va bosishni buzmasin
  private text = h('textarea', { id: 'script', rows: 7, spellcheck: false, placeholder: 'Ssenariyni yozing.\nBo‘sh qator — yangi sahna.' });
  private voice = select([['f1', 'Ayol ovozi'], ['m1', 'Erkak ovozi']], 'f1', (v) => this.ctx.store.update((p) => (p.script.voice = v)), { id: 'voice' });
  private manner = select(MANNERS, 'narrator/book', (v) => this.ctx.store.update((p) => (p.script.manner = v)), { id: 'manner' });
  private heading = h('h3');
  private scenes = h('div', { class: 'list' });
  private create = button('✨ Video yaratish', () => void this.generate(), { class: 'primary wide', id: 'createVideo' });

  constructor(private ctx: Ctx) {
    this.text.addEventListener('input', () => {
      ctx.store.project.script.text = this.text.value;
      this.renderScenes();
    });
    this.text.addEventListener('change', () => ctx.store.commit());
    this.element.append(
      h('h3', {}, 'Ssenariy'),
      this.text,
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
    this.renderScenes();
  }

  private renderScenes() {
    const { project } = this.ctx.store;
    const scenes = splitScenes(project.script.text);
    const options: [string, string][] = [['', 'Avtomatik'], ...sceneMedia(project).map((a) => [a.id, a.name] as [string, string])];
    this.heading.textContent = `Sahnalar (${scenes.length})`;
    this.create.disabled = !scenes.length;
    this.scenes.replaceChildren(...scenes.map((text, i) => {
      const picked = options.some(([id]) => id === this.picks[i]) ? this.picks[i]! : '';
      return h('div', { class: 'scene' },
        h('p', {}, `${i + 1}. ${text}`),
        select(options, picked, (v) => (this.picks[i] = v || null), { 'aria-label': `${i + 1}-sahna rasmi` }));
    }));
  }

  private async upload() {
    const files = await pickFiles(ACCEPT, true);
    if (files.length) await this.ctx.importFiles(files, false);
  }

  private async generate() {
    const { store, media, player } = this.ctx;
    const inputs = splitScenes(store.project.script.text).map((text, i) => ({ text, assetId: this.picks[i] ?? null }));
    if (this.replace && store.project.clips.length && !confirm('Vaqt chizig‘idagi kliplar va subtitrlar almashtiriladi. Davom etilsinmi?')) return;
    const built = await this.ctx.job('Matndan video', (report, signal) => createScenes(store.project, media, inputs, report, signal));
    if (!built?.length) return;
    player.pause();
    store.update((p) => applyScenes(p, built, this.replace));
    player.seek(0);
    this.ctx.toast(`Video tayyor: ${built.length} ta sahna.`);
  }
}
