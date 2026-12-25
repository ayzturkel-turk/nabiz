Yüz modunu gerçek insan videolarıyla ölçme araçları. Videolar depoya KONMAZ; `pick.txt` içindekiler
MCD-rPPG veri kümesinden (Hugging Face `kyegorov/mcd_rppg`, CC BY 4.0) geçici bir klasöre indirilir
(`video/X.avi` ve `ppg_sync/X.txt`), iş bitince silinir. Python paketleri: `av`, `numpy`. Sayfaları `run.cjs`
(Playwright) açar.

1. `gt.py RAW WORK/gt.json`, `truth.py WORK`: gerçek nabız
2. `server.py UYGULAMA ESKI_UYGULAMA RAW WORK`: yalnız yerel sunucu (127.0.0.1:8199). Bu klasördeki html/json dosyaları WORK içine kopyalanır.
3. `rec.html?app=new&tag=rec0&k=0&n=4&from=5&sec=135`: cilt sinyalini ve yüzün yanındaki duvarın rengini kaydeder (`WORK/out/rec_*.json`)
4. `node ev.cjs variants.json WORK`: ayarları kayıtlarda karşılaştırır (15 sn arayla başlayan 40 sn'lik ölçümler).
   Duvarın nabzı yoktur: orada çıkan sayı uydurmadır.
5. `real.html?app=new&tag=h&k=0&n=4&sec=35&from=100` + `score.py WORK h`: uygulamayı baştan sona ölçer

Ayar seçimi (16 kişi, 112 ölçüm; "yapay": nabızsız yapay yüz, 400 ölçüm):

| frekans üssü, EVIDENCE | doğru | yanlış | duvarda uydurma | yapayda uydurma |
|---|---|---|---|---|
| 1, 0.3 (önceki) | 28 | 0 | 1 | 10 |
| **0.75, 0.3 (seçilen)** | 32 | 0 | 0 | 17 |
| 1, 0.4 | 40 | 0 | 4 | 44 |
| 1, 0.5 | 47 | 5 | 10 | 78 |

(hepsinde LOOK_S 10, SURE 0.8.) Onay süresini uzatmak ve ikinci dalga payını değiştirmek dengeyi iyileştirmedi.

Parmak modu: `parmak.cjs`, aynı 16 kişinin parmak ucu cihazı kayıtlarını telefon görüntüsündeki renklerle birleştirip dener.
