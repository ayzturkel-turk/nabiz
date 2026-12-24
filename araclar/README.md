Yüz modunu gerçek insan videolarıyla ölçme araçları. Videolar depoya KONMAZ; `pick.txt` içindekiler
MCD-rPPG veri kümesinden (Hugging Face `kyegorov/mcd_rppg`, CC BY 4.0) geçici bir klasöre indirilir
(`video/X.avi` ve `ppg_sync/X.txt`), iş bitince silinir. Python paketleri: `av`, `numpy`.

1. `gt.py RAW WORK/gt.json`, `truth.py WORK`: gerçek nabız
2. `server.py UYGULAMA ESKI_UYGULAMA RAW WORK`: yalnız yerel sunucu (127.0.0.1:8199). Bu klasördeki html/json dosyaları WORK içine kopyalanır.
3. `rec.html?app=new&tag=rec0&k=0&n=5&from=5&sec=135`: uygulamanın çıkardığı cilt sinyalini kaydeder (`WORK/out/rec_*.json`)
4. `replay.html?tag=v&k=0&n=5` + `rscore.py WORK v`: `variants.json`'daki ayarları kayıtlarda hızlıca karşılaştırır
5. `real.html?app=new&tag=h&k=0&n=5&sec=35&from=100` + `score.py WORK h`: uygulamayı baştan sona ölçer
