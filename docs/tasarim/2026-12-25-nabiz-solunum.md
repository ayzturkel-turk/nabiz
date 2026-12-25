# Nabız iyileştirme + solunum (kullanıcı onayı: 2026-12-25)

**Neden:** Gözlükteki kamera karşıdaki kişiyi canlı ölçecek; hareket, konuşma ve değişen ışık en zayıf yer.
**Yapılacak:** (1) yüzden nabzı bu koşullarda iyileştir, (2) dakikadaki nefes sayısını ekle.
**Yapılmayacak:** yalan/duygu tespiti (kullanıcı vazgeçti; bilimsel dayanağı da yok), dış API, tıbbi iddia.
**Yaklaşımlar:** nefes için göğüs/omuz hareketi, yüzün hareketi ve nabızdaki nefes izi ayrı ayrı denenir;
hangisi gerçek referansa karşı tutuyorsa o (ya da birleşimi) alınır. Emin değilse sayı gösterilmez.
**Kabul:** aynı gerçek videolarda öncesi/sonrası ölçülür; iyileştirmeyen değişiklik alınmaz.
Solunum güvenilir çıkmazsa eklenmez ve kullanıcıya söylenir. Yüz videoları depoya girmez, iş bitince silinir.
**Adımlar:** referans verisi → nefes adaylarını çevrimdışı ölç → nabız adaylarını ölç → uygulamaya al + test → yayınla.
