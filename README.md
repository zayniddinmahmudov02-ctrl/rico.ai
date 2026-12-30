# rico ai — brauzerdagi AI video muharrir

Montaj, eksport va AI modellari foydalanuvchining brauzerida ishlaydi. Fayllar hech qayerga
yuklanmaydi, server va pullik API yo‘q. Internet faqat birinchi safar AI modellarini
Hugging Face’dan yuklab olish uchun kerak. Modellar Cache API’da saqlanadi.

Chrome va Edge (WebCodecs, WebGL2, WebAssembly) uchun yozilgan.

## Imkoniyatlar

| Bo‘lim | Nima qiladi |
| --- | --- |
| Media, Klip | Video, rasm va musiqa qo‘shish. Vaqt chizig‘ida kesish, bo‘lish (`S`), sudrab tartiblash, 7 xil o‘tish, rasmga sekin yaqinlashish, ovoz balandligi |
| Loyiha | 9:16, 16:9 va 1:1 kadr, logo (burchak, o‘lcham, shaffoflik), yangi loyiha |
| Subtitr | Bir tugmada o‘zbekcha AI yozuv, 6 uslub (so‘zma-so‘z ajratish, karaoke va boshqalar), matnni tahrirlash, SRT import va eksport |
| Avto | Jimliklarni kesish, nutq paytida musiqani pasaytirish, ovoz balandligini tekislash |
| Gapirtirish | Rasmdagi yuz AI ovoz va subtitrga qarab gapiradi: og‘iz, tish va til, ko‘z pirpirashi, qosh, bosh harakati. AI modeli ishlatilmaydi |
| Matn | Ssenariydan video: sahnalarga bo‘linadi, har sahnaga AI ovoz, yuklangan rasm yoki video va subtitr qo‘yiladi. Raqamlar so‘zga aylantiriladi |
| Rang | Yorug‘lik, kontrast, to‘yinganlik, harorat, 7 filtr, `.cube` LUT, «Avto rang», hamma klipga qo‘llash |
| Eksport | MP4 (H.264 + AAC), 1080p yoki 720p, 30 kadr/s. Jarayon ko‘rinadi va bekor qilsa bo‘ladi |

Loyiha IndexedDB’da avtomatik saqlanadi. «Bekor qilish» va «Qaytarish» bor (`Ctrl+Z`, `Ctrl+Y`).

## Kompyuterga ilova sifatida o‘rnatish

Chrome yoki Edge’da saytni oching va yuqoridagi **⊕ O‘rnatish** tugmasini bosing.
Brauzerning manzil qatoridagi o‘rnatish belgisi ham ishlaydi.
Rico AI alohida oynada ochiladi va Boshlash menyusida hamda ish stolida paydo bo‘ladi.

- **Internetsiz ishlash:** ilova fayllari kompyuterda saqlanadi (`src/sw.ts`).
  AI modellari bir marta yuklangach, montaj, subtitr, matndan video va eksport internetsiz ishlaydi.
- **Fayl bilan ochish:** Explorer’da video, rasm yoki ovoz fayliga o‘ng tugmani bosib
  «Bilan ochish → Rico AI» ni tanlang. Fayl vaqt chizig‘iga qo‘shiladi.
- **Yangilanish:** internet bo‘lsa, ilova har ochilganda yangi versiyani oladi.

## Rasmni gapirtirish

1. Rasm qo‘shing va «Matn» bo‘limida AI ovozli video yarating (yoki ovoz va subtitr tayyor bo‘lsin).
2. Rasm klipini tanlang → «Klip» → **Yuzni belgilash**: ikki ko‘z, ikki og‘iz burchagi, iyak.
   Keyin lab, qosh va qovoq nuqtalarini sudrab tuzating. Nuqtalar rasm bilan saqlanadi.
3. **Gapirtirish** yoqiladi. **Sinov rejimi** nuqtalar, joriy tovush va og‘iz ochilishini ko‘rsatadi.

Og‘iz faqat «AI ovoz» yo‘lagidagi ovozga qarab ochiladi. So‘z vaqtlari ovoz balandligi va
harflar soniga qarab taqsimlanadi, shuning uchun so‘z ichidagi moslik taxminiy.

## Ishga tushirish

```sh
npm install
npm run dev          # http://localhost:5273
npm test             # unit testlar (vitest)
npm run e2e:talk     # gapirtirish: ko‘rish va MP4 kadrlarini tekshiradi
npm run e2e          # haqiqiy Chrome’da to‘liq sinov
npm run e2e -- ai    # + AI modellari (birinchi safar ~290 MB yuklanadi)
npm run build && npm run check:prod   # yig‘ilmani CSP bilan sinash
```

