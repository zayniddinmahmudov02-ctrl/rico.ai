/** Ikki barmoqli harakatlar uchun faol ko‘rsatkichlarni kuzatadi. */
import type { Pt } from '../face/template';

export class Touches {
  private points = new Map<number, Pt>();

  get size() {
    return this.points.size;
  }

  has(id: number) {
    return this.points.has(id);
  }

  set(id: number, p: Pt) {
    this.points.set(id, p);
  }

  delete(id: number) {
    this.points.delete(id);
  }

  clear() {
    this.points.clear();
  }

  /** birinchi ikki barmoqning o‘rtasi va orasidagi masofa */
  pair(): { center: Pt; dist: number } {
    const [a, b] = [...this.points.values()];
    return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }
}
