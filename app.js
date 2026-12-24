'use strict';
const $ = (id) => document.getElementById(id);
const stage = $('stage'), video = $('video'), overlay = $('overlay'), wave = $('wave');
const { MIN_S, MIN_QUALITY, FS, analyze, Stabilizer } = Pulse;

const HINT = {
  face: 'Yüzüne ışık gelsin, telefonu bir yere daya ve yüzünü ovale yerleştir.',
  finger: 'Parmak ucunla arka kamerayı ve yanındaki flaşı birlikte, bastırmadan kapat.',
};
const BLOCK = 12;        // px: renk ortalaması alınan karelerin kenarı
const MOVING = 0.05;     // bloklar arası parlaklık değişimi bunu aşarsa "kıpırdıyor"
const SWEEP_S = 6;       // dalga grafiğinde görünen süre
const LAG_S = 1;         // dalganın son kısmı henüz oturmadığı için gecikmeli çizilir

let mode = 'face';
let run = null;          // süren ölçümün tüm durumu; null = durdu
const work = document.createElement('canvas');
const wctx = work.getContext('2d', { willReadFrequently: true });

// ---------- kamera ----------

async function open(constraints) {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, ...constraints },
  });
}
const close = (stream) => stream.getTracks().forEach((t) => t.stop());
const hasTorch = (stream) => !!stream.getVideoTracks()[0].getCapabilities?.().torch;

async function openCamera() {
  if (mode === 'face') return open({ facingMode: 'user' });
  let stream = await open({ facingMode: { ideal: 'environment' } });
  if (hasTorch(stream)) return stream;
  // Çok kameralı telefonlarda flaş yalnızca arka kameralardan birine bağlı olabilir.
  const first = stream.getVideoTracks()[0].getSettings().deviceId;
  const others = (await navigator.mediaDevices.enumerateDevices()).filter((d) =>
    d.kind === 'videoinput' && d.deviceId !== first && /back|rear|environment|arka/i.test(d.label));
  for (const d of others.slice(0, 4)) {
    close(stream);
    try { stream = await open({ deviceId: { exact: d.deviceId } }); } catch { continue; }
    if (hasTorch(stream)) return stream;
  }
  close(stream);
  return open({ facingMode: { ideal: 'environment' } });
}

function cameraError(e) {
  if (!navigator.mediaDevices) return 'Tarayıcı kamerayı yalnızca https adreste açar. Sayfayı https bağlantısından aç.';
  if (e.name === 'NotAllowedError') return 'Kamera izni verilmedi. Tarayıcının site ayarlarından kameraya izin verip tekrar dene.';
  if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return 'Uygun kamera bulunamadı.';
  if (e.name === 'NotReadableError') return 'Kamerayı başka bir uygulama kullanıyor. Onu kapatıp tekrar dene.';
  return 'Kamera açılamadı: ' + e.message;
}

async function start() {
  setBusy(true);
  $('status').textContent = 'Kamera açılıyor…';
  let stream;
  try {
    stream = await openCamera();
    video.srcObject = stream;
    await video.play();
  } catch (e) {
    if (stream) close(stream);
    $('status').textContent = cameraError(e);
    setBusy(false);
    return;
  }
  const track = stream.getVideoTracks()[0];
  let torch = false;
  if (mode === 'finger' && hasTorch(stream)) {
    try { await track.applyConstraints({ advanced: [{ torch: true }] }); torch = true; } catch { /* flaşsız devam */ }
  }
  run = { stream, torch, last: null, lock: null, scale: 0 };
  resetSignal();
  layout();
  track.addEventListener('ended', () => { if (run?.stream === stream) stop('Kamera bağlantısı kesildi.'); });
  navigator.wakeLock?.request('screen').then((l) => { if (run?.stream === stream) run.lock = l; else l.release(); }).catch(() => {});
  stage.classList.add('live');
  showBpm(null);
  setBusy(false);
  video.requestVideoFrameCallback(onFrame);
  requestAnimationFrame(draw);
}

