/** Klip va ovoz elementining «aqlli» sozlamalari: fon, kuzatish, barqarorlashtirish, ovoz. */
import { VOICE_EFFECTS } from '../audio/dsp';
import { prepareAudio } from '../audio/plan';
import { extractAudio } from '../core/ops';
import { isPlain } from '../core/speed';
import type { Asset, AudioClip, Clip, Cutbg, VoiceEffect } from '../core/types';
import { stabilize } from '../features/stabilize';
import { followFace } from '../features/track';
import type { Ctx } from './context';
import { button, checkbox, field, h, pickFiles, select } from './dom';
import { section } from './lookSections';

/** shovqin tozalashni yoqadi yoki o‘chiradi; tozalab bo‘lmasa belgi qaytariladi */
export async function setDenoise(ctx: Ctx, owner: { denoise?: boolean }, on: boolean): Promise<void> {
  const { store, media } = ctx;
  owner.denoise = on || undefined;
  if (!on) return store.commit();
  const failed = await ctx.job('Shovqinni tozalash', async (report) => {
    report(null, 'Ovoz tozalanmoqda… (birinchi safar modul yuklanadi)');
    return prepareAudio(store.project, media);
  });
  if (!failed || failed.length) {
    delete owner.denoise;
    if (failed) ctx.toast('Ovozni tozalab bo‘lmadi.', true);
  }
  store.commit();
}

/** shovqin tozalash va ovoz effekti: klip va ovoz elementi uchun bir xil */
export function voiceControls(ctx: Ctx, owner: Clip | AudioClip): Node[] {
  const { store } = ctx;
  return [
    checkbox('Shovqinni tozalash', !!owner.denoise, (v) => void setDenoise(ctx, owner, v)),
    field('Ovoz effekti', select([['', 'Yo‘q'], ...VOICE_EFFECTS], owner.voice ?? '', (v) => {
      owner.voice = (v || undefined) as VoiceEffect | undefined;
      store.commit();
    }, { id: 'voiceEffect' })),
  ];
}

export function audioSection(ctx: Ctx, clip: Clip): HTMLElement {
  const { store } = ctx;
  return section('sound', 'Ovoz: tozalash, effekt, ajratish', [
    ...voiceControls(ctx, clip),
    button('🎚 Ovozni videodan ajratish', () => {
      if (!isPlain(clip)) return ctx.toast('Avval tezlikni 1x qiling va teskari o‘ynatishni o‘chiring.', true);
      const made = extractAudio(store.project, clip.id);
      if (!made) return ctx.toast('Bu klipda ajratadigan ovoz yo‘q.', true);
      store.commit();
      ctx.select(made);
    }, { class: 'wide', id: 'extractAudio' }),
  ]);
}

export function smartSection(ctx: Ctx, clip: Clip, asset: Asset): HTMLElement {
  const { store, media, player } = ctx;
  const { project } = store;
  const images = project.assets.filter((a) => a.kind === 'image');
  const { cutbg } = clip;
  const setBg = (patch: Partial<Cutbg> | null) => {
    if (patch) clip.cutbg = { mode: 'blur', color: '#0b6e4f', ...clip.cutbg, ...patch };
    else delete clip.cutbg;
    store.commit();
  };
  const color = h('input', { type: 'color', value: cutbg?.color ?? '#0b6e4f', id: 'cutColor' });
  color.addEventListener('input', () => { clip.cutbg!.color = color.value; store.preview(); });
  color.addEventListener('change', () => store.commit());

  const run = async <T>(title: string, work: Parameters<typeof ctx.job<T>>[1]) => {
    player.pause();
    return ctx.job(title, work);
  };

  return section('smart', 'Aqlli: fon, yuz, barqarorlik', [
    field('Video fonini almashtirish', select([['', 'Asl fon'], ['blur', 'Xira fon'], ['color', 'Bir xil rang'], ['image', 'Rasm']], cutbg?.mode ?? '',
      (v) => setBg(v ? { mode: v as Cutbg['mode'], asset: v === 'image' ? (cutbg?.asset ?? images[0]?.id) : cutbg?.asset } : null), { id: 'cutbg' })),
    cutbg?.mode === 'color' ? h('label', { class: 'check' }, color, 'Fon rangi') : null,
    cutbg?.mode === 'image' && images.length
      ? field('Fon rasmi', select(images.map((a) => [a.id, a.name] as const), cutbg.asset ?? images[0].id, (v) => setBg({ asset: v }), { id: 'cutImage' }))
      : null,
    cutbg?.mode === 'image' ? button('Fon rasmini yuklash', () => void (async () => {
      const files = await pickFiles('image/*');
      const [added] = files.length ? await ctx.importFiles(files, false, { faces: false, backdrop: true }) : [];
      if (added?.kind === 'image') setBg({ asset: added.id });
    })(), { class: 'wide' }) : null,
    cutbg ? h('p', { class: 'hint' }, 'Odam har kadrda shu kompyuterda ajratiladi: ko‘rish sekinlashishi mumkin, eksport uzoqroq davom etadi.') : null,
    button('🙂 Yuzni kuzatib kadrlash', () => void (async () => {
      const found = await run('Yuzni kuzatish', (report, signal) => followFace(media, asset, clip, store.project.aspect, report, signal));
      if (found === undefined) return;
      if (!found) return ctx.toast('Bu klipda yuz topilmadi.', true);
      store.commit();
      ctx.toast('Kadr yuzga moslandi (keyframelar qo‘yildi). Bekor qilish — Ctrl+Z.');
    })(), { class: 'wide', id: 'followFace' }),
    checkbox('Videoni barqarorlashtirish', !!clip.stab, (v) => {
      if (!v) {
        delete clip.stab;
        return store.commit();
      }
      void (async () => {
        const stab = await run('Barqarorlashtirish', (report, signal) => stabilize(media, asset, clip, report, signal));
        if (stab) clip.stab = stab;
        store.commit();
      })();
    }),
  ]);
}
