# rico ai — brauzerdagi AI video muharrir

Montaj, subtitr, ovoz va eksport foydalanuvchining brauzerida ishlaydi. Internet birinchi safar AI
modellarini Hugging Face’dan yuklab olish uchun kerak, modellar Cache API’da saqlanadi.

Bitta istisno — **AI taqdimotchi** (rasmni gapiradigan videoga aylantirish). Uni brauzer bajara olmaydi:
u alohida serverda ishlaydi. Bulut rejimida rasm va ovoz bo‘lagi **o‘zingizning Modal hisobingizga**
yuboriladi, lokal rejimda esa shu kompyuterdagi serverga. Server ulanmasa, ilovaning qolgani ishlayveradi.

Chrome va Edge (WebCodecs, WebGL2, WebAssembly) uchun yozilgan.

## Interfeys

Bitta responsive kod: oyna 1024px va undan keng bo‘lsa kompyuter ko‘rinishi, tor bo‘lsa telefon ko‘rinishi.
Ikonkalar — [Lucide](https://lucide.dev) (ISC).

- **Kompyuter:** yuqorida «Orqaga», loyiha nomi, «Saqlash» va «Eksport»; chapda Media, Qahramonlar, Fonlar,
  Elementlar, Matn, Musiqa, Ovoz effektlari; o‘rtada ko‘rish oynasi; o‘ngda Filtrlar va Sozlash, chetida
  tezlik, balandlik va ovoz tanlash; pastda vaqt chizig‘i va tahrir tugmalari.
- **Telefon:** yuqorida orqaga, yordam, kadr nisbati, «…» va eksport; o‘q chiziq o‘rtada turadi, vaqt chizig‘i
  uning ostida barmoq bilan suriladi va ikki barmoq bilan kattalashadi; asboblar qatori yonga suriladi,
  sozlamalar pastdan ochiladi.
- **To‘liq ekran:** 16:9 videoni tik turgan telefonda 90° burib ko‘rish mumkin. Boshqaruv 3 soniyadan keyin
  yashirinadi, telefonning «orqaga» tugmasi faqat to‘liq ekranni yopadi.

## Imkoniyatlar

| Bo‘lim | Nima qiladi |
| --- | --- |
| Media, Sozlash | Video, rasm, musiqa va stiker qo‘shish, kameradan yozish (teleprompter bilan). Ko‘p qatlamli montaj, tezlik, keyframe, niqob, chroma key (pastda batafsil), 10 xil o‘tish, ovoz balandligi |
| Loyiha sozlamalari («…») | 9:16, 16:9, 1:1 va 4:5 kadr, bo‘sh joyni xira nusxa yoki rang bilan to‘ldirish, logo (PNG yoki SVG, shaffof fon saqlanadi), yangi loyiha, faylga saqlash va ochish |
| Matn → Yozuv | Katta yozuv yoki narx: matn, 7 shrift, ranglar, kontur, soya, yoy shaklida egish, burish, kirish va chiqish animatsiyalari, joy, o‘lcham va vaqt. Yozuv doim kadr ichida qoladi |
| Matn → Subtitr | Bir tugmada o‘zbekcha AI yozuv, 6 uslub (so‘zma-so‘z ajratish, karaoke va boshqalar), matnni tahrirlash, balandlikni sozlash, SRT import va eksport |
| Elementlar → Motion | 10 ta turdan biri tanlanadi: kamera animatsiyasi, ovoz effektlari, animatsiyali subtitr va motion grafikalar o‘zi qo‘shiladi |
| Media → Avto montaj | Jimliklarni kesish, «eee/aaa» tovushlarini topib kesish, kliplarni musiqa ritmiga moslash, uzun videodan qisqa (Reels) bo‘lak taklif qilish |
| Musiqa, Ovoz effektlari | O‘z musiqamiz (5 ta) yoki o‘z faylingiz, 18 ta tovush effekti, mikrofondan yozish, matndan ovoz (personaj ovozlarida), ritm belgilari, balandlik, nutq paytida musiqani pasaytirish |
| AI taqdimotchi | Bitta rasm + ovozdan gapiradigan video: bosh, yelka va lab harakati, pirpirash. Bulut (EchoMimicV3-Flash) yoki lokal zaxira model |
| Qahramonlar (video) | Ssenariydan 9:16 montaj: taqdimotchi bo‘laklari (ko‘pi bilan 7–8 s), orasida narx, daraja va sayt yozilgan grafik kadrlar, o‘rta va yaqin reja, sekin zoom, subtitr va sokin musiqa. Raqamlar so‘zga aylantiriladi |
| O‘z ovozingiz | Bir daqiqalik yozuvdan ovozingizni o‘rganadi, matndan video shu ovozda o‘qiladi. Yozuv kompyuterdan chiqmaydi |
| Qahramonlar | 10 ta tayyor personaj (rasmiy va norasmiy kiyimda), har birining o‘z ovozi; 36 xil emotsiya |
| Fonlar | 18 ta tayyor fon (studiya, ofis, ta’lim) yoki o‘z rasmingiz: personaj fondan ajratilib, shu fon ustida gapiradi. 9:16 va 16:9, surish va kattalashtirish, xiralik, yorqinlik, rang harorati |
| Filtrlar, Sozlash → Rang | Yorug‘lik, ekspozitsiya, kontrast, to‘yinganlik, harorat, soya va yorug‘ joylar, keskinlik, vinyetka, 8 rang bo‘yicha HSL, rang egri chiziqlari, 12 filtr, `.cube` LUT, «Avto rang» |
| Elementlar → Effekt | Xiralik, zoom, silkinish, glitch, chaqnash va boshqalar (9 ta) vaqt chizig‘ida; o‘tishlar |
| Elementlar → Shablon | Reklama, dars, Reels, Stories shablonlari; kursordagi kadrdan 1080p muqova (PNG) |
| Eksport | MP4 (H.264 kamida 8 Mbit/s 1080p da, AAC 192k), ovoz −14 LUFS va cho‘qqi −1 dB; 720p, 1080p yoki 4K, 30 yoki 60 kadr/s; suv belgisisiz. AI ovoz yoki taqdimotchi bo‘lsa, kadrda «AI taqdimotchi» yozuvi turadi |

Loyiha IndexedDB’da avtomatik saqlanadi. «Bekor qilish» va «Qaytarish» bor (`Ctrl+Z`, `Ctrl+Y`).

## Montaj

- **Yo‘laklar:** effekt, yozuv, subtitr, ustki qatlamlar, asosiy video, nutq, tovush effektlari va musiqa. Har yo‘lakni yashirish
  (ko‘z yoki karnay tugmasi) va qulflash (qulf tugmasi) mumkin; telefonda bular ⚙ menyusida. Yashirilgan yo‘lak eksportga ham tushmaydi.
- **Qatlamlar:** Media’da fayl ustidagi qatlam tugmasi (yoki pastdagi **PIP**) videoni yoki rasmni asosiy
  video ustiga qo‘yadi, «Elementlar» → «Stikerlar» bo‘limi esa o‘zimiz chizgan 17 ta stikerni. Element vaqt chizig‘ida suriladi,
  chetidan kesiladi va boshqa qatlamga sudraladi; ko‘rish oynasida sudrab joylashtiriladi,
  burchagidan kattalashtiriladi, yashil tutqichdan buriladi.
- **Tahrir:** bo‘lish, kursorgacha kesish, qayta birlashtirish, nusxalash, o‘chirish. Asosiy video
  bo‘shliqsiz turadi: bo‘lak olib tashlansa, qolganlari suriladi.
- **Kadr** («Sozlash» bo‘limi): o‘lcham, joy, burish, ko‘zgu va qirqish (1:1, 4:5, 9:16, 16:9 yoki har chetdan).
- **Aniqlik:** `+` / `−` bilan kadrgacha yaqinlashadi, magnit chetlarni bir-biriga, kursorga va ritm belgilariga yopishtiradi.
- **Tezlik** (asosiy yo‘lakdagi video): 0,1x–10x, 6 ta tayyor va qo‘lda chiziladigan egri chiziq, teskari
  o‘ynatish, kursordagi kadrni muzlatish. Ovoz balandligi (tembr) tezlikda o‘zgarmaydi.
- **Keyframe** (`K`): joy, o‘lcham, burilish, shaffoflik va filtr kuchi, 6 xil easing.
- **Niqob, chroma key, aralashtirish:** 6 xil niqob, yashil ekran, 9 ta blend rejimi.
- **Aqlli:** video fonini almashtirish, yuzni kuzatib kadrlash, barqarorlashtirish, shovqinni tozalash
  (RNNoise), 6 xil ovoz effekti, ovozni videodan ajratish. Hammasi shu kompyuterda ishlaydi.

| Klavish | Amal |
| --- | --- |
| `Probel` | ijro / to‘xtatish |
| `S` | kursorda bo‘lish |
| `[` / `]` | kursordan oldingi / keyingi qismni kesish |
| `J` | bo‘lingan bo‘laklarni birlashtirish |
| `Ctrl+C`, `Ctrl+V`, `Ctrl+D` | nusxa olish, qo‘yish, nusxalash |
| `Delete` | o‘chirish |
| `←` `→` | bir kadr (`Shift` — 1 s) |
| `↑` `↓` | oldingi / keyingi chegara |
| `N` | magnit |
| `K` | keyframe qo‘yish yoki olish |
| `M` | ritm belgisi qo‘yish yoki olish |
| `+` `−` | yaqinlashtirish |
| `Ctrl+Z`, `Ctrl+Y` | bekor qilish, qaytarish |

## Loyihalarim

Yuqori chapdagi **← Orqaga** tugmasi saqlangan loyihalar ro‘yxatini ochadi.

- Har bir loyiha o‘zi saqlanadi. Bo‘sh yangi loyiha ro‘yxatga tushmaydi.
- Rasm ustiga bosilsa loyiha ochiladi, ostidagi nomni tahrirlash mumkin.
- Keraklilarini belgilab (yoki «Hammasini tanlash»), **O‘chirish** bosiladi. Tasdiqlangach loyiha va
  boshqalarida ishlatilmaydigan fayllari brauzer xotirasidan o‘chadi.
- «Yangi loyiha» va «Fayldan ochish» oldingi loyihani o‘chirmaydi.
- Ro‘yxat shu brauzerda turadi. Brauzer ma’lumotlari tozalansa o‘chadi, shuning uchun muhim loyihani faylga ham saqlang.

## Kompyuterga ilova sifatida o‘rnatish

Chrome yoki Edge’da saytni oching va yuqoridagi o‘rnatish tugmasini (yoki «…» → **Ilova sifatida o‘rnatish**) bosing.
Brauzerning manzil qatoridagi o‘rnatish belgisi ham ishlaydi.
Rico AI alohida oynada ochiladi va Boshlash menyusida hamda ish stolida paydo bo‘ladi.

- **Internetsiz ishlash:** ilova fayllari kompyuterda saqlanadi (`src/sw.ts`).
  AI modellari bir marta yuklangach, montaj, subtitr, matndan video va eksport internetsiz ishlaydi.
- **Fayl bilan ochish:** Explorer’da video, rasm yoki ovoz fayliga o‘ng tugmani bosib
  «Bilan ochish → Rico AI» ni tanlang. Fayl vaqt chizig‘iga qo‘shiladi.
- **Yangilanish:** internet bo‘lsa, ilova har ochilganda yangi versiyani oladi.

## AI taqdimotchi

Rasm deformatsiya qilinmaydi: video rasm va ovozdan alohida model tomonidan to‘liq yaratiladi.
Model almashtiriladigan modul: ilova faqat HTTP protokolni biladi (`src/avatar/model.ts`).

| | Bulut (asosiy) | Lokal (zaxira) |
| --- | --- | --- |
| Model | EchoMimicV3-Flash | ampixa talkinghead |
| Qayerda | o‘z Modal hisobingiz (L40S) | shu kompyuter (DirectML, videokarta) |
| Harakat | bosh, yelka, yuz, lab | asosan lab, ko‘z va bosh; gavda qimirlamaydi |
| Narx | 5 s bo‘lak ≈ $0.09 (standart) | bepul |
| Tezlik | 5 s bo‘lak ≈ 2,5–3 daqiqa, 3 tasi parallel | 5 s bo‘lak ≈ 20 s (RX 580), birinchisi 2–3 daqiqa |
| Sozlash | [cloud/README.md](cloud/README.md) | [local/README.md](local/README.md) |

Ulash: «Qahramonlar» bo‘limida **AI taqdimotchi** → modelni tanlang → **Ulanish kodi** (`manzil#kalit`) →
**Tekshirish**. Kod faqat shu brauzerda saqlanadi, loyiha fayliga yozilmaydi. Tanlangan model
ishlamasa, ikkinchisining kodi bor bo‘lsa, o‘sha sinab ko‘riladi; ikkalasi ham bo‘lmasa, rasm
qimirlamaydi va ogohlantirish chiqadi.

- **Video yaratish** («Qahramonlar»): gaplar ovozga aylantiriladi, pauzalar sozlanadi, kadrlar rejasi tuziladi,
  taqdimotchi bo‘laklari yaratiladi. Vaqt chizig‘idagi bitta rasm klipini «Sozlash» → **🎬 AI bilan
  gapirtirish** bilan ham jonlantirsa bo‘ladi.
- **Ruxsat:** o‘zingiz yuklagan yuzli rasm uchun «o‘zimniki yoki ruxsat olganman» belgisi qo‘yilmaguncha
  video yaratilmaydi. Tayyor personajlar uydirma odamlar.
- **Fon:** fon tanlanmasa, rasm o‘z xonasi bilan butunligicha ishlatiladi. Fon tanlansa, odam serverda
  BiRefNet bilan ajratiladi (soch chetlari saqlanadi), soya va fon nurining aksi qo‘shiladi.
  Server bo‘lmasa, brauzerdagi ajratgich ishlaydi (chetlari qo‘polroq).
- **Sifat:** «Standart» model kadri 576×1008 atrofida, «Yuqori» 768×1344 (≈1,8 baravar uzoq va qimmat;
  sinovda ba’zi kadrlarda ko‘z yarim yumuq chiqdi). Yuzni GFPGAN bilan kattalashtirish ataylab
  qo‘shilmagan: og‘irliklarining tijoratda ishlatish huquqi aniq emas.

### Montaj

- Taqdimotchi bo‘lagi ko‘pi bilan 7,2 s ovoz; uzun gap so‘z chegarasidan bo‘linadi.
- Gapda narx, chegirma, daraja (A1–C2, IELTS), sayt, Telegram yoki telefon bo‘lsa, o‘sha joyda grafik
  kadr (birinchi kadr doim taqdimotchi).
- Kadrlar o‘rta va yaqin reja bilan almashadi, har birida sekin 3–4% zoom; o‘tishlar keskin.
- **Pauzalar:** vergulda 0,15–0,25 s, gap oxirida 0,35–0,6 s, narx oldidan uzunroq.
- **Ovoz:** −14 LUFS, cho‘qqi −1 dB; sokin musiqa nutq paytida pasayadi.

### Subtitr qoidalari

Narx va raqam («1 000 000 so‘m», telefon, «IELTS 7») hech qachon ikki ekranga yoki qatorga bo‘linmaydi,
yakka so‘zli ekran qoldirilmaydi, ko‘pi bilan 2 qator, ajratilgan so‘z faqat rangi bilan farqlanadi
(oraliqlar o‘zgarmaydi). 9:16 kadrda markazi balandlikning 69–70% ida — Reels tugmalaridan yuqorida.

### Emotsiya

Har gapga bitta emotsiya tinish belgisi, o‘zbekcha kalit so‘zlar va gapning o‘rniga qarab tanlanadi
(`src/face/emotions.json`). `[hayrat]` kabi belgi avtomatik tanlovdan ustun; u ovozda ham, subtitrda ham
chiqmaydi. Emotsiya ovoz ohangiga va modelga beriladigan tavsifga ta’sir qiladi (lokal model tavsifni
hisobga olmaydi).

## O‘z ovozingiz bilan

1. «Qahramonlar» bo‘limida **🎙 O‘z ovozim bilan** tugmasini bosing.
2. Ekrandagi matnni oxirigacha o‘qib yozing (yoki tayyor yozuvni yuklang), ruxsat belgisini qo‘ying
   va **Ovozimni o‘rganish** ni bosing. Birinchi safar ≈193 MB model yuklanadi.
3. Ovoz saqlanadi va tanlanadi. **Video yaratish** endi matnni sizning ovozingizda o‘qiydi.
   O‘z rasmingizni qo‘shib, AI taqdimotchi ulangan bo‘lsa, u shu ovozda gapiradi.

- Matnni avval AI ovoz o‘qiydi, keyin har 20 ms bo‘lagi yozuvingizdagi eng o‘xshash tovushga
  almashtiriladi (kNN-VC). Tembr sizniki, ohang va urg‘u esa AI ovozniki bo‘lib qoladi.
- Bu to‘liq nusxa emas. Mustaqil ovoz tanish modelida (WeSpeaker, 1 — bir xil odam) brauzerda
  chiqqan videoning o‘xshashligi: ayol ovozida (o‘zbekcha yozuv) 0.46 → 0.75, erkak ovozida
  (inglizcha yozuv) 0.00 → 0.59. O‘sha odamlarning o‘z yozuvlari orasida 0.88 va 0.96.
- Yozuv qancha to‘liq va toza bo‘lsa, talaffuz shuncha aniq: yozuvda yo‘q tovush boshqasiga almashadi.
  Tinch joyda yozing: brauzerning shovqin bostirishi o‘chirilgan, chunki u tembrni o‘zgartiradi.
- Ovozlar brauzerda, loyihalardan alohida saqlanadi. `.rico` fayliga qo‘shilmaydi: boshqa
  kompyuterda ovozni qayta yozish kerak, tayyor videolardagi ovoz esa saqlanib qoladi.
- Faqat o‘z ovozingizni yoki egasi ruxsat bergan ovozni kiriting.
- Sinov: `npm run e2e:voice`.

## Personajlar

| Yosh | Ayol | Erkak |
| --- | --- | --- |
| 16 | Madina | Jasur |
| 20 | Amara | Malik |
| 25 | Dilnoza | Sardor |
| 35 | Nigora | Bekzod |
| 50 | Gulchehra | Rustam |

1. «Qahramonlar» bo‘limida personajni tanlang va matn yozing. Video shu personajning ovozi va rasmi
   bilan yaratiladi (sahnaga boshqa rasm tanlansa, rasm o‘sha, ovoz personajniki bo‘ladi).
   **Ekran matni** subtitrga chiqadi (VIZU-Deutsch, A1, 200 000 so‘m), **Ovoz matni** esa
   o‘qiladi (Vizu Doych, A bir); bo‘sh qolsa, ekran matni o‘qiladi.
2. O‘z rasmingiz gapirsin desangiz, **O‘z rasmim** ni bosib rasm yuklang va ruxsatni tasdiqlang.
   Personajdan faqat ovoz olinadi (sinov: `npm run e2e:photo`).
3. **Norasmiy / Rasmiy** tugmasi kiyimni va nutq ohangini almashtiradi, vaqt chizig‘idagi
   personaj kliplari ham yangilanadi.
4. Emotsiya matn mazmunidan o‘zi tanlanadi. O‘zingiz belgilash uchun matnda
   `[hayrat] Voy, qanday chiroyli!` yozing yoki gap yonidagi ro‘yxatdan tanlang.

- Rasmlar uydirma odamlarniki: shu kompyuterda FLUX.2 [klein] 4B (Apache-2.0) modeli bilan
  yaratilgan, real odamlarning surati emas (`public/characters/`).
- Ovoz modelida ikkita ovoz bor (ayol va erkak). 10 ta ovoz ulardan tovush balandligi, tembr va
  tezlikni o‘zgartirib olinadi (`src/audio/voice.ts`), ya’ni bular 10 ta alohida odamning ovozi emas.
- Sinov: `node tests/characters.mjs`.

## Motion edit

«Elementlar» → «Motion» bo‘limida faqat tur tanlanadi: **Futuristik, Animatik, Glitch, Neon, Kino, Dinamik,
Minimal, Retro VHS, Komiks, Bayram**.

- Klip almashgan joyga, uzun klip ichiga (subtitr boshlanishiga mos) va yozuv chiqqan joyga
  kamera harakati, grafika va ovoz effekti o‘zi qo‘yiladi (`src/motion/plan.ts`).
- Subtitr shu turning animatsiyali ko‘rinishiga o‘tadi. Harf o‘lchami, balandligi va ajratish
  rangi «Subtitr» bo‘limidagicha sozlanadi.
- Ovoz effektlari brauzerda sintez qilinadi (`src/motion/sfx.ts`): tashqi fayl va litsenziya yo‘q.
  Odatda 50% balandlikda; «Motion» yoki «Ovoz effektlari» bo‘limida 0–200% sozlanadi.
- Kliplar, subtitr matni va ovozlar o‘zgarmaydi. **O‘chirish** bosilsa, video oldingi holiga qaytadi.

## Fonlar

«Fonlar» bo‘limi personajni tanlangan xona ichiga qo‘yadi.

- **Kutubxona:** 18 ta fon, toifalar bo‘yicha (Studiya, Ofis, Ta’lim) saralash va nom bo‘yicha
  qidiruv. Ro‘yxat, toifa va fayl nomlari `public/backgrounds/backgrounds.json` dan o‘qiladi: yangi
  fon qo‘shish uchun `16x9/`, `9x16/`, `thumbs/` ga rasm va shu faylga bitta yozuv qo‘shiladi.
  Ro‘yxatda faqat kichik rasmlar yuklanadi, kattasi fon tanlanganda. **Fonsiz** fonni o‘chiradi,
  **O‘z rasmimni yuklash** bilan o‘z rasmingizni qo‘yasiz. Rasm topilmasa, o‘rniga gradient chiziladi.
- **Format:** 9:16 va 4:5 da tik fayl, 16:9 va 1:1 da yotiq fayl ishlatiladi. Format almashsa, fon
  o‘sha, fayli boshqa bo‘ladi. Rasm cho‘zilmaydi, chetlari markazdan kesiladi. Eski loyihalardagi
  fonlar `public/assets/backgrounds/` dan ochiladi.
- **Ajratish:** ko‘rishda va montajda MediaPipe Image Segmenter brauzerning o‘zida ishlaydi (AI taqdimotchi
  uchun serverdagi BiRefNet ishlatiladi, yuqoriga qarang).
  Shaffof PNG yuklansa, ajratilmaydi. Fon yuzli rasm yoki shaffof PNG klip ortida ko‘rinadi;
  video va yuzsiz rasmlar o‘zgarmaydi.
- **Joylashtirish:** personaj pastda, markazda turadi. Ko‘rish oynasida suring, g‘ildirak yoki ikki
  barmoq bilan kattalashtiring. 9:16 va 16:9 uchun joylashuv alohida saqlanadi.
- **Subtitr:** fon tanlangan 9:16 kadrda subtitr iyakdan pastda, lekin eng pastki 20% dan (Instagram
  tugmalari) yuqorida turadi. «Subtitr» bo‘limida balandlikni o‘zingiz o‘zgartirsangiz, sizniki qoladi.
- Sinov: `node tests/backdrop.mjs` (18 ta fon ikkala formatda, natijasi `tests/out/fon-*.png`).

## Yozuv, xavfsiz zona, loyiha fayli

- «Matn» → **Yozuv** bo‘limidan qo‘shilgan matn videoga chiziladi va vaqt chizig‘ida alohida yo‘lakda turadi.
- 9:16 kadrda Reels tugmalari yopadigan joylar punktir bilan ko‘rsatiladi (ramka tugmasi; telefonda ⚙ menyusida).
  Chiziqlar faqat ko‘rish oynasida, eksportga tushmaydi. O‘lchamlar taxminiy (`src/ui/guides.ts`).
- «…» → **Faylga saqlash** (`Ctrl+S`) loyihani media fayllari bilan bitta `.rico` faylga yozadi.
  Uni boshqa kompyuterda «Fayldan ochish» bilan davom ettirish mumkin.

## Ishga tushirish

```sh
npm install
npm run dev          # http://localhost:5273
npm test             # unit testlar (vitest)
npm run e2e          # haqiqiy Chrome’da to‘liq sinov
npm run e2e:montaj   # qatlamlar, kadr, eksport va ovoz-tasvir mosligi (REAL=video.mp4 bilan — o‘z videongizda)
npm run e2e:features # yozuv, logo, xavfsiz zona, loyiha fayli
npm run e2e:motion   # motion: 10 tur, ovoz effektlari, eksport
npm run e2e:projects # «Loyihalarim»: avto saqlash, almashish, tanlab o‘chirish
node tests/studio.mjs # tezlik, keyframe, effekt, ovoz, aqlli amallar, shablon, kamera, eksport (REAL=video.mp4)
npm run e2e -- ai    # + AI modellari (birinchi safar ~290 MB yuklanadi)
npm run build && npm run check:prod   # yig‘ilmani CSP bilan sinash
```

Edge’da sinash uchun: `CHANNEL=msedge npm run e2e -- ai`.
Sinov natijalari va skrinshotlar `tests/out/` papkasiga yoziladi.

## Cloudflare’ga joylash

Sayt to‘liq statik. `public/_headers` quyidagi sarlavhalarni beradi:

- `Cross-Origin-Opener-Policy: same-origin` va `Cross-Origin-Embedder-Policy: require-corp`.
  Ko‘p oqimli WASM shularsiz ishlamaydi.
- CSP: tashqariga faqat Hugging Face, `*.modal.run` (bulut taqdimotchi) va `127.0.0.1:8717`
  (lokal taqdimotchi) ga ulanishga ruxsat bor.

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
  core/      loyiha turlari, vaqt chizig‘i va qatlamlar hisobi, tahrir amallari, undo/redo, IndexedDB
  media/     fayllarni o‘qish (Mediabunny), ovozni dekodlash
  face/      yuzni avtomatik topish, emotsiyalar lug‘ati
  avatar/    AI taqdimotchi: model protokoli, sozlama, 9:16 kadr, montaj rejasi, grafik kadr
  characters/ tayyor personajlar ro‘yxati: ism, yosh, ovoz
  voice/     o‘z ovozingiz: yozish, o‘rganish, AI nutqini shu ovozga o‘tkazish
  talk/      ovoz bilan matnni moslashtirish (alignment), avtomatik emotsiya
  render/    WebGL2 kompozitor (qatlamlar, o‘tishlar, rang, LUT), joylashtirish hisobi, subtitr, yozuv, logo va stiker chizish
  audio/     miks, musiqani pasaytirish, −14 LUFS, pauzalar, jimlikni topish
  motion/    «Motion»: turlar, reja, kamera, grafika, animatsiyali subtitr, ovoz effektlari
  backdrop/  «Fonlar»: personajni ajratish, kesish va joylashtirish, fon rasmlari
  player/    ko‘rish (ovoz soati bilan sinxron)
  export/    MP4 eksport (ko‘rish bilan bir xil kompozitor va miks)
  ai/        Web Worker’lardagi modellar: mel, CTC, bo‘laklash, ovoz sintezi, kesh
  ai/vendor/ Gapiring brauzer kodi (MIT, o‘zgarishlar fayl boshida yozilgan)
  features/  subtitr, avtomatik montaj, matndan video, ritm, musiqa, shablonlar, kuzatish, barqarorlashtirish
  ui/        panellar va oynalar (freymvorksiz)
cloud/       bulutdagi taqdimotchi serveri (Modal, Python)
local/       shu kompyuterdagi zaxira taqdimotchi serveri (Python)
tests/       *.check.ts — unit, e2e.mjs va prod.mjs — brauzer sinovlari
portret/     alohida ilova: yuz rasmini ovozga mos gapirtiradigan studiya (o‘z README’si bilan)
```

## Modellar va litsenziyalar

- **Subtitr:** [mrmuminov/uzbek-fastconformer-ctc-uz](https://huggingface.co/mrmuminov/uzbek-fastconformer-ctc-uz),
  CC BY 4.0. NVIDIA `stt_uz_fastconformer_hybrid_large_pc` asosida (CC BY 4.0). Fayl versiyasi qotirilgan.
  Og‘iz harakatini tovushga moslash (forced alignment) uchun ham shu model ishlatiladi.
- **Ovoz:** [islomov/gapi-uz-gapiring-v2](https://huggingface.co/islomov/gapi-uz-gapiring-v2), Edge modellari.
  “Gapiring by Gapi (https://gapi.uz), an adaptation of Kyutai Pocket TTS, CC BY 4.0”. Brauzer kodi MIT.
- **O‘z ovozingiz:** [Failing9617/knn-vc-wavlm6-onnx](https://huggingface.co/Failing9617/knn-vc-wavlm6-onnx), MIT.
  [kNN-VC](https://github.com/bshall/knn-vc) (Stellenbosch University) va WavLM (Microsoft) asosida. Versiya qotirilgan.
- **AI taqdimotchi (bulut):** [EchoMimicV3-Flash](https://github.com/antgroup/echomimic_v3) (Apache-2.0),
  asosi Wan2.1-Fun-V1.1-1.3B-InP (Apache-2.0) va chinese-wav2vec2-base (MIT). Niqob:
  [BiRefNet-portrait](https://huggingface.co/ZhengPeng7/BiRefNet-portrait) (MIT).
- **AI taqdimotchi (lokal):** [ampixa talkinghead](https://github.com/Ampixa/talkinghead) (Apache-2.0,
  Ditto va LivePortrait asosida). O‘qitishda ishlatilgan portretlarning litsenziyasini muallif sanab
  o‘tmagan — muhim reklama uchun bulut modelini ishlating.
- Ro‘yxatdagi litsenziyalar tijoratda (reklamada) ishlatishga ruxsat beradi. Yaratilgan videoda
  ko‘rsatilgan odamning roziligi va reklama qoidalari foydalanuvchi zimmasida.
- **Yuzni aniqlash:** MediaPipe Face Landmarker (Apache-2.0). Model va WASM `public/mediapipe/` da,
  tashqaridan yuklanmaydi. Paket 0.10.21 versiyasida qotirilgan: yangiroq versiyalar Google’ga
  foydalanish statistikasini yuboradi, yangilashdan oldin buni tekshiring.
- **Fondan ajratish:** MediaPipe Image Segmenter, `selfie_multiclass_256x256` modeli (Apache-2.0),
  `public/mediapipe/` da (16 MB). Fon rasmlari render qilingan va sun’iy intellekt yordamida yaratilgan.
- **Shovqinni tozalash:** [RNNoise](https://github.com/xiph/rnnoise) (BSD-3-Clause), WASM o‘rami
  `@shiguredo/rnnoise-wasm` (Apache-2.0). Ilova ichida, birinchi ishlatilganda yuklanadi.
- **Shriftlar:** Sora, Montserrat, Oswald, Playfair Display, Caveat, Russo One (SIL OFL 1.1, `@fontsource`).
- **Musiqa, tovush effektlari, shablon va stikerlar:** o‘zimizniki, brauzerda sintez qilinadi yoki chiziladi.
- **Kutubxonalar:** Mediabunny va @mediabunny/aac-encoder (MPL-2.0, ichida FFmpeg, LGPL), ONNX Runtime Web (MIT).

Bu ma’lumotlar ilovaning «Haqida» oynasida ham bor.

## Cheklovlar

- Yuzni avtomatik aniqlash chizilgan, multfilm yoki kuchli burilgan yuzlarda topmasligi mumkin;
  bunday rasm AI taqdimotchiga berilmaydi.
- AI taqdimotchi natijasi har safar ham bir xil sifatli emas: tishlar yaqindan sun’iy ko‘rinishi,
  b, p, m da lab har doim ham to‘liq yopilmasligi mumkin (bulut modelida sinovda 12 tadan 8 tasi).
  Videoni e’lon qilishdan oldin ko‘rib chiqing.
- Brauzerning o‘zida AAC kodlovchi bo‘lmasa, FFmpeg asosidagi zaxira kodlovchi yuklanadi (~1 MB).
  U sekinroq ishlaydi.
- Subtitr modeli tinish belgilarini oz qo‘yadi va raqamlarni so‘z bilan yozadi.
- Alignment modeli ochilmasa, subtitr so‘z vaqtlari gap ovozining uzunligiga qarab taxminiy
  taqsimlanadi va pauzalar sozlanmaydi.
- Ekran va ovoz matnida gaplar soni har xil bo‘lsa, juftlash taxminiy (oynada ogohlantirish chiqadi).
- Juda uzun (1 soatdan ortiq) video bilan ishlash ko‘p xotira talab qiladi.
- Tezlik, teskari o‘ynatish, muzlatilgan kadr, fon almashtirish, yuzni kuzatish va barqarorlashtirish faqat
  asosiy yo‘lakdagi kliplarda; ustki qatlam videosida yo‘q.
- Ko‘rish oynasida teskari o‘ynatish uzuq-uzuq bo‘lishi mumkin (brauzer orqaga o‘ynata olmaydi);
  eksportda silliq chiqadi.
- «Effekt» yo‘lagi faqat asosiy videoga ta’sir qiladi: ustki qatlam, stiker va yozuvlarga tegmaydi.
- Fon almashtirish odamni har kadrda ajratadi: oddiy noutbukda ko‘rish sekinlashadi, eksport uzayadi.
- Barqarorlashtirish faqat siljishni tuzatadi (burilish va buralishni emas), kadr biroz kattalashadi.
- «eee/aaa» qidiruvi cho‘zilgan unlilarni tovushdan topadi: qo‘shiq ham tushishi mumkin, shuning uchun
  kesishdan oldin ro‘yxat ko‘rsatiladi.
- 4K eksport kuchli kompyuter talab qiladi.
