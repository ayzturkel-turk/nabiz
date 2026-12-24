// Kamera karesinden bölge renkleri çıkarır. Yüz modunda bölgeler, yüz modelinin bulduğu alın, yanak,
// burun ve çene noktalarına oturur. Model yüklenemezse yedek yöntem: oval içindeki parlaklık deseni kareden kareye takip edilir (Lucas-Kanade: kayma + ölçek + ışık).
(function () {
  'use strict';

  // Yüz modelindeki cilt noktaları: alın, sol yanak, sağ yanak, burun, çene (göz ve ağız yok)
  const SKIN = [10, 151, 9, 108, 337, 69, 299, 67, 297, 104, 333, 50, 101, 118, 117, 123, 205, 187, 147, 36, 207,
    280, 330, 347, 346, 352, 425, 411, 376, 266, 427, 4, 5, 195, 199, 200, 175, 172, 397];
  const OUTLINE = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
    176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

  // Yedek yöntem ve parmak için bölge merkezleri, ovalin yarıçapına göre (-1..1)
  const GRID = [];
  for (const v of [-0.62, -0.38, -0.14, 0.1, 0.34, 0.6]) {
    for (const u of [-0.6, -0.2, 0.2, 0.6]) if (u * u + v * v < 0.62) GRID.push([u, v]);
  }

  // Parmak görüntüsü zaten bulanık: merkez ve dört yan yeter, telefon da yorulmaz
  const FINGER = [[0, 0], [-0.55, 0], [0.55, 0], [0, -0.55], [0, 0.55]];

  class Sampler {
    constructor(W, H, mode, model) {
      this.W = W; this.H = H; this.mode = mode;
      this.model = mode === 'face' ? model : null;
      this.cell = mode === 'face' ? 3 : 6; // px: kare önce bu boyda hücrelere ortalanır
      this.outline = null; // modelin bulduğu yüz çizgisi
      this.grid = mode === 'face' ? GRID : FINGER;
      this.sigma = mode === 'face' ? 0.17 : 0.25; // bölge genişliği (yarıçapa göre)
      this.cw = Math.floor(W / this.cell); this.ch = Math.floor(H / this.cell);
      this.cells = new Float32Array(this.cw * this.ch * 3);
      this.lum = new Float32Array(this.cw * this.ch);
      const ry = Math.min(0.42 * H, 0.42 * W * 1.33);
      this.home = mode === 'face' ? { x: W / 2, y: H / 2, rx: ry * 0.75, ry } : { x: W / 2, y: H / 2, rx: H * 0.36, ry: H * 0.36 };
      this.oval = { ...this.home };
      this.key = null;
      this.speed = 0;
    }

    // data: RGBA, canvas: aynı kare → { c: bölge renkleri, m: yüzün konumu, boyu ve arka plan ışığı, ok, lum, share }
    read(data, canvas) {
      this.shrink(data);
      if (this.model) return this.readFace(this.model.find(canvas));
      if (this.mode === 'face') this.track();
      const o = this.oval, grid = this.grid, c = new Float32Array(grid.length * 3);
      let lum = 0, skin = 0, red = 0;
      grid.forEach(([u, v], i) => {
        this.patch(o.x + u * o.rx, o.y + v * o.ry, this.sigma * o.rx, c, i * 3);
        const r = c[i * 3], g = c[i * 3 + 1], b = c[i * 3 + 2];
        lum += (r + g + b) / 3 / grid.length;
        if (Pulse.isSkin(r, g, b)) skin++;
        if (r > 40 && r > 1.15 * Math.max(g, b)) red++;
      });
      const m = [o.x - this.home.x, o.y - this.home.y, (o.ry / this.home.ry - 1) * 100,
        this.background([[o.x - o.rx, o.y - o.ry], [o.x + o.rx, o.y + o.ry]])];
      const share = (this.mode === 'face' ? skin : red) / grid.length;
      return { c, m, ok: this.mode === 'face' || share > 0.7, lum, share };
    }

    readFace(points) {
      const c = new Float32Array(SKIN.length * 3), last = this.last;
      if (!points) {
        this.outline = this.last = null;
        return { c, m: [0, 0, 0, 0], ok: false, lum: 0, share: 0 };
      }
      const at = (i) => [points[i].x * this.W, points[i].y * this.H];
      this.outline = OUTLINE.map(at);
      const ys = this.outline.map((p) => p[1]), h = Math.max(...ys) - Math.min(...ys);
      let lum = 0;
      SKIN.forEach((i, k) => {
        this.patch(...at(i), 0.045 * h, c, k * 3);
        lum += (c[k * 3] + c[k * 3 + 1] + c[k * 3 + 2]) / 3 / SKIN.length;
      });
      const [x, y] = at(4);
      this.speed = last ? Math.hypot(x - last[0], y - last[1]) : 0;
      this.last = [x, y];
      return { c, m: [x, y, h, this.background(this.outline)], ok: true, lum, share: h / this.H };
    }

    // Yüzün iki yanındaki ve üstündeki ortak ışık (logaritma): lamba ya da pozlama değişimi burada da görülür.
    // Ortanca alınır ki arkadaki tek bir hareketli şey (saat, televizyon) ışık değişimi sanılmasın.
    background(face) {
      const { cw, ch, lum, cell } = this;
      const xs = face.map((p) => p[0] / cell), ys = face.map((p) => p[1] / cell);
      const top = Math.min(...ys), bottom = Math.max(...ys), pad = 0.12 * (bottom - top);
      const left = Math.min(...xs) - pad, right = Math.max(...xs) + pad;
      const all = [];
      for (let y = 0; y < Math.min(ch, bottom - pad); y += 2) {
        for (let x = 0; x < cw; x += 2) if (y < top - 2 * pad || x < left || x > right) all.push(lum[y * cw + x]);
      }
      all.sort((a, b) => a - b);
      const mid = all.slice(all.length * 0.3, all.length * 0.7); // ortadaki %40'ın ortalaması: ortanca kadar sağlam, daha pürüzsüz
      return mid.length ? 100 * Math.log(mid.reduce((a, b) => a + b, 0) / mid.length + 1) : 0;
    }

    shrink(data) {
      const { W, cw, ch, cells, lum, cell: CELL } = this, n = CELL * CELL;
      for (let y = 0, j = 0; y < ch; y++) for (let x = 0; x < cw; x++, j++) {
        let r = 0, g = 0, b = 0;
        for (let k = 0; k < CELL; k++) {
          for (let i = ((y * CELL + k) * W + x * CELL) * 4, e = i + CELL * 4; i < e; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
        }
        cells[j * 3] = r / n; cells[j * 3 + 1] = g / n; cells[j * 3 + 2] = b / n;
        lum[j] = (r + g + b) / n / 3;
      }
    }

    // Kenarları yumuşak (Gauss) pencereyle bölge ortalaması: piksel altı kaymada sıçrama yapmaz
    patch(px, py, sigma, out, at) {
      const { cw, ch, cells, cell: CELL } = this;
      const x = px / CELL - 0.5, y = py / CELL - 0.5, s = sigma / CELL, R = Math.ceil(2.2 * s);
      let W = 0, r = 0, g = 0, b = 0;
      for (let j = Math.max(0, Math.round(y) - R); j <= Math.min(ch - 1, Math.round(y) + R); j++) {
        for (let i = Math.max(0, Math.round(x) - R); i <= Math.min(cw - 1, Math.round(x) + R); i++) {
          const w = Math.max(0, Math.exp(-((i - x) ** 2 + (j - y) ** 2) / (2 * s * s)) - 0.09);
          const k = (j * cw + i) * 3;
          W += w; r += w * cells[k]; g += w * cells[k + 1]; b += w * cells[k + 2];
        }
      }
      if (W) { out[at] = r / W; out[at + 1] = g / W; out[at + 2] = b / W; }
    }

    at(px, py) {
      const { cw, ch, lum, cell: CELL } = this;
      const x = Math.min(cw - 1.001, Math.max(0, px / CELL - 0.5)), y = Math.min(ch - 1.001, Math.max(0, py / CELL - 0.5));
      const i = x | 0, j = y | 0, a = x - i, b = y - j, k = j * cw + i;
      return (lum[k] * (1 - a) + lum[k + 1] * a) * (1 - b) + (lum[k + cw] * (1 - a) + lum[k + cw + 1] * a) * b;
    }

    // Ovalin şu anki içeriğini takip edilecek desen olarak kaydet
    remember() {
      const o = this.oval, CELL = 2 * this.cell, pts = [];
      for (let v = -0.95; v <= 0.95; v += 0.075) for (let u = -0.95; u <= 0.95; u += 0.1) {
        if (u * u + v * v > 0.9) continue;
        const x = u * o.rx, y = v * o.ry;
        const T = this.at(o.x + x, o.y + y);
        const gx = (this.at(o.x + x + CELL, o.y + y) - this.at(o.x + x - CELL, o.y + y)) / (2 * CELL);
        const gy = (this.at(o.x + x, o.y + y + CELL) - this.at(o.x + x, o.y + y - CELL)) / (2 * CELL);
        pts.push({ x, y, T, J: [gx, gy, (gx * x + gy * y) / 100, -T / 100, -1] });
      }
      this.key = { pts, base: { ...o }, p: [0, 0, 0, 0, 0] };
    }

    track() {
      if (!this.key) return this.remember();
      const { pts, base, p } = this.key;
      const before = { ...this.oval };
      let err = 0, spread = 0;
      for (let it = 0; it < 5; it++) {
        const A = Array.from({ length: 5 }, () => new Float64Array(6));
        err = 0;
        const z = 1 + p[2] / 100;
        for (const q of pts) {
          const e = this.at(base.x + p[0] + q.x * z, base.y + p[1] + q.y * z) - q.T * (1 + p[3] / 100) - p[4];
          const w = 1 / (1 + (e / 12) ** 2); // göz kırpma gibi yerel değişimler takibi çekmesin
          err += w * e * e;
          for (let i = 0; i < 5; i++) {
            for (let j = i; j < 5; j++) A[i][j] += w * q.J[i] * q.J[j];
            A[i][5] -= w * q.J[i] * e;
          }
        }
        const d = solve(A);
        for (let i = 0; i < 5; i++) p[i] += d[i];
        if (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) < 0.02) break;
      }
      const mean = pts.reduce((a, q) => a + q.T, 0) / pts.length;
      for (const q of pts) spread += (q.T - mean) ** 2;
      const z = 1 + p[2] / 100, h = this.home;
      const o = { x: base.x + p[0], y: base.y + p[1], rx: base.rx * z, ry: base.ry * z };
      const inside = Math.abs(o.x - h.x) < 0.7 * h.rx && Math.abs(o.y - h.y) < 0.6 * h.ry && o.ry > 0.6 * h.ry && o.ry < 1.4 * h.ry;
      if (!inside || !p.every(Number.isFinite)) { this.oval = { ...h }; this.remember(); } // kaçırdı: ovale dön
      else {
        this.oval = o;
        if (err > 0.35 * spread) this.remember(); // desen çok değişti (baş döndü): yenisini öğren
      }
      this.speed = Math.hypot(this.oval.x - before.x, this.oval.y - before.y);
    }
  }

  // 5 bilinmeyenli simetrik sistem (üst üçgen dolu gelir), Gauss eleme
  function solve(A) {
    const n = 5;
    for (let i = 0; i < n; i++) { for (let j = 0; j < i; j++) A[i][j] = A[j][i]; }
    for (let i = 0; i < n; i++) A[i][i] = A[i][i] * 1.001 + 1e-6;
    for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) {
      const f = A[k][i] / A[i][i];
      for (let j = i; j <= n; j++) A[k][j] -= f * A[i][j];
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) {
      x[i] = A[i][n];
      for (let j = i + 1; j < n; j++) x[i] -= A[i][j] * x[j];
      x[i] /= A[i][i];
    }
    return x;
  }

  window.Sampler = Sampler;
})();
