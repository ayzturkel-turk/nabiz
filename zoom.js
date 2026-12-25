// Yüzü karenin neresinde ve ne kadar uzakta olursa olsun bulur, sonra oraya yakınlaşıp takip eder.
// Yüz modeli küçük yüzleri göremez; bu yüzden ona hep yüzün büyük göründüğü bir parça verilir.
(function () {
  'use strict';
  const FACE = 0.55;   // yüz, parçanın yüksekliğinin bu kadarı olsun
  const LOST = 10;     // bu kadar kare üst üste bulunamazsa yeniden aranır

  class Zoom {
    // view: videonun ekranda görünen kısmı {x, y, w, h} (video pikseli); parça hep onun içinde ve aynı orandadır
    constructor(view) {
      this.view = view;
      this.plan = [];
      for (const [scale, n] of [[1, 1], [0.6, 2], [0.36, 4], [0.22, 7]]) {
        for (const j of middleFirst(n)) for (const i of middleFirst(n)) {
          this.plan.push(this.fit(view.x + view.w * (n > 1 ? scale / 2 + (1 - scale) * i / (n - 1) : 0.5), view.y + view.h * (n > 1 ? scale / 2 + (1 - scale) * j / (n - 1) : 0.5), view.h * scale));
        }
      }
      this.next = 0; this.missed = 0; this.locked = false;
      this.region = this.plan[0];
    }

    fit(cx, cy, h) {
      const v = this.view;
      h = Math.min(h, v.h);
      const w = h * v.w / v.h;
      return { x: Math.min(v.x + v.w - w, Math.max(v.x, cx - w / 2)), y: Math.min(v.y + v.h - h, Math.max(v.y, cy - h / 2)), w, h };
    }

    // face: bulunan yüzün kutusu {x, y, h} (merkez ve boy, video pikseli) ya da null → parça değiştiyse true
    update(face) {
      const r = this.region;
      if (!face) {
        if (this.locked && ++this.missed < LOST) return false;
        this.locked = false;
        this.next = (this.next + 1) % this.plan.length;
        this.region = this.plan[this.next];
        return true;
      }
      const want = this.fit(face.x, face.y, face.h / FACE), first = !this.locked;
      this.locked = true; this.missed = 0; this.next = -1; // yüz kaybolursa aramaya baştan başla
      // Parça her karede kaymasın: her kayma görüntüyü biraz değiştirir. Ancak yüz ortadan uzaklaşınca taşınır.
      const off = Math.max(Math.abs(want.x - r.x) / r.w, Math.abs(want.y - r.y) / r.h), size = want.h / r.h;
      if (!first && off < 0.12 && size > 0.8 && size < 1.25) return false;
      if (first && off < 0.02 && Math.abs(size - 1) < 0.02) return false;
      this.region = want;
      return true;
    }
  }

  const middleFirst = (n) => Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(a - (n - 1) / 2) - Math.abs(b - (n - 1) / 2));

  window.Zoom = Zoom;
})();
