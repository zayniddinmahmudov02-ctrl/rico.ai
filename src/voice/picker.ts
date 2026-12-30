/** «Matn» bo‘limidagi ovozlar ro‘yxatiga foydalanuvchining ovozlarini qo‘shadi. */
import type { Ctx } from '../ui/context';
import { button, h } from '../ui/dom';
import { voiceDialog } from './dialog';
import { isMyVoice, listVoices } from './profiles';

export function myVoices(ctx: Ctx, select: HTMLSelectElement) {
  const group = h('optgroup', { label: 'Mening ovozim' });
  const option = (id: string, name: string) => h('option', { value: id }, name);

  const sync = async () => {
    const voices = await listVoices();
    const chosen = ctx.store.project.script.voice;
    const options = voices.map((v) => option(v.id, v.name));
    // loyiha boshqa kompyuterda yaratilgan yoki ovoz o‘chirilgan
    if (isMyVoice(chosen) && !voices.some((v) => v.id === chosen)) options.push(option(chosen, 'O‘z ovozim (bu kompyuterda yo‘q)'));
    group.replaceChildren(...options);
    if (options.length) select.prepend(group);
    else group.remove();
    select.value = chosen;
  };

  return {
    button: button('🎙 O‘z ovozim bilan', () => voiceDialog(ctx, sync), { class: 'wide', id: 'myVoice' }),
    /** panel yangilanganda chaqiriladi */
    sync: () => void sync().catch((e) => console.error(e)),
  };
}