function stop(message) {
  const { stream, lock, last } = run;
  run = null;
  close(stream);
  lock?.release();
  video.srcObject = null;
  stage.classList.remove('live');
  for (const c of [overlay, wave]) c.getContext('2d').clearRect(0, 0, c.width, c.height);
  showBpm(last);
  $('detail').textContent = last ? 'Son ölçüm' : 'Ölçüm tamamlanmadı';
  $('status').textContent = message || HINT[mode];
  setBusy(false);
}

function resetSignal() {
  Object.assign(run, {
    samples: [], stable: new Stabilizer(), est: null, shown: null, ticks: 0, lastTick: 0,
    present: false, moving: false, presence: 0, lum: 0, motion: 0, before: null, frames: 0,
  });
}

// ---------- ölçüm ----------

// Sahnedeki oval ve içindeki örnekleme blokları (çalışma tuvali piksellerinde)
function layout() {
  const w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  overlay.width = w * dpr; overlay.height = h * dpr;
  wave.width = wave.clientWidth * dpr; wave.height = wave.clientHeight * dpr;
  work.height = 420; work.width = Math.round(420 * w / h);
  const ry = Math.min(0.42 * work.height, 0.42 * work.width * 1.33);
  const oval = run.oval = mode === 'face'
    ? { x: work.width / 2, y: work.height / 2, rx: ry * 0.75, ry }
    : { x: work.width / 2, y: work.height / 2, rx: work.height * 0.36, ry: work.height * 0.36 };
  run.blocks = [];
  for (let y = 0; y + BLOCK <= work.height; y += BLOCK) {
    for (let x = 0; x + BLOCK <= work.width; x += BLOCK) {
      const dx = (x + BLOCK / 2 - oval.x) / oval.rx, dy = (y + BLOCK / 2 - oval.y) / oval.ry;
      if (dx * dx + dy * dy < 0.8) run.blocks.push({ x, y, w: null, r: 0, g: 0, b: 0, lum: 0, ref: 0 });
    }
  }
}

function onFrame(now, meta) {
  if (!run) return;
  video.requestVideoFrameCallback(onFrame);
  const t = (meta.captureTime ?? now) / 1000;
  const s = run.samples, prev = s.length ? s[s.length - 1].t : null;
  if (prev !== null && t <= prev) return;
  if (prev !== null && t - prev > 0.5) resetSignal(); // kamera durakladı: eski veriyle birleştirme

  // Videonun ekranda görünen (ortadan kırpılmış) kısmını al
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw) return;
  const k = Math.max(work.width / vw, work.height / vh);
  const cw = work.width / k, ch = work.height / k;
  wctx.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, work.width, work.height);
  measureBlocks(wctx.getImageData(0, 0, work.width, work.height).data);
  const color = mode === 'face' ? faceColor() : fingerColor();
  updatePresence();
  if (!run.present || !color) return render(t);

  run.samples.push({ t, ...color });
  run.seenAt = performance.now();
  while (run.samples[0].t < t - 20) run.samples.shift();
  trackMotion();

  if (t - run.lastTick >= 0.25) {
    run.lastTick = t;
    run.est = analyze(run.samples, mode);
    if (++run.ticks % 4 === 0) {
      run.shown = run.est ? run.stable.update(run.est, run.motion < MOVING) : null;
      if (run.shown) run.last = run.shown;
      run.moving = run.motion >= MOVING;
      run.motion = 0;
    }
    render(t);
  }
}

function measureBlocks(px) {
  const W = work.width, n = BLOCK * BLOCK;
  let lum = 0;
  for (const b of run.blocks) {
    let R = 0, G = 0, B = 0;
    for (let y = b.y; y < b.y + BLOCK; y++) {
      for (let i = (y * W + b.x) * 4, end = i + BLOCK * 4; i < end; i += 4) { R += px[i]; G += px[i + 1]; B += px[i + 2]; }
    }
    b.r = R / n; b.g = G / n; b.b = B / n;
    b.lum = (b.r + b.g + b.b) / 3;
    lum += b.lum;
  }
  run.lum = lum / run.blocks.length;
}

