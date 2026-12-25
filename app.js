'use strict';
const $ = (id) => document.getElementById(id);
const stage = $('stage'), video = $('video'), overlay = $('overlay'), wave = $('wave');
const { MIN_S, MIN_FACE_S, FS, analyze, Stabilizer, Follower } = Pulse;

const STEPS = {
  self: ['Kamera yüzünü ve omuzlarını görsün.', 'Işık yüzüne gelsin.', 'Canlı ölçer. Sakin durursan daha çabuk bulur.'],
  other: ['Ölçeceğin kişiden izin al.', 'Kamerayı ona çevir. Yüzünü kendisi bulup yakınlaşır.', 'Yüzü ve omuzları görünsün, bir iki metre idealdir.'],
  finger: ['Parmak ucunla arka kamerayı ve flaşı birlikte kapat.', 'Hafifçe dokun. Bastırınca kan çekilir.', 'Elini masaya koy, kıpırdamadan bekle.'],
};
const SMALL = 25;        // yüz videoda bu kadar pikselden kısaysa ölçüm zayıflar
const GUESS = 0.5;       // yüz: bu olasılığın üstünde aday nabız soluk renkle, "tahmin" diye gösterilir
const LONG_S = 60;       // bu süre sonunda hâlâ sonuç yoksa başka yol öner
const SWEEP_S = 6;       // dalga grafiğinde görünen süre
const LAG_S = 1;         // dalganın son kısmı henüz oturmadığı için gecikmeli çizilir

