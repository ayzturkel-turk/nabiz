// Nefes: soluk alırken göğüs ve omuzlar kalkar. Yüzün altındaki bölge küçük parçalara ayrılır, her parçanın
// kareden kareye dikey kayması ölçülür. Kamera sallanınca parçaların hepsi birlikte kayar; bu ortak kayma çıkarılır,
// geriye göğsün kendi hareketi kalır. Ayarlar 16 gerçek kişinin videosunda, parmaktan alınan nabız
// kaydındaki nefes izine karşı seçildi (araclar/README.md).
(function () {
  'use strict';
  const W = 112, H = 48, COLS = 8, ROWS = 4;  // bölge: genişliği 2,8, yüksekliği 1,2 yüz boyu
  const STEP_S = 0.06;       // saniyede ~15 kare yeter
  const WINDOW_S = 25, FIRST_S = 15;
  const FS = 5;              // analiz hızı (Hz)
  const MIN = 9, MAX = 40, STEP = 0.25;
  const SURE = 0.45;         // enerjinin bu kadarı tek bir nefes hızında toplanmalı

  class Breath {
    constructor() {
      this.canvas = document.createElement('canvas');
      this.canvas.width = W; this.canvas.height = H;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
      this.reset();
    }
    reset() {
      this.rows = []; this.prev = this.box = this.at = null;
      this.sum = new Float64Array(COLS * ROWS);
      this.last = []; this.rate = null; this.age = 0; this.quality = 0;
    }

    // source: video, vw×vh: boyu, face: {x, y, h} yüzün merkezi ve boyu (video pikseli), t: sn
    push(source, vw, vh, face, t) {
      if (this.at !== null && t - this.at < STEP_S) return;
      if (this.at !== null && t - this.at > 1) this.reset();
      this.at = t;
      // Bölge yüzle birlikte her karede kaymasın; yüz belirgin yer değiştirince taşınır
      const b = this.box;
      if (!b || Math.hypot(face.x - b.x, face.y - b.y) > 0.25 * b.h || Math.abs(Math.log(face.h / b.h)) > 0.2) { this.box = { ...face }; this.prev = null; }
      const { x, y, h } = this.box, k = 2.8 * h / W, x0 = x - 1.4 * h, y0 = y + 0.55 * h;
      // Videonun dışında kalan parçalar kullanılmaz
      const inside = (i, j) => x0 + i * 0.35 * h >= 0 && x0 + (i + 1) * 0.35 * h <= vw && y0 + (j + 1) * 0.3 * h <= vh;
      this.ctx.fillRect(0, 0, W, H);
      const sx = Math.max(0, x0), sy = Math.max(0, y0), ex = Math.min(vw, x0 + 2.8 * h), ey = Math.min(vh, y0 + 1.2 * h);
      if (ex - sx < h || ey - sy < 0.3 * h) { this.prev = null; this.seen = 0; return; }
      this.ctx.drawImage(source, sx, sy, ex - sx, ey - sy, (sx - x0) / k, (sy - y0) / k, (ex - sx) / k, (ey - sy) / k);
      const d = this.ctx.getImageData(0, 0, W, H).data, g = new Float32Array(W * H);
      for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
      const p = this.prev, ok = new Uint8Array(COLS * ROWS), bw = W / COLS, bh = H / ROWS;
      this.seen = 0;
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
        const q = j * COLS + i;
        if (!inside(i, j)) continue;
        ok[q] = 1; this.seen++;
        if (p) this.sum[q] += shift(p, g, i * bw, j * bh, bw, bh);
      }
      this.prev = g;
      this.rows.push({ t, v: Float32Array.from(this.sum), ok });
      while (this.rows[0].t < t - WINDOW_S) this.rows.shift();
    }

    get seconds() { return this.rows.length ? this.rows[this.rows.length - 1].t - this.rows[0].t : 0; }

    // Saniyede bir çağrılır → nefes/dk | null
    update() {
      const e = analyze(this.rows);
      this.quality = e ? e.quality : 0;
      this.last.push(e && e.quality >= SURE ? e.rate : null);
      if (this.last.length > 5) this.last.shift();
      const good = this.last.filter((v) => v !== null).sort((a, b) => a - b), mid = good[good.length >> 1];
      const near = good.filter((v) => Math.abs(v - mid) <= 2);
      if (near.length >= 3) { this.rate = near.reduce((a, b) => a + b, 0) / near.length; this.age = 0; }
      else if (this.rate !== null && ++this.age > 6) this.rate = null;
      return this.rate;
    }
  }

  // Bir parçanın iki kare arasındaki dikey kayması (Lucas-Kanade; yatay kayma da birlikte çözülür)
  function shift(p, g, x0, y0, w, h) {
    let a = 0.3 * w * h, b = 0, c = a, u = 0, v = 0;
    for (let y = Math.max(1, y0); y < Math.min(H - 1, y0 + h); y++) for (let x = Math.max(1, x0); x < Math.min(W - 1, x0 + w); x++) {
      const i = y * W + x;
      const gx = (p[i + 1] - p[i - 1] + g[i + 1] - g[i - 1]) / 4, gy = (p[i + W] - p[i - W] + g[i + W] - g[i - W]) / 4, d = g[i] - p[i];
      a += gx * gx; b += gx * gy; c += gy * gy; u -= gx * d; v -= gy * d;
    }
    return (a * v - b * u) / (a * c - b * b);
  }

  // rows: [{t, v: her parçanın birikmiş kayması, ok}] → {rate, quality} | null
  function analyze(rows) {
    if (rows.length < 2 || rows[rows.length - 1].t - rows[0].t < FIRST_S - 0.2) return null;
    const n = Math.floor((rows[rows.length - 1].t - rows[0].t) * FS), size = rows[0].v.length;
    const use = [];
    for (let q = 0; q < size; q++) if (rows.reduce((s, r) => s + r.ok[q], 0) > 0.95 * rows.length) use.push(q);
    if (use.length < 4) return null;
    const X = use.map(() => new Float64Array(n));
    for (let i = 0, j = 0; i < n; i++) { // her 0,2 sn'nin ortalaması; o arada kare yoksa sonraki kare
      const to = rows[0].t + (i + 1) / FS, v = new Float64Array(use.length);
      let m = 0;
      do { use.forEach((q, k) => { v[k] += rows[j].v[q]; }); m++; j++; } while (j < rows.length && rows[j].t < to);
      j = Math.min(j, rows.length - 1);
      const mid = v.slice().sort()[use.length >> 1]; // ortak kayma: kameranın ya da gövdenin tamamının hareketi
      for (let k = 0; k < use.length; k++) X[k][i] = (v[k] - mid) / m;
    }
    const total = new Float64Array(Math.round((MAX - MIN) / STEP) + 1);
    for (const x of X) {
      const p = spectrum(x), sum = p.reduce((s, v) => s + v, 0);
      if (!(sum > 0)) continue;
      const w = peak(p).quality ** 2 / sum;
      for (let k = 0; k < p.length; k++) total[k] += w * p[k];
    }
    return total.some((v) => v > 0) ? peak(total) : null;
  }

  function peak(p) {
    let top = 0, sum = 0, near = 0;
    for (let k = 0; k < p.length; k++) { sum += p[k]; if (p[k] > p[top]) top = k; }
    for (let k = Math.max(0, top - 6); k <= Math.min(p.length - 1, top + 6); k++) near += p[k];
    return { rate: MIN + top * STEP, quality: top === 0 || top === p.length - 1 ? 0 : near / sum }; // bandın ucundaki tepe nefes değil, dışarıdan sızan harekettir
  }

  // Doğrusal kayması çıkarılmış, Hann pencereli güç spektrumu; yavaş salınımlar baskın olmasın diye frekansla ağırlıklı
  function spectrum(x) {
    const n = x.length, c = (n - 1) / 2;
    let m = 0, s = 0, ss = 0;
    for (let i = 0; i < n; i++) { m += x[i] / n; s += (i - c) * x[i]; ss += (i - c) ** 2; }
    const y = x.map((v, i) => (v - m - s / ss * (i - c)) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1))));
    return Float64Array.from({ length: Math.round((MAX - MIN) / STEP) + 1 }, (_, k) => {
      const f = MIN + k * STEP, w = 2 * Math.cos(2 * Math.PI * f / 60 / FS);
      let a = 0, b = 0;
      for (let i = 0; i < n; i++) { const v = y[i] + w * a - b; b = a; a = v; }
      return (a * a + b * b - w * a * b) * f ** 1.5;
    });
  }

  window.Breath = Breath;
  Breath.analyze = analyze;
  Breath.FIRST_S = FIRST_S;
})();