// Göz, saç, sakal ve arka plan bloklarını yavaşça güncellenen ağırlıkla dışarıda bırak.
// (Ağırlık hızlı değişseydi kendisi sahte bir titreşim üretirdi.)
function faceColor() {
  const skin = run.blocks.filter((b) => b.r > b.g * 1.02 && b.r > b.b * 0.95 && b.lum > 30 && Math.max(b.r, b.g, b.b) < 250);
  run.seen = skin.length / run.blocks.length;
  if (!skin.length) return null;
  const mid = (f) => skin.map(f).sort((a, b) => a - b)[skin.length >> 1];
  const cr = mid((b) => b.r / b.lum), cg = mid((b) => b.g / b.lum);
  for (const b of run.blocks) b.target = 0;
  for (const b of skin) b.target = Math.exp(-((b.r / b.lum - cr) ** 2 + (b.g / b.lum - cg) ** 2) / 0.01);
  let R = 0, G = 0, B = 0, sum = 0;
  for (const b of run.blocks) {
    b.w = b.w === null ? b.target : b.w + 0.03 * (b.target - b.w);
    R += b.w * b.r; G += b.w * b.g; B += b.w * b.b; sum += b.w;
  }
  return sum > 0 ? { r: R / sum, g: G / sum, b: B / sum } : null;
}

function fingerColor() {
  const n = run.blocks.length;
  const c = { r: 0, g: 0, b: 0 };
  for (const b of run.blocks) { c.r += b.r / n; c.g += b.g / n; c.b += b.b / n; }
  run.seen = c.r > 50 && c.r > 1.6 * Math.max(c.g, c.b) ? 1 : 0;
  return c;
}

function updatePresence() {
  run.presence += 0.1 * (run.seen - run.presence);
  const present = run.presence > (run.present ? 0.35 : 0.5);
  if (present === run.present) return;
  const { presence, lum, seen } = run;
  resetSignal();
  for (const b of run.blocks) b.w = null;
  Object.assign(run, { present, presence, lum, seen });
}

// Yaklaşık 1/3 sn öncesine göre blokların (genel ışık değişiminden arındırılmış) farkı
function trackMotion() {
  if (mode !== 'face' || run.frames++ % 10) return;
  if (run.before) {
    const gain = run.lum / run.before;
    let diff = 0, sum = 0;
    for (const b of run.blocks) {
      if (b.ref < 10) continue;
      diff += b.w * Math.abs(b.lum / b.ref / gain - 1);
      sum += b.w;
    }
    if (sum) run.motion = Math.max(run.motion, diff / sum);
  }
  run.before = run.lum;
  for (const b of run.blocks) b.ref = b.lum;
}

// ---------- ekran ----------

function setBusy(busy) {
  $('go').disabled = $('tabFace').disabled = $('tabFinger').disabled = busy;
  $('go').textContent = run ? 'Bitir' : 'Ölçümü başlat';
  $('go').classList.toggle('stop', !!run);
}

function showBpm(v) {
  $('bpm').textContent = v ? Math.round(v) : '--';
  $('bpm').classList.toggle('none', !v);
}

function setText(el, text) { if (el.textContent !== text) el.textContent = text; } // ekran okuyucuyu boşuna konuşturma

function render(t) {
  const span = run.samples.length ? t - run.samples[0].t : 0;
  let msg;
  if (!run.present) {
    msg = mode === 'finger'
      ? HINT.finger + (run.torch ? '' : ' Bu tarayıcı flaşı açamadı, parmağını parlak bir ışığa tut.')
      : run.lum < 45 ? 'Çok karanlık. Yüzüne ışık gelecek bir yere geç.' : 'Yüzünü ovalin içine getir.';
  } else if (mode === 'face' && run.lum < 45) msg = 'Çok karanlık. Yüzüne ışık gelecek bir yere geç.';
  else if (run.moving) msg = 'Kıpırdamadan dur, konuşma.';
  else if (!run.est) msg = `Ölçülüyor, ilk sonuç için ${Math.ceil(MIN_S - span) + 3} sn. Kıpırdama.`;
  else if (run.shown) msg = 'Sinyal temiz. Ölçüm sürüyor, istediğinde bitir.';
  else if (run.est.quality >= MIN_QUALITY) msg = 'Sinyal bulundu, doğrulanıyor…';
  else msg = mode === 'face'
    ? 'Sinyal zayıf. Yüzünü pencereye ya da lambaya dön, telefonu sabitle.'
    : 'Sinyal zayıf. Parmağını biraz daha hafif bastır ve oynatma.';
  setText($('status'), msg);
  showBpm(run.shown);
  setText($('detail'), run.shown ? (run.est?.quality > 0.7 ? 'Güven: yüksek' : 'Güven: orta')
    : run.last ? `Son ölçüm ${Math.round(run.last)}` : 'Ölçülüyor');
}