let mode = 'face';
let other = false;       // yüz modu: arka kamerayla karşıdaki kişi
let faceModel = null;    // yüz modeli yüklenene kadar null
const faceReady = loadFaceModel().then((m) => { faceModel = m; }).catch((e) => console.warn('Yüz modeli yüklenemedi, yedek yöntem kullanılacak:', e));
let heart = null;        // nabız modeli yüklenene kadar null; yüklenemezse yalnız renk yöntemiyle ölçülür
const heartReady = loadHeartModel().then((m) => { heart = m; }).catch((e) => console.warn('Nabız modeli yüklenemedi:', e));
let run = null;          // süren ölçümün tüm durumu; null = durdu
const breath = new Breath();
const tension = new Tension();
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
  // Uzaktaki yüzde yeterli piksel kalsın diye yüksek çözünürlük istenir; kamera veremezse elindekini verir
  if (mode === 'face') return open(other ? { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } });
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
  setText($('status'), 'Kamera açılıyor…');
  let stream;
  try {
    stream = await openCamera();
    video.srcObject = stream;
    await video.play();
    if (mode === 'face' && !(faceModel && heart)) {
      $('status').textContent = 'Modeller yükleniyor (ilk açılışta biraz sürer)…';
      await Promise.all([faceReady, heartReady]);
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
  setState('live');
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
  const { stream, lock, last, lastBreath } = run;
  run = null;
  close(stream);
  lock?.release();
  video.srcObject = null;
  stage.classList.remove('live');
  for (const c of [overlay, wave]) c.getContext('2d').clearRect(0, 0, c.width, c.height);
  $('fill').style.strokeDasharray = last ? '100 100' : '0 100';
  setState(last ? 'done' : 'idle');
  showBpm(last);
  setText($('detail'), last ? 'Son ölçüm' : '');
  showBreath(lastBreath, lastBreath ? 'Son ölçüm' : 'Ölçülemedi');
  setText($('status'), message || (last ? meaning(last) : 'Ölçüm tamamlanmadı.'));
  setBusy(false);
}

// Yalnız genel bilgi: yetişkinde dinlenirken 60-100 olağan kabul edilir
function meaning(bpm) {
  if (bpm > 100) return 'Dinlenirken olağan aralık 60-100. Yeni hareket ettiysen birkaç dakika oturup tekrar ölç.';
  if (bpm < 60) return 'Dinlenirken olağan aralık 60-100. Spor yapanlarda daha düşük olması sık görülür.';
  return 'Dinlenirken olağan aralık 60-100.';
}

function newRun(stream, torch) {
  return {
    stream, torch, last: null, lock: null, scale: 0, seenAt: 0,
    samples: [], stable: mode === 'face' ? new Follower() : new Stabilizer(), est: null, shown: null, ticks: 0, lastTick: 0,
    lum: 0, share: 0, speed: 0, ok: true, side: 1, back: 1, tune: null, breath: null, lastBreath: null, zoom: null, size: 0, unit: 0, jump: null, lostAt: null,
  };
}

// ---------- ölçüm ----------

function layout() {
  const w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  overlay.width = w * dpr; overlay.height = h * dpr;
  wave.width = wave.clientWidth * dpr; wave.height = wave.clientHeight * dpr;
  work.height = 420; work.width = Math.round(420 * w / h);
  heart?.restart();
  run.sampler = new Sampler(work.width, work.height, mode, faceModel);
  run.stable = mode === 'face' ? new Follower() : new Stabilizer();
  run.samples = [];
  run.zoom = null;
  breath.reset();
  tension.reset();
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
  const view = { x: (vw - cw) / 2, y: (vh - ch) / 2, w: cw, h: ch };
  const zooming = mode === 'face' && faceModel;
  if (zooming && (!run.zoom || run.zoom.view.w !== view.w || run.zoom.view.h !== view.h)) run.zoom = new Zoom(view);
  const part = zooming ? run.zoom.region : view;
  wctx.drawImage(video, part.x, part.y, part.w, part.h, 0, 0, work.width, work.height);
  const got = run.sampler.read(wctx.getImageData(0, 0, work.width, work.height).data, work);
  if (zooming) { track(got, part, t); tension.look(got.look, t); }

  run.t0 ??= t;
  const sample = { t, c: got.c, m: got.m, ok: got.ok };
  if (heart && got.tile) heart.push(got.tile, t, (v) => { sample.h = v; });
  s.push(sample);
  while (s[0].t < t - 20) s.shift();
  run.seenAt = performance.now();
  run.ok = got.ok;
  run.lum += 0.1 * (got.lum - run.lum);
  run.share += 0.1 * (got.share - run.share);
  run.speed += 0.05 * ((got.speed ?? run.sampler.speed) - run.speed);
  if (got.side) { run.side += 0.05 * (got.side - run.side); run.back += 0.05 * (got.back - run.back); }
  if (mode === 'face') steadyCamera(t);

  if (t - run.lastTick >= 0.5 || t < run.lastTick) {
    run.lastTick = t;
    run.est = analyze(s, mode);
    if (++run.ticks % 2 === 0) {
      run.shown = run.stable.update(run.est);
      if (run.shown) run.last = run.shown;
      if (mode === 'face') { run.breath = breath.update(); if (run.breath) run.lastBreath = run.breath; tension.update(t, run.shown, run.breath, run.ok); }
    }
    render();
  }
}

// Parçadaki ölçüleri videonun tamamına çevirir ve yakınlaştırmayı günceller
function track(got, part, t) {
  const k = part.w / work.width, z = run.zoom;
  if (!got.ok) {
    run.outline = run.at = null;
    run.lostAt ??= t;
    // Yüz uzun süre yoksa dönen başka biri olabilir: eski kişinin nabzını ona taşıma
    if (t - run.lostAt > 3 && run.samples.some((x) => x.ok)) { run.samples.length = 0; run.stable = new Follower(); run.est = run.shown = null; heart?.restart(); breath.reset(); tension.reset(); }
    z.update(null);
    return;
  }
  run.lostAt = null;
  const line = run.sampler.outline.map(([x, y]) => [part.x + x * k, part.y + y * k]);
  const xs = line.map((p) => p[0]), ys = line.map((p) => p[1]), top = Math.min(...ys), h = Math.max(...ys) - top;
  run.outline = line;
  run.size = h;
  const m = got.m, x = part.x + m[0] * k, y = part.y + m[1] * k;
  run.unit ||= h;
  m[0] = x / run.unit * 100; m[1] = y / run.unit * 100; m[2] = 100 * Math.log(m[2] * k); // video ölçüsünde: parça değişince sıçramaz
  got.speed = run.at ? Math.hypot(x - run.at[0], y - run.at[1]) / h * 260 : 0;
  run.at = [x, y];
  // Parça kayınca arka plan da değişir; bu bir ışık değişimi değildir, farkı çıkar
  if (run.jump?.moved) run.jump.gap = run.jump.last.map((v, i) => v - m[3 + i]);
  const gap = run.jump?.gap || [0, 0, 0];
  for (let i = 0; i < 3; i++) m[3 + i] += gap[i];
  const face = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: top + h / 2, h };
  breath.push(video, video.videoWidth, video.videoHeight, face, t);
  const moved = z.update(face);
  run.jump = { gap, last: m.slice(3, 6), moved };
}

