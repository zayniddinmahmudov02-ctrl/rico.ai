/** Chetdagi tugmalar va telefon asboblari ochadigan panellar: tezlik, balandlik, ovoz, zoom. */
import { VOICE_EFFECTS } from '../audio/dsp';
import { animated, change } from '../core/keys';
import { clipsAt, place } from '../core/timeline';
import type { AudioClip, Clip, MotionType, Overlay, VoiceEffect } from '../core/types';
import { volumeSlider } from './audioPanel';
import type { Ctx, Panel } from './context';
import { button, field, h, select, slider } from './dom';
import { localOf } from './lookSections';
import { voiceControls } from './smartSections';
import { speedSection } from './speedSection';

/** tanlangan klip, bo‘lmasa kursor ostidagi */
export function currentClip(ctx: Ctx): Clip | undefined {
  const { project } = ctx.store;
  const s = ctx.selection;
  if (s?.kind === 'clip') return project.clips.find((c) => c.id === s.id);
  return clipsAt(place(project.clips), ctx.player.time).at(-1)?.clip;
}

const assetOf = (ctx: Ctx, assetId?: string | null) => ctx.store.project.assets.find((a) => a.id === assetId);
const percent = (v: number) => `${Math.round(v * 100)}%`;
const hint = (text: string) => h('p', { class: 'hint' }, text);

/** ovozi bor tanlangan element: ovoz yozuvi yoki klip */
export function sounding(ctx: Ctx): { owner: Clip | AudioClip | Overlay; name: string } | null {
  const { project } = ctx.store;
  const s = ctx.selection;
  if (s?.kind === 'audio') {
    const item = project.audio.find((a) => a.id === s.id);
    if (item) return { owner: item, name: assetOf(ctx, item.assetId)?.name ?? 'Ovoz' };
  }
  if (s?.kind === 'overlay') {
    const item = project.overlays.find((o) => o.id === s.id);
    const asset = assetOf(ctx, item?.assetId);
    return item && asset?.kind === 'video' && asset.hasAudio ? { owner: item, name: asset.name } : null;
  }
  const clip = currentClip(ctx);
  const asset = assetOf(ctx, clip?.assetId);
  return clip && asset?.hasAudio && !clip.freeze ? { owner: clip, name: asset.name } : null;
}

export class SpeedPanel implements Panel {
  element = h('div', { class: 'panel-body' });

  constructor(private ctx: Ctx) {}

  update() {
    const clip = currentClip(this.ctx);
    const asset = assetOf(this.ctx, clip?.assetId);
    if (!clip || asset?.kind !== 'video' || clip.freeze) {
      this.element.replaceChildren(hint('Tezlik video klipda o‘zgartiriladi. Vaqt chizig‘ida videoni tanlang.'));
      return;
    }
    const nodes = speedSection(this.ctx, clip);
    this.element.replaceChildren(h('h3', { title: asset.name }, asset.name), ...nodes);
    // «Klip» bo‘limidagi nusxasi bilan id lar takrorlanmasin
    for (const el of this.element.querySelectorAll('[id]')) el.id = `quick-${el.id}`;
  }
}

export class VolumePanel implements Panel {
  element = h('div', { class: 'panel-body' });

  constructor(private ctx: Ctx) {}

  update() {
    const { store } = this.ctx;
    const found = sounding(this.ctx);
    const num = (label: string, id: string, value: number, max: number, format: (v: number) => string, apply: (v: number) => void, reset?: number) => {
      const node = slider(label, value, {
        min: 0, max, step: 0.05, format, reset,
        input: (v) => { apply(v); store.preview(); }, change: () => store.commit(),
      });
      node.querySelector('input')!.id = id;
      return node;
    };
    const nodes: Node[] = [];
    if (found) {
      const { owner, name } = found;
      nodes.push(h('h3', { title: name }, name), num('Balandlik', 'quickVolume', owner.volume, 2, percent, (v) => (owner.volume = v), 1));
      if ('role' in owner) {
        const seconds = (v: number) => `${v.toFixed(1)} s`;
        nodes.push(
          num('Asta boshlanish', 'quickFadeIn', owner.fadeIn, 5, seconds, (v) => (owner.fadeIn = v)),
          num('Asta tugash', 'quickFadeOut', owner.fadeOut, 5, seconds, (v) => (owner.fadeOut = v)),
        );
      }
    } else nodes.push(hint('Ovozi bor klip yoki yozuvni tanlang.'));
    this.element.replaceChildren(
      ...nodes,
      h('h3', {}, 'Umumiy balandlik'),
      volumeSlider(this.ctx, 'voiceVolume', 'Matn ovozi (nutq)'),
      volumeSlider(this.ctx, 'sfxVolume', 'Ovoz effektlari'),
      volumeSlider(this.ctx, 'musicVolume', 'Musiqa'),
    );
  }
}

export class VoicePanel implements Panel {
  element = h('div', { class: 'panel-body' });

  constructor(private ctx: Ctx, private actions: { characters: () => void; speech: () => void }) {}

  update() {
    const { store } = this.ctx;
    const found = sounding(this.ctx);
    const nodes: Node[] = [];
    if (found && !('layerId' in found.owner)) {
      const owner = found.owner as Clip | AudioClip;
      const set = (voice: VoiceEffect | undefined) => {
        owner.voice = voice;
        store.commit();
      };
      nodes.push(
        h('h3', { title: found.name }, found.name),
        h('div', { class: 'chips' }, [['', 'Asl ovoz'] as const, ...VOICE_EFFECTS].map(([id, label]) =>
          button(label, () => set((id || undefined) as VoiceEffect | undefined), {
            class: (owner.voice ?? '') === id ? 'on' : '', 'data-voice': id || 'asl', 'aria-pressed': String((owner.voice ?? '') === id),
          }))),
        ...voiceControls(this.ctx, owner).slice(0, 1),
      );
    } else nodes.push(hint('Ovozni almashtirish uchun ovozi bor klip yoki yozuvni tanlang.'));
    this.element.replaceChildren(
      ...nodes,
      h('h3', {}, 'Yangi ovoz'),
      button('Qahramon ovozi bilan', this.actions.characters, { class: 'wide', id: 'voiceCharacters' }),
      button('Matndan ovoz (TTS)', this.actions.speech, { class: 'wide', id: 'voiceSpeech' }),
    );
  }
}

export class ZoomPanel implements Panel {
  element = h('div', { class: 'panel-body' });

  constructor(private ctx: Ctx) {}

  update() {
    const { store } = this.ctx;
    const clip = currentClip(this.ctx);
    if (!clip) {
      this.element.replaceChildren(hint('Zoom uchun video yoki rasm qo‘shing.'));
      return;
    }
    const size = slider('Kattalashtirish', animated(clip, localOf(this.ctx, clip)).transform.scale, {
      min: 0.5, max: 4, step: 0.01, reset: 1, format: percent,
      input: (v) => {
        clip.transform ??= { x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false, crop: { l: 0, t: 0, r: 0, b: 0 } };
        change(clip, localOf(this.ctx, clip), { scale: v });
        store.preview();
      },
      change: () => store.commit(),
    });
    size.querySelector('input')!.id = 'quickScale';
    this.element.replaceChildren(
      size,
      field('Harakat', select<MotionType>([['none', 'Yo‘q'], ['zoomIn', 'Sekin yaqinlashish'], ['zoomOut', 'Sekin uzoqlashish']], clip.motion,
        (v) => {
          clip.motion = v;
          store.commit();
        }, { id: 'quickMotion' })),
    );
  }
}
