/* 舞台畫面（SVG），編排頁、團員手機、列印頁共用
 * 2D：俯視圖。觀眾視角 = 台口在畫面下方；舞者視角（rotate）= 面向台口，台口在上方、左右對調。
 * 3D：從觀眾席看過去的透視預覽。
 */
class StageView {
  constructor(svg) {
    this.svg = svg;
    this.NS = 'http://www.w3.org/2000/svg';
    this.els = new Map();
    this.mode = '2d';
    this.rotate = false;
  }
  el(tag, attrs, parent) {
    const e = document.createElementNS(this.NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  // 舞台座標 → 畫面座標（2D）
  sx(p) { return this.rotate ? -p.x : p.x; }
  sy(p) { return this.rotate ? p.y : this.stage.d - p.y; }
  toStage(clientX, clientY) {
    const pt = this.svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    const q = pt.matrixTransform(this.svg.getScreenCTM().inverse());
    return this.rotate ? { x: -q.x, y: q.y } : { x: q.x, y: this.stage.d - q.y };
  }

  setStage(stage, opt) {
    const o = opt || {};
    this.stage = { w: stage.w, d: stage.d };
    this.mode = o.mode || '2d';
    this.rotate = !!o.rotate;
    this.svg.innerHTML = '';
    this.els.clear();
    this.defs();
    if (this.mode === '3d') this.build3d(); else this.build2d();
  }

  defs() {
    const defs = this.el('defs', {}, this.svg);
    const g = this.el('radialGradient', { id: 'spot', cx: '50%', cy: '50%', r: '50%' }, defs);
    this.el('stop', { offset: '0%', 'stop-color': '#FFFFFF', 'stop-opacity': '.035' }, g);
    this.el('stop', { offset: '100%', 'stop-color': '#FFE3B0', 'stop-opacity': '0' }, g);
    const fl = this.el('linearGradient', { id: 'marley', x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    this.el('stop', { offset: '0%', 'stop-color': '#1D1E23' }, fl);
    this.el('stop', { offset: '100%', 'stop-color': '#212228' }, fl);
    const sh = this.el('radialGradient', { id: 'shadow' }, defs);
    this.el('stop', { offset: '0%', 'stop-color': '#000', 'stop-opacity': '.55' }, sh);
    this.el('stop', { offset: '100%', 'stop-color': '#000', 'stop-opacity': '0' }, sh);
    [['arrow', 'currentColor'], ['arrowRed', '#F0616D'], ['arrowAmber', '#F5B54A']].forEach(([id, c]) => {
      const mk = this.el('marker', { id, viewBox: '0 0 10 10', refX: '8', refY: '5', markerWidth: '3.4', markerHeight: '3.4', orient: 'auto-start-reverse' }, defs);
      this.el('path', { d: 'M0,0 L10,5 L0,10 z', fill: c }, mk);
    });
  }

  // ---------------- 2D ----------------
  build2d() {
    const { w, d } = this.stage;
    const svg = this.svg;
    const frontY = this.rotate ? 0 : d;
    svg.setAttribute('viewBox', `${-w / 2 - 0.55} ${this.rotate ? -1.25 : -0.45} ${w + 1.1} ${d + 1.7}`);
    const g = this.el('g', { class: 'floor2d' }, svg);
    this.el('rect', { x: -w / 2, y: 0, width: w, height: d, rx: 0.06, class: 'floor', fill: 'url(#marley)' }, g);
    this.el('ellipse', { cx: 0, cy: d / 2, rx: w * 0.42, ry: d * 0.55, fill: 'url(#spot)' }, g);
    for (let x = -w / 2 + 1; x < w / 2 - 1e-6; x += 1) {
      this.el('line', { x1: x, y1: 0, x2: x, y2: d, class: Math.abs(x) < 1e-6 ? 'center' : 'gridline' }, g);
    }
    for (let y = 1; y < d - 1e-6; y += 1) this.el('line', { x1: -w / 2, y1: y, x2: w / 2, y2: y, class: 'gridline' }, g);
    // 台口的燈條
    this.el('line', { x1: -w / 2, y1: frontY, x2: w / 2, y2: frontY, class: 'apron' }, g);
    // 台口定位點：中線 0，每公尺 +2，像貼在地上的地標膠帶
    const ty = this.rotate ? -0.42 : d + 0.42;
    for (let x = Math.ceil(-w / 2); x <= w / 2 + 1e-6; x += 1) {
      const n = Math.round(Math.abs(x) * 2);
      const gx = this.rotate ? -x : x;
      this.el('rect', { x: gx - 0.19, y: ty - 0.15, width: 0.38, height: 0.3, rx: 0.03, class: 'tape' + (n === 0 ? ' zero' : '') }, g);
      const t = this.el('text', { x: gx, y: ty + 0.01, class: 'tapenum' }, g);
      t.textContent = String(n);
    }
    const aud = this.el('text', { x: 0, y: this.rotate ? -0.98 : d + 1.0, class: 'edge-label' }, g);
    aud.textContent = this.rotate ? '你面向這邊（台口／鏡子）' : '觀眾';
    const back = this.el('text', { x: 0, y: this.rotate ? d + 0.25 : -0.22, class: 'edge-label faint' }, g);
    back.textContent = '舞台後方';
    this.targetLayer = this.el('g', { class: 'targets' }, svg);
    this.pathLayer = this.el('g', { class: 'paths' }, svg);
    this.handleLayer = this.el('g', { class: 'handles' }, svg);
    this.dancerLayer = this.el('g', { class: 'dancers' }, svg);
  }

  syncDancers(dancers) {
    this.dancers = dancers;
    if (this.mode === '3d') return;
    const keep = new Set(dancers.map((d) => d.id));
    for (const [id, e] of this.els) if (!keep.has(id)) { e.g.remove(); this.els.delete(id); }
    dancers.forEach((d) => {
      let e = this.els.get(d.id);
      if (!e) {
        const g = this.el('g', { class: 'dancer', 'data-id': d.id, tabindex: '-1' }, this.dancerLayer);
        const glow = this.el('circle', { r: 0.46, class: 'glow' }, g);
        const ring = this.el('circle', { r: 0.4, class: 'ring' }, g);
        const selr = this.el('circle', { r: 0.38, class: 'selring' }, g);
        const c = this.el('circle', { r: 0.27, class: 'body' }, g);
        const ini = this.el('text', { class: 'initial', y: 0.01 }, g);
        const t = this.el('text', { class: 'name', y: 0.5 }, g);
        e = { g, glow, ring, selr, c, ini, t };
        this.els.set(d.id, e);
      }
      e.c.setAttribute('fill', d.color);
      e.glow.setAttribute('fill', d.color);
      e.ini.textContent = [...d.name][0] || '?';
      e.t.textContent = d.label || d.name;
    });
  }

  /** opt: { self, rings:Set, selected:Set, targets:{id:{x,y}} } */
  update(pos, opt) {
    if (this.mode === '3d') return this.render3d(pos, opt);
    const o = opt || {};
    for (const [id, e] of this.els) {
      const p = pos[id];
      if (!p) { e.g.style.display = 'none'; continue; }
      e.g.style.display = '';
      e.g.setAttribute('transform', `translate(${this.sx(p).toFixed(3)} ${this.sy(p).toFixed(3)})`);
      e.ring.style.display = o.rings && o.rings.has(id) ? '' : 'none';
      e.selr.style.display = o.selected && o.selected.has(id) ? '' : 'none';
      const isSelf = o.self === id;
      e.g.classList.toggle('self', isSelf);
      e.g.classList.toggle('dim', !!o.self && !isSelf);
      e.g.classList.toggle('absent', !!(o.absent && o.absent.has(id)));
    }
    if (o.self && this.els.has(o.self)) this.dancerLayer.appendChild(this.els.get(o.self).g);
    // 地標膠帶：目前隊形每個人該站的位置
    this.targetLayer.innerHTML = '';
    if (o.targets) {
      (this.dancers || []).forEach((d) => {
        const p = o.targets[d.id];
        if (!p) return;
        if (o.self && o.self !== d.id) return;
        const x = this.sx(p), y = this.sy(p), s = 0.17;
        this.el('path', { d: `M${x - s} ${y - s}L${x + s} ${y + s}M${x - s} ${y + s}L${x + s} ${y - s}`, class: 'spike', stroke: d.color }, this.targetLayer);
      });
    }
  }

  /** list: [{from, to, mid?, red, faint, bold, amber}] */
  drawPaths(list) {
    if (this.mode === '3d') return;
    this.pathLayer.innerHTML = '';
    list.forEach((p) => {
      if (Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y) < 0.05 && !p.mid) return;
      const a = { x: this.sx(p.from), y: this.sy(p.from) };
      const b = { x: this.sx(p.to), y: this.sy(p.to) };
      let d;
      if (p.mid) {
        const m = { x: this.sx(p.mid), y: this.sy(p.mid) };
        const c = { x: 2 * m.x - (a.x + b.x) / 2, y: 2 * m.y - (a.y + b.y) / 2 };
        // 箭頭停在圓圈外：沿曲線最後一段縮短
        const k = 0.32 / Math.max(0.32, Math.hypot(b.x - c.x, b.y - c.y));
        const end = { x: b.x + (c.x - b.x) * k, y: b.y + (c.y - b.y) * k };
        d = `M${a.x} ${a.y} Q${c.x} ${c.y} ${end.x} ${end.y}`;
      } else {
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        const k = Math.max(0, (L - 0.32) / L);
        d = `M${a.x} ${a.y} L${a.x + (b.x - a.x) * k} ${a.y + (b.y - a.y) * k}`;
      }
      const cls = 'path' + (p.red ? ' red' : '') + (p.faint ? ' faint' : '') + (p.bold ? ' bold' : '') + (p.amber ? ' amber' : '');
      this.el('path', { d, class: cls, 'marker-end': `url(#${p.red ? 'arrowRed' : p.amber ? 'arrowAmber' : 'arrow'})` }, this.pathLayer);
    });
  }

  /** 曲線把手：list [{id, at:{x,y}, curved}] */
  drawHandles(list) {
    if (this.mode === '3d') return;
    this.handleLayer.innerHTML = '';
    (list || []).forEach((h) => {
      const x = this.sx(h.at), y = this.sy(h.at);
      const g = this.el('g', { class: 'handle' + (h.curved ? ' curved' : ''), 'data-hid': h.id, transform: `translate(${x} ${y})` }, this.handleLayer);
      this.el('circle', { r: 0.24, class: 'hit' }, g);
      this.el('rect', { x: -0.09, y: -0.09, width: 0.18, height: 0.18, transform: 'rotate(45)', class: 'knob' }, g);
    });
  }

  // ---------------- 3D（觀眾視角透視） ----------------
  proj(x, y, h) {
    const z = y + 4.6;
    const F = 9;
    return { X: (x * F) / z, Y: ((2.3 - (h || 0)) * F) / z, s: F / z };
  }
  build3d() {
    const { w, d } = this.stage;
    const svg = this.svg;
    const fl = this.proj(-w / 2, 0), fr = this.proj(w / 2, 0), bl = this.proj(-w / 2, d), br = this.proj(w / 2, d);
    const top = this.proj(0, d, 2.2).Y - 0.4;
    const bottom = fl.Y + 0.7;
    const left = fl.X - 0.4;
    svg.setAttribute('viewBox', `${left} ${top} ${-2 * left} ${bottom - top}`);
    const g = this.el('g', { class: 'floor3d' }, svg);
    // 背幕
    this.el('rect', { x: bl.X - 3, y: top - 1, width: br.X - bl.X + 6, height: bl.Y - top + 1, class: 'backdrop' }, g);
    this.el('polygon', { points: `${fl.X},${fl.Y} ${fr.X},${fr.Y} ${br.X},${br.Y} ${bl.X},${bl.Y}`, class: 'floor', fill: 'url(#marley)' }, g);
    for (let x = -w / 2 + 1; x < w / 2 - 1e-6; x += 1) {
      const a = this.proj(x, 0), b = this.proj(x, d);
      this.el('line', { x1: a.X, y1: a.Y, x2: b.X, y2: b.Y, class: Math.abs(x) < 1e-6 ? 'center' : 'gridline' }, g);
    }
    for (let y = 1; y < d - 1e-6; y += 1) {
      const a = this.proj(-w / 2, y), b = this.proj(w / 2, y);
      this.el('line', { x1: a.X, y1: a.Y, x2: b.X, y2: b.Y, class: 'gridline' }, g);
    }
    this.el('line', { x1: fl.X, y1: fl.Y, x2: fr.X, y2: fr.Y, class: 'apron' }, g);
    // 兩盞頂燈打在地上
    [-w / 4, w / 4].forEach((x) => {
      const c = this.proj(x, d * 0.45);
      this.el('ellipse', { cx: c.X, cy: c.Y, rx: 2.6 * c.s, ry: 0.9 * c.s, fill: 'url(#spot)' }, g);
    });
    this.layer3d = this.el('g', { class: 'dancers3d' }, svg);
  }
  render3d(pos, opt) {
    const o = opt || {};
    const list = (this.dancers || []).filter((d) => pos[d.id]).map((d) => ({ d, p: pos[d.id] }));
    list.sort((a, b) => b.p.y - a.p.y); // 遠的先畫
    let h = '';
    list.forEach(({ d, p }) => {
      const foot = this.proj(p.x, p.y, 0);
      const s = foot.s;
      const hip = this.proj(p.x, p.y, 0.95), sh = this.proj(p.x, p.y, 1.42), head = this.proj(p.x, p.y, 1.62);
      const bw = 0.2 * s, tw = 0.27 * s;
      const ring = o.rings && o.rings.has(d.id);
      const dim = o.self && o.self !== d.id;
      h += `<g class="p3${ring ? ' warn' : ''}${dim ? ' dim' : ''}">`;
      h += `<ellipse cx="${foot.X}" cy="${foot.Y}" rx="${0.42 * s}" ry="${0.12 * s}" fill="url(#shadow)"/>`;
      h += `<path d="M${foot.X - bw * 0.7} ${foot.Y} L${hip.X - bw} ${hip.Y} L${sh.X - tw} ${sh.Y} Q${sh.X} ${sh.Y - 0.08 * s} ${sh.X + tw} ${sh.Y} L${hip.X + bw} ${hip.Y} L${foot.X + bw * 0.7} ${foot.Y} Z" fill="${d.color}" class="torso"/>`;
      h += `<circle cx="${head.X}" cy="${head.Y}" r="${0.12 * s}" fill="${d.color}" class="head"/>`;
      if (ring) h += `<ellipse cx="${foot.X}" cy="${foot.Y}" rx="${0.5 * s}" ry="${0.16 * s}" class="warnring"/>`;
      h += `<text x="${head.X}" y="${head.Y - 0.3 * s}" font-size="${0.2 * s}" class="name3">${escapeXml(d.name)}</text>`;
      h += '</g>';
    });
    this.layer3d.innerHTML = h;
  }
}
function escapeXml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