// Telefon pozlamayı ve renk ayarını sürekli değiştirir; bu, nabızdan çok daha büyük bir dalgadır. Yüz bulunup
// ışık oturunca ayarlar kilitlenir. Desteklenmiyorsa dokunulmaz; görüntü bozulursa geri açılır.
async function steadyCamera(t) {
  const me = run, track = me.stream?.getVideoTracks()[0];
  if (!track?.getCapabilities) return;
  if (me.tune === null) me.tune = { since: t, state: 'bekle' };
  const u = me.tune;
  if (!me.ok) { if (u.state === 'bekle') u.since = t; return; }
  if (u.state === 'bekle' && t - u.since > 2) {
    u.state = 'geçiş';
    const caps = track.getCapabilities(), now = track.getSettings(), set = {};
    if (caps.whiteBalanceMode?.includes('manual')) {
      set.whiteBalanceMode = 'manual';
      if (caps.colorTemperature && now.colorTemperature) set.colorTemperature = now.colorTemperature;
    }
    if (caps.exposureMode?.includes('manual') && now.exposureTime) {
      set.exposureMode = 'manual'; set.exposureTime = now.exposureTime;
      if (caps.iso && now.iso) set.iso = now.iso;
    }
    u.lum = me.lum;
    if (!Object.keys(set).length) { u.state = 'yok'; return; }
    try { await track.applyConstraints({ advanced: [set] }); u.state = 'kilitli'; } catch { u.state = 'yok'; }
  } else if (u.state === 'kilitli' && (me.lum < 0.6 * u.lum || me.lum > 1.6 * u.lum)) {
    u.state = 'açık'; // ışık gerçekten değişti ya da kilit görüntüyü bozdu
    track.applyConstraints({ advanced: [{ exposureMode: 'continuous', whiteBalanceMode: 'continuous' }] }).catch(() => {});
  }
}

// ---------- ekran ----------

function setState(s) { document.body.dataset.state = s; }

function setBusy(busy) {
  for (const id of ['go', 'tabFace', 'tabOther', 'tabFinger']) $(id).disabled = busy;
  const last = document.body.dataset.state === 'done';
  $('go').textContent = run ? 'Bitir' : last ? 'Tekrar ölç' : 'Ölçümü başlat';
  $('go').classList.toggle('stop', !!run);
}

function showBpm(v, guess = false) {
  setText($('bpm'), v ? (guess ? '~' : '') + Math.round(v) : '--');
  $('bpm').classList.toggle('none', !v);
  $('bpm').classList.toggle('guess', !!v && guess);
}

function showBreath(rate, note) {
  setText($('breath'), rate ? String(Math.round(rate)) : '--');
  setText($('breathNote'), note);
}

const LEVELS = ['Sakin hâline yakın', 'Biraz yükseldi', 'Belirgin yükseldi'];
function showTension() {
  const { ready, level, reason } = tension;
  $('tension').dataset.level = ready ? level : '';
  setText($('level'), ready ? LEVELS[level] : run.shown ? `Sakin hâl öğreniliyor, ${tension.left} sn` : 'Önce nabız bulunmalı');
  setText($('why'), ready && level ? reason : '');
  $('calm').hidden = !ready;
}
$('calm').onclick = () => { tension.reset(); if (run) showTension(); };

function setText(el, text) { if (el.textContent !== text) el.textContent = text; } // ekran okuyucuyu boşuna konuşturma

function setChecks(list) {
  const html = list.map(([name, value, level]) => `<li class="${level}"><b>${value}</b>${name}</li>`).join('');
  if ($('checks').innerHTML !== html) $('checks').innerHTML = html;
}

