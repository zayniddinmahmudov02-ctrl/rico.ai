/**
 * Ko‘rish oynasidagi ramka: ustki elementni bosib tanlash va sudrash, burchagidan
 * kattalashtirish, tepasidagi tutqichdan burish. Tanlangan asosiy klip ham
 * shunday suriladi (personaj suriladigan fon yoqilmagan bo‘lsa).
 */
import { animated, change, type Animated, type Owner } from '../core/keys';
import { isLocked } from '../core/ops';
import { defaultTransform, type Transform } from '../core/types';
import type { Player } from '../player/player';
import type { View } from '../render/transform';
import type { Ctx } from './context';
import { h } from './dom';
import { localOf } from './lookSections';

/** markazga shuncha yaqin kelsa yopishadi (kadr ulushida) */
const CENTER = 0.015;
/** burishda 45° ning karralilariga yopishish (gradus) */
const ANGLE = 4;

interface Target {
  id: string;
  kind: 'overlay' | 'clip';
  view: View;
}

export function setupGizmo(ctx: Ctx & { player: Player }, screen: HTMLElement, canvas: HTMLCanvasElement) {
  const outline = h('b', { class: 'gizmo-box' });
  const turn = h('i', { class: 'gizmo-rotate', title: 'Burish' });
  const corners = ([['nw', -1, -1], ['ne', 1, -1], ['sw', -1, 1], ['se', 1, 1]] as const)
    .map(([name, x, y]) => ({ knob: h('i', { class: `gizmo-scale ${name}`, title: 'O‘lcham' }), x, y }));
  const box = h('div', { class: 'gizmo', hidden: true }, outline, turn, ...corners.map((c) => c.knob));
  screen.append(box);
  let busy = false;

  /** tanlangan va hozirgi kadrda turgan element */
  const target = (): Target | null => {
    const s = ctx.selection;
    if (!s || ctx.player.playing || isLocked(ctx.store.project, s)) return null;
    if (s.kind === 'overlay') {
      const view = ctx.player.itemView(s.id);
      return view && { id: s.id, kind: 'overlay', view };
    }
    if (s.kind !== 'clip' || screen.classList.contains('movable')) return null;
    const view = ctx.player.clipView(s.id);
    return view && { id: s.id, kind: 'clip', view };
  };

  const draw = () => {
    const found = target();
    box.hidden = !found;
    if (!found) return;
    const { width, height } = ctx.player.size;
    const { cx, cy, w, h: tall, rotation } = found.view.box;
    outline.style.cssText = `left:${(cx / width) * 100}%;top:${(cy / height) * 100}%;width:${(w / width) * 100}%;`
      + `height:${(tall / height) * 100}%;transform:translate(-50%,-50%) rotate(${rotation}deg)`;

    // tutqichlar kadrdan chiqib ketgan element uchun ham ushlanadigan joyda turadi
    const [across, down] = [screen.clientWidth, screen.clientHeight];
    const k = across / width;
    const cos = Math.cos((rotation * Math.PI) / 180);
    const sin = Math.sin((rotation * Math.PI) / 180);
    /** elementning o‘z o‘qlaridagi nuqta (markazdan) → ekrandagi joy */
    const at = (x: number, y: number) => [cx * k + x * cos - y * sin, cy * k + x * sin + y * cos];
    const inside = ([x, y]: number[]) => x >= 0 && x <= across && y >= 0 && y <= down;
    const put = (knob: HTMLElement, [x, y]: number[]) => {
      knob.style.left = `${Math.max(0, Math.min(across, x))}px`;
      knob.style.top = `${Math.max(0, Math.min(down, y))}px`;
    };
    for (const c of corners) put(c.knob, at((c.x * w * k) / 2, (c.y * tall * k) / 2));
    // burish tutqichi: tepada, sig‘masa pastda, u ham sig‘masa element ichida
    const half = (tall * k) / 2;
    put(turn, [at(0, -half - 20), at(0, half + 20), at(0, Math.min(0, 24 - half))].find(inside) ?? at(0, -half - 20));
  };

  new ResizeObserver(() => draw()).observe(screen);

  const ownerOf = ({ id, kind }: Target): Owner | undefined =>
    kind === 'overlay' ? ctx.store.project.overlays.find((o) => o.id === id) : ctx.store.project.clips.find((c) => c.id === id);

  const point = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const { width, height } = ctx.player.size;
    return { x: ((e.clientX - rect.left) / rect.width) * width, y: ((e.clientY - rect.top) / rect.height) * height };
  };

  const begin = (e: PointerEvent, found: Target, mode: 'move' | 'scale' | 'rotate') => {
    const { width, height } = ctx.player.size;
    const start = point(e);
    const { cx, cy } = found.view.box;
    const from = {
      distance: Math.max(1, Math.hypot(start.x - cx, start.y - cy)),
      angle: Math.atan2(start.y - cy, start.x - cx),
    };
    let original: Transform | null = null;
    busy = true;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const now = point(ev);
      if (!original && Math.hypot(now.x - start.x, now.y - start.y) < 3) return;
      const owner = ownerOf(found);
      if (!owner) return;
      // keyframe bo‘lsa, kursordagi holatdan boshlanadi va shu vaqtga yoziladi
      const local = localOf(ctx, owner);
      if (!original) {
        owner.transform ??= defaultTransform();
        original = { ...animated(owner, local).transform };
      }
      const patch: Partial<Animated> = {};
      if (mode === 'move') {
        const x = original.x + (now.x - start.x) / width;
        const y = original.y + (now.y - start.y) / height;
        patch.x = Math.max(-1, Math.min(1, Math.abs(x) < CENTER ? 0 : x));
        patch.y = Math.max(-1, Math.min(1, Math.abs(y) < CENTER ? 0 : y));
      } else if (mode === 'scale') {
        const ratio = Math.hypot(now.x - cx, now.y - cy) / from.distance;
        patch.scale = Math.max(0.05, Math.min(4, original.scale * ratio));
      } else {
        const turned = original.rotation + ((Math.atan2(now.y - cy, now.x - cx) - from.angle) * 180) / Math.PI;
        const near = Math.round(turned / 45) * 45;
        const angle = Math.abs(turned - near) < ANGLE ? near : Math.round(turned);
        patch.rotation = ((((angle + 180) % 360) + 360) % 360) - 180;
      }
      change(owner, local, patch);
      ctx.store.preview();
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      busy = false;
      if (original) ctx.store.commit();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // capture: element ustida bosilganda fondagi personajni surish ishga tushmaydi
  screen.addEventListener('pointerdown', (e) => {
    if (e.button || busy) return;
    const element = e.target as HTMLElement;
    if (element !== canvas && !box.contains(element)) return;
    const take = (found: Target, mode: 'move' | 'scale' | 'rotate') => {
      e.preventDefault();
      e.stopPropagation();
      (document.activeElement as HTMLElement | null)?.blur();
      begin(e, found, mode);
    };
    const current = target();
    if (current && element.matches('.gizmo-scale')) return take(current, 'scale');
    if (current && element.matches('.gizmo-rotate')) return take(current, 'rotate');
    const { x, y } = point(e);
    const hit = ctx.player.itemAt(x, y);
    if (hit) {
      ctx.player.pause();
      ctx.select({ kind: 'overlay', id: hit });
      const found = target();
      if (found) take(found, 'move');
    } else if (current?.kind === 'clip') take(current, 'move');
    else if (ctx.selection?.kind === 'overlay') ctx.select(null);
  }, true);

  return draw;
}
