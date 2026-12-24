// Nabız çekirdeği: kameradan gelen ortalama R,G,B serisinden nabız çıkarır.
// Yüz modu:    POS (Wang ve ark., 2017, "Algorithmic Principles of Remote PPG").
// Parmak modu: flaşla aydınlanan parmaktan dönen ışığın parlaklık değişimi.
(function () {
  'use strict';

  const FS = 30;            // yeniden örnekleme hızı (Hz)
  const WINDOW_S = 15;      // analiz penceresi (sn)
  const MIN_S = 10;         // ilk tahmin için gereken süre (sn)
  const MIN_BPM = 42;
  const MAX_BPM = 180;
  const STEP_BPM = 0.5;
  const MIN_QUALITY = 0.55; // bunun altındaki tahminler gösterilmez

  // Kamera kareleri düzensiz aralıklarla gelir; sabit hıza çevir.
  function resample(samples) {
    const t0 = samples[0].t;
    const n = Math.floor((samples[samples.length - 1].t - t0) * FS) + 1;
    const r = new Float64Array(n), g = new Float64Array(n), b = new Float64Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const t = t0 + i / FS;
      while (j < samples.length - 2 && samples[j + 1].t < t) j++;
      const p = samples[j], q = samples[j + 1];
      const k = Math.min(1, Math.max(0, (t - p.t) / (q.t - p.t || 1)));
      r[i] = p.r + (q.r - p.r) * k;
      g[i] = p.g + (q.g - p.g) * k;
      b[i] = p.b + (q.b - p.b) * k;
    }
    return { r, g, b, n };
  }

  // Yüz: ışık değişimini bastırıp kan hacmi sinyalini öne çıkaran izdüşüm.
  function pos({ r, g, b, n }) {
    const L = Math.round(1.6 * FS);
    const out = new Float64Array(n);
    const x = new Float64Array(L), y = new Float64Array(L);
    for (let s = 0; s + L <= n; s++) {
      let mr = 0, mg = 0, mb = 0;
      for (let i = s; i < s + L; i++) { mr += r[i]; mg += g[i]; mb += b[i]; }
      mr /= L; mg /= L; mb /= L;
      if (mr <= 0 || mg <= 0 || mb <= 0) continue;
      let mx = 0, my = 0;
      for (let i = 0; i < L; i++) {
        const R = r[s + i] / mr, G = g[s + i] / mg, B = b[s + i] / mb;
        x[i] = G - B;
        y[i] = G + B - 2 * R;
        mx += x[i]; my += y[i];
      }
      mx /= L; my /= L;
      let vx = 0, vy = 0;
      for (let i = 0; i < L; i++) { vx += (x[i] - mx) ** 2; vy += (y[i] - my) ** 2; }
      const alpha = vy > 0 ? Math.sqrt(vx / vy) : 0;
      for (let i = 0; i < L; i++) out[s + i] += (x[i] - mx) + alpha * (y[i] - my);
    }
    return out;
  }

  // Parmak: tek kanalın logaritmasından yavaş değişimi (1,5 sn'lik ortalama) çıkar.
  function absorption(ch) {
    const n = ch.length, half = Math.round(0.75 * FS);
    const log = Float64Array.from(ch, (v) => -Math.log(Math.max(v, 0.5)));
    const sum = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + log[i];
    return log.map((v, i) => {
      const a = Math.max(0, i - half), b = Math.min(n, i + half + 1);
      return v - (sum[b] - sum[a]) / (b - a);
    });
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
  // azalır ve bandın altında sahte tepe yapar; f² ile çarpmak bunu düzler.
  function estimate(sig, drifting = false) {
    const power = spectrum(sig);
    let peak = 0, total = 0;
    for (let k = 0; k < power.length; k++) {
      if (drifting) power[k] *= ((MIN_BPM + k * STEP_BPM) / 100) ** 2;
      total += power[k];
      if (power[k] > power[peak]) peak = k;
    }
    // f² harmonikleri de büyütür: yarı frekansta belirgin tepe varsa asıl nabız odur.
    if (drifting) {
      const mid = Math.round(((MIN_BPM + peak * STEP_BPM) / 2 - MIN_BPM) / STEP_BPM);
      let sub = Math.max(1, mid - 8);
      for (let k = sub; k <= mid + 8; k++) if (power[k] > power[sub]) sub = k;
      if (mid > 0 && power[sub] > 0.15 * power[peak]) peak = sub;
    }
    // Tepe bandın en ucundaysa bu nabız değil, bant dışından sızan yavaş harekettir.
    if (!(total > 1e-12) || peak === 0 || peak === power.length - 1) {
      return { bpm: 0, quality: 0, sig };
    }
    const a = power[peak - 1], c = power[peak + 1];
    const bpm = MIN_BPM + STEP_BPM * (peak + 0.5 * (a - c) / (a - 2 * power[peak] + c || 1));

    // Kalite: enerjinin ne kadarı tepede ve ilk harmoniğinde toplanmış?
    const half = 1.5 * 60 * FS / sig.length;
    let near = 0;
    for (let k = 0; k < power.length; k++) {
      const f = MIN_BPM + k * STEP_BPM;
      if (Math.abs(f - bpm) <= half || Math.abs(f - 2 * bpm) <= half) near += power[k];
    }
    return { bpm, quality: near / total, sig };
  }

  // samples: [{t (sn), r, g, b}], mode: 'face' | 'finger'
  // → {bpm, quality 0..1, wave (FS hızında), t0} | null (süre yetersiz)
  function analyze(samples, mode = 'face') {
    if (samples.length < 2) return null;
    const end = samples[samples.length - 1].t;
    const recent = samples.filter((s) => s.t >= end - WINDOW_S);
    const t0 = recent[0].t;
    if (end - t0 < MIN_S - 0.1) return null;

    const rgb = resample(recent);
    let best;
    if (mode === 'face') {
      best = estimate(pos(rgb));
    } else {
      // Flaş altında kırmızı kanal doyabilir; hangi kanal daha temizse onu kullan.
      const red = estimate(absorption(rgb.r), true), green = estimate(absorption(rgb.g), true);
      best = red.quality >= green.quality ? red : green;
    }
    return { bpm: best.bpm, quality: best.quality, wave: bandpass(best.sig), t0 };
  }

  // Gürültünün de her zaman bir tepesi vardır. Sayıyı ancak art arda gelen
  // tahminler hem temiz hem birbiriyle tutarlıysa göster. Saniyede bir çağrılır.
  class Stabilizer {
    constructor() { this.last = []; }
    update(est, still = true) {
      this.last.push(est && still && est.quality >= MIN_QUALITY ? est.bpm : null);
      if (this.last.length > 5) this.last.shift();
      const good = this.last.filter((v) => v !== null).sort((a, b) => a - b);
      if (good.length < 4 || good[good.length - 1] - good[0] > 6) return null;
      return (good[(good.length - 1) >> 1] + good[good.length >> 1]) / 2;
    }
  }

  window.Pulse = { FS, WINDOW_S, MIN_S, MIN_QUALITY, analyze, Stabilizer };
})();
