// Çizim yüz ve parmakla sahte kamera (yüz modeli çizimi değil gerçek yüzü arar; burada yalnızca
// parmak modu ve model yüklenemezse devreye giren yedek yüz yöntemi sınanır): elde titreyen telefon, saç/sakal, göz kırpma, otomatik pozlama,
// sensör gürültüsü, soluğa bağlı nabız oynaması. Uygulamanın kendisini (app.js) kare kare sürer.
'use strict';
function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HAND = { // sway: yavaş salınım (px), tremor: hızlı titreme (px), zoom: yaklaşıp uzaklaşma
  propped: { sway: 1, tremor: 0.1, zoom: 0.002 },
  held: { sway: 5, tremor: 0.5, zoom: 0.01 },
  shaky: { sway: 11, tremor: 1.2, zoom: 0.025 },
};

function makeSim(W, H, opt) {
  const o = { kind: 'face', bpm: 72, amp: 0.003, hand: 'held', beard: false, tone: [185, 135, 115], size: 0.85, noise: 2.5, light: 1, fps: 30, seed: 1, slips: false, lifts: false, hrv: 3, ...opt };
  const rand = rng(o.seed * 7919);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const noise = Float32Array.from({ length: 1 << 18 }, gauss);
  // rastgele ama yumuşak hareket: birinci derece süzülmüş gürültü, birim standart sapma
  const ou = (tau) => { let v = gauss(); return (dt) => { const a = Math.exp(-dt / tau); return (v = v * a + gauss() * Math.sqrt(1 - a * a)); }; };
  const smooth = (tau) => { const f = ou(tau); let y = 0; return (dt) => (y += (f(dt) - y) * Math.min(1, dt / (tau * 0.4))); };
  const sx = smooth(0.9), sy = smooth(0.9), sz = smooth(2), tx = ou(0.05), ty = ou(0.05), drift = smooth(1.5), press = smooth(1.2);
  const h = HAND[o.hand];
  const phase0 = rand() * 6.28;

  // Sabit yüz dokusu: [r,g,b çarpanı, nabız kuvveti]
  const pad = 60, TW = W + 2 * pad, TH = H + 2 * pad, tex = new Float32Array(TW * TH * 4);
  const ry = Math.min(0.42 * H, 0.42 * W * 1.33) * o.size, rx = ry * 0.75;
  const bump = Array.from({ length: 14 }, () => [rand() * TW, rand() * TH, 15 + rand() * 50, (rand() - 0.5) * 0.14]);
  const hair = [45, 36, 32];
  for (let y = 0, i = 0; y < TH; y++) for (let x = 0; x < TW; x++, i += 4) {
    const u = (x - pad - W / 2) / rx, v = (y - pad - H / 2) / ry;
    let c, p = 0;
    if (u * u + v * v < 1) {
      let m = 1 - 0.22 * (u * u + v * v) + 0.07 * Math.exp(-(u * u * 25 + (v - 0.05) ** 2 * 9)); // hacim ve burun
      for (const b of bump) m += b[3] * Math.exp(-((x - b[0]) ** 2 + (y - b[1]) ** 2) / (2 * b[2] * b[2]));
      c = o.tone.map((q) => q * m); p = 0.75 + 0.5 * Math.exp(-((Math.abs(u) - 0.45) ** 2 + (v - 0.15) ** 2) * 6);
      const eu = Math.abs(Math.abs(u) - 0.38);
      if (v < -0.68 + 0.12 * Math.sin(u * 5)) { c = hair; p = 0; }
      else if (Math.abs(v + 0.32) < 0.035 && eu < 0.2) { c = hair; p = 0; }
      else if (Math.abs(v + 0.18) < 0.05 && eu < 0.14) { c = eu < 0.05 ? [40, 30, 28] : [200, 190, 185]; p = -1; } // -1: göz
      else if (Math.abs(v - 0.5) < 0.05 && Math.abs(u) < 0.28) { c = [o.tone[0] * 0.9, o.tone[1] * 0.65, o.tone[2] * 0.68]; }
      else if (o.beard && v > 0.3) { const k = 0.55 + 0.25 * noise[(x * 31 + y * 977) & 262143]; c = c.map((q, j) => q * (1 - k) + hair[j] * k); p *= 0.25; }
    } else if (Math.abs(u) < 0.45 && v > 0) { c = o.tone.map((q) => q * 0.7); p = 0.4; }
    else c = ((x >> 5) + (y >> 6)) % 3 ? [150, 150, 142] : [95, 105, 120];
    tex[i] = c[0]; tex[i + 1] = c[1]; tex[i + 2] = c[2]; tex[i + 3] = p;
  }

  const data = new Uint8ClampedArray(W * H * 4);
  let ph = rand() * 6.28, gain = 1, aeTarget = 1, blinkAt = 2, t = 0, slip = null;
  return {
    opt: o, data,
    next() {
      const dt = 1 / o.fps; t += dt;
      const hr = o.bpm + o.hrv * Math.sin(2 * Math.PI * 0.25 * t + phase0) + o.hrv * 0.3 * drift(dt);
      ph += 2 * Math.PI * hr / 60 * dt;
      const pulse = o.amp * (Math.sin(ph) + 0.35 * Math.sin(2 * ph + 1));
      const n = o.noise; let k = (rand() * 262143) | 0;
      if (o.kind === 'finger') return this.finger(dt, pulse, n, k);
      const dx = h.sway * 1.6 * sx(dt) + h.tremor * tx(dt), dy = h.sway * 1.6 * sy(dt) + h.tremor * ty(dt), z = 1 + h.zoom * 1.6 * sz(dt);
      if (t > blinkAt + 0.2) blinkAt = t + 2 + rand() * 4;
      const blink = t > blinkAt;
      // otomatik pozlama: küçük basamaklarla gezinir
      if (rand() < dt / 3) aeTarget = 1 + 0.03 * gauss();
      gain += (aeTarget - gain) * dt * 3;
      const l = gain * o.light;
      const spotX = W * 0.44 + dx * 0.4, spotY = H * 0.36 + dy * 0.4;
      for (let y = 0, i = 0; y < H; y++) {
        const fy = (y - H / 2 - dy) / z + H / 2 + pad, y0 = Math.min(TH - 2, Math.max(0, fy | 0)), ay = fy - y0;
        for (let x = 0; x < W; x++, i += 4) {
          const fx = (x - W / 2 - dx) / z + W / 2 + pad, x0 = Math.min(TW - 2, Math.max(0, fx | 0)), ax = fx - x0;
          const a = (y0 * TW + x0) * 4, b = a + 4, c = a + TW * 4, d = c + 4;
          const wa = (1 - ax) * (1 - ay), wb = ax * (1 - ay), wc = (1 - ax) * ay, wd = ax * ay;
          const p = tex[a + 3];
          // ışık yönü dünyada sabit: yüz kıpırdadıkça gölge üzerinde kayar
          const s = l * (1.12 - 0.35 * x / W - 0.1 * y / H), sb = l * (0.88 + 0.2 * x / W - 0.1 * y / H); // sağdan daha mavi ışık
          const q = p > 0 ? p * pulse : 0;
          const shine = p > 0 ? l * 22 * Math.exp(-((x - spotX) ** 2 + (y - spotY) ** 2) / 1300) : 0; // parlama yüzle birlikte gitmez
          let r = tex[a] * wa + tex[b] * wb + tex[c] * wc + tex[d] * wd;
          let g = tex[a + 1] * wa + tex[b + 1] * wb + tex[c + 1] * wc + tex[d + 1] * wd;
          let bl = tex[a + 2] * wa + tex[b + 2] * wb + tex[c + 2] * wc + tex[d + 2] * wd;
          if (blink && p < 0) { r = o.tone[0] * 0.9; g = o.tone[1] * 0.9; bl = o.tone[2] * 0.9; }
          k = (k + 1) & 262143;
          data[i] = r * s * (1 + 0.33 * q) + shine + n * noise[k];
          data[i + 1] = g * s * (1 + 0.77 * q) + shine + n * noise[(k + 91733) & 262143];
          data[i + 2] = bl * sb * (1 + 0.53 * q) + shine + n * noise[(k + 40009) & 262143];
          data[i + 3] = 255;
        }
      }
      return t;
    },
    // Parmak: basınç dalgalanır, ara sıra kayar ve kenardan ışık sızar (slips)
    finger(dt, pulse, n, k) {
      if (o.slips && !slip && rand() < dt / 6) slip = { until: t + 0.3 + rand() * 0.9, side: rand() < 0.5, depth: 0.1 + rand() * 0.35 };
      if (slip && t > slip.until) slip = null;
      const lifted = o.lifts && t % 9 > 8.4; // 9 saniyede bir 0,6 sn parmak kalkıyor
      const base = 1 + 0.05 * press(dt) + h.sway * 0.003 * sx(dt) * (o.slips ? 3 : 1);
      if (rand() < dt / 3) aeTarget = 1 + 0.05 * gauss();
      gain += (aeTarget - gain) * dt * 4;
      const m = base * gain * (1 - pulse);
      const c = o.tone;
      const leak = slip ? slip.depth : 0;
      const B = 6; // hız için 6×6 piksellik bloklar (uygulama da bu boyda ortalıyor); gürültü ona göre küçültülür
      const px = new Uint32Array(data.buffer), nb = n / B, dither = 1 / B;
      for (let y = 0; y < H; y += B) for (let x = 0; x < W; x += B) {
        const fall = m * (1.1 - 0.35 * ((x / W - 0.4) ** 2 + (y / H - 0.5) ** 2));
        const open = lifted || leak && (slip.side ? x < W * leak : x > W * (1 - leak));
        k = (k + 3) & 262143;
        const v = [open ? 190 : c[0] * fall, open ? 170 : c[1] * fall, open ? 160 : c[2] * fall]
          .map((q, j) => Math.min(255, Math.max(0, q + nb * noise[(k + j) & 262143])));
        // blok ortalaması kesirli kalsın diye pikseller satır satır farklı yuvarlanır
        for (let j = 0; j < B && y + j < H; j++) {
          const f = (j + 0.5) * dither;
          const word = (255 << 24 | (v[2] + f) << 16 | (v[1] + f) << 8 | (v[0] + f)) >>> 0;
          px.fill(word, (y + j) * W + x, (y + j) * W + Math.min(W, x + B));
        }
      }
      return t;
    },
  };
}

