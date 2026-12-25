// Nabız çekirdeği: yüzün/parmağın bölgelerinden gelen R,G,B serilerinden nabız çıkarır.
// Yüz modu:    iki kaynak birlikte. (1) heart.js'teki nabız modeli, (2) bölgelerin yeşil değişimi; hareketle ve
//              arka plan ışığıyla açıklanabilen kısım çıkarılır. Her pencerede modele ne kadar güvenileceği
//              hesaplanır (TRUST), kanıt zamanla biriktirilir (Follower). Ayarlar, nabzı tıbbi cihazla ölçülmüş
//              16 gerçek kişinin videosunda seçildi (MCD-rPPG veri kümesi, CC BY 4.0).
// Parmak modu: flaşla aydınlanan parmaktan dönen ışığın parlaklık değişimi.
(function () {
  'use strict';

  const FS = 30;            // yeniden örnekleme hızı (Hz)
  const WINDOW_S = 18;      // analiz penceresi (sn)
  const MIN_S = 8;          // ilk tahmin için gereken temiz süre (sn)
  const MIN_FACE_S = 5;     // yüz: ilk (soluk) tahmin için gereken süre; kanıt sonra birikir
  const MIN_BPM = 42;
  const MAX_BPM = 180;
  const STEP_BPM = 0.5;
  // Kabul eşiği: az veride rastgele tepeler daha sık çıkar, o yüzden eşik yüksek başlar.
  // Değerler 400 yapay parmak oturumunda seçildi: nabız yokken sayı çıkma oranı yaklaşık %1.
  const minQuality = (seconds) => 0.55 + 0.1 * Math.max(0, 15 - seconds) / 7;
  const LOOK_S = 10;        // yüz: her saniye son kaç sn'ye bakılır
  const EVIDENCE = 0.3;     // yüz: ardışık pencereler ve gürültü benzediği için kanıt tam sayılmaz
  const SURE = 0.8;         // yüz: üst üste 3 sn bu olasılığın üstündeyse sayı gösterilir
  const SUB_POWER = 0.6;    // parmak: yarı/üçte bir frekanstaki dalga en az bu kadar güçlüyse asıl nabız odur
  const SUB_RISE = 3;       // ve çevresinden en az bu kat yüksekse
  const NEED = 3;           // son 5 tahminden kaçı uyuşmalı
  const HOLD_S = 6;         // kabul edilen sayı bozulmada kaç sn ekranda kalır

  // Sinyal kısa pencerelerde ayrı ayrı temizlenir.
  const PIECE = { face: Math.round(2.4 * FS), finger: Math.round(2 * FS) };
  const HOP = 3;

  // Kamera kareleri düzensiz aralıklarla gelir; sabit hıza çevir. ok: o anda gerçek veri var mı?
  function resample(samples) {
    const t0 = samples[0].t, width = samples[0].c.length;
    const n = Math.floor((samples[samples.length - 1].t - t0) * FS) + 1;
    const ch = Array.from({ length: width }, () => new Float64Array(n));
    const move = (samples[0].m || []).map(() => new Float64Array(n));
    const ok = new Uint8Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const t = t0 + i / FS;
      while (j < samples.length - 2 && samples[j + 1].t < t) j++;
      const p = samples[j], q = samples[j + 1];
      const k = Math.min(1, Math.max(0, (t - p.t) / (q.t - p.t || 1)));
      ok[i] = p.ok !== false && q.ok !== false && q.t - p.t < 0.3 ? 1 : 0;
      for (let c = 0; c < width; c++) ch[c][i] = p.c[c] + (q.c[c] - p.c[c]) * k;
      for (let c = 0; c < move.length; c++) move[c][i] = p.m[c] + (q.m[c] - p.m[c]) * k;
    }
    return { ch, move, ok, n };
  }

  function center(x) {
    const L = x.length;
    let m = 0;
    for (let i = 0; i < L; i++) m += x[i];
    m /= L;
    let v = 0;
    for (let i = 0; i < L; i++) { x[i] -= m; v += x[i] * x[i]; }
    return v / L;
  }

  // x içinden taban vektörlerine (birim uzunlukta, birbirine dik) denk gelen kısmı çıkar
  function remove(x, basis) {
    const L = x.length;
    for (const b of basis) {
      let d = 0;
      for (let i = 0; i < L; i++) d += x[i] * b[i];
      for (let i = 0; i < L; i++) x[i] -= d * b[i];
    }
  }

  // Hareketle (konum x, y, boy), arka planın renk renk ışığıyla ve yavaş kaymayla açıklanabilen dalgalar
  function motionBasis(move, s, L) {
    const basis = [];
    for (const m of [...move.map((v) => v.slice(s, s + L)), Float64Array.from({ length: L }, (_, i) => i)]) {
      const before = center(m) * L;
      remove(m, basis); remove(m, basis); // iki kez: yuvarlama hatası kalmasın
      let e = 0;
      for (let i = 0; i < L; i++) e += m[i] * m[i];
      if (e < 1e-9 || e < 1e-4 * before) continue;
      for (let i = 0; i < L; i++) m[i] /= Math.sqrt(e);
      basis.push(m);
    }
    return basis;
  }

  // Yüz: bir bölgenin bu penceredeki yeşil değişimi (ortalamasına oranla)
  function facePiece(ch, s, L, patch) {
    const g = ch[patch * 3 + 1], x = new Float64Array(L);
    let m = 0;
    for (let i = 0; i < L; i++) m += g[s + i];
    m /= L;
    if (m < 4) return null;
    for (let i = 0; i < L; i++) x[i] = 1 - g[s + i] / m;
    center(x);
    return x;
  }

  // Parmak: tek renk kanalının logaritması, doğrusal kayması çıkarılmış
  const RAMP = (() => {
    const b = Float64Array.from({ length: PIECE.finger }, (_, i) => i);
    const v = center(b);
    return b.map((x) => x / Math.sqrt(v * b.length));
  })();
  function fingerPiece(ch, s, L, patch, color) {
    const c = ch[patch * 3 + color], x = new Float64Array(L);
    for (let i = 0; i < L; i++) x[i] = -Math.log(Math.max(c[s + i], 0.5));
    center(x);
    remove(x, [RAMP]);
    return x;
  }

  const isSkin = (r, g, b) => r > g * 1.03 && r > b && (r + g + b) / 3 > 20;
  const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

  // Kısa pencerelerde bölgeleri gürültülerine göre ağırlıklandırıp birleştir, sonra pencereleri ekle.
  function combine({ ch, move, ok, n }, L, piece, useMotion) {
    const patches = ch.length / 3, windows = [];
    for (let s = 0; s + L <= n; s += HOP) {
      let valid = true;
      for (let i = s; i < s + L && valid; i++) valid = !!ok[i];
      if (!valid) continue;
      const basis = useMotion ? motionBasis(move, s, L) : [];
      let parts = [];
      for (let p = 0; p < patches; p++) {
        const x = piece(ch, s, L, p);
        if (!x) continue;
        remove(x, basis);
        let v = 0;
        for (let i = 0; i < L; i++) v += x[i] * x[i];
        parts.push({ x, v });
      }
      if (!parts.length) continue;
      const mid = median(parts.map((p) => p.v));
      const sum = new Float64Array(L);
      let W = 0, e = 0;
      for (const { x, v } of parts) {
        const w = 1 / (v + 0.2 * mid + 1e-15);
        W += w;
        for (let i = 0; i < L; i++) sum[i] += w * x[i];
      }
      for (let i = 0; i < L; i++) { sum[i] /= W; e += sum[i] * sum[i]; }
      windows.push({ s, sum, e: e / L });
    }
    // Ani bozulma olan pencereler (parmak kayması, baş çevirme) sonucu tek başına belirlemesin.
    const out = new Float64Array(n);
    if (windows.length) {
      const mid = median(windows.map((w) => w.e));
      for (const { s, sum, e } of windows) {
        const k = Math.min(1, mid / (e || 1));
        for (let i = 0; i < L; i++) out[s + i] += k * sum[i];
      }
    }
    return out;
  }

  // 42-180 atım/dk aralığının güç spektrumu (Hann pencereli Goertzel).
  function spectrum(sig) {
    const n = sig.length;
    const win = sig.map((v, i) => v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1))));
    const power = new Float64Array(Math.round((MAX_BPM - MIN_BPM) / STEP_BPM) + 1);
    for (let k = 0; k < power.length; k++) {
      const c = 2 * Math.cos(2 * Math.PI * (MIN_BPM + k * STEP_BPM) / 60 / FS);
      let s1 = 0, s2 = 0;
      for (let i = 0; i < n; i++) { const s = win[i] + c * s1 - s2; s2 = s1; s1 = s; }
      power[k] = s1 * s1 + s2 * s2 - c * s1 * s2;
    }
    return power;
  }

  // Ekrandaki dalga için: yalnızca nabız bandındaki bileşenleri geri topla.
  function bandpass(sig) {
    const n = sig.length;
    const out = new Float64Array(n);
    const lo = Math.ceil(MIN_BPM / 60 * n / FS), hi = Math.floor(4 * n / FS);
    const cos = Float64Array.from({ length: n }, (_, i) => Math.cos(2 * Math.PI * i / n));
    const sin = Float64Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * i / n));
    for (let k = lo; k <= hi; k++) {
      let re = 0, im = 0;
      for (let i = 0; i < n; i++) { const p = (k * i) % n; re += sig[i] * cos[p]; im += sig[i] * sin[p]; }
      for (let i = 0; i < n; i++) { const p = (k * i) % n; out[i] += 2 / n * (re * cos[p] + im * sin[p]); }
    }
    return out;
  }

  // Parmak: yavaş kayma (basınç) düşük frekansta büyüktür, f³ ile çarpmak onu bastırır. Ama her atım parmakta
  // bir büyük, bir iki de küçük dalga yapar; f³ küçükleri de büyütür ve nabız 2-3 katı görünebilir. Bu yüzden
  // tepenin yarısında ve üçte birinde, çevresinden belirgin yükselen bir dalga varsa asıl nabız odur.
  function estimate(sig) {
    const raw = spectrum(sig), freq = (k) => MIN_BPM + k * STEP_BPM;
    const power = raw.map((p, k) => p * (freq(k) / 100) ** 3);
    let peak = 0, total = 0;
    for (let k = 0; k < power.length; k++) {
      total += power[k];
      if (power[k] > power[peak]) peak = k;
    }
    const first = peak;
    for (const n of [2, 3]) {
      const mid = freq(first) / n;
      if (mid < MIN_BPM + 2) break;
      const lo = Math.max(1, Math.round((mid * 0.92 - MIN_BPM) / STEP_BPM)), hi = Math.round((mid * 1.08 - MIN_BPM) / STEP_BPM);
      let sub = lo;
      for (let k = lo; k <= hi; k++) if (power[k] > power[sub]) sub = k;
      const isPeak = power[sub] > power[sub - 1] && power[sub] >= power[sub + 1];
      const around = median(Array.from(power.slice(Math.max(0, sub - 40), sub + 41))); // ±20 atım/dk
      if (isPeak && raw[sub] > SUB_POWER * raw[first] && power[sub] > SUB_RISE * around) peak = sub;
    }
    // Tepe bandın en ucundaysa bu nabız değil, bant dışından sızan yavaş harekettir.
    if (!(total > 1e-12) || peak === 0 || peak === power.length - 1) return { bpm: 0, quality: 0, sig };
    const a = power[peak - 1], c = power[peak + 1];
    const bpm = freq(peak) + STEP_BPM * 0.5 * (a - c) / (a - 2 * power[peak] + c || 1);

    // Kalite: enerjinin ne kadarı nabızda ve onun 2., 3. dalgasında toplanmış?
    // (Nabız solukla birkaç atım oynar, tepe o kadar genişler.)
    const half = Math.max(6, 1.5 * 60 * FS / sig.length);
    let near = 0;
    for (let k = 0; k < power.length; k++) {
      const f = freq(k);
      if (Math.abs(f - bpm) <= half || Math.abs(f - 2 * bpm) <= half || peak !== first && Math.abs(f - 3 * bpm) <= half) near += power[k];
    }
    return { bpm, quality: near / total, sig };
  }

  // 1,5 sn'lik hareketli ortalamayı çıkar
  function detrend(x) {
    const n = x.length, half = 22, sum = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + x[i];
    return x.map((v, i) => {
      const a = Math.max(0, i - half), b = Math.min(n, i + half + 1);
      return v - (sum[b] - sum[a]) / (b - a);
    });
  }

  // Son 10 sn'de her nabız adayı için kanıt: o hızda bir dalga, sinyalin ne kadarını açıklıyor?
  function likelihood(sig) {
    const x = sig.slice(-LOOK_S * FS), T = x.length / FS;
    // Yavaş dalgalanmalar düşük nabız gibi görünür; frekansla çarpmak onları bastırır. Üs 0,75: 1 gerçek
    // yavaş nabızları da eziyordu, 0,5 nabızsız görüntüde daha sık sayı uyduruyordu (araclar/README.md).
    const power = spectrum(x).map((p, k) => p * (MIN_BPM + k * STEP_BPM) ** 0.75), total = power.reduce((a, b) => a + b, 0) * STEP_BPM;
    if (!(total > 0)) return power.fill(0);
    const share = power.map((p) => p * 1.5 * (60 / T) / total);
    return share.map((s, k) => {
      const twice = 2 * (MIN_BPM + k * STEP_BPM) - MIN_BPM;
      const r = Math.min(0.97, s + 0.5 * (share[twice / STEP_BPM] || 0)); // ikinci dalgası da varsa daha inandırıcı
      return -EVIDENCE * 2.3 * T * Math.log(1 - r);
    });
  }

  // Nabız modelinin dalgası: samples[].h, model yetişemediği karelerde yok. Son 10 sn'nin çoğu doluysa kullanılır.
  function modelWave(samples) {
    const have = samples.filter((s) => s.h !== undefined);
    if (have.length < 2) return null;
    const end = have[have.length - 1].t, t0 = end - LOOK_S, x = new Float64Array(LOOK_S * FS);
    if (samples[samples.length - 1].t - end > 1 || have[0].t > end - MIN_FACE_S + 0.5) return null;
    let gap = 0, j = 0;
    for (let i = 1; i < have.length; i++) if (have[i].t > t0) gap = Math.max(gap, have[i].t - have[i - 1].t);
    if (gap > 0.5) return null;
    const from = Math.max(0, Math.ceil((have[0].t - t0) * FS));
    for (let i = from; i < x.length; i++) {
      const t = t0 + (i + 1) / FS;
      while (j < have.length - 2 && have[j + 1].t < t) j++;
      const p = have[j], q = have[j + 1];
      x[i] = p.h + (q.h - p.h) * Math.min(1, Math.max(0, (t - p.t) / (q.t - p.t || 1)));
    }
    const out = x.slice(from);
    center(out);
    return { sig: out, t0: t0 + (from + 1) / FS };
  }

  // Nabız modeli gürültüden de düzgün görünen dalga üretebilir; asıl soru her pencerede ne kadar güvenileceği.
  // TRUST: "modelin tepesi gerçek nabız mı?" olasılığı. 16 gerçek kişinin normal, titrek, renkli/loş/yandan/arkadan
  // ışıklı ve konuşurken kayıtlarıyla, her kişi kendisi dışarıda bırakılarak sınandı: 0,9 üstünde %99, 0,8-0,9'da %94 doğru.
  const TRUST = { strength: 3.1615, share: 5.6955, agree: 1.3552, rival: -0.5379, length: 1.7944, base: 0.463 };
  function joint(wave, color) {
    const share = (x) => {
      const y = x.slice(); center(y);
      const p = spectrum(y).map((v, k) => v * (MIN_BPM + k * STEP_BPM) ** 0.75), sum = p.reduce((a, b) => a + b, 0);
      return sum > 0 ? p.map((v) => v / sum) : p.fill(1 / p.length);
    };
    const m = share(wave), c = share(color), n = m.length;
    let top = 0, near = 0, agree = 0, rival = 0;
    for (let k = 1; k < n; k++) if (m[k] > m[top]) top = k;
    for (let k = 0; k < n; k++) {
      const d = Math.abs(k - top) * STEP_BPM;
      if (d <= 6) { near += m[k]; agree += c[k]; }
      if (d > 10) rival = Math.max(rival, m[k]);
    }
    const sd = Math.sqrt(center(wave.slice()));
    const z = TRUST.strength * Math.log(sd + 1e-6) + TRUST.share * near + TRUST.agree * Math.log(agree + 0.03)
      + TRUST.rival * rival / m[top] + TRUST.length * wave.length / (LOOK_S * FS) + TRUST.base;
    const trust = 1 / (1 + Math.exp(-z));
    const bump = m.map((_, k) => Math.exp(-0.5 * ((k - top) * STEP_BPM / 3) ** 2)), sum = bump.reduce((a, b) => a + b, 0);
    return m.map((_, k) => Math.log(1 - trust + trust * n * bump[k] / sum) + 0.3 * Math.log(c[k] * n + 0.5));
  }

  // Yüz modunun nabız takibi. Nabız bir anda zıplamaz: her saniyenin kanıtı öncekilerin üstüne eklenir.
  // quality = "nabız, gösterilen sayının ±5'inde" olasılığı. Saniyede bir çağrılır.
  class Follower {
    constructor() { this.p = null; this.sure = 0; this.bpm = null; this.quality = 0; this.guess = 0; this.held = false; }
    update(est) {
      if (!est) return null;
      const n = est.likelihood.length, first = !this.p;
      const before = first
        ? Float64Array.from({ length: n }, (_, k) => Math.exp(-0.5 * ((MIN_BPM + k * STEP_BPM - 80) / 30) ** 2))
        : this.p;
      const top = est.likelihood.reduce((a, b) => Math.max(a, b)), w = first ? 1 : 1 / LOOK_S;
      let sum = 0;
      this.p = est.likelihood.map((l, k) => {
        let v = 0; // saniyede ~1 atım değişebilir; çok küçük ihtimalle bambaşka bir yere geçer
        for (let d = -8; d <= 8; d++) if (k + d >= 0 && k + d < n) v += before[k + d] * Math.exp(-0.5 * (d * STEP_BPM) ** 2) / 5.013;
        return (v * (1 - 1e-3) + 1e-3 / n) * Math.exp(w * (l - top));
      });
      for (const v of this.p) sum += v;
      this.p = this.p.map((v) => v / sum);
      let best = 0, bpm = 0;
      for (let k = 0; k < n; k++) {
        let mass = 0, mean = 0;
        for (let j = Math.max(0, k - 10); j <= Math.min(n - 1, k + 10); j++) { mass += this.p[j]; mean += this.p[j] * (MIN_BPM + j * STEP_BPM); }
        if (mass > best) { best = mass; bpm = mean / mass; }
      }
      this.quality = best;
      this.guess = bpm; // yalnız tanı satırı için: henüz doğrulanmamış aday
      this.sure = best >= SURE ? this.sure + 1 : 0;
      if (this.sure >= 3 || (this.bpm !== null && best >= SURE - 0.25)) this.bpm = bpm;
      else this.bpm = null;
      this.held = this.bpm !== null && !this.sure;
      return this.bpm;
    }
  }

  // samples: [{t (sn), c: [r,g,b, r,g,b, …] bölge bölge, m: [konum x, y, boy, arka plan r, g, b] ve h: nabız modelinin değeri (yüz), ok}], mode: 'face' | 'finger'
  // yüz    → {likelihood, wave (FS hızında), t0}; sayıyı Follower çıkarır
  // parmak → {bpm, quality 0..1, clean (eşiği geçti mi), wave (FS hızında), t0} | null (yeterli temiz veri yok)
  function analyze(samples, mode = 'face') {
    if (samples.length < 2) return null;
    const end = samples[samples.length - 1].t;
    const recent = samples.filter((s) => s.t >= end - WINDOW_S);
    if (recent.length < 2) return null;
    const data = resample(recent);
    const seconds = data.ok.reduce((a, b) => a + b, 0) / FS;
    if (seconds < (mode === 'face' ? MIN_FACE_S : MIN_S) - 0.1) return null;

    if (mode === 'face') {
      const sig = detrend(combine(data, PIECE.face, facePiece, true));
      const model = modelWave(recent);
      if (!model) return { likelihood: likelihood(sig), wave: bandpass(sig), t0: recent[0].t };
      return { likelihood: joint(model.sig, sig.slice(-LOOK_S * FS)), wave: bandpass(model.sig), t0: model.t0 };
    }
    let best;
    // Flaş altında kırmızı kanal doyabilir; hangi renk daha temizse onu kullan.
    for (const color of [0, 1, 2]) {
      const e = estimate(combine(data, PIECE.finger, (ch, s, L, p) => fingerPiece(ch, s, L, p, color), false));
      if (!best || e.quality > best.quality) best = e;
    }
    return { bpm: best.bpm, quality: best.quality, clean: best.quality >= minQuality(seconds), wave: bandpass(best.sig), t0: recent[0].t };
  }

  // Gürültünün de her zaman bir tepesi vardır; sayı ancak art arda gelen tahminler temiz ve
  // birbiriyle tutarlıysa kabul edilir. Kabul edilen sayı kısa bozulmalarda ekranda tutulur.
  // Saniyede bir çağrılır.
  class Stabilizer {
    constructor() { this.last = []; this.bpm = null; this.age = 0; }
    update(est) {
      this.last.push(est && est.clean ? est.bpm : null);
      if (this.last.length > 5) this.last.shift();
      const good = this.last.filter((v) => v !== null);
      const mid = good.length ? median(good) : 0;
      const near = good.filter((v) => Math.abs(v - mid) <= 4);
      if (near.length >= NEED) {
        this.bpm = near.reduce((a, b) => a + b, 0) / near.length;
        this.age = 0;
      } else if (this.bpm !== null && ++this.age > HOLD_S) this.bpm = null;
      return this.bpm;
    }
    get held() { return this.age > 0; }
  }

  window.Pulse = { FS, WINDOW_S, MIN_S, MIN_FACE_S, analyze, isSkin, Stabilizer, Follower };
})();
