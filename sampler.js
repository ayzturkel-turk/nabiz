// Kamera karesinden bölge renkleri çıkarır. Yüz modunda bölgeler, yüz modelinin bulduğu alın, yanak,
// burun ve çene noktalarına oturur. Model yüklenemezse yedek yöntem: oval içindeki parlaklık deseni kareden kareye takip edilir (Lucas-Kanade: kayma + ölçek + ışık).
(function () {
  'use strict';

  // Yüz modelindeki cilt noktaları: alın, sol yanak, sağ yanak, burun, çene (göz ve ağız yok)
  const SKIN = [10, 151, 9, 108, 337, 69, 299, 67, 297, 104, 333, 50, 101, 118, 117, 123, 205, 187, 147, 36, 207,
    280, 330, 347, 346, 352, 425, 411, 376, 266, 427, 4, 5, 195, 199, 200, 175, 172, 397];
  const OUTLINE = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
    176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

  // Konuşurken oynayan noktalar: dudaklar, çene. Yüzün konumu bunlardan hesaplanmaz.
  const LOOSE = new Set([0, 11, 12, 13, 14, 15, 16, 17, 18, 37, 39, 40, 61, 78, 80, 81, 82, 84, 87, 88, 91, 95, 146, 178, 181, 185, 191,
    267, 269, 270, 291, 308, 310, 311, 312, 314, 317, 318, 321, 324, 375, 402, 405, 409, 415, 83, 85, 86, 90, 180, 179, 89, 96, 77,
    313, 315, 316, 320, 404, 403, 319, 325, 307, 148, 149, 150, 152, 169, 170, 171, 175, 176, 199, 200, 201, 208, 140, 32,
    377, 378, 379, 394, 395, 396, 400, 421, 428, 369, 262, 136, 365]);
  const SIDE = 36;
  const MOVES = 6; // konum x, y, boy, arka plan ışığı r, g, b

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
      if (this.model) return this.readFace(this.model.find(canvas), data);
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
        ...this.background([[o.x - o.rx, o.y - o.ry], [o.x + o.rx, o.y + o.ry]])];
      const share = (this.mode === 'face' ? skin : red) / grid.length;
      return { c, m, ok: this.mode === 'face' || share > 0.7, lum, share };
    }

    readFace(raw, data) {
      const n = SKIN.length, c = new Float32Array(n * 3);
      if (!raw) {
        this.outline = this.last = this.shape = null;
        return { c, m: new Array(MOVES).fill(0), ok: false, lum: 0, share: 0 };
      }
      const A = this.align(raw), at = (i) => { const [x, y] = this.shape[i]; return [A[0] * x + A[1] * y + A[2], A[3] * x + A[4] * y + A[5]]; };
      this.outline = OUTLINE.map(at);
      const ys = this.outline.map((p) => p[1]), h = Math.max(...ys) - Math.min(...ys);
      SKIN.forEach((i, k) => this.patch(...at(i), 0.045 * h, c, k * 3));
      const mean = (from, to) => { let v = 0; for (let k = from * 3; k < to * 3; k++) v += c[k]; return v / (to - from) / 3; };
      const lum = mean(0, n), left = mean(11, 21), right = mean(21, 31); // yanaklar (SKIN sırası)
      const [x, y] = [A[2], A[5]], light = this.background(this.outline);
      this.speed = this.last ? Math.hypot(x - this.last[0], y - this.last[1]) : 0;
      this.last = [x, y];
      return {
        c, ok: true, lum, share: h / this.H, tile: this.tile(data, this.shape.map((_, i) => at(i))),
        m: [x, y, Math.sqrt(Math.abs(A[0] * A[4] - A[1] * A[3])) * 100, ...light],
        look: look(raw, this.W / this.H),
        side: Math.max(left, right) / (Math.min(left, right) + 1), back: Math.exp(light[1] / 100) / (lum + 1),
      };
    }

    // Yüzün tamamı SIDE×SIDE küçük kare olarak (0..1), nabız modelinin girdisi. Her hücre, altına düşen
    // piksellerin ortalamasıdır; kenarlardaki pikseller kapladıkları pay kadar sayılır.
    tile(data, points) {
      const { W, H } = this, N = SIDE, out = new Float32Array(N * N * 3);
      const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
      const x0 = Math.min(...xs), y0 = Math.min(...ys), dx = (Math.max(...xs) - x0) / N, dy = (Math.max(...ys) - y0) / N;
      const span = (a, d, max) => Array.from({ length: N }, (_, i) => { // [ilk piksel, paylar…]
        const lo = Math.min(max - 1, Math.max(0, a + i * d)), hi = Math.min(max, Math.max(lo + 0.01, a + (i + 1) * d)), w = [];
        for (let p = Math.floor(lo); p < hi; p++) w.push((Math.min(hi, p + 1) - Math.max(lo, p)) / (hi - lo));
        return [Math.floor(lo), w];
      });
      const cols = span(x0, dx, W), rows = span(y0, dy, H);
      rows.forEach(([py, wy], j) => cols.forEach(([px, wx], i) => {
        let r = 0, g = 0, b = 0;
        wy.forEach((v, q) => { for (let p = 0, k = ((py + q) * W + px) * 4; p < wx.length; p++, k += 4) { const w = v * wx[p]; r += w * data[k]; g += w * data[k + 1]; b += w * data[k + 2]; } });
        const k = (j * N + i) * 3;
        out[k] = r / 255; out[k + 1] = g / 255; out[k + 2] = b / 255;
      }));
      return out;
    }

    // Model her noktayı kareden kareye 1-2 piksel oynatır; bölge ciltte kayınca nabızdan büyük gürültü olur.
    // Bu yüzden noktalara tek tek değil, yüzün tamamının (ağız hariç) konumuna güvenilir: yavaşça öğrenilen
    // yüz şekli, o karedeki noktalara en iyi oturan kayma + dönme + ölçekle yerine konur.
    align(raw) {
      const { W, H } = this, P = raw.map((p) => [p.x * W, p.y * H]);
      if (!this.shape) {
        let x = 0, y = 0;
        for (const p of P) { x += p[0] / P.length; y += p[1] / P.length; }
        this.shape = P.map((p) => [(p[0] - x) / H, (p[1] - y) / H]);
      }
      const S = this.shape, M = [0, 0, 0, 0, 0, 0], X = [0, 0, 0], Y = [0, 0, 0];
      for (let i = 0; i < P.length; i++) {
        if (LOOSE.has(i)) continue;
        const [u, v] = S[i], [x, y] = P[i];
        M[0] += u * u; M[1] += u * v; M[2] += u; M[3] += v * v; M[4] += v; M[5] += 1;
        X[0] += u * x; X[1] += v * x; X[2] += x; Y[0] += u * y; Y[1] += v * y; Y[2] += y;
      }
      const A = [...solve3(M, X), ...solve3(M, Y)], det = A[0] * A[4] - A[1] * A[3];
      for (let i = 0; i < P.length; i++) { // şekli ~2 sn'de öğren: başın yavaş dönüşüne uyum sağlar
        const x = P[i][0] - A[2], y = P[i][1] - A[5];
        S[i][0] += 0.015 * ((A[4] * x - A[1] * y) / det - S[i][0]);
        S[i][1] += 0.015 * ((A[0] * y - A[3] * x) / det - S[i][1]);
      }
      return A;
    }

    // Yüzün iki yanındaki ve üstündeki ortak ışık (logaritma): lamba ya da pozlama değişimi burada da görülür.
    // Ortanca alınır ki arkadaki tek bir hareketli şey (saat, televizyon) ışık değişimi sanılmasın.
    background(face) {
      const { cw, ch, cells, cell } = this;
      const xs = face.map((p) => p[0] / cell), ys = face.map((p) => p[1] / cell);
      const top = Math.min(...ys), bottom = Math.max(...ys), pad = 0.12 * (bottom - top);
      const left = Math.min(...xs) - pad, right = Math.max(...xs) + pad;
      const all = [[], [], []];
      for (let y = 0; y < Math.min(ch, bottom - pad); y += 2) {
        for (let x = 0; x < cw; x += 2) if (y < top - 2 * pad || x < left || x > right) for (let k = 0; k < 3; k++) all[k].push(cells[(y * cw + x) * 3 + k]);
      }
      return all.map((v) => {
        const mid = Float32Array.from(v).sort().subarray(v.length * 0.3, v.length * 0.7); // ortadaki %40'ın ortalaması: ortanca kadar sağlam, daha pürüzsüz
        return mid.length ? 100 * Math.log(mid.reduce((a, b) => a + b, 0) / mid.length + 1) : 0;
      });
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

  // Gerginlik ölçümü için yüzün hâli: göz kapağı, kaş çatma, dudak sıkma, ağız açıklığı (0..1) ve başın dönüşü.
  // Dönüş, burnun kulaklara ve alın-çeneye göre yeridir (yüz boyunun %'si); kameranın kaymasından etkilenmez.
  function look(p, aspect) {
    const b = p.blend || {}, two = (n) => ((b[n + 'Left'] || 0) + (b[n + 'Right'] || 0)) / 2, h = p[152].y - p[10].y || 1;
    return {
      blink: two('eyeBlink'), brow: two('browDown'), lips: two('mouthPress'), jaw: b.jawOpen || 0,
      yaw: (p[4].x - (p[234].x + p[454].x) / 2) * aspect / h * 100, pitch: (p[4].y - (p[10].y + p[152].y) / 2) / h * 100,
    };
  }

  // [a b c; b d e; c e f] · x = y
  function solve3([a, b, c, d, e, f], [x, y, z]) {
    const A = d * f - e * e, B = c * e - b * f, C = b * e - c * d, k = 1 / (a * A + b * B + c * C);
    const D = a * f - c * c, E = b * c - a * e, F = a * d - b * b;
    return [k * (A * x + B * y + C * z), k * (B * x + D * y + E * z), k * (C * x + E * y + F * z)];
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
