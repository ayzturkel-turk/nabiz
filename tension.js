// Gerginlik göstergesi: kişinin önce kendi sakin hâli öğrenilir, sonra ondan ne kadar uzaklaştığı izlenir.
// Ölçülen şey bedenin hareketlenmesidir; sebebini (heyecan, kahve, merdiven, stres) bilemez, yalanı hiç bilemez.
// Eşikler, sakin oturan 16 gerçek kişide yanlış alarm az olsun diye seçildi (araclar/README.md).
(function () {
  'use strict';
  const LEARN_S = 30;      // her işaret için sakin hâl bu kadar geçerli saniyeden öğrenilir
  const NOW_S = 10;        // şimdiki hâl: son bu kadar saniyenin ortancası
  const BLINK_S = 30;      // göz kırpma bu kadar saniyede sayılır
  const HOLD = 5;          // düzey, bu kadar saniye üst üste görülmeden değişmez
  // [ad, birim, 1 puan, 2 puan]: sakin hâle göre artış
  const SIGNS = {
    heart: ['nabız', 10, 20], breath: ['nefes', 5, 8],
    blink: ['göz kırpma', 15, 30], head: ['baş hareketi', 1.2, 2.4], brow: ['kaş çatma', 0.2, 0.4], lips: ['dudak sıkma', 0.25, 0.5],
  };
  const BODY = ['heart', 'breath']; // yalnız yüz hareketi (konuşma, gülme) gerginlik sayılmaz: bedenden de bir işaret gerekir

  const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

  class Tension {
    constructor() { this.reset(); }
    reset() {
      this.second = null; this.looks = []; this.blinks = []; this.closed = false; this.lid = null;
      this.time = 0;
      this.signs = Object.fromEntries(Object.keys(SIGNS).map((k) => [k, { calm: null, list: [] }]));
      this.level = 0; this.next = 0; this.held = 0; this.changes = [];
    }

    // Her karede: look = sampler'ın yüz ölçüleri (yüz yoksa null), t: sn
    look(look, t) {
      if (!look) { this.lid = null; this.closed = false; return; }
      // Göz kırpma: kapak, kendi yavaş ortalamasının belirgin üstüne çıkıp geri iner. Aşağı bakmak uzun sürer, sayılmaz.
      if (this.lid === null) this.lid = look.blink;
      const up = look.blink - this.lid;
      if (!this.closed && up > 0.22) { this.closed = true; this.shutAt = t; }
      else if (this.closed && up < 0.1) { this.closed = false; if (t - this.shutAt < 0.5) this.blinks.push(t); }
      else if (this.closed && t - this.shutAt > 0.7) { this.closed = false; this.lid = look.blink; }
      if (!this.closed) this.lid += 0.05 * (look.blink - this.lid);
      this.looks.push({ t, ...look });
      while (this.looks[0].t < t - 1.5) this.looks.shift();
    }

    // Saniyede bir: nabız ve nefes (henüz yoksa null), yüz görünüyor mu
    update(t, heart, breath, ok) {
      const L = this.looks, now = { heart, breath, blink: null, head: null, brow: null, lips: null };
      this.blinks = this.blinks.filter((b) => b > t - BLINK_S);
      this.time = ok ? this.time + 1 : 0;
      if (ok && L.length > 8) {
        const sd = (k) => { const m = L.reduce((s, l) => s + l[k], 0) / L.length; return Math.sqrt(L.reduce((s, l) => s + (l[k] - m) ** 2, 0) / L.length); };
        now.head = Math.log(0.3 + Math.hypot(sd('yaw'), sd('pitch')));
        now.brow = median(L.map((l) => l.brow)); now.lips = median(L.map((l) => l.lips));
        if (this.time >= BLINK_S) now.blink = this.blinks.length * 60 / BLINK_S;
      }
      let body = 0, face = 0;
      this.changes = [];
      for (const [k, s] of Object.entries(this.signs)) {
        const [name, one, two] = SIGNS[k];
        if (now[k] === null || now[k] === undefined) { if (!ok) s.list.length = 0; s.now = null; continue; }
        s.list.push(now[k]);
        if (s.calm === null) { if (s.list.length < (k === 'blink' ? 5 : LEARN_S)) continue; s.calm = median(s.list); }
        if (s.list.length > NOW_S) s.list.splice(0, s.list.length - NOW_S);
        s.now = median(s.list);
        const d = s.now - s.calm, points = (d >= one) + (d >= two);
        if (points) this.changes.push({ key: k, name, diff: d, points });
        if (BODY.includes(k)) body += points; else face += points;
      }
      // Nefes tek başına yetmez: ara sıra yanlış ölçülür, konuşurken de değişir
      if (!this.changes.some((c) => c.key === 'heart')) body = Math.min(1, body);
      const sum = body && body + Math.min(2, face), want = sum >= 4 ? 2 : sum >= 2 ? 1 : 0;
      this.held = want === this.next ? this.held + 1 : 1;
      this.next = want;
      if (this.held >= HOLD) this.level = want;
    }

    get ready() { return this.signs.heart.calm !== null; }
    get left() { return LEARN_S - this.signs.heart.list.length; }

    // Ekrandaki açıklama: "nabız +12, göz kırpma 2 kat"
    get reason() {
      return this.changes.sort((a, b) => b.points - a.points).map(({ key, name, diff }) =>
        BODY.includes(key) ? `${name} +${Math.round(diff)}` : `${name} arttı`).join(', ');
    }
  }

  window.Tension = Tension;
})();
