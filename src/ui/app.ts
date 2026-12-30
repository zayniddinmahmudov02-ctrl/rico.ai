/** Ilova: holat, saqlash, panellar, klavishlar. */
import { dbPut } from '../core/db';
import { setupGuides } from './guides';
import { packProject, unpackProject } from '../core/projectFile';
import {
  activeId, deleteProjects, getProject, hasContent, holdProject, listProjects, migrateLegacy, nextName,
  openElsewhere, putProject, setActive, usedFiles, type SavedProject,
} from '../core/projects';
import { Store } from '../core/store';
import { edgesOf, exists } from '../core/ops';
import { pruneLayers } from '../core/layers';
import { clipsAt, duration, place, toFrame } from '../core/timeline';
import { emptyProject, uid, type Asset, type Project } from '../core/types';
import { addAsset } from '../features/edit';
import { autoFace, faceWarnings } from '../face/face';
import { Media } from '../media/library';
import { Player } from '../player/player';
import { FPS, outputSize } from '../render/scene';
import {
  copySelected, deleteSelected, duplicateSelected, keyframeSelected, markerAtCursor, mergeSelected, paste, splitSelected, trimSelected,
} from './actions';
import { ClipPanel } from './clipPanel';
import type { Ctx, Panel, Report, Selection } from './context';
import { aboutDialog, exportDialog, runJob } from './dialogs';
import { button, clock, download } from './dom';
import { setupGizmo } from './gizmo';
import { MediaPanel } from './mediaPanel';
import { ProjectPanel } from './projectPanel';
import { projectsDialog } from './projectsDialog';
import { TimelineView } from './timelineView';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export interface PanelDef {
  id: string;
  label: string;
  side: 'left' | 'right';
  create: (ctx: Ctx) => Panel;
}

/** Ochiq loyiha; `saved` — oxirgi yozilgan holati (bo‘sh — hali yozilmagan). */
const freshMeta = () => ({ id: uid(), name: '', saved: '' });

export class App implements Ctx {
  store = new Store();
  media = new Media();
  player: Player;
  selection: Selection | null = null;

  private panels = new Map<string, { def: PanelDef; panel: Panel; tab: HTMLButtonElement }>();
  private open: Record<'left' | 'right', string> = { left: '', right: '' };
  private timeline: TimelineView;
  private saveTimer = 0;
  private saving = false;
  private meta = freshMeta();
  /** loyiha almashayotgan payt: fayllar yangisiga qo‘shiladi */
  private switching: Promise<unknown> | null = null;
  private importing = 0;
  private audioKey = '';
  private toastTimer = 0;
  private refreshQueued = false;
  private shownClip = '';
  private shownKeys = '';
  private guides = setupGuides();
  /** ko‘rish oynasidagi element ramkasi */
  private gizmo: () => void = () => {};
  /** saqlangan loyiha o‘qib bo‘lingach */
  readonly ready: Promise<void>;

  constructor(extra: PanelDef[] = []) {
    this.player = new Player($<HTMLCanvasElement>('#preview'), () => this.store.project, this.media);
    this.timeline = new TimelineView($('#timeline'), this);
    const defs: PanelDef[] = [
      { id: 'media', label: 'Media', side: 'left', create: (c) => new MediaPanel(c) },
      { id: 'clip', label: 'Klip', side: 'right', create: (c) => new ClipPanel(c) },
      ...extra,
      {
        id: 'project', label: 'Loyiha', side: 'right',
        create: (c) => new ProjectPanel(c, {
          create: () => void this.newProject(),
          save: () => this.saveFile(),
          open: (file) => void this.openFile(file),
        }),
      },
    ];
    for (const def of defs) this.addPanel(def);
    this.show('media');
    this.show('clip');

    this.store.subscribe((committed) => this.changed(committed));
    this.player.onTime = () => {
      this.timeline.movePlayhead();
      this.updateClock();
      this.followPlayhead();
    };
    this.player.onState = () => {
      $('#play').textContent = this.player.playing ? '❚❚' : '▶';
      this.followPlayhead();
    };
    this.gizmo = setupGizmo(this, $('#screen'), $<HTMLCanvasElement>('#preview'));
    this.player.onFrame = () => this.gizmo();
    this.media.onDecoded = () => {
      this.queueRefresh();
      this.player.redraw();
    };
    this.media.onStatus = (message) => this.toast(message);
    this.bind();
    this.switching = this.load();
    this.ready = this.switching.then(() => void (this.switching = null));
  }

