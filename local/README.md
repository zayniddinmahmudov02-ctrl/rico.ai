# Lokal taqdimotchi serveri (zaxira)

Bulutsiz variant: [ampixa talkinghead](https://github.com/Ampixa/talkinghead) modeli shu kompyuterda,
videokartada (DirectML) ishlaydi. Rasm va ovoz kompyuterdan chiqmaydi, pul sarflanmaydi.

Bulut modelidan soddaroq: asosan lab, ko‘z va bosh harakatlanadi, yelka va gavda qimirlamaydi.

## Ishga tushirish (Windows)

1. Python 3.9 yoki yangiroq o‘rnatilgan bo‘lsin (kerakli 3.11 ni skript o‘zi yuklab oladi).
2. `boshlash.bat` ni ikki marta bosing. Birinchi safar o‘rnatadi: ~1,5 GB, hammasi shu papkaga.
3. Oynada chiqqan **ulanish kodini** (`http://127.0.0.1:8717#…`) ilovaning «AI taqdimotchi» →
   «Ulanish kodi» maydoniga qo‘ying (model: «Lokal model»).
4. Video yaratayotganda oyna ochiq tursin. Yopilsa, server to‘xtaydi.

Chrome birinchi ulanishda saytga «lokal tarmoqqa kirish» ruxsatini so‘rashi mumkin — ruxsat bering.

Birinchi vazifa 2–3 daqiqa oladi (model og‘irliklari ~170 MB yuklanadi va videokartaga moslanadi),
keyin 5 soniyalik bo‘lak RX 580 da taxminan 20 soniyada tayyor bo‘ladi.

## Xavfsizlik

Server faqat `127.0.0.1` da tinglaydi, har so‘rovda kalit talab qiladi (`kalit.txt`), boshqa saytlardan
kelgan so‘rovlarni rad etadi. `kalit.txt` ni ulashmang.

## Muammolar

- DirectML bo‘lmagan kompyuterda: `set RICO_RENDERER=onnx` dan keyin `boshlash.bat` (ancha sekin).
- Port band bo‘lsa: eski oynani yoping. Boshqa port kerak bo‘lsa, ilovaning xavfsizlik siyosati
  (`public/_headers`) faqat 8717 ga ruxsat berishini hisobga oling.
- Qayta o‘rnatish: `.venv` papkasini o‘chirib, `boshlash.bat` ni ishga tushiring.
