// Nabız çekirdeği: yüzün/parmağın bölgelerinden gelen R,G,B serilerinden nabız çıkarır.
// Yüz modu:    POS (Wang ve ark., 2017, "Algorithmic Principles of Remote PPG"), bölge bölge;
//              hareketle açıklanabilen kısım çıkarılır, gürültülü bölgeler az sayılır.
// Parmak modu: flaşla aydınlanan parmaktan dönen ışığın parlaklık değişimi.
(function () {
  'use strict';

  const FS = 30;            // yeniden örnekleme hızı (Hz)
  const WINDOW_S = 18;      // analiz penceresi (sn)
  const MIN_S = 8;          // ilk tahmin için gereken temiz süre (sn)
  const MIN_BPM = 42;
  const MAX_BPM = 180;
  const STEP_BPM = 0.5;
  // Kabul eşiği: az veride rastgele tepeler daha sık çıkar, o yüzden eşik yüksek başlar.
  // Değerler 400 yapay parmak oturumunda seçildi: nabız yokken sayı çıkma oranı yaklaşık %1.
  const minQuality = (seconds) => 0.55 + 0.1 * Math.max(0, 15 - seconds) / 7;
  const NEED = 3;           // son 5 tahminden kaçı uyuşmalı
  const HOLD_S = 6;         // kabul edilen sayı bozulmada kaç sn ekranda kalır

  // Sinyal kısa pencerelerde ayrı ayrı temizlenir. Yüzde ışık çabuk değiştiği için pencere kısa;
  // parmakta daha kısası yavaş nabzın ana dalgasını kırpıyor.
  const PIECE = { face: Math.round(1.6 * FS), finger: Math.round(2 * FS) };
  const HOP = 3;

  // Kamera kareleri düzensiz aralıklarla gelir; sabit hıza çevir. ok: o anda gerçek veri var mı?
  function resample(samples) {
    const t0 = samples[0].t, width = samples[0].c.length;
    const n = Math.floor((samples[samples.length - 1].t - t0) * FS) + 1;
    const ch = Array.from({ length: width }, () => new Float64Array(n));
    const move = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
    const ok = new Uint8Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const t = t0 + i / FS;
      while (j < samples.length - 2 && samples[j + 1].t < t) j++;
      const p = samples[j], q = samples[j + 1];
      const k = Math.min(1, Math.max(0, (t - p.t) / (q.t - p.t || 1)));
      ok[i] = p.ok !== false && q.ok !== false && q.t - p.t < 0.3 ? 1 : 0;
      for (let c = 0; c < width; c++) ch[c][i] = p.c[c] + (q.c[c] - p.c[c]) * k;
      if (p.m) for (let c = 0; c < 3; c++) move[c][i] = p.m[c] + (q.m[c] - p.m[c]) * k;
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

  function motionBasis(move, s, L) {
    const basis = [];
    for (const m of move) {
      const b = m.slice(s, s + L);
      center(b);
      remove(b, basis);
      let e = 0;
      for (let i = 0; i < L; i++) e += b[i] * b[i];
      if (e < 1e-6 * L) continue;
      for (let i = 0; i < L; i++) b[i] /= Math.sqrt(e);
      basis.push(b);
    }
    return basis;
  }

  // Yüz: bir bölgenin bu penceredeki kan hacmi sinyali (POS). Cilt değilse null.
  function facePiece(ch, s, L, patch, all) {
    const r = ch[patch * 3], g = ch[patch * 3 + 1], b = ch[patch * 3 + 2];
    let mr = 0, mg = 0, mb = 0;
    for (let i = s; i < s + L; i++) { mr += r[i]; mg += g[i]; mb += b[i]; }
    mr /= L; mg /= L; mb /= L;
    if (Math.min(mr, mg, mb) < 4 || (!all && !isSkin(mr, mg, mb))) return null;
    const x = new Float64Array(L), y = new Float64Array(L);
    for (let i = 0; i < L; i++) {
      const R = r[s + i] / mr, G = g[s + i] / mg, B = b[s + i] / mb;
      x[i] = G - B;
      y[i] = G + B - 2 * R;
    }
    const vx = center(x), vy = center(y), alpha = vy > 0 ? Math.sqrt(vx / vy) : 0;
    for (let i = 0; i < L; i++) x[i] += alpha * y[i];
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

  // drifting: sinyalde yavaş kayma varsa (parmak basıncı) enerjisi frekansın karesiyle
  // azalır ve bandın altında sahte tepe yapar; f³ ile çarpmak bunu bastırır.
  function estimate(sig, drifting = false) {
    const power = spectrum(sig);
    let peak = 0, total = 0;
    for (let k = 0; k < power.length; k++) {
      if (drifting) power[k] *= ((MIN_BPM + k * STEP_BPM) / 100) ** 3;
      total += power[k];
      if (power[k] > power[peak]) peak = k;
    }
    // f³ harmonikleri de büyütür: yarı frekansta belirgin tepe varsa asıl nabız odur.
    if (drifting) {
      const mid = Math.round(((MIN_BPM + peak * STEP_BPM) / 2 - MIN_BPM) / STEP_BPM);
      let sub = Math.max(1, mid - 5);
      for (let k = sub; k <= mid + 5; k++) if (power[k] > power[sub]) sub = k;
      const isPeak = power[sub] > power[sub - 1] && power[sub] > power[sub + 1];
      if (mid > 0 && isPeak && power[sub] > 0.2 * power[peak]) peak = sub;
    }
    // Tepe bandın en ucundaysa bu nabız değil, bant dışından sızan yavaş harekettir.
    if (!(total > 1e-12) || peak === 0 || peak === power.length - 1) {
      return { bpm: 0, quality: 0, sig };
    }
    const a = power[peak - 1], c = power[peak + 1];
    const bpm = MIN_BPM + STEP_BPM * (peak + 0.5 * (a - c) / (a - 2 * power[peak] + c || 1));

    // Kalite: enerjinin ne kadarı tepede ve ilk harmoniğinde toplanmış?
    // (Nabız solukla birkaç atım oynar, tepe o kadar genişler.)
    const half = Math.max(6, 1.5 * 60 * FS / sig.length);
    let near = 0;
    for (let k = 0; k < power.length; k++) {
      const f = MIN_BPM + k * STEP_BPM;
      if (Math.abs(f - bpm) <= half || Math.abs(f - 2 * bpm) <= half) near += power[k];
    }
    return { bpm, quality: near / total, sig };
  }

  // samples: [{t (sn), c: [r,g,b, r,g,b, …] bölge bölge, m: [dx,dy,ölçek] (yüz), ok}], mode: 'face' | 'finger'
  // → {bpm, quality 0..1, clean (eşiği geçti mi), wave (FS hızında), t0} | null (yeterli temiz veri yok)
  function analyze(samples, mode = 'face') {
    if (samples.length < 2) return null;
    const end = samples[samples.length - 1].t;
    const recent = samples.filter((s) => s.t >= end - WINDOW_S);
    if (recent.length < 2) return null;
    const data = resample(recent);
    const seconds = data.ok.reduce((a, b) => a + b, 0) / FS;
    if (seconds < MIN_S - 0.1) return null;

    let best;
    if (mode === 'face') {
      // Beyaz dengesi şaşmışsa hiçbir bölge "cilt" görünmeyebilir; o zaman hepsini kullan.
      const last = recent[recent.length - 1].c;
      let skin = 0;
      for (let i = 0; i < last.length; i += 3) if (isSkin(last[i], last[i + 1], last[i + 2])) skin++;
      const all = skin < Math.min(4, last.length / 3);
      best = estimate(combine(data, PIECE.face, (ch, s, L, p) => facePiece(ch, s, L, p, all), true));
    } else {
      // Flaş altında kırmızı kanal doyabilir; hangi renk daha temizse onu kullan.
      for (const color of [0, 1, 2]) {
        const e = estimate(combine(data, PIECE.finger, (ch, s, L, p) => fingerPiece(ch, s, L, p, color), false), true);
        if (!best || e.quality > best.quality) best = e;
      }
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

  window.Pulse = { FS, WINDOW_S, MIN_S, analyze, isSkin, Stabilizer };
})();
