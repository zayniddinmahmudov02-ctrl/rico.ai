/** Ilova: holat, saqlash, panellar, klavishlar. */
import { dbClear, dbGet, dbPut } from '../core/db';
import { setupGuides } from './guides';
import { packProject, unpackProject } from '../core/projectFile';
import { Store } from '../core/store';
import { clipsAt, duration, place } from '../core/timeline';
import { emptyProject, type Asset, type Project } from '../core/types';
import { addAsset } from '../features/edit';
import { autoFace, faceWarnings } from '../face/face';
import { Media } from '../media/library';
import { Player } from '../player/player';
import { FPS, outputSize } from '../render/scene';
import { deleteSelected, splitSelected } from './actions';
import { ClipPanel } from './clipPanel';
import type { Ctx, Panel, Report, Selection } from './context';
import { aboutDialog, exportDialog, runJob } from './dialogs';
import { button, clock, download } from './dom';
import { MediaPanel } from './mediaPanel';
import { ProjectPanel } from './projectPanel';
import { TimelineView } from './timelineView';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export interface PanelDef {
  id: string;
  label: string;
  side: 'left' | 'right';
  create: (ctx: Ctx) => Panel;
}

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
  private audioKey = '';
  private toastTimer = 0;
  private refreshQueued = false;
  private shownClip = '';
  private guides = setupGuides();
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
    this.player.onState = () => ($('#play').textContent = this.player.playing ? '❚❚' : '▶');
    this.media.onDecoded = () => {
      this.queueRefresh();
      // og‘iz harakati dekodlangan ovozdan hisoblanadi
      this.player.redraw();
    };
    this.media.onStatus = (message) => this.toast(message);
    this.player.talker.onError = (message) => this.toast(message, true);
    this.player.onDebug = (info) => {
      const el = $('#talkDebug');
      el.textContent = info;
      el.hidden = !info;
    };
    this.bind();
    this.ready = this.load();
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
    $('#empty').hidden = project.clips.length > 0;
    const { width, height } = outputSize(project.aspect, 540);
    $('#screen').style.aspectRatio = `${width} / ${height}`;
    this.guides(project.aspect === '9:16');
  }

  /** «Rang» ochiq va klip tanlanmagan bo‘lsa, panel kursor ostidagi klipni ko‘rsatadi. */
  private followPlayhead() {
    if (this.open.right !== 'color' || this.selection?.kind === 'clip' || this.player.playing) return;
    const id = clipsAt(place(this.store.project.clips), this.player.time).at(-1)?.clip.id ?? '';
    if (id === this.shownClip) return;
    this.shownClip = id;
    this.panels.get('color')!.panel.update();
  }

  private updateClock() {
    $('#clock').textContent = `${clock(this.player.time)} / ${clock(this.player.duration)}`;
  }

  // ---------- Holat ----------

  private changed(committed: boolean) {
    // ovozga ta’sir qiladigan narsa o‘zgarsagina miks qayta tuziladi
    const { clips, audio, mix } = this.store.project;
    const key = committed ? JSON.stringify([clips.map((c) => [c.assetId, c.in, c.duration, c.volume, c.transition]), audio, mix]) : this.audioKey;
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
    if (!s) return;
    const { clips, audio, cues, titles } = this.store.project;
    const list = { clip: clips, audio, cue: cues, title: titles }[s.kind];
    if (!list.some((x) => x.id === s.id)) this.selection = null;
  }

  /** To‘lqin shakllari uchun musiqa va ovozlarni oldindan dekodlaydi. */
  private decodeInBackground() {
    for (const a of this.store.project.audio) void this.media.pcm(a.assetId).catch(() => {});
  }

  select(selection: Selection | null) {
    const same = selection?.id === this.selection?.id;
    this.selection = selection;
    if (selection && !same) {
      const target = this.open.right;
      if (selection.kind === 'title') this.show('titles');
      else if (target !== 'color' || selection.kind !== 'clip') this.show('clip');
    }
    if (!same) this.refresh();
  }

  // ---------- Fayllar ----------

  async importFiles(files: File[], place: boolean, options: { faces?: boolean } = {}): Promise<Asset[]> {
    const added: Asset[] = [];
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
      const saved = await dbGet<Project>('project', 'current');
      if (saved?.version === 1) {
        const missing = await this.media.restore(saved);
        saved.assets = saved.assets.filter((a) => this.media.get(a.id));
        const has = new Set(saved.assets.map((a) => a.id));
        saved.clips = saved.clips.filter((c) => has.has(c.assetId));
        saved.audio = saved.audio.filter((a) => has.has(a.assetId));
        this.store.reset({ ...emptyProject(), ...saved });
        await this.media.prune(has);
        if (missing.length) this.toast(`Fayllar topilmadi: ${missing.join(', ')}`, true);
      }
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

  async save() {
    clearTimeout(this.saveTimer);
    this.saving = true;
    try {
      await dbPut('project', 'current', this.store.project);
      $('#saved').textContent = '✓ Saqlandi';
    } catch (e) {
      $('#saved').textContent = '⚠ Saqlanmadi';
      this.fail(e);
    } finally {
      this.saving = false;
    }
  }

  /** Loyiha va barcha fayllari bitta `.rico` faylga. */
  private saveFile() {
    const { project } = this.store;
    if (!project.assets.length) return this.toast('Loyiha bo‘sh — saqlaydigan narsa yo‘q.', true);
    const blob = packProject(project, (id) => this.media.get(id)?.blob);
    download(blob, `loyiha-${new Date().toLocaleDateString('sv')}.rico`);
    this.toast('Loyiha faylga saqlandi.');
  }

  private async openFile(file: File) {
    try {
      // fayl buzuq bo‘lsa, joriy loyihaga tegilmaydi
      const { project, files } = await unpackProject(file);
      if (this.store.project.assets.length && !confirm('Joriy loyiha o‘rniga tanlangan fayldagi loyiha ochiladi. Davom etilsinmi?')) return;
      this.player.pause();
      this.player.time = 0;
      clearTimeout(this.saveTimer);
      this.toast(`Ochilmoqda: ${file.name}`);
      for (const [id, blob] of files) await dbPut('files', id, blob);
      await dbPut('project', 'current', project);
      this.media.clear();
      this.selection = null;
      await this.load();
      this.toast(`Ochildi: ${file.name}`);
    } catch (e) {
      this.fail(e);
    }
  }

  private async newProject() {
    if (!confirm('Joriy loyiha va yuklangan fayllar brauzer xotirasidan o‘chiriladi. Faylga saqlamagan bo‘lsangiz, qaytarib bo‘lmaydi. Davom etilsinmi?')) return;
    this.player.pause();
    this.player.time = 0;
    clearTimeout(this.saveTimer);
    await dbClear('project');
    await dbClear('files');
    this.media.clear();
    this.selection = null;
    this.store.reset(emptyProject());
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
    $('#about').addEventListener('click', aboutDialog);
    $<HTMLSelectElement>('#aspectQuick').addEventListener('change', (e) => {
      const value = (e.target as HTMLSelectElement).value as Project['aspect'];
      this.store.update((p) => (p.aspect = value));
    });

    $('#play').addEventListener('click', () => void this.player.toggle());
    $('#toStart').addEventListener('click', () => this.player.seek(0));
    $('#split').addEventListener('click', () => splitSelected(this));
    $('#delete').addEventListener('click', () => deleteSelected(this));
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
  }

  private key(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    if (document.querySelector('dialog[open]') || target.matches('textarea, input[type="text"], input[type="number"]')) return;
    const mod = e.ctrlKey || e.metaKey;
    // ro‘yxatda fokus bo‘lsa, faqat Ctrl birikmalari ushlanadi
    if (target.matches('select') && !mod) return;
    const step = e.shiftKey ? 1 : 1 / FPS;
    let action: (() => void) | null = null;
    if (mod && e.code === 'KeyZ') action = () => (e.shiftKey ? this.store.redo() : this.store.undo());
    else if (mod && e.code === 'KeyY') action = () => this.store.redo();
    else if (mod && e.code === 'KeyS') action = () => this.saveFile();
    else if (mod) return;
    else if (e.code === 'Space') action = () => void this.player.toggle();
    else if (e.code === 'KeyS') action = () => splitSelected(this);
    else if (e.code === 'Delete' || e.code === 'Backspace') action = () => deleteSelected(this);
    else if (target.matches('input[type="range"]')) return;
    else if (e.code === 'ArrowLeft') action = () => this.player.seek(this.player.time - step);
    else if (e.code === 'ArrowRight') action = () => this.player.seek(this.player.time + step);
    else if (e.code === 'Home') action = () => this.player.seek(0);
    else if (e.code === 'End') action = () => this.player.seek(duration(this.store.project));
    else if (e.code === 'Escape') action = () => this.select(null);
    if (!action) return;
    e.preventDefault();
    action();
  }
}
