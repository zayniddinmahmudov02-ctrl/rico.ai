/** «Loyihalarim» oynasi: saqlangan loyihalarni ochish, nomlash, tanlab o‘chirish. */
import { listProjects, type SavedProject } from '../core/projects';
import { duration } from '../core/timeline';
import { modal } from './dialogs';
import { button, clock, h } from './dom';

export interface LibraryActions {
  /** hozir ochiq loyiha */
  current: () => string;
  /** quyidagilar: bajarilmasa false */
  open: (id: string) => Promise<boolean>;
  create: () => Promise<boolean>;
  remove: (ids: string[]) => Promise<boolean>;
  rename: (id: string, name: string) => Promise<void>;
}

const date = (ms: number) => new Date(ms).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });

function megabytes({ project }: SavedProject): string {
  const mb = project.assets.reduce((sum, a) => sum + a.size, 0) / 1e6;
  return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

export async function projectsDialog(actions: LibraryActions) {
  let list: SavedProject[] = [];
  const picked = new Set<string>();

  const grid = h('div', { class: 'projects-grid' });
  const all = h('input', {
    type: 'checkbox', id: 'selectAll',
    onChange: () => {
      for (const { id } of list) all.checked ? picked.add(id) : picked.delete(id);
      sync();
    },
  });
  const remove = button('', () => void erase(), { class: 'danger', id: 'deleteProjects' });
  const create = button('＋ Yangi loyiha', () => void actions.create().then((ok) => ok && dialog.close()), { class: 'primary', id: 'createProject' });
  const dialog = modal('Loyihalarim',
    h('div', { class: 'projects-bar' }, create, h('span', { class: 'grow' }), h('label', { class: 'check' }, all, 'Hammasini tanlash'), remove),
    grid,
    h('div', { class: 'row end' }, button('Yopish', () => dialog.close(), { id: 'closeProjects' })));
  dialog.classList.add('projects');

  /** belgilar va tugma holati */
  function sync() {
    all.checked = list.length > 0 && picked.size === list.length;
    all.indeterminate = picked.size > 0 && picked.size < list.length;
    all.disabled = !list.length;
    remove.disabled = !picked.size;
    remove.textContent = picked.size ? `🗑 O‘chirish (${picked.size})` : '🗑 O‘chirish';
    for (const card of grid.querySelectorAll<HTMLElement>('.project')) {
      const on = picked.has(card.dataset.id!);
      card.classList.toggle('picked', on);
      card.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked = on;
    }
  }

  function card(saved: SavedProject): HTMLElement {
    const { id, project, thumbnail } = saved;
    const current = id === actions.current();
    const name = h('input', { type: 'text', value: saved.name, maxLength: 80, 'aria-label': 'Loyiha nomi' });
    name.addEventListener('change', () => {
      const next = name.value.trim();
      if (!next) name.value = saved.name;
      else void actions.rename(id, (saved.name = next));
    });
    name.addEventListener('keydown', (e) => e.key === 'Enter' && name.blur());
    const pick = h('input', {
      type: 'checkbox', 'aria-label': `Tanlash: ${saved.name}`,
      onChange: () => {
        pick.checked ? picked.add(id) : picked.delete(id);
        sync();
      },
    });
    const total = duration(project);
    return h('div', { class: current ? 'project current' : 'project', 'data-id': id },
      h('div', { class: 'cover', style: thumbnail ? `background-image:url(${thumbnail})` : undefined },
        button(thumbnail ? '' : '🎬', () => void actions.open(id).then((ok) => ok && dialog.close()), { class: 'open', 'aria-label': `Ochish: ${saved.name}`, title: 'Ochish' }),
        pick,
        current && h('span', { class: 'badge' }, 'Ochiq'),
        total > 0 && h('em', {}, clock(total, false))),
      name,
      h('span', { class: 'meta' }, `${date(saved.updated)} · ${megabytes(saved)}`));
  }

  async function load() {
    list = await listProjects();
    for (const id of picked) if (!list.some((s) => s.id === id)) picked.delete(id);
    grid.replaceChildren(...(list.length
      ? list.map(card)
      : [h('p', { class: 'hint' }, 'Hozircha loyiha yo‘q. Video yoki rasm qo‘shsangiz, loyiha o‘zi shu yerga saqlanadi.')]));
    sync();
  }

  async function erase() {
    const chosen = list.filter((s) => picked.has(s.id));
    if (!chosen.length) return;
    const what = chosen.length === 1 ? `«${chosen[0].name}» loyihasi` : `${chosen.length} ta loyiha`;
    if (!confirm(`${what} va fayllari brauzer xotirasidan o‘chiriladi. Qaytarib bo‘lmaydi. Davom etilsinmi?`)) return;
    remove.disabled = true;
    if (await actions.remove(chosen.map((s) => s.id))) picked.clear();
    await load();
  }

  sync();
  await load();
}