Edge’da sinash uchun: `CHANNEL=msedge npm run e2e -- ai`.
Sinov natijalari va skrinshotlar `tests/out/` papkasiga yoziladi.

## Cloudflare’ga joylash

Sayt to‘liq statik. `public/_headers` quyidagi sarlavhalarni beradi:

- `Cross-Origin-Opener-Policy: same-origin` va `Cross-Origin-Embedder-Policy: require-corp`.
  Ko‘p oqimli WASM shularsiz ishlamaydi.
- CSP: tashqariga faqat Hugging Face’ga ulanishga ruxsat bor.

Joylangan manzil: https://rico-ai-video.rico-video-creator.workers.dev

Workers (statik fayllar):

```sh
npm run build
npx wrangler deploy
```

Pages orqali ham joylasa bo‘ladi:

- Root directory: bo‘sh qoldiriladi (loyiha ildizi)
- Build command: `npm run build`
- Output directory: `dist`

Vercel’da ham ishlaydi: o‘sha sarlavhalar `vercel.json` da (CSP o‘zgarsa ikkala faylni ham yangilang).

Eng katta fayl `ort-wasm-simd-threaded.wasm`, 14,8 MB. Cloudflare’ning bitta fayl uchun
chegarasi 25 MiB, bu fayl unga sig‘adi.

## Tuzilma

```
src/
  core/      loyiha turlari, vaqt chizig‘i hisobi, undo/redo, IndexedDB
  media/     fayllarni o‘qish (Mediabunny), ovozni dekodlash
  talk/      gapirtirish: harflar → og‘iz shakli, ovoz tahlili (to‘r va chizuvchi portret/ dan)
  render/    WebGL2 kompozitor (o‘tishlar, rang, LUT), subtitr va logo chizish
  audio/     miks, musiqani pasaytirish, tekislash, jimlikni topish
  player/    ko‘rish (ovoz soati bilan sinxron)
  export/    MP4 eksport (ko‘rish bilan bir xil kompozitor va miks)
  ai/        Web Worker’lardagi modellar: mel, CTC, bo‘laklash, ovoz sintezi, kesh
  ai/vendor/ Gapiring brauzer kodi (MIT, o‘zgarishlar fayl boshida yozilgan)
  features/  subtitr, avtomatik montaj, matndan video, raqamlarni so‘zga aylantirish
  ui/        panellar va oynalar (freymvorksiz)
tests/       *.check.ts — unit, e2e.mjs va prod.mjs — brauzer sinovlari
portret/     alohida ilova: yuz rasmini ovozga mos gapirtiradigan studiya (o‘z README’si bilan)
```

## Modellar va litsenziyalar

- **Subtitr:** [mrmuminov/uzbek-fastconformer-ctc-uz](https://huggingface.co/mrmuminov/uzbek-fastconformer-ctc-uz),
  CC BY 4.0. NVIDIA `stt_uz_fastconformer_hybrid_large_pc` asosida (CC BY 4.0). Fayl versiyasi qotirilgan.
- **Ovoz:** [islomov/gapi-uz-gapiring-v2](https://huggingface.co/islomov/gapi-uz-gapiring-v2), Edge modellari.
  “Gapiring by Gapi (https://gapi.uz), an adaptation of Kyutai Pocket TTS, CC BY 4.0”. Brauzer kodi MIT.
- **Kutubxonalar:** Mediabunny va @mediabunny/aac-encoder (MPL-2.0, ichida FFmpeg, LGPL), ONNX Runtime Web (MIT).

Bu ma’lumotlar ilovaning «Haqida» oynasida ham bor.

## Cheklovlar

- Brauzerning o‘zida AAC kodlovchi bo‘lmasa, FFmpeg asosidagi zaxira kodlovchi yuklanadi (~1 MB).
  U sekinroq ishlaydi.
- Subtitr modeli tinish belgilarini oz qo‘yadi va raqamlarni so‘z bilan yozadi.
- Matndan video: subtitrdagi so‘z vaqtlari gap ovozining uzunligiga qarab taqsimlanadi.
  Gap chegaralari aniq, gap ichidagi so‘zlar taxminiy. Aniqroq vaqt kerak bo‘lsa,
  «Subtitr» bo‘limida «Subtitr yozish»ni bosing.
- Juda uzun (1 soatdan ortiq) video bilan ishlash ko‘p xotira talab qiladi.
