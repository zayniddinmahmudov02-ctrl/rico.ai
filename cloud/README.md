# Bulut taqdimotchi serveri (Modal)

`avatar_app.py` — bitta rasm va 8 soniyagacha ovozdan gapiradigan video yaratadi (EchoMimicV3-Flash),
hamda odam niqobini chiqaradi (BiRefNet-portrait). Server **sizning** Modal hisobingizda ishlaydi.

## O‘rnatish

```sh
pip install modal
modal setup                                             # brauzerda hisobga kirish (GitHub bilan ham bo‘ladi)
modal run cloud/avatar_app.py::download                 # model og‘irliklari Volume’ga, bir marta (~24 GB)
modal secret create rico-avatar-key RICO_ACCESS_KEY=<uzun tasodifiy kalit>
modal deploy cloud/avatar_app.py                        # manzilni chiqaradi: https://…--rico-avatar-api….modal.run
```

Ilovada **Ulanish kodi** maydoniga `manzil#kalit` qo‘yiladi. Kalitni hech kimga bermang va repoga
yozmang: u bilan sizning hisobingizdan pul sarflab video yaratish mumkin. Kalit oshkor bo‘lsa, secret’ni
yangi qiymat bilan qayta yarating va `modal deploy` qiling.

## Narx va chegaralar

- L40S: $0,000553/s. 5 soniyalik standart bo‘lak ≈ 160 s hisob ≈ $0,09; «yuqori» sifat ≈ 1,8 baravar.
  30 soniyalik videoda 4–6 ta bo‘lak — taxminan $0,35–0,6.
- Modal’ning bepul rejasida oyiga $30 kredit bor (shartlar o‘zgarishi mumkin: https://modal.com/pricing).
- Server kuniga 120 ta vazifadan ortig‘ini qabul qilmaydi (`DAILY_LIMIT`) — kalit oshkor bo‘lib qolsa,
  xarajat cheklanadi. Bir vaqtda ko‘pi bilan 3 ta GPU.
- Bo‘sh turganda pul olinmaydi: GPU 60 s ishsiz qolsa o‘chadi. Keyingi birinchi vazifa modelni qayta
  yuklaydi (1–2 daqiqa).

## Maxfiylik va shartlar

- Rasm va ovoz bo‘lagi Modal serveriga yuboriladi; natijalar Modal’da vaqtincha saqlanadi va o‘zi
  o‘chadi. Modal foydalanish shartlari: https://modal.com/legal/terms
- Model litsenziyalari (Apache-2.0, MIT) tijoratda ishlatishga ruxsat beradi.

## Modelni almashtirish

Ilova faqat HTTP protokolni biladi (`src/avatar/model.ts`): `GET /v1/ping`, `POST /v1/jobs`,
`GET /v1/jobs/{id}`, ixtiyoriy `POST /v1/matte`. Shu protokolni beradigan boshqa serverni qo‘yish kifoya.
