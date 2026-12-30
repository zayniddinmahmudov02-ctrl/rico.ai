/** «Effekt» bo‘limi: vaqtli effektlar va o‘tishlar. */
import { duration, place, toFrame } from '../core/timeline';
import { uid, type Effect, type EffectId, type TransitionType } from '../core/types';
import { EFFECTS, effectLabel } from '../render/effects';
import { TRANSITION_OPTIONS } from './clipPanel';
import type { Ctx, Panel } from './context';
import { button, clock, h } from './dom';

const SECONDS = 2;

export class EffectPanel implements Panel {
  element = h('div', { class: 'panel-body' });

  constructor(private ctx: Ctx) {}

  update() {
    const { store, selection } = this.ctx;
    const { project } = store;
    const list = [...(project.effects ?? [])].sort((a, b) => a.start - b.start);
    this.element.replaceChildren(
      h('h3', {}, 'Effektlar'),
      h('div', { class: 'chips' }, EFFECTS.map((e) => button(e.label, () => this.add(e.id), { 'data-effect': e.id }))),
      h('p', { class: 'hint' }, 'Effekt kursor turgan joydan qo‘shiladi. Vaqt chizig‘ida surib, chetidan cho‘zib sozlang; kuchi — «Sozlash» bo‘limida.'),
      h('div', { class: 'list' }, list.map((e) => h('div', { class: `title-row${selection?.id === e.id ? ' on' : ''}` },
        button(`${clock(e.start)} · ${effectLabel(e.type)}`, () => {
          this.ctx.select({ kind: 'effect', id: e.id });
          this.ctx.player.seek(e.start + 0.01);
        }, { class: 'name' }),
        button('×', () => store.update((p) => (p.effects = p.effects!.filter((x) => x.id !== e.id))), { title: 'O‘chirish' })))),
      h('h3', {}, 'O‘tishlar'),
      h('div', { class: 'chips' }, TRANSITION_OPTIONS.map(([type, label]) => button(label, () => this.transition(type), {
        'data-transition': type, disabled: project.clips.length < 2,
      }))),
      h('p', { class: 'hint' }, 'Tanlangan klipning boshiga; klip tanlanmagan bo‘lsa — hamma o‘tishlarga.'),
    );
  }

  /** kursor turgan joydan effekt qo‘shadi va tanlaydi */
  add(type: EffectId) {
    const { store, player } = this.ctx;
    if (store.project.tracks.effect?.locked) return this.ctx.toast('Effekt yo‘lagi qulflangan.', true);
    const total = duration(store.project);
    if (!total) return this.ctx.toast('Avval video yoki rasm qo‘shing.', true);
    const start = Math.max(0, Math.min(toFrame(player.time), total - 0.5));
    const effect: Effect = { id: uid(), type, start, duration: Math.min(SECONDS, total - start), strength: 0.6 };
    store.update((p) => (p.effects ??= []).push(effect));
    this.ctx.select({ kind: 'effect', id: effect.id });
  }

  private transition(type: TransitionType) {
    const { store, selection, player } = this.ctx;
    const { clips } = store.project;
    const chosen = selection?.kind === 'clip' ? clips.findIndex((c) => c.id === selection.id) : -1;
    if (chosen === 0) return this.ctx.toast('Birinchi klipdan oldin o‘tish bo‘lmaydi — keyingisini tanlang.', true);
    store.update((p) => {
      p.clips.forEach((clip, i) => {
        if (i && (chosen < 0 || i === chosen)) clip.transition = { type, duration: clip.transition.duration };
      });
    });
    // o‘tish qanday ko‘rinishi darhol ko‘rsatiladi
    const at = place(store.project.clips)[chosen > 0 ? chosen : 1];
    if (at && type !== 'none') player.seek(at.start + at.overlap / 2);
  }
}