  // ---------- Panellar ----------

  private addPanel(def: PanelDef) {
    const panel = def.create(this);
    const tab = button(def.label, () => this.show(def.id), { role: 'tab', 'data-tab': def.id });
    panel.element.dataset.panel = def.id;
    panel.element.hidden = true;
    $(`#${def.side} .tabs`).append(tab);
    $(`#${def.side}`).append(panel.element);
    this.panels.set(def.id, { def, panel, tab });
  }

  show(id: string) {
    const target = this.panels.get(id);
    if (!target) return;
    const { side } = target.def;
    this.open[side] = id;
    for (const { def, panel, tab } of this.panels.values()) {
      if (def.side !== side) continue;
      panel.element.hidden = def.id !== id;
      tab.classList.toggle('on', def.id === id);
    }
    target.panel.update();
  }

  /** Ko‘rinib turgan panellar va vaqt chizig‘ini qayta chizadi. */
  refresh() {
    for (const side of ['left', 'right'] as const) {
      const entry = this.panels.get(this.open[side]);
      if (!entry) continue;
      const scroll = entry.panel.element.scrollTop;
      entry.panel.update();
      entry.panel.element.scrollTop = scroll;
    }
    this.timeline.update();
    this.updateHeader();
    this.updateClock();
    this.gizmo();
  }

  private queueRefresh() {
    if (this.refreshQueued) return;
    this.refreshQueued = true;
    requestAnimationFrame(() => {
      this.refreshQueued = false;
      this.timeline.update();
    });
  }

  private updateHeader() {
    const { project } = this.store;
    $<HTMLButtonElement>('#undo').disabled = !this.store.canUndo;
    $<HTMLButtonElement>('#redo').disabled = !this.store.canRedo;
    $<HTMLSelectElement>('#aspectQuick').value = project.aspect;
    $('#empty').hidden = project.clips.length > 0 || project.overlays.length > 0;
    $('#snap').setAttribute('aria-pressed', String(this.timeline.snapping));
    const { width, height } = outputSize(project.aspect, 540);
    $('#screen').style.aspectRatio = `${width} / ${height}`;
    this.guides(project.aspect === '9:16');
  }

  /** keyframeli element tanlangan bo‘lsa, panel kursordagi qiymatlarni ko‘rsatadi */
  private followKeys() {
    const s = this.selection;
    const { project } = this.store;
    const owner = s?.kind === 'clip' ? project.clips.find((c) => c.id === s.id)
      : s?.kind === 'overlay' ? project.overlays.find((o) => o.id === s.id) : undefined;
    if (!owner?.keys?.length) return;
    const at = `${owner.id}:${toFrame(this.player.time)}`;
    if (at === this.shownKeys) return;
    this.shownKeys = at;
    for (const id of [this.open.right]) if (id === 'clip' || id === 'color') this.panels.get(id)!.panel.update();
  }

  /** «Rang» ochiq va klip tanlanmagan bo‘lsa, panel kursor ostidagi klipni ko‘rsatadi. */
  private followPlayhead() {
    if (this.player.playing) return;
    this.followKeys();
    if (this.open.right !== 'color' || this.selection?.kind === 'clip') return;
    const id = clipsAt(place(this.store.project.clips), this.player.time).at(-1)?.clip.id ?? '';
    if (id === this.shownClip) return;
    this.shownClip = id;
    this.panels.get('color')!.panel.update();
  }