// Ölçülen dalganın t anındaki değeri, yaklaşık -1..1
function waveAt(t) {
  const e = run.est;
  if (!e) return 0;
  const i = (t - e.t0) * FS, j = Math.floor(i);
  if (j < 0 || j + 1 >= e.wave.length) return 0;
  return (e.wave[j] + (e.wave[j + 1] - e.wave[j]) * (i - j)) / (run.scale || 1);
}

function draw() {
  if (!run) return;
  requestAnimationFrame(draw);
  const s = run.samples;
  const now = s.length ? s[s.length - 1].t + Math.min(0.5, (performance.now() - run.seenAt) / 1000) - LAG_S : 0;
  if (run.est) {
    const peak = run.est.wave.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9);
    run.scale = run.scale ? run.scale + 0.05 * (peak - run.scale) : peak;
  }
  const clean = !!run.shown;

  // Oval: dışı karartılır, çevresi ilk ölçüm boyunca dolar, içi nabızla kızarır.
  const c = overlay.getContext('2d'), z = overlay.height / work.height, o = run.oval;
  c.clearRect(0, 0, overlay.width, overlay.height);
  const path = (to = 2 * Math.PI) => { c.beginPath(); c.ellipse(o.x * z, o.y * z, o.rx * z, o.ry * z, 0, -Math.PI / 2, -Math.PI / 2 + to); };
  if (mode === 'face') {
    path();
    c.rect(0, 0, overlay.width, overlay.height);
    c.fillStyle = '#4d071499';
    c.fill('evenodd');
  }
  if (clean) {
    path();
    c.fillStyle = `rgba(196,22,47,${(0.16 + 0.16 * waveAt(now)).toFixed(3)})`;
    c.fill();
  }
  c.lineWidth = 5 * z * work.height / stage.clientHeight * 0.8;
  c.strokeStyle = '#ffffff66';
  path(); c.stroke();
  const progress = run.present && s.length ? Math.min(1, (s[s.length - 1].t - s[0].t) / (MIN_S + 3)) : 0;
  if (progress) { c.strokeStyle = '#fff'; path(2 * Math.PI * progress); c.stroke(); }

  const g = wave.getContext('2d'), W = wave.width, H = wave.height;
  g.clearRect(0, 0, W, H);
  g.beginPath();
  for (let x = 0; x <= W; x += 2) {
    const y = H / 2 - waveAt(now - SWEEP_S * (1 - x / W)) * H * 0.42;
    x ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.lineWidth = H / 22; g.lineJoin = 'round';
  g.strokeStyle = clean ? '#c4162f' : '#dcb9be';
  g.stroke();
}

// ---------- düğmeler ----------

function setMode(m) {
  if (run) stop();
  mode = stage.dataset.mode = m;
  $('tabFace').setAttribute('aria-pressed', m === 'face');
  $('tabFinger').setAttribute('aria-pressed', m === 'finger');
  $('status').textContent = HINT[m];
}
$('tabFace').onclick = () => setMode('face');
$('tabFinger').onclick = () => setMode('finger');
$('go').onclick = () => (run ? stop() : start());
addEventListener('resize', () => { if (run) { layout(); resetSignal(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && run) stop('Sayfadan çıkınca ölçüm durdu.'); });
setMode('face');
