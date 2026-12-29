/** "Reklama" bo‘limi: maydonlar `data-ad="blok.maydon"` orqali sozlamaga bog‘lanadi. */
import { captionUnsafe, captionY } from '../ad/overlay';
import { FONTS, type AdSettings } from '../ad/settings';

const range = (path: string, label: string, min: number, max: number, step: number) =>
  `<label class="field"><span>${label}<output></output></span><input type="range" data-ad="${path}" min="${min}" max="${max}" step="${step}"></label>`;

const color = (path: string, label: string) =>
  `<label class="field color"><span>${label}</span><input type="color" data-ad="${path}"></label>`;

const times = (block: string, fromHint: string) => `<div class="row times">
  <label>Qachondan (s)<input type="number" min="0" step="0.1" data-ad="${block}.from" placeholder="${fromHint}"></label>
  <label>Qachongacha (s)<input type="number" min="0" step="0.1" data-ad="${block}.to" placeholder="oxirigacha"></label>
</div>`;

const text = (block: string, label: string, placeholder: string) =>
  `<input type="text" class="wide" maxlength="200" data-ad="${block}.text" aria-label="${label}" placeholder="${placeholder}">`;

export function buildAdPanel(root: HTMLElement) {
  const fonts = Object.entries(FONTS).map(([id, f]) => `<option value="${id}">${f.label}</option>`).join('');
  root.innerHTML = `
    <label class="check"><input type="checkbox" id="safeZones" /> Reels xavfsiz zona chiziqlari</label>
    <p class="hint">Chiziqlar faqat ko‘rinishda chiziladi, videoga tushmaydi. Reklama sifatida joylasangiz, matnlar punktir ramka ichida tursin.</p>

    <h3>Subtitr</h3>
    <label class="check"><input type="checkbox" data-ad="captions.on" /> Subtitr ko‘rsatish</label>
    <p class="hint">Vaqt "Ovoz" qadamidagi matndan olinadi; aytilayotgan so‘z rang bilan ajraladi.</p>
    <label class="field"><span>Shrift</span><select data-ad="captions.font">${fonts}</select></label>
    ${range('captions.size', 'O‘lcham', 36, 110, 2)}
    ${color('captions.color', 'Matn rangi')}
    ${color('captions.highlight', 'Joriy so‘z rangi')}
    ${range('captions.y', 'Balandligi (yuqoridan)', 0.08, 0.92, 0.01)}
    <button class="link" data-cmd="captionAuto" title="Subtitr lablarni yopmaydigan joyga — iyak sathiga qaytadi">avtomatik joylash (iyak sathida)</button>
    <p class="warn" id="captionWarn"></p>

    <h3>Sarlavha</h3>
    ${text('title', 'Sarlavha matni', 'Masalan: Yangi kolleksiya!')}
    ${times('title', '0')}
    ${color('title.color', 'Rangi')}
    ${range('title.y', 'Balandligi', 0.08, 0.92, 0.01)}

    <h3>Chegirma belgisi</h3>
    ${text('badge', 'Chegirma matni', 'Masalan: -30%')}
    ${times('badge', '0')}
    ${color('badge.color', 'Rangi')}
    ${range('badge.y', 'Balandligi', 0.08, 0.92, 0.01)}
    <label class="field"><span>Tomoni</span><select data-ad="badge.side"><option value="right">O‘ngda</option><option value="left">Chapda</option></select></label>

    <h3>Yakuniy chaqiriq</h3>
    ${text('cta', 'Chaqiriq matni', 'Masalan: Hoziroq buyurtma bering')}
    ${times('cta', 'oxirgi 3 s')}
    ${color('cta.color', 'Tugma rangi')}
    ${range('cta.y', 'Balandligi', 0.08, 0.92, 0.01)}

    <h3>Fon musiqasi</h3>
    <div class="row">
      <button data-cmd="music" title="Qurilmadagi musiqa fayli (hech qayerga yuborilmaydi)">Musiqa tanlash</button>
      <button data-cmd="musicRemove">Olib tashlash</button>
    </div>
    <p class="hint" id="musicInfo"></p>
    ${range('music.volume', 'Musiqa balandligi', 0, 1, 0.01)}
    ${range('music.duck', 'Nutq paytida qoladigan ulush', 0, 1, 0.05)}
    <p class="hint">Faqat foydalanishga haqingiz bor musiqani qo‘ying.</p>`;
}

type Field = HTMLInputElement | HTMLSelectElement;

const read = (ad: AdSettings, path: string) => {
  const [group, key] = path.split('.');
  return (ad as unknown as Record<string, Record<string, unknown>>)[group][key];
};

const show = (path: string, value: number) =>
  path === 'captions.size' ? String(value) : `${Math.round(value * 100)}%`;

/** Holatni maydonlarga yozadi (bekor qilish, loyiha ochish). */
export function syncAdPanel(root: HTMLElement, ad: AdSettings, chin: number) {
  root.querySelector('#captionWarn')!.textContent = captionUnsafe(ad, chin)
    ? 'Subtitr xavfsiz zonadan pastda: pullik reklamada ilova tugmalari yopishi mumkin. Kerak bo‘lsa yuqoriga suring.'
    : '';
  for (const el of root.querySelectorAll<Field>('[data-ad]')) {
    const path = el.dataset.ad!;
    let value = read(ad, path);
    if (path === 'captions.y') value ??= Math.round(captionY(ad, chin) * 100) / 100;
    if (el.type === 'checkbox') (el as HTMLInputElement).checked = value === true;
    else if (el !== document.activeElement) el.value = value === null ? '' : String(value);
    if (el.type === 'range') el.parentElement!.querySelector('output')!.textContent = show(path, Number(el.value));
  }
}

/** Maydondagi qiymatni holatga yozadi. */
export function applyAdField(el: Field, ad: AdSettings) {
  const path = el.dataset.ad!;
  const [group, key] = path.split('.');
  const target = (ad as unknown as Record<string, Record<string, unknown>>)[group];
  if (el.type === 'checkbox') target[key] = (el as HTMLInputElement).checked;
  else if (el.type === 'number') {
    const n = Number(el.value);
    target[key] = el.value === '' || !Number.isFinite(n) ? null : Math.max(0, n);
  } else if (el.type === 'range') {
    target[key] = Number(el.value);
    el.parentElement!.querySelector('output')!.textContent = show(path, Number(el.value));
  } else target[key] = el.value;
}
