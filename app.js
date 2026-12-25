'use strict';
const $ = (id) => document.getElementById(id);
const stage = $('stage'), video = $('video'), overlay = $('overlay'), wave = $('wave');
const { MIN_S, FS, analyze, Stabilizer, Follower } = Pulse;
const NOTE = $('note').textContent;

const HINT = {
  face: 'Yüzüne önden ışık gelsin. Telefonu yakına, bir yere daya ve düz bak.',
  finger: 'Parmak ucunla arka kamerayı ve yanındaki flaşı birlikte, bastırmadan kapat.',
};
const SWEEP_S = 6;       // dalga grafiğinde görünen süre
const LAG_S = 1;         // dalganın son kısmı henüz oturmadığı için gecikmeli çizilir

let mode = 'face';
let faceModel = null;    // yüz modeli yüklenene kadar null
const faceReady = loadFaceModel().then((m) => { faceModel = m; }).catch((e) => console.warn('Yüz modeli yüklenemedi, yedek yöntem kullanılacak:', e));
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
    if (mode === 'face' && !faceModel) {
      $('status').textContent = 'Yüz modeli yükleniyor (yalnız ilk açılışta uzun sürer)…';
      await faceReady;
    }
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
  run = newRun(stream, torch);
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
  $('note').textContent = NOTE;
  $('detail').textContent = last ? 'Son ölçüm' : 'Ölçüm tamamlanmadı';
  $('status').textContent = message || HINT[mode];
  setBusy(false);
}

function newRun(stream, torch) {
  return {
    stream, torch, last: null, lock: null, scale: 0, seenAt: 0,
    samples: [], stable: mode === 'face' ? new Follower() : new Stabilizer(), est: null, shown: null, ticks: 0, lastTick: 0,
    lum: 0, share: 0, speed: 0, ok: true,
  };
}

// ---------- ölçüm ----------

function layout() {
  const w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  overlay.width = w * dpr; overlay.height = h * dpr;
  wave.width = wave.clientWidth * dpr; wave.height = wave.clientHeight * dpr;
  work.height = 420; work.width = Math.round(420 * w / h);
  run.sampler = new Sampler(work.width, work.height, mode, faceModel);
  run.stable = mode === 'face' ? new Follower() : new Stabilizer();
  run.samples = [];
}

function onFrame(now, meta) {
  if (!run) return;
  video.requestVideoFrameCallback(onFrame);
  const t = (meta.captureTime ?? now) / 1000;
  const s = run.samples, prev = s.length ? s[s.length - 1].t : null;
  if (prev !== null && t <= prev && prev - t < 1) return;
  if (prev !== null && t < prev) s.length = 0; // kamera saati geri sardı

  // Videonun ekranda görünen (ortadan kırpılmış) kısmını al
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw) return;
  const k = Math.max(work.width / vw, work.height / vh);
  const cw = work.width / k, ch = work.height / k;
  wctx.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, work.width, work.height);
  const got = run.sampler.read(wctx.getImageData(0, 0, work.width, work.height).data, work);

  s.push({ t, c: got.c, m: got.m, ok: got.ok });
  while (s[0].t < t - 20) s.shift();
  run.seenAt = performance.now();
  run.ok = got.ok;
  run.lum += 0.1 * (got.lum - run.lum);
  run.share += 0.1 * (got.share - run.share);
  run.speed += 0.05 * (run.sampler.speed - run.speed);

  if (t - run.lastTick >= 0.5 || t < run.lastTick) {
    run.lastTick = t;
    run.est = analyze(s, mode);
    if (++run.ticks % 2 === 0) {
      run.shown = run.stable.update(run.est);
      if (run.shown) run.last = run.shown;
    }
    render();
  }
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

