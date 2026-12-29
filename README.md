# rico-ai

Yuz rasmini ovozga mos gapirtiradigan va mimika qildiradigan veb-studiya.
AI modeli, server va tashqi API yo‘q: hammasi brauzerda ishlaydi, rasm va ovoz
kompyuterdan chiqmaydi (tashqi so‘rovlar CSP bilan taqiqlangan).

## Ishga tushirish

```bash
npm install
npm run dev      # http://localhost:5173
```

Talab: Node 20.19+ yoki 22.12+ (testlar uchun 22.12+) va **Chrome yoki Edge (Windows yoki macOS)**. MP4 eksporti
uchun WebCodecs’ning AAC kodlovchisi kerak; Linux va Firefox’da u odatda yo‘q.

## Ishlash tartibi

1. **Rasm yuklash** → **Tez moslash**: qorachiqlar, og‘iz burchaklari va iyak
   ustiga 5 marta bosing, keyin nuqtalarni surib aniqlang. Qovoq nuqtalarini
   ko‘zning ochiq chetiga, ichki lab nuqtalarini lablar tutashgan chiziqqa,
   bosh konturini soch bilan birga qo‘ying.
2. **Ovoz yuklash** va matnni yozib **Vaqtni hisoblash**.
3. Vaqt chizig‘ida tovushlarni qo‘lda aniqlashtiring.
4. **Mimika** va **Harakat** panellarida holatlarni sozlang.
5. **Eksport**: ruxsat belgisini qo‘ying → MP4 (1080×1920, 30 kadr/s, H.264 + AAC).

Sinash uchun **Namuna** tugmasi chizilgan yuz va sun’iy ovozni yuklaydi
(u tushunarli nutq emas, faqat bo‘g‘inli signal).

| Tugma | Vazifa |
|---|---|
| Probel | ijro / to‘xtatish |
| Ctrl+Z, Ctrl+Y | bekor qilish, qaytarish |
| Ctrl+S | loyihani saqlash (JSON) |
| Strelkalar | nuqtani yoki tanlangan tovushni surish |
| Delete | tanlangan tovush yoki holatni o‘chirish |
| Shift + surish | nuqtalar guruhini / keyingi tovushlarni ham surish |

## Cheklovlar

- Vaqt taqsimoti ovoz balandligi va pauzalarga tayanadi. Shovqinli yozuv,
  fon musiqasi yoki juda tez gapirishda qo‘lda moslash kerak bo‘ladi.
- Eng yaxshi natija: old tomondan olingan, og‘zi yopiq, ko‘zi ochiq portret.
  Kuchli yon burilishda deformatsiya sun’iy ko‘rinadi.
- Ko‘zoynak, yuzni to‘sgan soch yoki qo‘l ham teri bilan birga deformatsiyalanadi.
- Bosh atrofidagi "himoya halqasi"dan tashqari hech narsa o‘zgarmaydi. Halqa
  ichidagi fon (bosh bilan halqa orasi) bosh qimirlaganda biroz cho‘ziladi.
- Og‘iz ichi (tish, til) dasturiy chizilgan, fotosurat emas.

## Tuzilma

```
src/face    nuqtalar andozasi, sinov yuzi
src/mesh    Delaunay to‘ri va deformatsiya
src/gl      WebGL2 chizuvchi, ko‘z qatlamlari
src/speech  o‘zbek matni, vizemalar, ovoz tahlili, vaqt taqsimoti
src/anim    mimika, tabiiy harakat, kadr
src/state   holat, bekor qilish, loyiha fayli
src/export  WebCodecs → MP4
src/ui      interfeys, nuqta muharriri, vaqt chizig‘i
```

Kutubxonalar: `delaunator`, `@kninnug/constrainautor` (to‘r), `mediabunny`
(MP4 konteyneri).

## Tekshiruv

```bash
npm test         # matn, vaqt taqsimoti, to‘r, mimika
npm run e2e      # tizimdagi Chrome/Edge’da to‘liq sinov, natijalar tests/out/
npm run build    # tip tekshiruvi + production yig‘ma
```
