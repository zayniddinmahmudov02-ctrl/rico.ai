/** Loyiha holati, bekor qilish va qaytarish. */
import { emptyProject, type Project } from './types';

const LIMIT = 200;

export class Store {
  project: Project;
  private committed: string;
  private past: string[] = [];
  private future: string[] = [];
  private listeners: ((committed: boolean) => void)[] = [];

  constructor(project: Project = emptyProject()) {
    this.project = project;
    this.committed = JSON.stringify(project);
  }

  subscribe(fn: (committed: boolean) => void) {
    this.listeners.push(fn);
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  /** O‘zgarish tugadi: tarixga yoziladi. */
  commit() {
    const next = JSON.stringify(this.project);
    if (next !== this.committed) {
      this.past.push(this.committed);
      if (this.past.length > LIMIT) this.past.shift();
      this.future = [];
      this.committed = next;
    }
    this.emit(true);
  }

  update(change: (project: Project) => void) {
    change(this.project);
    this.commit();
  }

  /** Sudrash davomida: ekran yangilanadi, tarixga yozilmaydi. */
  preview() {
    this.emit(false);
  }

  undo() {
    this.travel(this.past, this.future);
  }

  redo() {
    this.travel(this.future, this.past);
  }

  reset(project: Project) {
    this.project = project;
    this.committed = JSON.stringify(project);
    this.past = [];
    this.future = [];
    this.emit(true);
  }

  private travel(from: string[], to: string[]) {
    const snapshot = from.pop();
    if (snapshot === undefined) return;
    to.push(this.committed);
    this.committed = snapshot;
    this.project = JSON.parse(snapshot) as Project;
    this.emit(true);
  }

  private emit(committed: boolean) {
    for (const fn of this.listeners) fn(committed);
  }
}
