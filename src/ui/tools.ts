/**
 * Pastki asboblar qatori. Kompyuterda — tanlangan klipni tahrirlash amallari,
 * telefonda — yonga suriladigan to‘liq ro‘yxat; sozlamalar pastdan ochiladi.
 */
import { animated, change, scaleKeys } from '../core/keys';
import { extractAudio, freezeFrame, isLocked } from '../core/ops';
import { isPlain, setSpeed } from '../core/speed';
import { toFrame } from '../core/timeline';
import { defaultTransform, type Clip, type Overlay } from '../core/types';
import { addToLayer, deleteSelected, duplicateSelected, mergeSelected, splitSelected, trimSelected } from './actions';
import type { Ctx } from './context';
import { button, h, pickFiles, slider } from './dom';
import type { EffectPanel } from './effectPanel';
import { icon, type IconName } from './icons';
import { localOf } from './lookSections';
import { currentClip, sounding } from './quickPanels';
import { popup, type Panels } from './shell';
import { setDenoise } from './smartSections';
import type { SubtitlePanel } from './subtitlePanel';

interface Tool {
  label: string;
  icon: IconName;
  run: (anchor: HTMLElement) => void;
  /** tugmaning id si; berilmasa `tool-<nom>` */
  id?: string;
}

const DESKTOP = [
  'trim', 'split', 'duplicate', 'delete', 'effect', 'blur', 'fade', 'extract', 'autosub', 'crop', 'rotate', 'mirror', 'reverse', 'freeze', 'pip',
];
const PHONE = [
  'zoom', 'trim', 'split', 'extract', 'denoise', 'voice', 'autosub', 'tts', 'characters', 'backdrops', 'filters',
  'media', 'duplicate', 'delete', 'text', 'music', 'sfx', 'elements', 'effect', 'blur', 'fade', 'crop', 'rotate', 'mirror', 'reverse',
  'freeze', 'pip', 'adjust', 'speed', 'volume',
];

const wrapAngle = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
const LOCKED = 'Qatlam qulflangan — avval qulfni oching.';
const NO_CLIP = 'Avval vaqt chizig‘iga video yoki rasm qo‘shing.';

