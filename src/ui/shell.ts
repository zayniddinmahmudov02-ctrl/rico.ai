/**
 * Panellarni joylashtirish. Kompyuterda (1024px va kattada) chapda bo‘limlar,
 * o‘ngda filtr va sozlamalar; kichik ekranda hammasi pastdan ochiladigan oynada.
 * Panel elementi bitta: joylashuv o‘zgarganda u boshqa joyga ko‘chiriladi.
 */
import type { Ctx, Panel } from './context';
import { button, h } from './dom';
import { icon, type IconName } from './icons';

export const DESKTOP = '(min-width: 1024px)';

export interface PanelDef {
  id: string;
  label: string;
  /** `GROUPS` dagi bo‘lim */
  group: string;
  create: (ctx: Ctx) => Panel;
}

interface Group {
  label: string;
  side: 'left' | 'right';
  /** chap ustundagi bo‘lim tugmasi, o‘ng ustun yorlig‘i yoki chetdagi tik tugma */
  place: 'cats' | 'modes' | 'rail' | 'menu';
  icon: IconName;
}

export const GROUPS: Record<string, Group> = {
  media: { label: 'Media', side: 'left', place: 'cats', icon: 'images' },
  characters: { label: 'Qahramonlar', side: 'left', place: 'cats', icon: 'users-round' },
  backdrops: { label: 'Fonlar', side: 'left', place: 'cats', icon: 'wallpaper' },
  elements: { label: 'Elementlar', side: 'left', place: 'cats', icon: 'shapes' },
  text: { label: 'Matn', side: 'left', place: 'cats', icon: 'type' },
  music: { label: 'Musiqa', side: 'left', place: 'cats', icon: 'eighth-notes' },
  sound: { label: 'Ovoz effektlari', side: 'left', place: 'cats', icon: 'audio-lines' },
  filters: { label: 'Filtrlar', side: 'right', place: 'modes', icon: 'sparkles' },
  adjust: { label: 'Sozlash', side: 'right', place: 'modes', icon: 'sliders-horizontal' },
  speed: { label: 'Tezlik', side: 'right', place: 'rail', icon: 'gauge' },
  volume: { label: 'Balandlik', side: 'right', place: 'rail', icon: 'volume-2' },
  voice: { label: 'Ovoz tanlash', side: 'right', place: 'rail', icon: 'mic-vocal' },
  zoom: { label: 'Zoom', side: 'right', place: 'menu', icon: 'zoom-in' },
  project: { label: 'Loyiha sozlamalari', side: 'right', place: 'menu', icon: 'settings' },
};

interface Entry {
  def: PanelDef;
  panel: Panel;
  tab: HTMLButtonElement;
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
type Side = 'left' | 'right';

export class Panels {
  private entries = new Map<string, Entry>();
  /** kompyuter ustunlarida ochiq turgan panel */
  private current: Record<Side, string> = { left: '', right: '' };
  /** telefonda ochiq oyna; bo‘sh — yopiq */
  private sheet = '';
  /** foydalanuvchi oxirgi marta o‘zi ochgan panel */
  picked = '';
  /** bo‘limda oxirgi ochilgan panel */
  private recent = new Map<string, string>();
  private groupTabs = new Map<string, HTMLButtonElement>();
  readonly wide = matchMedia(DESKTOP);

  constructor(defs: PanelDef[], ctx: Ctx) {
    for (const def of defs) {
      const panel = def.create(ctx);
      const tab = button(def.label, () => this.reveal(def.id), { role: 'tab', 'data-tab': def.id });
      panel.element.dataset.panel = def.id;
      panel.element.hidden = true;
      this.entries.set(def.id, { def, panel, tab });
    }
    for (const [id, group] of Object.entries(GROUPS)) {
      if (group.place === 'menu') continue;
      const tab = button(
        [group.place === 'modes' ? null : icon(group.icon, group.place === 'cats' ? 20 : 19), h('span', {}, group.label)],
        () => this.reveal(this.recent.get(id) ?? this.first(id)),
        { role: 'tab', 'data-group': id, title: group.label },
      );
      this.groupTabs.set(id, tab);
      const where = group.place === 'cats' ? '#left .cats' : group.place === 'modes' ? '#right .modes' : '#right .rail';
      $(where).append(tab);
    }
    this.current = { left: this.first('media'), right: this.first('filters') };
    $('#sheetClose').addEventListener('click', () => this.close());
    this.wide.addEventListener('change', () => this.layout());
    this.layout();
  }

  private first(group: string): string {
    return [...this.entries.values()].find((e) => e.def.group === group)!.def.id;
  }

  /** ko‘rinib turgan panel id lari */
  visible(): string[] {
    if (this.wide.matches) return [this.current.left, this.current.right];
    return this.sheet ? [this.sheet] : [];
  }

  isVisible(id: string) {
    return this.visible().includes(id);
  }

  /** ustunda joriy qiladi; telefonda oynani o‘zi ochmaydi (element tanlanganda xalaqit bermasin) */
  show(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.current[GROUPS[entry.def.group].side] = id;
    this.recent.set(entry.def.group, id);
    this.place();
    if (this.isVisible(id)) entry.panel.update();
  }

  /** foydalanuvchi so‘ragan panel: telefonda oynada ochiladi */
  reveal(id: string) {
    if (!this.entries.has(id)) return;
    this.picked = id;
    if (!this.wide.matches) this.sheet = id;
    this.show(id);
  }

