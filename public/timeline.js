/* 時間軸（canvas）：八拍刻度、音樂波形、隊形區塊、循環區段、團員回報旗子、播放頭 */
class Timeline {
  constructor(canvas, cb) {
    this.c = canvas;
    this.cb = cb || {};
    this.data = { ch: null, max: 32, peaks: null, duration: 0, loop: null, bad: new Set(), selId: null };
    this.count = 0;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas);
    this.resize();
    let dragging = false;
    canvas.addEventListener('pointerdown', (e) => {
      const { x, y } = this.local(e);
      const H = this.c.clientHeight;
      if (y > H - this.bandH - 4) {
        const f = this.blockAt(x);
        if (f && this.cb.onSelect) { this.cb.onSelect(f.id); return; }
      }
      dragging = true;
      canvas.setPointerCapture(e.pointerId);
      if (this.cb.onSeek) this.cb.onSeek(this.toCount(x), false);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (dragging && this.cb.onSeek) this.cb.onSeek(this.toCount(this.local(e).x), false);
      else {
        const { x, y } = this.local(e);
        const H = this.c.clientHeight;
        canvas.style.cursor = y > H - this.bandH - 4 && this.blockAt(x) ? 'pointer' : 'col-resize';
      }
    });
    const end = (e) => { if (dragging) { dragging = false; if (this.cb.onSeek) this.cb.onSeek(this.toCount(this.local(e).x), true); } };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', () => { dragging = false; });
  }
  get pad() { return 14; }
  get bandH() { return 26; }
  local(e) { const r = this.c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.c.width = Math.max(1, this.c.clientWidth * dpr);
    this.c.height = Math.max(1, this.c.clientHeight * dpr);
    this.draw(this.count);
  }
  X(count) { const W = this.c.clientWidth; return this.pad + (count / this.data.max) * (W - 2 * this.pad); }
  toCount(x) {
    const W = this.c.clientWidth;
    return Math.max(0, Math.min(this.data.max, ((x - this.pad) / (W - 2 * this.pad)) * this.data.max));
  }
  blockAt(x) {
    const c = this.toCount(x);
    const fs = this.data.ch ? Core.sorted(this.data.ch) : [];
    let hit = null;
    fs.forEach((f, i) => {
      const end = fs[i + 1] ? fs[i + 1].count : this.data.max;
      if (c >= f.count - 0.5 && c < end) hit = f;
    });
    return hit;
  }
  setData(d) { Object.assign(this.data, d); this.draw(this.count); }
  draw(count) {
    this.count = count;
    const ctx = this.c.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const W = this.c.clientWidth, H = this.c.clientHeight;
    if (!W || !H) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const { ch, max, peaks, duration, loop, bad, selId } = this.data;
    if (!ch) return;
    const spb = 60 / ch.bpm;
    const rulerH = 18, bandTop = H - this.bandH, waveTop = rulerH + 2, waveH = bandTop - waveTop - 6;
    const pxPer = (W - 2 * this.pad) / max;
    const font = getComputedStyle(document.body).getPropertyValue('--num') || 'sans-serif';

    // 循環區段
    if (loop) {
      ctx.fillStyle = 'rgba(255,178,63,.13)';
      ctx.fillRect(this.X(loop.a), 0, this.X(loop.b) - this.X(loop.a), H);
      ctx.fillStyle = '#FFB23F';
      ctx.fillRect(this.X(loop.a) - 1, 0, 2, H);
      ctx.fillRect(this.X(loop.b) - 1, 0, 2, H);
    }

    // 八拍刻度
    const every = pxPer * 8 >= 22 ? 1 : pxPer * 8 >= 11 ? 2 : 4;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 14px ${font}`;
    for (let k = 0; k <= max; k += 1) {
      const x = this.X(k);
      if (k % 8 === 0) {
        const n = k / 8;
        ctx.fillStyle = 'rgba(236,236,241,.16)';
        ctx.fillRect(x, rulerH, 1, bandTop - rulerH);
        if (n % every === 0) { ctx.fillStyle = 'rgba(236,236,241,.55)'; ctx.fillText(String(n + 1), x + Math.min(10, pxPer * 4), 9); }
      } else if (pxPer >= 5) {
        ctx.fillStyle = 'rgba(236,236,241,.07)';
        ctx.fillRect(x, rulerH + 6, 1, bandTop - rulerH - 12);
      }
    }

    // 波形
    const mid = waveTop + waveH / 2;
    if (peaks && duration) {
      for (let x = this.pad; x < W - this.pad; x += 2) {
        const t = this.toCount(x) * spb + ch.offset;
        if (t < 0 || t > duration) continue;
        const v = peaks[Math.min(peaks.length - 1, Math.floor((t / duration) * peaks.length))];
        const h = Math.max(1, v * waveH * 0.95);
        ctx.fillStyle = this.toCount(x) <= count ? '#A68BFF' : 'rgba(236,236,241,.26)';
        ctx.fillRect(x, mid - h / 2, 1.4, h);
      }
    } else {
      // 沒有音樂：畫節拍點
      for (let k = 0; k < max; k++) {
        const x = this.X(k);
        ctx.fillStyle = k <= count ? '#A68BFF' : 'rgba(236,236,241,.22)';
        const r = k % 8 === 0 ? 3 : 1.6;
        if (pxPer >= 3 || k % 8 === 0) { ctx.beginPath(); ctx.arc(x, mid, r, 0, Math.PI * 2); ctx.fill(); }
      }
    }

    // 隊形區塊
    const fs = Core.sorted(ch);
    ctx.font = `600 14px "Plus Jakarta Sans", "Noto Sans TC", sans-serif`;
    ctx.textAlign = 'left';
    fs.forEach((f, i) => {
      const nxt = fs[i + 1];
      const holdEnd = nxt ? nxt.count - nxt.trans : max;
      const x0 = this.X(f.count), x1 = this.X(holdEnd);
      const isSel = f.id === selId;
      ctx.fillStyle = isSel ? 'rgba(128,84,237,.42)' : 'rgba(236,236,241,.07)';
      roundRect(ctx, x0, bandTop, Math.max(2, x1 - x0 - 1), this.bandH - 4, 5);
      ctx.fill();
      if (isSel) { ctx.strokeStyle = '#8054ED'; ctx.lineWidth = 1.5; ctx.stroke(); }
      if (bad && bad.has(f.id)) { ctx.fillStyle = '#F0616D'; ctx.fillRect(x0 + 2, bandTop + this.bandH - 7, Math.max(2, x1 - x0 - 5), 2); }
      ctx.save();
      ctx.beginPath(); ctx.rect(x0, bandTop, Math.max(0, x1 - x0 - 3), this.bandH); ctx.clip();
      ctx.fillStyle = isSel ? '#fff' : 'rgba(236,236,241,.75)';
      ctx.fillText(`${i + 1} ${f.name}`, x0 + 6, bandTop + (this.bandH - 4) / 2 + 1);
      ctx.restore();
      if (nxt && nxt.trans > 0) {
        const t0 = this.X(nxt.count - nxt.trans), t1 = this.X(nxt.count);
        ctx.save();
        roundRect(ctx, t0, bandTop, Math.max(2, t1 - t0 - 1), this.bandH - 4, 5);
        ctx.clip();
        ctx.fillStyle = 'rgba(255,178,63,.18)';
        ctx.fillRect(t0, bandTop, t1 - t0, this.bandH);
        ctx.strokeStyle = 'rgba(255,178,63,.55)';
        ctx.lineWidth = 1;
        for (let x = t0 - this.bandH; x < t1; x += 6) { ctx.beginPath(); ctx.moveTo(x, bandTop + this.bandH); ctx.lineTo(x + this.bandH, bandTop); ctx.stroke(); }
        ctx.restore();
      }
    });

    // 團員回報
    (ch.flags || []).forEach((fl) => {
      if (fl.done || fl.count == null) return;
      const x = this.X(fl.count);
      ctx.fillStyle = '#F58AB5';
      ctx.fillRect(x, waveTop - 2, 1.5, 16);
      ctx.beginPath(); ctx.moveTo(x + 1.5, waveTop - 2); ctx.lineTo(x + 10, waveTop + 2); ctx.lineTo(x + 1.5, waveTop + 6); ctx.fill();
    });

    // 播放頭
    const px = this.X(Math.max(0, count));
    ctx.fillStyle = '#ECECF1';
    ctx.fillRect(px - 1, 0, 2, H);
    ctx.beginPath(); ctx.moveTo(px - 6, 0); ctx.lineTo(px + 6, 0); ctx.lineTo(px, 8); ctx.fill();
  }
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* 嗶聲：倒數「5 6 7 8」與節拍器 */
const Beeper = {
  ctx: null,
  ensure() {
    if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  },
  beep(freq, dur, vol) {
    const c = this.ensure();
    if (!c) return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle';
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.35, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + (dur || 0.09));
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + (dur || 0.09) + 0.02);
  },
  async peaks(arrayBuffer, n) {
    const c = this.ensure();
    if (!c) return null;
    const buf = await c.decodeAudioData(arrayBuffer);
    const data = buf.getChannelData(0);
    const out = new Float32Array(n);
    const step = Math.max(1, Math.floor(data.length / n));
    let mx = 0;
    for (let i = 0; i < n; i++) {
      let m = 0;
      const s = i * step;
      for (let j = s; j < s + step && j < data.length; j += 4) { const v = Math.abs(data[j]); if (v > m) m = v; }
      out[i] = m;
      if (m > mx) mx = m;
    }
    if (mx > 0) for (let i = 0; i < n; i++) out[i] /= mx;
    return { peaks: out, duration: buf.duration };
  },
};