export function setupTools(ctx: Ctx, panels: Panels) {
  const { store, player } = ctx;

  /** asosiy klip: tanlangani yoki kursor ostidagi; qulflangan yoki yo‘q bo‘lsa xabar chiqadi */
  const clip = (): Clip | null => {
    const found = currentClip(ctx);
    if (!found) ctx.toast(NO_CLIP, true);
    else if (isLocked(store.project, { kind: 'clip', id: found.id })) ctx.toast(LOCKED, true);
    else return found;
    return null;
  };

  /** ko‘rinishi o‘zgaradigan element: tanlangan ustki element yoki klip */
  const visual = (): { owner: Clip | Overlay; kind: 'clip' | 'overlay' } | null => {
    const s = ctx.selection;
    const item = s?.kind === 'overlay' ? store.project.overlays.find((o) => o.id === s.id) : undefined;
    if (item) {
      if (isLocked(store.project, s!)) {
        ctx.toast(LOCKED, true);
        return null;
      }
      return { owner: item, kind: 'overlay' };
    }
    const found = clip();
    return found ? { owner: found, kind: 'clip' } : null;
  };

  const transform = (apply: (owner: Clip | Overlay) => void) => {
    const found = visual();
    if (!found) return;
    found.owner.transform ??= defaultTransform(found.kind === 'overlay' ? 0.5 : 1);
    apply(found.owner);
    store.commit();
    ctx.select({ kind: found.kind, id: found.owner.id });
  };

  /** panel ichidagi yig‘iladigan bo‘limni ochib, ko‘rinadigan joyga suradi */
  const open = (panel: string, selector: string, focus?: string) => {
    panels.reveal(panel);
    const section = document.querySelector<HTMLDetailsElement>(`[data-panel="${panel}"] ${selector}`);
    if (!section) return;
    section.open = true;
    section.scrollIntoView({ block: 'nearest' });
    if (focus) section.querySelector<HTMLElement>(focus)?.focus();
  };

  const fade = (anchor: HTMLElement) => {
    const s = ctx.selection;
    const audio = s?.kind === 'audio' ? store.project.audio.find((a) => a.id === s.id) : undefined;
    const target = audio ?? visual()?.owner;
    if (!target) return;
    const max = Math.max(0.1, Math.min(5, Math.round((target.duration / 2) * 10) / 10));
    const num = (label: string, key: 'fadeIn' | 'fadeOut') => {
      const node = slider(label, target[key] ?? 0, {
        min: 0, max, step: 0.1, reset: 0, format: (v) => `${v.toFixed(1)} s`,
        input: (v) => {
          target[key] = v;
          store.preview();
        },
        change: () => store.commit(),
      });
      node.querySelector('input')!.id = key;
      return node;
    };
    popup(anchor, [
      h('b', {}, audio ? 'Ovoz: asta boshlanish va tugash' : 'Qorong‘idan chiqish va so‘nish'),
      num(audio ? 'Asta boshlanish' : 'Paydo bo‘lish', 'fadeIn'),
      num(audio ? 'Asta tugash' : 'So‘nish', 'fadeOut'),
    ], 'Fade');
  };

  const pip = (anchor: HTMLElement) => {
    const assets = store.project.assets.filter((a) => a.kind === 'video' || a.kind === 'image');
    popup(anchor, [
      h('b', {}, 'Ustma-ust video yoki rasm (PIP)'),
      ...assets.map((a) => ({ id: `pip-${a.id}`, label: a.name, icon: (a.kind === 'video' ? 'film' : 'images') as IconName, run: () => addToLayer(ctx, { assetId: a.id }) })),
      {
        id: 'pipFile', label: 'Fayl tanlash…', icon: 'folder-open', run: () => void pickFiles('video/*,image/*').then(async (files) => {
          if (!files.length) return;
          const [asset] = await ctx.importFiles(files, false);
          if (asset?.kind === 'video' || asset?.kind === 'image') addToLayer(ctx, { assetId: asset.id });
        }),
      },
    ], 'PIP');
  };

  const reveal = (id: string) => () => panels.toggle(id);

  const tools: Record<string, Tool> = {
    trim: {
      label: 'Qirqish', icon: 'scissors-line-dashed', run: (anchor) => popup(anchor, [
        { id: 'trimStart', label: 'Kursordan oldingisini kesish', icon: 'between-horizontal-start', run: () => trimSelected(ctx, 'start') },
        { id: 'trimEnd', label: 'Kursordan keyingisini kesish', icon: 'between-horizontal-end', run: () => trimSelected(ctx, 'end') },
        { id: 'merge', label: 'Bo‘laklarni birlashtirish', icon: 'combine', run: () => mergeSelected(ctx) },
      ], 'Qirqish'),
    },
    split: { id: 'split', label: 'Bo‘lish', icon: 'separator-vertical', run: () => splitSelected(ctx) },
    duplicate: { id: 'duplicate', label: 'Nusxalash', icon: 'copy', run: () => duplicateSelected(ctx) },
    delete: {
      id: 'delete', label: 'O‘chirish', icon: 'trash', run: () => {
        if (!ctx.selection) return ctx.toast('O‘chirish uchun vaqt chizig‘ida element tanlang.', true);
        deleteSelected(ctx);
      },
    },
    effect: { label: 'Effekt', icon: 'sparkles', run: reveal('effects') },
    blur: {
      label: 'Blur', icon: 'droplet', run: () => {
        const effects = panels.panel<EffectPanel>('effects');
        effects.add('xira');
        if (ctx.selection?.kind === 'effect') ctx.toast('Blur qo‘shildi. Kuchi — «Sozlash» bo‘limida.');
      },
    },
    fade: { label: 'Fade', icon: 'blend', run: fade },
    extract: {
      label: 'Ovozni ajratish', icon: 'audio-waveform', run: () => {
        const found = clip();
        if (!found) return;
        if (!isPlain(found)) return ctx.toast('Avval tezlikni 1x qiling va teskari o‘ynatishni o‘chiring.', true);
        const made = extractAudio(store.project, found.id);
        if (!made) return ctx.toast('Bu klipda ajratadigan ovoz yo‘q.', true);
        store.commit();
        ctx.select(made);
        ctx.toast('Ovoz alohida yo‘lakka ko‘chirildi.');
      },
    },
    autosub: {
      label: 'Avto-subtitr', icon: 'captions', run: () => {
        if (!store.project.clips.length) return ctx.toast(NO_CLIP, true);
        panels.reveal('subtitles');
        void panels.panel<SubtitlePanel>('subtitles').generate();
      },
    },
    crop: {
      label: 'Crop', icon: 'crop', run: () => {
        const found = clip();
        if (!found) return;
        ctx.select({ kind: 'clip', id: found.id });
        open('clip', 'details.frame:not([data-section])', '#cropRatio');
      },
    },
    rotate: {
      label: 'Aylantirish', icon: 'rotate-cw-square', run: () => transform((owner) => {
        const local = localOf(ctx, owner);
        change(owner, local, { rotation: wrapAngle(animated(owner, local).transform.rotation + 90) });
      }),
    },
    mirror: {
      label: 'Ko‘zgu', icon: 'carets-to-axis-dashed-vertical', run: () => transform((owner) => {
        owner.transform!.flipH = !owner.transform!.flipH;
      }),
    },
    reverse: {
      label: 'Teskari', icon: 'rewind', run: () => {
        const found = clip();
        if (!found) return;
        const asset = store.project.assets.find((a) => a.id === found.assetId);
        if (asset?.kind !== 'video' || found.freeze) return ctx.toast('Teskari o‘ynatish faqat videoda ishlaydi.', true);
        const reverse = !found.speed?.reverse;
        found.keys = scaleKeys(found.keys, setSpeed(found, { rate: found.speed?.rate ?? 1, curve: found.speed?.curve, reverse }));
        store.commit();
        ctx.select({ kind: 'clip', id: found.id });
        ctx.toast(reverse ? 'Klip teskari o‘ynaydi.' : 'Teskari o‘ynatish o‘chirildi.');
      },
    },
    freeze: {
      label: 'Kadrni muzlatish', icon: 'snowflake', run: () => {
        const found = clip();
        if (!found) return;
        const asset = store.project.assets.find((a) => a.id === found.assetId);
        const made = asset?.kind === 'video' ? freezeFrame(store.project, found.id, toFrame(player.time)) : null;
        if (!made) return ctx.toast('Muzlatish uchun kursorni video klip ustiga qo‘ying.', true);
        store.commit();
        ctx.select(made);
      },
    },
    pip: { label: 'PIP', icon: 'picture-in-picture-2', run: pip },
    zoom: { label: 'Zoom', icon: 'zoom-in', run: reveal('zoom') },
    denoise: {
      label: 'Shovqinni tozalash', icon: 'eraser', run: () => {
        const found = sounding(ctx);
        if (!found || 'layerId' in found.owner) return ctx.toast('Ovozi bor klip yoki yozuvni tanlang.', true);
        const owner = found.owner;
        const on = !owner.denoise;
        void setDenoise(ctx, owner, on).then(() => ctx.toast(owner.denoise ? 'Shovqin tozalash yoqildi.' : 'Shovqin tozalash o‘chirildi.'));
      },
    },
    voice: { label: 'Ovozni almashtirish', icon: 'mic-vocal', run: reveal('voice') },
    tts: { label: 'Matndan ovoz (TTS)', icon: 'speech', run: () => open('audio', 'details[data-section="tts"]') },
    characters: { label: 'Qahramonlar', icon: 'users-round', run: reveal('script') },
    backdrops: { label: 'Fonlar', icon: 'wallpaper', run: reveal('backdrop') },
    filters: { label: 'Filtrlar', icon: 'sparkles', run: reveal('filters') },
    media: { label: 'Media', icon: 'images', run: reveal('media') },
    text: { label: 'Matn', icon: 'type', run: reveal('titles') },
    music: { label: 'Musiqa', icon: 'eighth-notes', run: reveal('music') },
    sfx: { label: 'Ovoz effektlari', icon: 'audio-lines', run: reveal('audio') },
    elements: { label: 'Elementlar', icon: 'shapes', run: reveal('stickers') },
    adjust: { label: 'Sozlash', icon: 'sliders-horizontal', run: reveal('clip') },
    speed: { label: 'Tezlik', icon: 'gauge', run: reveal('speed') },
    volume: { label: 'Balandlik', icon: 'volume-2', run: reveal('volume') },
  };

  const buttons = new Map<string, HTMLButtonElement>(Object.entries(tools).map(([name, tool]) => {
    const el: HTMLButtonElement = button([icon(tool.icon, 20), h('span', {}, tool.label)], () => tool.run(el), {
      id: tool.id ?? `tool-${name}`, class: 'tool', 'data-tool': name,
    });
    return [name, el];
  }));

  const nav = document.querySelector<HTMLElement>('#tools')!;
  const layout = () => {
    nav.replaceChildren(...(panels.wide.matches ? DESKTOP : PHONE).map((name) => buttons.get(name)!));
    nav.scrollLeft = 0;
  };
  panels.wide.addEventListener('change', layout);
  layout();
}