  /** telefonda shu panel ochiq bo‘lsa yopadi, aks holda ochadi */
  toggle(id: string) {
    if (!this.wide.matches && this.sheet === id) this.close();
    else this.reveal(id);
  }

  close() {
    if (!this.sheet) return false;
    this.sheet = '';
    this.place();
    return true;
  }

  panel<T extends Panel>(id: string): T {
    return this.entries.get(id)!.panel as T;
  }

  update(id: string) {
    this.entries.get(id)?.panel.update();
  }

  /** ko‘rinib turganlarini qayta chizadi, surilgan joyi saqlanadi */
  refresh() {
    for (const id of this.visible()) {
      const { panel } = this.entries.get(id)!;
      const scroll = panel.element.scrollTop;
      panel.update();
      panel.element.scrollTop = scroll;
    }
  }

  /** kompyuter ↔ telefon */
  private layout() {
    const wide = this.wide.matches;
    this.sheet = '';
    // surilgan asboblar qatori yangi joylashuvda boshidan turadi
    document.body.classList.toggle('wide', wide);
    this.place();
    this.refresh();
  }

  /** panel va yorliqlarni joriy holatga mos joylarga qo‘yadi */
  private place() {
    const wide = this.wide.matches;
    const sheet = $('#sheet');
    const open = !wide && this.sheet ? this.entries.get(this.sheet)! : null;
    sheet.hidden = !open;
    if (open) document.body.dataset.sheet = open.def.id;
    else delete document.body.dataset.sheet;

    const hosts = wide
      ? { left: $('#left .host'), right: $('#right .host') }
      : { left: $('#sheet .host'), right: $('#sheet .host') };
    for (const { def, panel } of this.entries.values()) {
      const host = hosts[GROUPS[def.group].side];
      if (panel.element.parentElement !== host) host.append(panel.element);
      panel.element.hidden = !this.isVisible(def.id);
    }

    const tabs = (nav: HTMLElement, group: string | undefined) => {
      const own = [...this.entries.values()].filter((e) => e.def.group === group);
      const list = own.length > 1 ? own.map((e) => e.tab) : [];
      if (list.length !== nav.childElementCount || list.some((t, i) => nav.children[i] !== t)) nav.replaceChildren(...list);
      nav.hidden = !list.length;
    };
    const groupOf = (id: string) => this.entries.get(id)?.def.group;
    if (wide) {
      // bitta tugma ikki joyda turolmaydi: avval oyna bo‘shatiladi
      tabs($('#sheet .subtabs'), undefined);
      tabs($('#left .subtabs'), groupOf(this.current.left));
      tabs($('#right .subtabs'), groupOf(this.current.right));
    } else {
      tabs($('#left .subtabs'), undefined);
      tabs($('#right .subtabs'), undefined);
      tabs($('#sheet .subtabs'), open?.def.group);
    }
    $('#sheetTitle').textContent = open ? GROUPS[open.def.group].label : '';

    const shown = new Set(this.visible().map(groupOf));
    for (const [id, tab] of this.groupTabs) {
      const on = shown.has(id);
      tab.classList.toggle('on', on);
      tab.setAttribute('aria-selected', String(on));
    }
    for (const { def, tab } of this.entries.values()) {
      const on = this.isVisible(def.id);
      tab.classList.toggle('on', on);
      tab.setAttribute('aria-selected', String(on));
    }
  }
}

// ---------- ochiladigan kichik menyu ----------

export interface MenuItem {
  id: string;
  label: string;
  icon?: IconName;
  disabled?: boolean;
  run: () => void;
}

let closeMenu: (() => void) | null = null;

/** tugma yonida ro‘yxat ochadi; tashqariga bosilsa yoki Escape bilan yopiladi */
export function popup(anchor: HTMLElement, items: (MenuItem | Node)[], label: string) {
  const again = anchor.getAttribute('aria-expanded') === 'true';
  closeMenu?.();
  if (again) return;

  const menu = h('div', { class: 'popup', role: 'menu', 'aria-label': label }, items.map((item) => {
    if (item instanceof Node) return item;
    return button([item.icon ? icon(item.icon, 18) : null, h('span', {}, item.label)], () => {
      closeMenu?.();
      item.run();
    }, { role: 'menuitem', 'data-menu': item.id, disabled: item.disabled });
  }));
  document.body.append(menu);

  // tugmaning ustida yoki ostida — qaysi tomonda joy ko‘p bo‘lsa
  const box = anchor.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = menu;
  menu.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, box.left + box.width / 2 - width / 2))}px`;
  menu.style.top = `${box.bottom + height + 8 < innerHeight ? box.bottom + 6 : Math.max(8, box.top - height - 6)}px`;
  anchor.setAttribute('aria-expanded', 'true');

  const outside = (e: Event) => {
    if (!menu.contains(e.target as Node) && !anchor.contains(e.target as Node)) closeMenu?.();
  };
  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    closeMenu?.();
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', escape, true);
  window.addEventListener('resize', closeOnResize);
  closeMenu = () => {
    closeMenu = null;
    anchor.setAttribute('aria-expanded', 'false');
    menu.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', escape, true);
    window.removeEventListener('resize', closeOnResize);
  };
}

const closeOnResize = () => closeMenu?.();
