/**
 * Vaqt chizig‘ida barmoq bilan boshqarish:
 *  surish — chiziqni aylantirish, bosish — tanlash yoki kursorni qo‘yish,
 *  o‘lchagich ustida sudrash — kursorni yurgizish, bosib turib sudrash — ko‘chirish,
 *  tanlangan element chetidan sudrash — kesish, ikki barmoq — kattalashtirish.
 */
export interface TouchHost {
  scroll: HTMLElement;
  tap(target: HTMLElement, clientX: number): void;
  scrub(clientX: number): void;
  /** sudrashni boshlaydi; qaytgan funksiya uni natijasiz bekor qiladi */
  edit(e: PointerEvent, item: HTMLElement, edge: 'start' | 'end' | null): () => void;
  zoom(factor: number, atClientX: number): void;
  /** kursor o‘rtada turadigan ko‘rinish: chiziq o‘lchagichda ham suriladi */
  centered(): boolean;
}

const SLOP = 8;
const HOLD = 350;

export function timelineTouch(host: TouchHost): (e: PointerEvent) => void {
  const { scroll } = host;
  const points = new Map<number, { x: number; y: number }>();
  let mode: 'idle' | 'wait' | 'pan' | 'scrub' | 'edit' | 'pinch' | 'done' = 'idle';
  let first = { id: 0, x: 0, y: 0, left: 0, top: 0 };
  let target: HTMLElement;
  let abort = () => {};
  let edited = false;
  let hold = 0;
  let glide = 0;
  let frame = 0;
  let last = { x: 0, t: 0, speed: 0 };
  let pinch = { span: 1, mid: 0 };

  const spread = () => {
    const [a, b] = [...points.values()];
    return { span: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)), mid: (a.x + b.x) / 2 };
  };

  const zoom = () => {
    frame = 0;
    if (mode !== 'pinch' || points.size < 2) return;
    const next = spread();
    host.zoom(next.span / pinch.span, next.mid);
    // o‘rtadagi kursor qimirlamasin: ikki barmoq faqat kattalashtiradi
    if (!host.centered()) scroll.scrollLeft -= next.mid - pinch.mid;
    pinch = next;
  };

  /** barmoq uzilgach chiziq biroz sirpanib to‘xtaydi */
  const fling = (speed: number) => {
    let previous = performance.now();
    const step = (now: number) => {
      const dt = Math.max(0, now - previous);
      previous = now;
      scroll.scrollLeft -= speed * dt;
      speed *= 0.995 ** dt;
      if (Math.abs(speed) > 0.03) glide = requestAnimationFrame(step);
    };
    if (Math.abs(speed) > 0.3) glide = requestAnimationFrame(step);
  };

  window.addEventListener('pointermove', (e) => {
    const point = points.get(e.pointerId);
    if (!point) return;
    point.x = e.clientX;
    point.y = e.clientY;
    if (mode === 'pinch') {
      frame ||= requestAnimationFrame(zoom);
      return;
    }
    if (e.pointerId !== first.id) return;
    const dx = e.clientX - first.x;
    if (mode === 'wait' && Math.hypot(dx, e.clientY - first.y) > SLOP) {
      clearTimeout(hold);
      mode = 'pan';
    }
    if (mode === 'pan') {
      scroll.scrollLeft = first.left - dx;
      scroll.scrollTop = first.top - (e.clientY - first.y);
      const dt = e.timeStamp - last.t;
      if (dt > 0) last = { x: e.clientX, t: e.timeStamp, speed: (e.clientX - last.x) / dt };
    } else if (mode === 'scrub') host.scrub(e.clientX);
    else if (mode === 'edit' && Math.abs(dx) > SLOP) edited = true;
  });

  const up = (e: PointerEvent) => {
    if (!points.delete(e.pointerId)) return;
    if (e.pointerId === first.id) {
      clearTimeout(hold);
      if (e.type === 'pointerup' && mode === 'wait') host.tap(target, e.clientX);
      else if (e.type === 'pointerup' && mode === 'pan' && e.timeStamp - last.t < 80) fling(last.speed);
    }
    if (!points.size) mode = 'idle';
    else if (mode === 'pinch') mode = 'done'; // bitta barmoq qoldi: surish boshlanmaydi
  };
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);

  return (e: PointerEvent) => {
    cancelAnimationFrame(glide);
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (points.size === 2) {
      // kesish yoki ko‘chirish boshlanib ulgurgan bo‘lsa, ikkinchi barmoq e’tiborsiz
      if (mode === 'edit' && edited) return;
      clearTimeout(hold);
      abort();
      mode = 'pinch';
      pinch = spread();
      return;
    }
    if (points.size > 2) return;

    first = { id: e.pointerId, x: e.clientX, y: e.clientY, left: scroll.scrollLeft, top: scroll.scrollTop };
    last = { x: e.clientX, t: e.timeStamp, speed: 0 };
    target = e.target as HTMLElement;
    edited = false;
    abort = () => {};
    const item = target.closest<HTMLElement>('[data-kind]');
    const edge = item?.classList.contains('selected') && target.classList.contains('handle')
      ? (target.classList.contains('start') ? 'start' : 'end') : null;

    if (target.closest('.tl-ruler') && !host.centered()) {
      mode = 'scrub';
      host.scrub(e.clientX);
    } else if (item && edge) {
      mode = 'edit';
      abort = host.edit(e, item, edge);
    } else {
      mode = 'wait';
      if (!item) return;
      hold = window.setTimeout(() => {
        mode = 'edit';
        navigator.vibrate?.(15);
        abort = host.edit(e, item, null);
        scroll.querySelector(`.tl-item[data-id="${item.dataset.id}"]`)?.classList.add('lifted');
      }, HOLD);
    }
  };
}
