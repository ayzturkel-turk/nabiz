// Nabız modeli (ME-rPPG): binlerce gerçek yüz videosuyla eğitilmiş, 36×36 yüz karesinden kan akışı dalgası çıkarır.
// vendor/ klasöründen yüklenir, telefonun içinde ayrı bir iş parçacığında çalışır; görüntü dışarı gitmez.
(function () {
  'use strict';
  const WAIT = 4; // işlenmeyi bekleyen kare bu sayıyı geçerse yeni kare atlanır (yavaş telefon)

  // → { push(tile, t, done(value)), restart() }
  window.loadHeartModel = () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('heart-worker.js?v=6', document.baseURI), { type: 'module' });
    const waiting = new Map();
    let id = 0, fresh = true;
    worker.onerror = (e) => reject(new Error(e.message || 'nabız modeli açılamadı'));
    worker.onmessage = ({ data }) => {
      if (data.ready) {
        resolve({
          restart() { fresh = true; waiting.clear(); },
          push(tile, t, done) {
            if (waiting.size >= WAIT) return;
            waiting.set(++id, done);
            worker.postMessage({ id, tile, t, fresh });
            fresh = false;
          },
        });
      } else if (data.id === undefined) reject(new Error(data.error));
      else {
        const done = waiting.get(data.id);
        waiting.delete(data.id);
        if (done && data.value !== undefined) done(data.value);
      }
    };
  });
})();