// Uygulamayı sahte görüntüyle baştan sona çalıştırır; saniyede bir ekrandaki durumu kaydeder.
function drive(opt, seconds = 40) {
  setMode(opt.kind === 'finger' ? 'finger' : 'face');
  run = newRun(null, true);
  layout();
  run.sampler = new Sampler(work.width, work.height, mode, null); // yedek yöntem
  const sim = makeSim(work.width, work.height, opt);
  Object.defineProperty(video, 'videoWidth', { value: 480, configurable: true });
  Object.defineProperty(video, 'videoHeight', { value: 640, configurable: true });
  video.requestVideoFrameCallback = () => 0;
  wctx.drawImage = () => {};
  wctx.getImageData = () => ({ data: sim.data });
  const seen = [];
  let cost = 0;
  for (let i = 0; i < seconds * sim.opt.fps; i++) {
    const t = 100 + sim.next();
    const a = performance.now();
    onFrame(t * 1000, { captureTime: t * 1000 });
    cost += performance.now() - a;
    if (i % sim.opt.fps === sim.opt.fps - 1) {
      const text = $('bpm').textContent;
      seen.push({ v: /^\d+$/.test(text) ? +text : null, msg: $('status').textContent, q: run.est ? run.est.quality ?? run.stable.quality : null, raw: run.est ? run.est.bpm ?? run.stable.bpm : null });
    }
  }
  run = null;
  const shown = seen.filter((s) => s.v !== null);
  const errs = shown.map((s) => Math.abs(s.v - opt.bpm));
  const count = {};
  for (const s of seen) count[s.msg.slice(0, 26)] = (count[s.msg.slice(0, 26)] || 0) + 1;
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return { seen, first: seen.findIndex((s) => s.v !== null) + 1, shown: shown.length, mae: mean(errs), worst: errs.length ? Math.max(...errs) : null,
    q: mean(seen.filter((s) => s.q !== null).map((s) => s.q)), ms: cost / (seconds * sim.opt.fps), top: Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 3) };
}