  private updateClock() {
    $('#clock').textContent = `${clock(this.player.time)} / ${clock(this.player.duration)}`;
  }

  private toggleSnap() {
    this.timeline.toggleSnap();
    this.updateHeader();
    this.toast(this.timeline.snapping ? 'Magnit yoqildi' : 'Magnit o‘chirildi');
  }

  /** kursorni oldingi (−1) yoki keyingi (+1) element chegarasiga o‘tkazadi */
  private jump(direction: 1 | -1) {
    const now = this.player.time;
    const edges = edgesOf(this.store.project).sort((a, b) => a - b);
    const next = direction > 0 ? edges.find((t) => t > now + 0.5 / FPS) : edges.findLast((t) => t < now - 0.5 / FPS);
    this.player.seek(next ?? (direction > 0 ? duration(this.store.project) : 0));
  }

  // ---------- Holat ----------

  private changed(committed: boolean) {
    // ovozga ta’sir qiladigan narsa o‘zgarsagina miks qayta tuziladi
    const { clips, audio, mix, motionEdit, cues, titles, overlays, layers, tracks } = this.store.project;
    // motion ovoz effektlari subtitr va yozuv vaqtlariga ham bog‘liq
    const motion = motionEdit ? [motionEdit.style, cues, titles.map((t) => [t.start, !t.text.trim()])] : null;
    const stacked = [overlays.map((o) => [o.assetId, o.layerId, o.start, o.duration, o.in, o.volume]), layers.map((l) => [l.id, !!l.hidden]),
      [tracks.main?.hidden, tracks.voice?.hidden, tracks.music?.hidden, tracks.sfx?.hidden]];
    const sound = (c: Project['clips'][number]) => [c.assetId, c.in, c.duration, c.volume, c.transition, c.speed, c.freeze, c.denoise, c.voice];
    const key = committed ? JSON.stringify([clips.map(sound), audio, mix, motion, stacked]) : this.audioKey;
    this.player.invalidate(key !== this.audioKey);
    this.audioKey = key;
    this.pruneSelection();
    if (!committed) {
      this.queueRefresh();
      this.updateClock();
      return;
    }
    this.refresh();
    this.scheduleSave();
    this.decodeInBackground();
  }

  private pruneSelection() {
    const s = this.selection;
    if (s && !exists(this.store.project, s)) this.selection = null;
  }

  /** To‘lqin shakllari uchun musiqa va ovozlarni oldindan dekodlaydi. */
  private decodeInBackground() {
    for (const a of this.store.project.audio) void this.media.pcm(a.assetId).catch(() => {});
  }

  select(selection: Selection | null) {
    const same = selection?.id === this.selection?.id;
    this.selection = selection;
    this.gizmo();
    if (selection && !same) {
      const target = this.open.right;
      if (selection.kind === 'title') this.show('titles');
      else if (target !== 'color' || selection.kind !== 'clip') this.show('clip');
    }
    if (!same) this.refresh();
  }

  // ---------- Fayllar ----------

  async importFiles(files: File[], place: boolean, options: { faces?: boolean; backdrop?: boolean } = {}): Promise<Asset[]> {
    while (this.switching) await this.switching;
    const added: Asset[] = [];
    this.importing++;
    try {
      for (const file of files) {
        try {
          this.toast(`Yuklanmoqda: ${file.name}`);
          added.push(await this.media.import(file, options));
        } catch (e) {
          this.fail(e);
        }
      }
      if (added.length) {
        this.store.update((p) => {
          for (const asset of added) {
            p.assets.push(asset);
            if (!place) continue;
            if (asset.kind === 'lut') this.applyLut(p, asset.id);
            else addAsset(p, asset);
          }
        });
        this.report(added);
      }
    } finally {
      this.importing--;
    }
    return added;
  }

