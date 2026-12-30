/** «Tezlik»: o‘zgarmas tezlik, tayyor va qo‘lda egri chiziqlar, teskari o‘ynatish, muzlatilgan kadr. */
import { scaleKeys } from '../core/keys';
import { FREEZE_SECONDS, freezeFrame } from '../core/ops';
import { MAX_RATE, MIN_RATE, meanRate, setSpeed, SPEED_PRESETS, sourceLength } from '../core/speed';
import { place, toFrame } from '../core/timeline';
import type { Clip, CurvePoint, Speed } from '../core/types';
import type { Ctx } from './context';
import { curveEditor } from './curve';
import { button, checkbox, h, slider } from './dom';

/** 0…1 balandlik ↔ 0,1x…10x (logarifmik: 1x — o‘rtada) */
const rateOf = (y: number) => 10 ** (y * 2 - 1);
const heightOf = (v: number) => (Math.log10(v) + 1) / 2;
const label = (v: number) => `${v < 1 ? v.toFixed(2) : v.toFixed(1)}x`;

export function speedSection(ctx: Ctx, clip: Clip): Node[] {
  const { store, player } = ctx;
  const apply = (speed: Speed | undefined, commit: boolean) => {
    // klip uzunligi o‘zgaradi: keyframelar ham shunga cho‘ziladi
    const ratio = setSpeed(clip, speed);
    clip.keys = scaleKeys(clip.keys, ratio);
    if (commit) store.commit();
    else store.preview();
  };
  const reverse = !!clip.speed?.reverse;
  const curve = clip.speed?.curve;
  const rate = curve ? meanRate(clip) : (clip.speed?.rate ?? 1);

  const speed = slider(curve ? 'O‘rtacha tezlik' : 'Tezlik', Math.log10(rate), {
    min: Math.log10(MIN_RATE), max: Math.log10(MAX_RATE), step: 0.01, reset: 0,
    format: (v) => label(10 ** v),
    input: (v) => apply({ rate: Math.round(10 ** v * 100) / 100, reverse }, false),
    change: () => store.commit(),
  });
  speed.querySelector('input')!.id = 'speed';

  const editor = curve ? curveEditor({
    points: curve.map((p) => ({ x: p.p, y: heightOf(p.v) })),
    guide: 0.5,
    label: 'Tezlik egri chizig‘i',
    input: (points: CurvePoint[]) => apply({ rate: 1, reverse, curve: points.map((p) => ({ p: p.x, v: rateOf(p.y) })) }, false),
    change: () => store.commit(),
  }) : null;

  return [
    speed,
    h('div', { class: 'chips' }, [
      button('Tekis', () => apply({ rate: 1, reverse }, true), { class: curve ? '' : 'on', 'data-speed': 'tekis' }),
      ...SPEED_PRESETS.map((preset) => button(preset.label, () => apply({ rate: 1, reverse, curve: preset.points }, true), {
        'data-speed': preset.id,
      })),
    ]),
    ...(editor ? [editor, h('p', { class: 'hint' }, 'Tepada — tez, pastda — sekin; punktir chiziq — 1x. Nuqta qo‘shish: bo‘sh joyga bosing, o‘chirish: ikki marta.')] : []),
    h('p', { class: 'hint' }, `Manbadan ${sourceLength(clip).toFixed(1)} s → videoda ${clip.duration.toFixed(1)} s`),
    checkbox('Teskari o‘ynatish', reverse, (v) => apply({ rate: clip.speed?.rate ?? 1, curve: clip.speed?.curve, reverse: v }, true)),
    button(`❄ Kursordagi kadrni muzlatish (${FREEZE_SECONDS} s)`, () => {
      const host = place(store.project.clips).find((p) => p.clip.id === clip.id)!;
      const t = toFrame(player.time);
      if (t < host.start || t > host.end) return ctx.toast('Kursorni shu klip ustiga qo‘ying.', true);
      const made = freezeFrame(store.project, clip.id, t);
      if (!made) return;
      store.commit();
      ctx.select(made);
    }, { class: 'wide', id: 'freeze' }),
  ];
}
