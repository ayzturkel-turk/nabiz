Yüz modunu gerçek insan videolarıyla ölçme araçları. Videolar depoya KONMAZ; `pick.txt` içindekiler
MCD-rPPG veri kümesinden (Hugging Face `kyegorov/mcd_rppg`, CC BY 4.0) geçici bir klasöre indirilir
(`video/X.avi` ve `ppg_sync/X.txt`), iş bitince silinir. Python paketleri: `av`, `numpy`. Sayfaları `run.cjs`
(Playwright) açar.

1. `gt.py RAW WORK/gt.json`, `truth.py WORK`: gerçek nabız
2. `server.py UYGULAMA ESKI_UYGULAMA RAW WORK`: yalnız yerel sunucu (127.0.0.1:8199). Bu klasördeki html/json dosyaları WORK içine kopyalanır.
3. `rec.html?app=new&tag=z&k=0&n=4&from=60&sec=63&aug=shake`: yüz bölgelerinin renklerini, duvarı ve 36×36 yüz karelerini kaydeder.
   `aug`: boş, `shake` (titrek el + renkli değişen ışık), `move` (gözlük gibi büyük baş hareketi), `talk`, `side`, `back`, `dim`.
   Bunlar gerçek videoların üstüne yapay olarak eklenir.
4. `model/` (WORK'ün yanına kopyalanır; `dl/me` = ME-rPPG deposu, `ui` = uygulama): `me.py` nabız modelini, `null.py` nabızsız
   (dondurulmuş) yüzü çalıştırır; `s3.cjs` uygulamanın kendi sinyallerini, `feat2.py` özelliklerini çıkarır; `trk.py` güven
   katsayılarını (pulse.js `TRUST`) kişi dışarıda bırakarak hesaplar, `trk2.py` takip ayarlarını tarar.
5. `real.html?app=new&tag=h&k=0&n=4&sec=35&from=100` + `score.py WORK h`: uygulamayı baştan sona ölçer

Sonuç (36 sn'lik oturumlar; koyu = doğrulanmış sayı, soluk = "tahmin"; kişi, kendisi olmadan ayarlanmış katsayıyla sınandı):

| koşul | doğru oturum | yanlış | koyu sn doğru/yanlış | soluk sn doğru/yanlış |
|---|---|---|---|---|
| normal (16 kişi) | 31/48 | 1 | 676/43 | 238/94 |
| loş (8 kişi) | 21/24 | 0 | 412/2 | 210/20 |
| arkadan ışık | 16/24 | 0 | 276/4 | 209/24 |
| konuşma | 14/24 | 0 | 310/8 | 183/7 |
| yandan ışık | 12/24 | 0 | 215/3 | 187/38 |
| büyük hareket | 4/24 | 0 | 65/0 | 193/85 |
| titrek + renkli değişen ışık (16 kişi) | 2/48 | 2 | 31/18 | 265/383 |
| nabızsız | - | 6/210 | - | - |

8 kişilik koşullarda nabzı normalde ölçülebilen kişiler seçildi; oranlar bu yüzden "normal" satırıyla doğrudan karşılaştırılamaz.

Parmak modu: `parmak.cjs`, aynı 16 kişinin parmak ucu cihazı kayıtlarını telefon görüntüsündeki renklerle birleştirip dener.

Uzaklık: `real.html?...&far=40&move=1` yüzü 720×1280'lik videoda 40 px boya küçültür, kamerayı oynatır, piksel gürültüsü ekler
(uygulama yüzü kendisi arar ve yakınlaşır). Nabzı normalde ölçülebilen 8 kişi, 32 sn:

| yüz boyu | doğru sayı gören | koyu sn doğru/yanlış |
|---|---|---|
| 130 px | 7/8 | 127/0 |
| 70 px | 7/8 | 125/0 |
| 40 px | 7/8 | 111/0 |
| 25 px | 6/8 | 93/2 |
| 70 px, kamera oynarken | 6/8 | 110/2 |
| 40 px, kamera oynarken | 5/8 | 74/0 |