  /** Nima qo‘shilgani va rasmlardagi yuzlar haqida qisqa xabar. */
  private report(added: Asset[]) {
    const lines = [added.length === 1 ? `Qo‘shildi: ${added[0].name}` : `${added.length} ta fayl qo‘shildi`];
    let warn = false;
    for (const asset of added) {
      const face = autoFace(asset.face);
      if (!face) continue;
      const name = added.length === 1 ? '' : `${asset.name}: `;
      const count = asset.face!.found!.length;
      if (count > 1) lines.push(`${name}${count} ta yuz topildi — gapiradiganini «Klip» bo‘limida tanlang.`);
      for (const warning of faceWarnings(face)) {
        lines.push(`⚠ ${name}${warning}`);
        warn = true;
      }
    }
    this.toast(lines.join('\n'), warn);
  }

  private applyLut(project: Project, assetId: string) {
    const clip = project.clips.find((c) => c.id === this.selection?.id) ?? project.clips.at(-1);
    if (clip) clip.color.lut = assetId;
  }

  addToTimeline(assetId: string) {
    const asset = this.store.project.assets.find((a) => a.id === assetId);
    if (!asset) return;
    if (asset.kind === 'lut') {
      this.store.update((p) => this.applyLut(p, assetId));
      return this.toast('LUT klipga qo‘llandi.');
    }
    let added: Selection | null = null;
    this.store.update((p) => (added = addAsset(p, asset)));
    this.select(added);
  }

  private async load() {
    try {
      await migrateLegacy();
      const id = await activeId();
      const saved = id ? await getProject(id) : undefined;
      if (saved) await this.apply(saved);
      else holdProject(this.meta.id);
      await this.media.prune(await usedFiles());
    } catch (e) {
      this.fail(e);
    }
    this.refresh();
  }

