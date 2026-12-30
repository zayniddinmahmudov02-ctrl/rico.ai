/** Kichik DOM yordamchilari (freymvorksiz). */
export type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Record<string, unknown> = {}, ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    else if (key === 'class') el.className = String(value);
    else if (key === 'style') el.setAttribute('style', String(value));
    else if (key.includes('-')) el.setAttribute(key, String(value));
    else (el as unknown as Record<string, unknown>)[key] = value;
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'number' ? String(child) : child);
  }
  return el;
}

/** fokus yozish mumkin bo‘lgan maydondami (parol ham): u yerda klaviatura yorliqlari ishlamasligi kerak */
export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement
  || (target instanceof HTMLElement && target.isContentEditable)
  || (target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color', 'file'].includes(target.type));

export const button = (label: Child | Child[], onClick: () => void, props: Record<string, unknown> = {}) =>
  h('button', { type: 'button', onClick, ...props }, label);

export interface SliderOptions {
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  /** sudrash paytida */
  input: (v: number) => void;
  /** qo‘yib yuborilganda (tarixga yoziladi) */
  change: () => void;
  /** ikki marta bosilganda qaytadigan qiymat */
  reset?: number;
  disabled?: boolean;
}

export function slider(label: string, value: number, o: SliderOptions): HTMLElement {
  const format = o.format ?? ((v: number) => v.toFixed(2));
  const output = h('output', {}, format(value));
  const input = h('input', {
    type: 'range', min: String(o.min), max: String(o.max), step: String(o.step), disabled: o.disabled,
    'aria-label': label,
    onInput: () => {
      output.textContent = format(Number(input.value));
      o.input(Number(input.value));
    },
    onChange: o.change,
  });
  input.value = String(value);
  return h('label', {
    class: 'slider',
    title: o.reset === undefined ? undefined : 'Ikki marta bosish — asl qiymat',
    onDblclick: () => {
      if (o.reset === undefined || o.disabled) return;
      input.value = String(o.reset);
      output.textContent = format(o.reset);
      o.input(o.reset);
      o.change();
    },
  }, h('span', {}, label, output), input);
}

export function select<T extends string>(
  options: readonly (readonly [T, string])[], value: T, change: (v: T) => void, props: Record<string, unknown> = {},
): HTMLSelectElement {
  const el = h('select', props, options.map(([v, label]) => h('option', { value: v }, label)));
  el.value = value;
  el.addEventListener('change', () => change(el.value as T));
  return el;
}

export const field = (label: string, control: Node) => h('label', { class: 'field' }, h('span', {}, label), control);

export function checkbox(label: string, checked: boolean, change: (v: boolean) => void): HTMLElement {
  const input = h('input', { type: 'checkbox', checked, onChange: () => change(input.checked) });
  return h('label', { class: 'check' }, input, label);
}

export function clock(t: number, tenths = true): string {
  const total = Math.max(0, t);
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return `${m}:${(tenths ? s.toFixed(1) : String(Math.floor(s))).padStart(tenths ? 4 : 2, '0')}`;
}

/** kadrgacha aniq vaqt: `daqiqa:soniya:kadr` */
export function timecode(t: number, fps = 30): string {
  const frames = Math.round(Math.max(0, t) * fps);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(frames / (fps * 60))}:${pad(Math.floor(frames / fps) % 60)}:${pad(frames % fps)}`;
}

/** Fayl tanlash oynasi. */
export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, multiple, hidden: true });
    input.addEventListener('change', () => {
      resolve([...(input.files ?? [])]);
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve([]);
      input.remove();
    });
    document.body.append(input);
    input.click();
  });
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
