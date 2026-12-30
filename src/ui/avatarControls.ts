/** «AI taqdimotchi» sozlamasi: qaysi model, ulanish kodi, sifat va ulanishni tekshirish. */
import { parseLink, type PresenterModel } from '../avatar/model';
import { loadSettings, modelsFor, saveSettings, type AvatarMode, type AvatarSettings } from '../avatar/settings';
import type { Ctx } from './context';
import { button, field, h, select } from './dom';

const MODES: readonly (readonly [AvatarMode, string])[] = [
  ['cloud', 'Bulut modeli (EchoMimicV3) — eng tabiiy'],
  ['local', 'Lokal model (shu kompyuterda)'],
  ['off', 'O‘chiq — rasm qimirlamaydi'],
];

export class AvatarControls {
  private settings = loadSettings();
  // elementlar bir marta yaratiladi: qayta chizish kursordagi maydonni va bosilayotgan tugmani yo‘qotmasin
  private link = h('input', { id: 'avatarLink', type: 'password', autocomplete: 'off', spellcheck: false });
  private status = h('p', { class: 'hint', role: 'status', id: 'avatarStatus' });
  private mode = select(MODES, this.settings.mode, (v) => this.change({ mode: v }), { id: 'avatarMode' });
  private quality = select<AvatarSettings['quality']>(
    [['standart', 'Standart (tezroq, arzonroq)'], ['yuqori', 'Yuqori (aniqroq, ~1,8× qimmat)']], this.settings.quality,
    (v) => this.change({ quality: v }), { id: 'avatarQuality' });
  private qualityField = field('Sifat', this.quality);
  private note = h('p', { class: 'hint' });
  private connection = h('div', { class: 'avatar-settings' },
    field('Ulanish kodi', this.link),
    this.qualityField,
    button('Ulanishni tekshirish', () => void this.test(), { class: 'wide', id: 'avatarTest' }),
    this.status,
    this.note);
  element = h('div', { class: 'avatar-settings' }, h('h3', {}, 'AI taqdimotchi'), field('Model', this.mode), this.connection);

  constructor(private ctx: Ctx) {
    this.link.addEventListener('change', () => {
      if (this.settings.mode === 'off') return;
      this.change({ [this.settings.mode]: this.link.value.trim() });
    });
    this.render();
  }

  /** ishlatiladigan modellar: avval tanlangani, keyin zaxirasi */
  models(): PresenterModel[] {
    return modelsFor(this.settings);
  }

  private change(patch: Partial<AvatarSettings>) {
    this.settings = { ...this.settings, ...patch };
    saveSettings(this.settings);
    this.render();
  }

  private render() {
    const { mode, quality } = this.settings;
    this.mode.value = mode;
    this.quality.value = quality;
    this.connection.hidden = mode === 'off';
    if (mode === 'off') return;
    // kod o‘zgarsa, eski tekshiruv natijasi endi haqiqiy emas
    if (this.link.value.trim() !== this.settings[mode]) this.status.textContent = '';
    this.link.value = this.settings[mode];
    this.link.placeholder = mode === 'cloud' ? 'https://….modal.run#kalit' : 'http://127.0.0.1:8717#kalit';
    this.qualityField.hidden = mode !== 'cloud';
    this.note.textContent = mode === 'cloud'
      ? 'Rasm va ovoz bo‘laklari video yaratish uchun o‘zingizning bulut serveringizga yuboriladi. 30 soniyalik video bir necha daqiqada tayyorlanadi.'
      : 'Hisob shu kompyuterda: avval local/boshlash.bat ni ishga tushiring. Asosan lab, ko‘z va bosh qimirlaydi.';
  }

  private async test() {
    const { mode } = this.settings;
    if (mode === 'off') return;
    if (!parseLink(this.link.value)) {
      this.status.textContent = 'Ulanish kodi «manzil#kalit» ko‘rinishida bo‘lishi kerak.';
      return;
    }
    this.change({ [mode]: this.link.value.trim() });
    this.status.textContent = 'Tekshirilmoqda… (server uxlayotgan bo‘lsa, bir daqiqagacha)';
    try {
      await this.models()[0].ping(AbortSignal.timeout(90_000));
      this.status.textContent = '✓ Ulandi.';
    } catch (e) {
      this.status.textContent = e instanceof Error ? e.message : String(e);
      this.ctx.toast(this.status.textContent, true);
    }
  }
}
