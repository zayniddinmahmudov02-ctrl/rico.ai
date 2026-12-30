/**
 * To‘liq ekranda ko‘rish. Asosiy usul — `position: fixed` qatlami (iPhone Safari’da
 * Fullscreen API yo‘q), API bor joyda ustiga brauzerning to‘liq ekrani qo‘shiladi.
 * Ko‘rish oynasi o‘sha kanvas: subtitr, stiker va filtrlar ko‘rinadi, vaqt saqlanadi.
 */
import type { Player } from '../player/player';
import { button, clock, h, isTyping } from './dom';
import { icon } from './icons';

const HIDE_AFTER = 3000;

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
}

export function setupViewer(player: Player) {
  const doc = document as FullscreenDocument;
  const { body } = document;
  const stage = document.querySelector<HTMLElement>('#stage')!;
  const turn = stage.querySelector<HTMLElement>('.turn')!;
  const screen = document.querySelector<HTMLElement>('#screen')!;

  let open = false;
  let turned = false;
  let native = false;
  /** o‘zimiz chaqirgan `history.back()` */
  let leaving = false;
  let scrubbing = false;
  let timer = 0;
  let frame = 0;

  const play = button(icon('play', 22), () => void player.toggle(), { id: 'viewerPlay', 'aria-label': 'Ijro' });
  const now = h('span', { id: 'viewerTime' }, '0:00');
  const total = h('span', {}, '0:00');
  const fill = h('i', { class: 'fill' });
  const seek = h('div', { id: 'viewerSeek', role: 'slider', tabIndex: 0, 'aria-label': 'Vaqt', 'aria-valuemin': '0' }, h('div', { class: 'bar' }, fill));
  const rotate = button([icon('rotate-cw', 20), h('span', {}, '90°')], () => setTurned(!turned), { id: 'viewerRotate', 'aria-label': '90° burish' });
  const close = button(icon('x', 22), () => leave(), { id: 'viewerClose', 'aria-label': 'Yopish' });
  const ui = h('div', { class: 'viewer-ui', hidden: true },
    h('div', { class: 'viewer-top' }, rotate, close),
    h('div', { class: 'viewer-bottom' }, play, now, seek, total));
  turn.append(ui);

  const landscape = () => (Number(screen.style.getPropertyValue('--ar')) || 1) > 1;
  const portraitScreen = () => innerHeight > innerWidth;

  /** tik turgan telefonda 16:9 videoni yonboshlatadi */
  function setTurned(value: boolean) {
    turned = value && portraitScreen() && landscape();
    body.classList.toggle('turned', turned);
    turn.style.width = turned ? `${stage.clientHeight}px` : '';
    turn.style.height = turned ? `${stage.clientWidth}px` : '';
    turn.style.transform = turned ? `translateX(${stage.clientWidth}px) rotate(90deg)` : '';
    rotate.hidden = !(portraitScreen() && landscape());
    rotate.setAttribute('aria-pressed', String(turned));
    wake();
  }

  /** boshqaruvni ko‘rsatadi va 3 soniyadan keyin yashiradi */
  function wake() {
    ui.classList.remove('idle');
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (!scrubbing) ui.classList.add('idle');
    }, HIDE_AFTER);
  }

  let shown = '';
  function tick() {
    const length = player.duration;
    const state = `${player.playing}|${player.time.toFixed(2)}|${length.toFixed(2)}`;
    if (state !== shown) {
      shown = state;
      play.replaceChildren(icon(player.playing ? 'pause' : 'play', 22));
      play.setAttribute('aria-label', player.playing ? 'Pauza' : 'Ijro');
      now.textContent = clock(player.time);
      total.textContent = clock(length);
      fill.style.width = `${length ? Math.min(100, (player.time / length) * 100) : 0}%`;
      seek.setAttribute('aria-valuemax', length.toFixed(1));
      seek.setAttribute('aria-valuenow', player.time.toFixed(1));
    }
    frame = requestAnimationFrame(tick);
  }

  function enter() {
    if (open) return;
    open = true;
    body.classList.add('viewing');
    ui.hidden = false;
    history.pushState({ ...history.state, ricoViewer: true }, '');
    setTurned(false);
    shown = '';
    tick();
    // bor joyda brauzerning o‘z to‘liq ekrani ham yoqiladi; bo‘lmasa qatlamning o‘zi yetadi
    const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    const done = root.requestFullscreen
      ? root.requestFullscreen({ navigationUI: 'hide' })
      : Promise.resolve(root.webkitRequestFullscreen?.());
    void done.then(() => (native = !!(doc.fullscreenElement ?? doc.webkitFullscreenElement))).catch(() => {});
  }

  function exit() {
    if (!open) return;
    open = false;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    setTurned(false);
    clearTimeout(timer);
    body.classList.remove('viewing');
    ui.hidden = true;
    native = false;
    if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => {});
    else if (doc.webkitFullscreenElement) doc.webkitExitFullscreen?.();
  }

  /** yopish tugmasi: tarixga qo‘shilgan yozuv ham olinadi */
  function leave() {
    exit();
    if (history.state?.ricoViewer) {
      leaving = true;
      history.back();
    }
  }

  // telefonning «orqaga» tugmasi faqat to‘liq ekranni yopadi
  window.addEventListener('popstate', () => {
    if (leaving) leaving = false;
    else exit();
  });
  const changed = () => {
    if (native && open && !(doc.fullscreenElement ?? doc.webkitFullscreenElement)) leave();
  };
  document.addEventListener('fullscreenchange', changed);
  document.addEventListener('webkitfullscreenchange', changed);
  window.addEventListener('resize', () => open && setTurned(turned));

  // bosish: boshqaruv qaytadi (ko‘rinib turgan bo‘lsa — yashirinadi)
  turn.addEventListener('click', (e) => {
    if (!open) return;
    if ((e.target as HTMLElement).closest('button, #viewerSeek, .viewer-bottom')) return wake();
    if (ui.classList.contains('idle')) wake();
    else {
      clearTimeout(timer);
      ui.classList.add('idle');
    }
  });

  const scrub = (e: PointerEvent) => {
    const box = seek.getBoundingClientRect();
    // yonboshlagan qatlamda chiziq ekran bo‘ylab yuqoridan pastga yotadi
    const ratio = turned ? (e.clientY - box.top) / box.height : (e.clientX - box.left) / box.width;
    player.seek(Math.max(0, Math.min(1, ratio)) * player.duration);
  };
  seek.addEventListener('pointerdown', (e) => {
    scrubbing = true;
    seek.setPointerCapture(e.pointerId);
    scrub(e);
    wake();
  });
  seek.addEventListener('pointermove', (e) => scrubbing && scrub(e));
  const release = () => {
    if (!scrubbing) return;
    scrubbing = false;
    wake();
  };
  seek.addEventListener('pointerup', release);
  seek.addEventListener('pointercancel', release);

  document.querySelector('#fullscreen')!.addEventListener('click', enter);
  document.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement;
    if (document.querySelector('dialog[open]') || isTyping(target) || target.matches('select')) return;
    if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (open) leave();
      else enter();
    } else if (open && e.code === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      leave();
    }
  }, true);

  return { enter, leave };
}
