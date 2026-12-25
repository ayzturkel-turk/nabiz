// Çalıştır: test.html dosyasını tarayıcıda aç.
// test.html?1/3 testlerin üçte birini çalıştırır (paralel koşmak için).
const { analyze, Stabilizer, Follower } = Pulse;
const log = (s) => { document.querySelector('pre').textContent += s + '\n'; };
const assert = (cond, msg = 'beklenen koşul sağlanmadı') => { if (!cond) throw new Error(msg); };
const [part, parts] = (location.search.slice(1) || '1/1').split('/').map(Number);
let index = 0;
function test(name, fn) {
  if (index++ % parts !== part - 1) return;
  try { fn(); log('GEÇTİ  ' + name); } catch (e) { log('KALDI  ' + name + ' — ' + e.message); }
}

function rng(seed) { // mulberry32: testler her seferinde aynı sonucu versin
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sahte yüz: cilt rengi + nabız + ışık dalgalanması + yavaş renk kayması + gürültü
function face({ bpm, seconds = 40, amp = 0.004, noise = 0.0008, light = 0.02, wander = 0.001, fps = 30, seed = 1 }) {
  const rand = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const out = [];
  let w = [0, 0, 0];
  for (let i = 0; i < seconds * fps; i++) {
    const t = i / fps + (rand() - 0.5) * 0.008;
    const ph = 2 * Math.PI * bpm / 60 * t;
    const p = amp * (Math.sin(ph) + 0.3 * Math.sin(2 * ph + 1));
    const l = 1 + light * Math.sin(2 * Math.PI * 0.15 * t) + light / 2 * Math.sin(2 * Math.PI * 1.7 * t);
    w = w.map((v) => v * 0.95 + gauss() * wander * 0.31);
    const ch = (base, k, j) => base * l * (1 + k * p + w[j] + noise * gauss());
    out.push({ t, c: [ch(170, 0.33, 0), ch(120, 0.77, 1), ch(100, 0.53, 2)], m: [0, 0, 0, ...[150, 140, 130].map((v) => 100 * Math.log(v * l))] });
  }
  return out;
}

// Sahte parmak: kırmızı parlak, yeşil/mavi çok karanlık, yavaş basınç kayması
function finger({ bpm, amp = 0.015, harmonic = 0.4, third = 0, seed = 1, red = 210 }) {
  const rand = rng(seed);
  let drift = 0;
  return Array.from({ length: 1200 }, (_, i) => {
    const t = i / 30 + (rand() - 0.5) * 0.008;
    const ph = 2 * Math.PI * bpm / 60 * t;
    drift = drift * 0.98 + (rand() - 0.5) * 0.004;
    const k = 1 - amp * (Math.sin(ph) + harmonic * Math.sin(2 * ph + 1) + third * Math.sin(3 * ph + 2)) + drift + 0.05 * Math.sin(0.5 * t);
    const n = () => (rand() - 0.5) * 0.1;
    return { t, c: [Math.min(255, red * k + n()), 28 * k + n(), 15 * k + n()] };
  });
}

// Uygulamadaki gibi saniyede bir analiz edip gösterilen değerleri toplar
function session(samples, mode) {
  const st = mode === 'finger' ? new Stabilizer() : new Follower();
  const shown = [];
  for (let end = 1; end <= samples[samples.length - 1].t; end++) {
    const est = analyze(samples.filter((s) => s.t <= end), mode);
    const v = est ? st.update(est) : null;
    if (v !== null) shown.push(v);
  }
  return shown;
}

function expectBpm(shown, bpm) {
  assert(shown.length > 10, `yalnızca ${shown.length} sn değer gösterildi`);
  for (const v of shown) assert(Math.abs(v - bpm) <= 2, `${v} ≠ ${bpm}`);
}

function expectSilence(make, mode) {
  let n = 0;
  for (let seed = 1; seed <= 100; seed++) if (session(make(seed * 101), mode).length) n++;
  log(`       (nabızsız 100 oturumun ${n} tanesinde sayı göründü)`);
  assert(n <= 5, `100 oturumun ${n} tanesinde sahte değer`);
}

for (const bpm of [48, 60, 72, 95, 130, 165]) {
  test(`yüz: ${bpm} atım/dk bulunur (ışık dalgalanırken)`, () => expectBpm(session(face({ bpm, seed: bpm })), bpm));
}
test('yüz: 15 kare/sn hızında da çalışır', () => expectBpm(session(face({ bpm: 78, fps: 15 })), 78));
test('yüz: nabız yoksa sayı uydurmaz', () => expectSilence((seed) => face({ bpm: 70, amp: 0, seed })));

for (const [bpm, red] of [[52, 210], [75, 400], [140, 210]]) {
  test(`parmak: ${bpm} atım/dk bulunur${red > 255 ? ' (kırmızı kanal doymuşken)' : ''}`,
    () => expectBpm(session(finger({ bpm, red, seed: bpm }), 'finger'), bpm));
}
test('parmak: güçlü harmonik nabzı ikiye katlamaz',
  () => expectBpm(session(finger({ bpm: 66, harmonic: 0.7 }), 'finger'), 66));
// Gerçek parmak kayıtlarında görülen dalga: küçük dalgalar büyük, f³ sonrası 3. dalga asıl nabzı geçiyor
for (const bpm of [57, 78]) {
  test(`parmak: ${bpm} atım/dk, belirgin küçük dalgalarla 2-3 katı görünmez`,
    () => expectBpm(session(finger({ bpm, harmonic: 0.6, third: 0.5 }), 'finger'), bpm));
}
test('parmak: nabız yoksa sayı uydurmaz', () => expectSilence((seed) => finger({ bpm: 70, amp: 0, seed }), 'finger'));

test('yüz: nabız değişince takip eder', () => {
  const a = face({ bpm: 70 }), b = face({ bpm: 95, seed: 2 });
  const shown = session([...a, ...b.map((s) => ({ ...s, t: s.t + 40 }))]);
  assert(Math.abs(shown[10] - 70) <= 3 && Math.abs(shown[shown.length - 1] - 95) <= 3, shown.map(Math.round).join(' '));
});
test('süre yetersizken null döner', () => {
  assert(analyze(face({ bpm: 70, seconds: 4 })) === null);
  assert(analyze([]) === null);
});
test('veri boşluğu ölçümü sıfırlamaz', () => {
  const s = finger({ bpm: 80 });
  for (const x of s) if (x.t % 9 > 8.4) { x.ok = false; x.c = [190, 170, 160]; }
  expectBpm(session(s, 'finger'), 80);
});
test('kabul edilen sayı kısa bozulmada tutulur, uzayınca silinir', () => {
  const st = new Stabilizer();
  const good = { bpm: 70, clean: true }, bad = { bpm: 150, clean: false };
  assert(st.update(good) === null && st.update(good) === null, 'iki tahmin yetmemeli');
  assert(st.update(good) === 70 && !st.held);
  for (let i = 0; i < 5; i++) assert(st.update(bad) === 70);
  assert(st.held);
  for (let i = 0; i < 6; i++) st.update(bad);
  assert(st.update(bad) === null);
});
test('tutarsız tahminler kabul edilmez', () => {
  const st = new Stabilizer();
  for (const bpm of [60, 90, 120, 75, 150, 55]) assert(st.update({ bpm, clean: true }) === null);
});

// Sahte göğüs: 32 parça, kimisi nefesle kalkar; kamera hepsini birlikte oynatır
function chest({ rate, seconds = 25, amp = 0.5, sway = 3, noise = 0.03, seed = 1 }) {
  const rand = rng(seed), gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const v = new Float64Array(32), rows = [];
  let cam = 0;
  for (let i = 0; i < seconds * 15; i++) {
    const t = i / 15;
    cam = cam * 0.98 + sway * 0.2 * gauss();
    for (let q = 0; q < 32; q++) v[q] += noise * gauss(); // kayma birikerek ölçülür, gürültüsü de birikir
    rows.push({ t, v: v.map((x, q) => x + cam + (q < 16 ? amp * (q % 4) / 3 * Math.sin(2 * Math.PI * rate / 60 * t) : 0)), ok: new Uint8Array(32).fill(1) });
  }
  return rows;
}
for (const rate of [12, 18, 27]) {
  test(`nefes: ${rate}/dk, kamera sallanırken`, () => {
    const e = Breath.analyze(chest({ rate }));
    assert(e && Math.abs(e.rate - rate) <= 1 && e.quality > 0.35, JSON.stringify(e));
  });
}
test('nefes: yoksa sayı uydurmaz', () => {
  let bad = 0;
  for (let seed = 1; seed <= 30; seed++) bad += Breath.analyze(chest({ rate: 15, amp: 0, seed })).quality >= 0.35;
  assert(bad <= 1, `${bad}/30`);
});
test('nefes: göğüs görünmüyorsa ya da süre kısaysa null', () => {
  assert(Breath.analyze(chest({ rate: 15, seconds: 8 })) === null);
  assert(Breath.analyze(chest({ rate: 15 }).map((r) => ({ ...r, ok: new Uint8Array(32) }))) === null);
});
test('nefes: görüntüdeki kaymayı ölçer', () => {
  const c = document.createElement('canvas'), g = c.getContext('2d'), b = new Breath(), rand = rng(5);
  c.width = 400; c.height = 480;
  const dots = Array.from({ length: 900 }, () => [rand() * 400, 200 + rand() * 280, 3 + rand() * 7, rand() * 255]);
  for (let i = 0; i < 28 * 15; i++) { // omuz bölgesinin üst yarısı nefesle 1,5 piksel oynar
    const t = i / 15, up = 1.5 * Math.sin(2 * Math.PI * 16 / 60 * t);
    g.fillStyle = '#777'; g.fillRect(0, 0, 400, 480);
    for (const [x, y, r, l] of dots) { g.fillStyle = `rgb(${l},${l},${l})`; g.beginPath(); g.arc(x, y + (y < 330 ? up : 0), r, 0, 7); g.fill(); }
    b.push(c, 400, 480, { x: 200, y: 150, h: 130 }, t);
    if (i % 15 === 14) b.update();
  }
  assert(b.rate !== null && Math.abs(b.rate - 16) <= 1, `${b.rate} ${b.quality}`);
});

// Sahte oturum: 60 sn sakin, sonra after ile değişen değerler; blink: dakikada göz kırpma
function feel(after = {}, { seconds = 130, base = {} } = {}) {
  const T = new Tension(), rand = rng(3), levels = [];
  let next = 1;
  for (let i = 0; i < seconds * 30; i++) {
    const t = i / 30, v = { heart: 70, breath: 15, blink: 15, brow: 0.1, lips: 0.1, head: 0.3, ...base, ...(t > 60 ? after : {}) };
    if (t > next + 0.2) next += 60 / v.blink * (0.7 + 0.6 * rand());
    T.look({ blink: t > next ? 0.8 : 0.1, brow: v.brow, lips: v.lips, jaw: 0, yaw: v.head * Math.sin(3 * t), pitch: 0 }, t);
    if (i % 30 === 29) { T.update(t, v.heart + 2 * rand(), v.breath + rand(), true); levels.push(T.level); }
  }
  return { T, levels };
}
test('gerginlik: sakin kalan kişide yükselmez', () => {
  const { T, levels } = feel();
  assert(T.ready && levels.every((l) => l === 0), levels.join(''));
});
test('gerginlik: göz kırpmayı sayar', () => {
  const { T } = feel({}, { base: { blink: 24 } });
  assert(Math.abs(T.signs.blink.now - 24) <= 5, T.signs.blink.now);
});
test('gerginlik: nabız ve nefes artınca yükselir, sebebini yazar', () => {
  const { T } = feel({ heart: 84, breath: 21 });
  assert(T.level === 1 && /nabız \+1\d/.test(T.reason) && /nefes \+/.test(T.reason), `${T.level} ${T.reason}`);
  assert(feel({ heart: 95, breath: 25 }).T.level === 2);
});
test('gerginlik: yalnız yüz hareketi (konuşma, gülme) yükseltmez', () => {
  assert(feel({ blink: 50, brow: 0.8, lips: 0.8, head: 6 }).T.level === 0);
});
test('gerginlik: nabız yokken ve baştan öğrenince hazır değil', () => {
  const { T } = feel({}, { base: { heart: NaN } });
  T.reset();
  assert(!T.ready && T.level === 0);
});