function render() {
  const s = run.samples, e = run.est;
  const clean = s.reduce((n, x, i) => n + (i && x.ok ? Math.min(0.3, x.t - s[i - 1].t) : 0), 0);
  const dark = mode === 'face' && run.lum < 45;
  let msg;
  if (run.shown && !run.stable.held) msg = 'Sinyal temiz. İstediğinde bitir.';
  else if (run.shown) msg = 'Kısa bir bozulma oldu, ölçüm sürüyor.';
  else if (mode === 'face' && !run.ok) msg = 'Yüzünü göremiyorum. Yüzün tamamen görünsün, telefona düz bak.';
  else if (mode === 'finger' && !run.ok) {
    msg = HINT.finger + (run.torch ? ' Görüntü tamamen kırmızı olmalı.' : ' Bu tarayıcı flaşı açamadı, parmağını parlak bir ışığa tut.');
  } else if (dark) msg = 'Çok karanlık. Yüzüne ışık gelecek bir yere geç.';
  else if (mode === 'face' && run.share < 0.3) msg = 'Yüzünü buldum ama uzak. Telefonu yaklaştır.';
  else if (!e) msg = `${mode === 'face' ? 'Yüzünü buldum, ölçülüyor' : 'Ölçülüyor'}, ilk sonuç için ${Math.max(1, Math.ceil(MIN_S - clean) + 3)} sn.`;
  else if (mode === 'face' ? run.stable.quality > 0.7 : e.clean) msg = 'Sinyal bulundu, doğrulanıyor…';
  else if (mode === 'finger') msg = 'Sinyal zayıf. Parmağını biraz daha hafif bastır.';
  else if (run.speed > 1) msg = 'Çok hareket var. Telefonu bir yere dayarsan daha çabuk bulur.';
  else msg = 'Sinyal zayıf. Yüzünü pencereye ya da lambaya dön.';
  setText($('status'), msg);
  showBpm(run.shown);
  const sure = mode === 'face' ? run.stable.quality : e ? e.quality : 0;
  setText($('detail'), run.shown ? (sure > (mode === 'face' ? 0.95 : 0.75) ? 'Güven: yüksek' : 'Güven: orta')
    : run.last ? `Son ölçüm ${Math.round(run.last)}` : 'Ölçülüyor');
  const fps = s.length > 1 ? (s.length - 1) / (s[s.length - 1].t - s[0].t) : 0;
  $('note').textContent = `Tanı: ${mode === 'face' ? 'yüz' : 'parmak'}, ${fps.toFixed(0)} kare/sn, ışık ${run.lum.toFixed(0)}, `
    + `kapsama %${(run.share * 100).toFixed(0)}, hareket ${run.speed.toFixed(1)}, sinyal %${e ? (sure * 100).toFixed(0) : '-'}, aday ${e ? Math.round((mode === 'face' ? run.stable.guess : e.bpm) || 0) || '-' : '-'}`
    + (mode === 'face' ? `, yüz modeli ${faceModel ? 'var' : 'YOK'}, ` : `, flaş ${run.torch ? 'açık' : 'yok'}, `) + `${video.videoWidth}×${video.videoHeight}`;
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

  // Yüz modeli yüzü bulduysa onun çizgisi, yoksa oval: dışı karartılır, içi nabızla kızarır.
  const c = overlay.getContext('2d'), z = overlay.height / work.height, o = run.sampler.oval;
  c.clearRect(0, 0, overlay.width, overlay.height);
  const face = run.sampler.outline;
  const path = (to = 2 * Math.PI) => {
    c.beginPath();
    if (face) {
      const n = Math.round(face.length * to / (2 * Math.PI));
      for (let i = 0; i <= n; i++) c.lineTo(face[i % face.length][0] * z, face[i % face.length][1] * z);
    } else c.ellipse(o.x * z, o.y * z, o.rx * z, o.ry * z, 0, -Math.PI / 2, -Math.PI / 2 + to);
  };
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
  c.lineJoin = 'round';
  if (mode === 'face' && faceModel && !face) c.setLineDash([12 * z, 10 * z]); // yüz henüz bulunmadı
  path(); c.stroke();
  c.setLineDash([]);
  const progress = s.length ? Math.min(1, (s[s.length - 1].t - s[0].t) / (MIN_S + 3)) : 0;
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
addEventListener('resize', () => { if (run) layout(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && run) stop('Sayfadan çıkınca ölçüm durdu.'); });
setMode('face');