function render() {
  const s = run.samples, e = run.est, face = mode === 'face';
  const clean = s.reduce((n, x, i) => n + (i && x.ok ? Math.min(0.3, x.t - s[i - 1].t) : 0), 0);
  const sure = !e ? 0 : face ? run.stable.quality : e.quality;
  const guess = !run.shown && face && e && run.ok && sure >= GUESS ? run.stable.guess : 0;
  const far = face && run.ok && run.size > 0 && run.size < SMALL, shaky = face && run.speed > 1.2;
  const dark = face && run.ok && run.lum < 35, dim = face && run.ok && run.lum < 70;
  const back = face && run.ok && run.back > 2, side = face && run.ok && run.side > 1.8;

  if (face) {
    setChecks([
      ['Yüz', !run.ok ? 'Yok' : far ? 'Uzak' : 'Tamam', !run.ok || far ? 'warn' : 'good'],
      ['Işık', !run.ok ? '–' : dark ? 'Yetersiz' : back ? 'Arkadan' : side ? 'Yandan' : dim ? 'Loş' : 'İyi', !run.ok ? '' : dim || back || side ? 'warn' : 'good'],
      ['Sabitlik', !run.ok ? '–' : shaky ? 'Titriyor' : 'İyi', !run.ok ? '' : shaky ? 'warn' : 'good'],
    ]);
  } else {
    setChecks([
      ['Parmak', run.ok ? 'Tamam' : 'Yok', run.ok ? 'good' : 'warn'],
      ['Flaş', run.torch ? 'Açık' : 'Kapalı', run.torch ? 'good' : 'warn'],
      ['Sinyal', !e ? '–' : sure > 0.55 ? 'İyi' : 'Zayıf', !e ? '' : sure > 0.55 ? 'good' : 'warn'],
    ]);
  }

  const wait = face ? MIN_FACE_S : MIN_S + 2;
  let msg;
  if (run.shown && !run.stable.held) msg = 'Canlı ölçülüyor.';
  else if (run.shown) msg = 'Kısa bir bozulma oldu, ölçüm sürüyor.';
  else if (face && !run.ok) msg = other ? 'Yüz arıyorum. Karşındakinin yüzü görünsün.' : 'Yüzünü arıyorum. Yüzün kamerada görünsün.';
  else if (!face && !run.ok) msg = run.torch ? 'Parmağınla kamerayı ve flaşı birlikte kapat. Görüntü tamamen kırmızı olmalı.' : 'Flaş açılamadı. Parmağını kameraya koyup parlak bir ışığa tut.';
  else if (dark) msg = other ? 'Çok karanlık. Yüzüne biraz ışık gelsin.' : 'Çok karanlık. Ekran parlaklığını sonuna kadar aç ya da ışığı yak.';
  else if (far && !guess) msg = 'Yüz çok uzakta, ölçüm zayıf kalabilir. Biraz yaklaşmak işe yarar.';
  else if (shaky && !guess) msg = 'Çok hareket var. Ölçüyorum ama biraz durulunca daha çabuk bulur.';
  else if (s.length && s[s.length - 1].t - run.t0 > LONG_S) msg = face ? 'Sinyal zayıf kalıyor. Yüze daha çok ışık gelmesi en çok işe yarayan şey.' : 'Sinyal zayıf kalıyor. Parmağını ısıt ve daha hafif dokun.';
  else if (!e) msg = `İlk sonuç için ${Math.max(1, Math.ceil(wait - clean))} saniye.`;
  else if (back && !guess) msg = 'Işık arkadan geliyor. Ölçüyorum ama yüz ışığa dönerse daha çabuk bulur.';
  else if (side && !guess) msg = 'Işık yandan geliyor. Ölçüyorum ama yüz ışığa dönerse daha çabuk bulur.';
  else if (dim && !guess) msg = 'Işık loş, biraz uzun sürebilir.';
  else if (guess) msg = 'Nabza benzer bir dalga buldum, emin olmak için bekliyorum.';
  else msg = face ? 'Sinyal aranıyor. Biraz sakin durursan daha çabuk bulur.' : 'Sinyal zayıf. Parmağını biraz daha hafif bastır.';
  setText($('status'), msg);
  showBpm(run.shown || guess, !run.shown);
  setText($('detail'), run.shown ? (sure > (face ? 0.95 : 0.75) ? 'Güven: yüksek' : 'Güven: orta') : guess ? 'Tahmin, kesin değil' : 'Ölçülüyor');
  if (face) {
    const wait = Math.ceil(Breath.FIRST_S + 3 - breath.seconds);
    showBreath(run.breath, run.breath ? 'Canlı' : !run.ok ? '' : breath.seen < 8 ? 'Omuzları da kareye al' : wait > 0 ? `${wait} sn` : 'Aranıyor');
  }
  if (face) showTension();
  // Halka: ilk yarısı gereken süre, ikinci yarısı sinyalin gücü
  const fill = run.shown ? 100 : 45 * Math.min(1, clean / wait) + 45 * sure;
  $('fill').style.strokeDasharray = `${fill.toFixed(0)} 100`;
  const fps = s.length > 1 ? (s.length - 1) / (s[s.length - 1].t - s[0].t) : 0;
  $('note').textContent = `${face ? (other ? 'karşıdaki' : 'yüz') : 'parmak'}, ${fps.toFixed(0)} kare/sn, ışık ${run.lum.toFixed(0)}, `
    + `${face ? `yüz ${run.size.toFixed(0)} px` : `kapsama %${(run.share * 100).toFixed(0)}`}, hareket ${run.speed.toFixed(1)}, sinyal %${e ? (sure * 100).toFixed(0) : '-'}, aday ${e ? Math.round((face ? run.stable.guess : e.bpm) || 0) || '-' : '-'}`
    + (face ? `, nefes ${breath.seen || 0}/32 %${(breath.quality * 100).toFixed(0)}, model ${faceModel ? 'var' : 'YOK'}/${heart ? 'var' : 'YOK'}, kamera kilidi ${run.tune?.state || 'yok'}, ` : `, flaş ${run.torch ? 'açık' : 'yok'}, `) + `${video.videoWidth}×${video.videoHeight}`;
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

  // Bulunan yüzün çizgisi (videodaki yerinde); nabız doğrulanınca içi her atımda hafifçe kızarır.
  const c = overlay.getContext('2d'), z = overlay.height / work.height, o = run.sampler.oval, v = run.zoom?.view, unit = overlay.width / stage.clientWidth;
  c.clearRect(0, 0, overlay.width, overlay.height);
  c.beginPath();
  if (run.outline && v) { for (const [x, y] of run.outline) c.lineTo((x - v.x) / v.w * overlay.width, (y - v.y) / v.h * overlay.height); c.closePath(); }
  else if (mode === 'finger' || !faceModel) c.ellipse(o.x * z, o.y * z, o.rx * z, o.ry * z, 0, 0, 2 * Math.PI);
  if (clean) { c.fillStyle = `rgba(196,22,47,${(0.14 + 0.14 * waveAt(now)).toFixed(3)})`; c.fill(); }
  if (mode === 'face') { c.lineWidth = 2.5 * unit; c.strokeStyle = '#fff'; c.stroke(); }

  const g = wave.getContext('2d'), W = wave.width, H = wave.height;
  g.clearRect(0, 0, W, H);
  g.beginPath();
  for (let x = 0; x <= W; x += 2) {
    const y = H / 2 - waveAt(now - SWEEP_S * (1 - x / W)) * H * 0.42;
    x ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.lineWidth = H / 22; g.lineJoin = 'round';
  g.strokeStyle = clean ? '#c4162f' : '#cfb5b9';
  g.stroke();
}

// ---------- düğmeler ----------

function setMode(m, away = false) {
  if (run) stop();
  mode = document.body.dataset.mode = m;
  other = away;
  const who = document.body.dataset.who = m === 'finger' ? 'finger' : away ? 'other' : 'self';
  for (const [id, w] of [['tabFace', 'self'], ['tabOther', 'other'], ['tabFinger', 'finger']]) $(id).setAttribute('aria-pressed', who === w);
  $('steps').innerHTML = STEPS[who].map((t) => `<li>${t}</li>`).join('');
  // Halka, kamera penceresinin çevresi: yüzde yuvarlak köşeli dikdörtgen, parmakta daire; üst ortadan başlar
  const [H, R] = m === 'face' ? [400, 38] : [300, 147], B = H - 3;
  $('ring').setAttribute('viewBox', `0 0 300 ${H}`);
  const arc = (x, y) => `A${R} ${R} 0 0 1 ${x} ${y}`;
  for (const p of $('ring').children) p.setAttribute('d', `M150 3H${297 - R}${arc(297, 3 + R)}V${B - R}${arc(297 - R, B)}H${3 + R}${arc(3, B - R)}V${3 + R}${arc(3 + R, 3)}H150`);
  $('fill').style.strokeDasharray = '0 100';
  setState('idle');
  setText($('status'), '');
  setBusy(false);
}
$('tabFace').onclick = () => setMode('face');
$('tabOther').onclick = () => setMode('face', true);
$('tabFinger').onclick = () => setMode('finger');
$('go').onclick = () => (run ? stop() : start());
addEventListener('resize', () => { if (run) layout(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && run) stop('Sayfadan çıktığın için ölçüm durdu.'); });
setMode('face');
