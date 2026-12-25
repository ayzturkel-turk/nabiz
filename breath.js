// Nefes: soluk alırken göğüs ve omuzlar kalkar. Yüzün altındaki bölge küçük parçalara ayrılır, her parçanın
// birkaç saniye önceki bir ana kareye göre dikey kayması ölçülür. Kamera sallanınca göğsün tamamı kayar: bölge önce
// göğsü takip ederek onunla birlikte taşınır, sonra parçaların ortak kayması çıkarılır; geriye göğsün kendi hareketi kalır. Ayarlar 16 gerçek kişinin videosunda, parmaktan alınan nabız
// kaydındaki nefes izine karşı seçildi (araclar/README.md).
(function () {
  'use strict';
  const W = 112, H = 48, COLS = 8, ROWS = 4;  // bölge: genişliği 2,8, yüksekliği 1,2 yüz boyu
  const STEP_S = 0.06;       // saniyede ~15 kare yeter
  const KEY_S = 4;           // ana kare bu kadar sürede bir yenilenir
  const WINDOW_S = 25, FIRST_S = 15;
  const FS = 5;              // analiz hızı (Hz)
  const MIN = 9, MAX = 40, STEP = 0.25;
  const SURE = 0.35;         // enerjinin bu kadarı tek bir nefes hızında toplanmalı

  class Breath {
    constructor() {
      this.canvas = document.createElement('canvas');
      this.canvas.width = W; this.canvas.height = H;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
      this.reset();
    }
    reset() {
      this.rows = []; this.key = this.box = this.at = null;
      this.seen = 0;
      this.sum = new Float64Array(COLS * ROWS);  // ana kareye kadar birikmiş kayma
      this.last = []; this.rate = null; this.age = 0; this.quality = 0;
    }

    // source: video, vw×vh: boyu, face: {x, y, h} yüzün merkezi ve boyu (video pikseli), t: sn
    push(source, vw, vh, face, t) {
      if (this.at !== null && t - this.at < STEP_S) return;
      if (this.at !== null && t - this.at > 1) this.reset();
      this.at = t;
      const b = this.box, k = 2.8 * face.h / W;
      if (!b || Math.abs(Math.log(face.h / b.h)) > 0.2) { this.box = { x: face.x, y: face.y, h: face.h }; this.key = null; }
      else { // önce yüz kadar taşı (kaba), kalan fark aşağıda göğsün kendisinden bulunur
        b.x += face.x - this.face.x; b.y += face.y - this.face.y;
        if (Math.hypot(face.x - b.x, face.y - b.y) > 0.2 * b.h) { b.x = face.x; b.y = face.y; this.key = null; }
      }
      this.face = { ...face };
      let g = this.grab(source, vw, vh);
      if (!g) { this.key = null; this.seen = 0; return; }
      if (this.key) {
        for (let n = 0; n < 3; n++) {
          const [u, v] = shift(this.key.g, g, 0, 0, W, H, 0, 0);
          this.box.x += u * k; this.box.y += v * k;
          g = this.grab(source, vw, vh) || g;
          if (Math.abs(u) + Math.abs(v) < 0.1) break;
        }
      }
      const bw = W / COLS, bh = H / ROWS, ok = Uint8Array.from(this.inside), now = Float64Array.from(this.sum);
      this.seen = ok.reduce((s, v) => s + v, 0);
      if (this.key) for (let q = 0; q < ok.length; q++) {
        if (!ok[q] || !this.key.ok[q]) continue;
        const d = this.key.d[q] = shift(this.key.g, g, q % COLS * bw, (q / COLS | 0) * bh, bw, bh, ...this.key.d[q]);
        now[q] += d[1];
      }
      this.rows.push({ t, v: Float32Array.from(now), ok });
      if (!this.key || t - this.key.t > KEY_S) { this.key = { t, g, ok, d: Array.from(ok, () => [0, 0]) }; this.sum = now; }
      while (this.rows[0].t < t - WINDOW_S) this.rows.shift();
    }

    // Yüzün altındaki bölgenin W×H gri görüntüsü; videonun dışında kalan parçalar inside'da 0
    grab(source, vw, vh) {
      const { x, y, h } = this.box, k = 2.8 * h / W, x0 = x - 1.4 * h, y0 = y + 0.55 * h;
      const sx = Math.max(0, x0), sy = Math.max(0, y0), ex = Math.min(vw, x0 + 2.8 * h), ey = Math.min(vh, y0 + 1.2 * h);
      if (ex - sx < h || ey - sy < 0.3 * h) return null;
      this.inside = Array.from({ length: COLS * ROWS }, (_, q) => {
        const i = q % COLS, j = q / COLS | 0;
        return +(x0 + i * 0.35 * h >= 0 && x0 + (i + 1) * 0.35 * h <= vw && y0 + (j + 1) * 0.3 * h <= vh);
      });
      this.ctx.fillRect(0, 0, W, H);
      this.ctx.drawImage(source, sx, sy, ex - sx, ey - sy, (sx - x0) / k, (sy - y0) / k, (ex - sx) / k, (ey - sy) / k);
      const d = this.ctx.getImageData(0, 0, W, H).data, g = new Float32Array(W * H);
      for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
      return g;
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

  // Bir parçanın p karesinden g karesine kayması [x, y] (Lucas-Kanade). (dx, dy): başlangıç tahmini.
  // Işık değişimi kayma sanılmasın diye iki parçanın ortalama farkı çıkarılır.
  function shift(p, g, x0, y0, w, h, dx, dy) {
    const fx = Math.floor(dx), fy = Math.floor(dy), a = dx - fx, b = dy - fy;
    const xa = Math.max(1, x0, 1 - fx), xb = Math.min(W - 1, x0 + w, W - 2 - fx), ya = Math.max(1, y0, 1 - fy), yb = Math.min(H - 1, y0 + h, H - 2 - fy);
    let A = 0, B = 0, C = 0, u = 0, v = 0, sx = 0, sy = 0, sd = 0, n = 0;
    for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
      const i = y * W + x, j = i + fy * W + fx;
      const d = (g[j] * (1 - a) + g[j + 1] * a) * (1 - b) + (g[j + W] * (1 - a) + g[j + W + 1] * a) * b - p[i];
      const gx = (p[i + 1] - p[i - 1]) / 2, gy = (p[i + W] - p[i - W]) / 2;
      A += gx * gx; B += gx * gy; C += gy * gy; u -= gx * d; v -= gy * d; sx += gx; sy += gy; sd += d; n++;
    }
    if (n < 40) return [dx, dy];
    A += 0.3 * n - sx * sx / n; B -= sx * sy / n; C += 0.3 * n - sy * sy / n; u += sx * sd / n; v += sy * sd / n;
    const z = A * C - B * B, clip = (q) => Math.max(-2, Math.min(2, q));
    return [dx + clip((C * u - B * v) / z), dy + clip((A * v - B * u) / z)];
  }

  // rows: [{t, v: her parçanın birikmiş kayması, ok}] → {rate, quality} | null
  function analyze(rows) {
    if (rows.length < 2 || rows[rows.length - 1].t - rows[0].t < FIRST_S - 0.2) return null;
    const n = Math.floor((rows[rows.length - 1].t - rows[0].t) * FS), size = rows[0].v.length;
    const use = [];
    for (let q = 0; q < size; q++) if (rows.reduce((s, r) => s + r.ok[q], 0) > 0.95 * rows.length) use.push(q);
    if (use.length < 8) return null; // göğsün çok azı görünüyorsa sonuç güvenilmez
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
