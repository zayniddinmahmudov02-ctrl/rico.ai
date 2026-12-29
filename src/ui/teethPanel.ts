/** "Mimika" bo‘limidagi "Tish va til" sozlamalari: Erkak/Ayol, o‘lcham, balandlik. */
import { defaultTeeth, TEETH_SCALE, TEETH_SHIFT, type Gender, type TeethSettings } from '../mouth/settings';
import { loadTeeth } from '../mouth/teeth';
import type { Store } from '../state/store';

export interface TeethHost {
  store: Store;
  redraw(): void;
  toast(message: string, error?: boolean): void;
  setMode(mode: 'preview'): void;
}

type Field = 'scale' | 'shift';

const range = (field: Field, label: string, { min, max }: { min: number; max: number }) =>
  `<label class="field" title="Ikki marta bosish — standart qiymat"><span>${label}<output></output></span>`
  + `<input type="range" data-teeth="${field}" min="${min}" max="${max}" step="0.01"></label>`;

export class TeethPanel {
  private root = document.createElement('section');
  private loaded: Gender | null = null;

  constructor(panel: HTMLElement, private host: TeethHost) {
    this.root.innerHTML = `
      <h3>Tish va til</h3>
      <label class="field"><span>Tishlar</span><select data-teeth="gender">
        <option value="erkak">Erkak</option><option value="ayol">Ayol</option>
      </select></label>
      ${range('scale', 'Tish o‘lchami', TEETH_SCALE)}
      ${range('shift', 'Tish balandligi', TEETH_SHIFT)}
      <p class="hint">Og‘iz ochilgan paytda ko‘rinadi (masalan, "a" tovushida). M, B, P va pauzada og‘iz yopiq.</p>`;
    // "Tayyor holatlar" dan oldin; topilmasa bo‘lim oxiriga
    panel.insertBefore(this.root, panel.querySelector('#presets')?.previousElementSibling ?? null);

    this.root.addEventListener('input', (e) => this.edit(e.target as HTMLInputElement | HTMLSelectElement, false));
    this.root.addEventListener('change', (e) => this.edit(e.target as HTMLInputElement | HTMLSelectElement, true));
    this.root.addEventListener('dblclick', (e) => {
      const input = (e.target as HTMLElement).closest('label')?.querySelector<HTMLInputElement>('input[data-teeth]');
      if (!input) return;
      input.value = String(defaultTeeth()[input.dataset.teeth as Field]);
      this.edit(input, true);
    });
    host.store.subscribe(() => this.sync());
    this.sync();
  }

  private get teeth(): TeethSettings {
    return this.host.store.state.teeth;
  }

  private edit(el: HTMLInputElement | HTMLSelectElement, done: boolean) {
    const field = el.dataset.teeth;
    if (!field) return;
    if (field === 'gender') this.teeth.gender = el.value === 'ayol' ? 'ayol' : 'erkak';
    else this.teeth[field as Field] = Number(el.value);
    this.host.setMode('preview');
    if (done) this.host.store.commit();
    else {
      this.sync();
      this.host.redraw();
    }
  }

  /** Holatdan (bekor qilish, loyiha ochish) maydonlarga. */
  private sync() {
    const t = this.teeth;
    this.root.querySelector<HTMLSelectElement>('[data-teeth="gender"]')!.value = t.gender;
    for (const field of ['scale', 'shift'] as const) {
      const input = this.root.querySelector<HTMLInputElement>(`[data-teeth="${field}"]`)!;
      if (input !== document.activeElement) input.value = String(t[field]);
      input.parentElement!.querySelector('output')!.textContent = (field === 'shift' && t.shift > 0 ? '+' : '') + t[field].toFixed(2);
    }
    if (this.loaded === t.gender) return;
    const gender = (this.loaded = t.gender);
    loadTeeth(gender).then(() => this.host.redraw(), (e: unknown) => {
      if (this.loaded === gender) this.loaded = null;
      this.host.toast(e instanceof Error ? e.message : String(e), true);
    });
  }
}