  private scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.save(), 400);
    $('#saved').textContent = 'Saqlanmoqda…';
  }

  /** Joriy loyihani «Loyihalarim»ga yozadi; yozib bo‘lmasa false. */
  async save(): Promise<boolean> {
    clearTimeout(this.saveTimer);
    const { meta } = this;
    const { project } = this.store;
    const json = JSON.stringify(project);
    // o‘zgarmagan bo‘lsa vaqti yangilanmaydi; bo‘sh yangi loyiha ro‘yxatga tushmaydi
    if (json === meta.saved || (!meta.saved && !hasContent(project))) {
      $('#saved').textContent = meta.saved ? '✓ Saqlandi' : '';
      return true;
    }
    const thumbnail = this.thumbnail(project);
    this.saving = true;
    try {
      meta.name ||= nextName(await listProjects());
      await putProject({ id: meta.id, name: meta.name, updated: Date.now(), thumbnail, project: JSON.parse(json) as Project });
      meta.saved = json;
      if (meta === this.meta) await setActive(meta.id);
      $('#saved').textContent = '✓ Saqlandi';
      return true;
    } catch (e) {
      $('#saved').textContent = '⚠ Saqlanmadi';
      this.fail(e);
      return false;
    } finally {
      this.saving = false;
    }
  }

  /** birinchi klip, u bo‘lmasa birinchi rasm yoki video kadri */
  private thumbnail(project: Project): string | undefined {
    const ids = [...project.clips.map((c) => c.assetId), ...project.assets.map((a) => a.id)];
    return ids.map((id) => this.media.get(id)?.thumbnail).find(Boolean);
  }

  // ---------- Loyihalar ----------

  /** Ochiq loyihani va uning fayllarini almashtiradi. */
  private swap(meta: ReturnType<typeof freshMeta>, project: Project) {
    clearTimeout(this.saveTimer);
    this.player.reset();
    this.selection = null;
    this.meta = meta;
    holdProject(meta.id);
    this.store.reset(project);
    this.media.retain(new Set(project.assets.map((a) => a.id)));
  }

  /** Saqlangan loyihani ochadi. Fayllari o‘qib bo‘lingunicha joriy loyiha joyida turadi. */
  private async apply(record: SavedProject, stored = true): Promise<boolean> {
    const project: Project = { ...emptyProject(), ...record.project };
    // eski loyihalarda balandlik sozlamalari yo‘q
    project.mix = { ...emptyProject().mix, ...project.mix };
    const before = JSON.stringify(project);
    const missing = await this.media.restore(project);
    project.assets = project.assets.filter((a) => this.media.get(a.id));
    const has = new Set(project.assets.map((a) => a.id));
    project.clips = project.clips.filter((c) => has.has(c.assetId));
    project.audio = project.audio.filter((a) => has.has(a.assetId));
    project.overlays = project.overlays.filter((o) => !o.assetId || has.has(o.assetId));
    pruneLayers(project);
    project.canvas = { ...emptyProject().canvas, ...project.canvas };
    if (!(await this.save())) return false;
    // ochishning o‘zi yozuvni qayta yozmaydi; fayli topilmagan loyiha tahrirlanmaguncha butun turadi
    let saved = '';
    if (stored && missing.length) saved = JSON.stringify(project);
    else if (stored && !!record.thumbnail === !!this.thumbnail(project)) saved = before;
    await setActive(record.id);
    this.swap({ id: record.id, name: record.name, saved }, project);
    // yangi yozuv yoki qayta hisoblangan narsa bo‘lsa, kechiktirmay yoziladi
    await this.save();
    if (missing.length) this.toast(`Fayllar topilmadi: ${missing.join(', ')}`, true);
    return true;
  }

  /** Loyiha almashtirish ishlari bittadan; fayl yuklanayotganda kutiladi. */
  private async exclusive(work: () => Promise<boolean>): Promise<boolean> {
    if (this.importing) {
      this.toast('Fayllar hali yuklanmoqda — biroz kuting.', true);
      return false;
    }
    if (this.switching) return false;
    const job = work().catch((e: unknown) => {
      this.fail(e);
      return false;
    });
    this.switching = job;
    try {
      return await job;
    } finally {
      this.switching = null;
    }
  }

  private newProject() {
    return this.exclusive(async () => {
      if (!(await this.save())) return false;
      const kept = !!this.meta.saved;
      this.swap(freshMeta(), emptyProject());
      await setActive(this.meta.id);
      if (kept) this.toast('Yangi loyiha. Oldingisi «Loyihalarim»da turibdi.');
      return true;
    });
  }

  private async openSaved(id: string): Promise<boolean> {
    if (id === this.meta.id) return true;
    return this.exclusive(async () => {
      const record = await getProject(id);
      if (!record) throw new Error('Loyiha topilmadi.');
      return this.apply(record);
    });
  }

  private removeProjects(ids: string[]) {
    return this.exclusive(async () => {
      for (const id of ids) {
        if (!(await openElsewhere(id, id === this.meta.id))) continue;
        this.toast('Tanlangan loyiha boshqa oynada ochiq — avval o‘sha oynani yoping.', true);
        return false;
      }
      if (ids.includes(this.meta.id)) {
        this.swap(freshMeta(), emptyProject());
        await setActive(this.meta.id);
      }
      await deleteProjects(ids, this.store.project.assets.map((a) => a.id));
      return true;
    });
  }

  private async renameProject(id: string, name: string) {
    if (id === this.meta.id) this.meta.name = name;
    try {
      const record = await getProject(id);
      if (record) await putProject({ ...record, name });
    } catch (e) {
      this.fail(e);
    }
  }

  private async showProjects() {
    await this.ready;
    this.player.pause();
    await this.save();
    await projectsDialog({
      current: () => this.meta.id,
      open: (id) => this.openSaved(id),
      create: () => this.newProject(),
      remove: (ids) => this.removeProjects(ids),
      rename: (id, name) => this.renameProject(id, name),
    }).catch((e: unknown) => this.fail(e));
  }

  // ---------- Loyiha fayli ----------

  /** Loyiha va barcha fayllari bitta `.rico` faylga. */
  private saveFile() {
    const { project } = this.store;
    if (!project.assets.length) return this.toast('Loyiha bo‘sh — saqlaydigan narsa yo‘q.', true);
    const blob = packProject(project, (id) => this.media.get(id)?.blob);
    const name = this.meta.name.replace(/[\\/:*?"<>|]+/g, '-').trim() || `loyiha-${new Date().toLocaleDateString('sv')}`;
    download(blob, `${name}.rico`);
    this.toast('Loyiha faylga saqlandi.');
  }

  /** Fayldagi loyiha ro‘yxatga yangi bo‘lib qo‘shiladi; joriysi o‘zgarmaydi. */
  private openFile(file: File) {
    return this.exclusive(async () => {
      // fayl buzuq bo‘lsa, hech narsaga tegilmaydi
      const { project, files } = await unpackProject(file);
      this.toast(`Ochilmoqda: ${file.name}`);
      for (const [id, blob] of files) await dbPut('files', id, blob);
      const name = file.name.replace(/\.rico$/i, '');
      if (!(await this.apply({ id: uid(), name, updated: Date.now(), project }, false))) return false;
      this.toast(`Ochildi: ${file.name}`);
      return true;
    });
  }

  // ---------- Xabarlar ----------

  toast(message: string, error = false) {
    const el = $('#toast');
    el.textContent = message;
    el.className = error ? 'on error' : 'on';
    // modal oyna ochiq bo‘lsa ham ustida ko‘rinsin
    (document.querySelector('dialog[open]') ?? document.body).append(el);
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      el.className = '';
      document.body.append(el);
    }, error ? 7000 : 2800);
  }

  private fail(e: unknown) {
    console.error(e);
    this.toast(e instanceof Error ? e.message : String(e), true);
  }

  job<T>(title: string, work: (report: Report, signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
    return runJob(this, title, work);
  }

  // ---------- Boshqaruv ----------

  private bind() {
    $('#undo').addEventListener('click', () => this.store.undo());
    $('#redo').addEventListener('click', () => this.store.redo());
    $('#export').addEventListener('click', () => exportDialog(this));
    $('#projects').addEventListener('click', () => void this.showProjects());
    $('#about').addEventListener('click', aboutDialog);
    $<HTMLSelectElement>('#aspectQuick').addEventListener('change', (e) => {
      const value = (e.target as HTMLSelectElement).value as Project['aspect'];
      this.store.update((p) => (p.aspect = value));
    });

    $('#play').addEventListener('click', () => void this.player.toggle());
    $('#toStart').addEventListener('click', () => this.player.seek(0));
    $('#split').addEventListener('click', () => splitSelected(this));
    $('#delete').addEventListener('click', () => deleteSelected(this));
    $('#trimStart').addEventListener('click', () => trimSelected(this, 'start'));
    $('#trimEnd').addEventListener('click', () => trimSelected(this, 'end'));
    $('#duplicate').addEventListener('click', () => duplicateSelected(this));
    $('#merge').addEventListener('click', () => mergeSelected(this));
    $('#snap').addEventListener('click', () => this.toggleSnap());
    $('#zoomIn').addEventListener('click', () => this.timeline.zoom(1.4));
    $('#zoomOut').addEventListener('click', () => this.timeline.zoom(1 / 1.4));
    $('#zoomFit').addEventListener('click', () => this.timeline.fit());

    document.addEventListener('keydown', (e) => this.key(e));
    // sichqoncha bilan ro‘yxatdan tanlangach fokus unda qolmasin: Probel, S, Delete ishlayversin
    let byPointer = false;
    document.addEventListener('pointerdown', (e) => (byPointer = (e.target as HTMLElement).matches('select')), true);
    document.addEventListener('keydown', () => (byPointer = false), true);
    document.addEventListener('change', (e) => {
      const target = e.target as HTMLElement;
      if (byPointer && target.matches('select')) target.blur();
    });
    // tugma bosilgach Probel uni qayta bosmasin
    document.addEventListener('click', (e) => (e.target as HTMLElement).closest('button')?.blur());

    const drop = $('#dropzone');
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    window.addEventListener('dragenter', (e) => {
      if (hasFiles(e) && ++depth === 1) drop.hidden = false;
    });
    window.addEventListener('dragleave', (e) => {
      if (hasFiles(e) && --depth <= 0) drop.hidden = true;
    });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      depth = 0;
      drop.hidden = true;
      const files = [...(e.dataTransfer?.files ?? [])];
      const saved = files.find((f) => /\.rico$/i.test(f.name));
      if (saved) void this.openFile(saved);
      else if (files.length) void this.importFiles(files, true);
    });
    window.addEventListener('beforeunload', (e) => {
      if (this.saving) e.preventDefault();
    });
    window.addEventListener('pagehide', () => void this.save());
    // telefonda ilova ogohlantirmasdan yopilishi mumkin
    document.addEventListener('visibilitychange', () => document.hidden && void this.save());
    // matn yozilayotganda ham saqlanadi (tarixga maydondan chiqqanda yoziladi)
    document.addEventListener('input', () => this.scheduleSave());
  }

  private key(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    // yozish mumkin bo‘lgan har qanday maydonda (parol ham) yorliqlar ishlamaydi, aks holda Ctrl+V va Backspace yo‘qoladi
    const typing = target.isContentEditable || target instanceof HTMLTextAreaElement
      || (target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color', 'file'].includes(target.type));
    if (document.querySelector('dialog[open]') || typing) return;
    const mod = e.ctrlKey || e.metaKey;
    // ro‘yxatda fokus bo‘lsa, faqat Ctrl birikmalari ushlanadi
    if (target.matches('select') && !mod) return;
    const step = e.shiftKey ? 1 : 1 / FPS;
    // kursor doim kadr chegarasiga tushadi
    const move = (by: number) => this.player.seek(toFrame(this.player.time) + by);
    let action: (() => void) | null = null;
    if (mod && e.code === 'KeyZ') action = () => (e.shiftKey ? this.store.redo() : this.store.undo());
    else if (mod && e.code === 'KeyY') action = () => this.store.redo();
    else if (mod && e.code === 'KeyS') action = () => this.saveFile();
    // belgilangan matn bo‘lsa, brauzerning o‘z nusxalashi ishlaydi
    else if (mod && e.code === 'KeyC' && this.selection && !window.getSelection()?.toString()) action = () => void copySelected(this);
    else if (mod && e.code === 'KeyV') action = () => void paste(this);
    else if (mod && e.code === 'KeyD') action = () => duplicateSelected(this);
    else if (mod) return;
    else if (e.code === 'Space') action = () => void this.player.toggle();
    else if (e.code === 'KeyS') action = () => splitSelected(this);
    else if (e.code === 'BracketLeft') action = () => trimSelected(this, 'start');
    else if (e.code === 'BracketRight') action = () => trimSelected(this, 'end');
    else if (e.code === 'KeyJ') action = () => mergeSelected(this);
    else if (e.code === 'KeyN') action = () => this.toggleSnap();
    else if (e.code === 'KeyK') action = () => keyframeSelected(this);
    else if (e.code === 'KeyM') action = () => markerAtCursor(this);
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') action = () => this.timeline.zoom(1.4);
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') action = () => this.timeline.zoom(1 / 1.4);
    else if (e.code === 'Delete' || e.code === 'Backspace') action = () => deleteSelected(this);
    else if (target.matches('input[type="range"]')) return;
    else if (e.code === 'ArrowLeft') action = () => move(-step);
    else if (e.code === 'ArrowRight') action = () => move(step);
    else if (e.code === 'ArrowUp') action = () => this.jump(-1);
    else if (e.code === 'ArrowDown') action = () => this.jump(1);
    else if (e.code === 'Home') action = () => this.player.seek(0);
    else if (e.code === 'End') action = () => this.player.seek(duration(this.store.project));
    else if (e.code === 'Escape') action = () => this.select(null);
    if (!action) return;
    e.preventDefault();
    action();
  }
}
