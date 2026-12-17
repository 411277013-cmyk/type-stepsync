/* StepSync 核心邏輯：資料模型、隊形插值（含曲線走位）、走位檢查、最短走位分配、隊形範本
 * 瀏覽器與 Node 共用（Node 端用來做單元測試）
 * 座標單位：公尺。x：0 = 舞台中線，負值 = 觀眾看過去的左邊。y：0 = 台口（最靠近觀眾），往後越大。
 * 時間單位：拍（count）。第 0 拍 = 第 1 個八拍的第 1 拍。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // 舞台燈光色紙（gel）的配色
  const COLORS = ['#FF5C8A', '#FFB23F', '#46D3E6', '#9B7BFF', '#6EE7A8', '#FF7A45',
    '#F7E35A', '#5AA9FF', '#E879F9', '#2DD4BF', '#FB7185', '#A3E635'];
  const FLAG_TAGS = ['來不及', '會撞到', '被擋住', '記不住', '位置不對', '其他'];
  let seq = 0;
  const uid = (p) => p + Date.now().toString(36) + (seq++).toString(36);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const smooth = (t) => t * t * (3 - 2 * t);

  function sorted(ch) { return ch.formations.slice().sort((a, b) => a.count - b.count); }
  function prevOf(ch, fid) {
    const fs = sorted(ch);
    const i = fs.findIndex((f) => f.id === fid);
    return i > 0 ? fs[i - 1] : null;
  }

  function addDancer(ch, name) {
    const i = ch.dancers.length;
    const d = { id: uid('d'), name: name || `舞者${i + 1}`, color: COLORS[i % COLORS.length] };
    ch.dancers.push(d);
    const x = ((i % 9) - 4) * 1.0;
    const y = 1 + Math.floor(i / 9) * 1.2;
    ch.formations.forEach((f) => { f.pos[d.id] = { x, y }; });
    return d;
  }
  function removeDancer(ch, id) {
    ch.dancers = ch.dancers.filter((d) => d.id !== id);
    ch.formations.forEach((f) => { delete f.pos[id]; if (f.curve) delete f.curve[id]; });
  }

  function newFormation(name, count, trans, pos) {
    return { id: uid('f'), name, count, trans, pos: pos || {}, curve: {}, notes: '' };
  }

  function createDefault() {
    const ch = shell();
    ch.title = '示範舞碼';
    ch.formations.push(newFormation('開場', 0, 0));
    ['小潁', '小晴', '阿哲', '小米', 'Kiki'].forEach((n) => addDancer(ch, n));
    ch.dancers.forEach((d, i) => { ch.formations[0].pos[d.id] = { x: (i - 2) * 1.5, y: 2 }; });
    const f2 = addFormation(ch, ch.formations[0].id);
    f2.name = 'V 字';
    f2.notes = '第 2 拍手打開';
    const v = [[0, 1], [-1.5, 2], [1.5, 2], [-3, 3], [3, 3]];
    ch.dancers.forEach((d, i) => { f2.pos[d.id] = { x: v[i][0], y: v[i][1] }; });
    const f3 = addFormation(ch, f2.id);
    f3.name = '兩排交錯';
    const t = templatePoints('twoRows', 5, ch.stage);
    assignPoints(ch, f3, t);
    return ch;
  }
  /** 移動方向的口語，例如「左前」。viewpoint：'dancer'＝舞者面向觀眾的左右（預設）；'audience'＝觀眾看過去的左右。前＝往台口 */
  function moveWords(from, to, viewpoint) {
    if (!from || !to) return '';
    const dx = to.x - from.x, dy = to.y - from.y;
    const leftIsPlus = viewpoint !== 'audience'; // 面向觀眾時，觀眾的右邊（x 變大）是舞者的左邊
    const side = Math.abs(dx) < 0.3 ? '' : (dx > 0) === leftIsPlus ? '左' : '右';
    const fb = Math.abs(dy) < 0.3 ? '' : dy < 0 ? '前' : '後';
    if (!side && !fb) return '原地';
    return side + fb;
  }
  function displayName(ch, d) {
    if ((ch.absent || []).includes(d.id)) return ch.standIn && ch.standIn[d.id] ? `代 ${ch.standIn[d.id]}` : `${d.name}（請假）`;
    return d.name;
  }
  function shell() {
    return { version: 2, title: '新舞碼', bpm: 120, offset: 0, stage: { w: 10, d: 6 }, viewpoint: 'audience', dancers: [], formations: [], flags: [], absent: [], standIn: {} };
  }

  /** 以 baseId 的點位為底，新增一個隊形放在最後（間隔 2 個八拍，轉換 4 拍） */
  function addFormation(ch, baseId) {
    const fs = sorted(ch);
    const last = fs[fs.length - 1];
    const base = ch.formations.find((f) => f.id === baseId) || last;
    const f = newFormation(`隊形${ch.formations.length + 1}`, last ? last.count + 16 : 0, last ? 4 : 0,
      JSON.parse(JSON.stringify(base ? base.pos : {})));
    ch.formations.push(f);
    return f;
  }
  function removeFormation(ch, id) {
    if (ch.formations.length <= 1) return false;
    ch.formations = ch.formations.filter((f) => f.id !== id);
    return true;
  }
  function totalCounts(ch) {
    const fs = sorted(ch);
    return (fs.length ? fs[fs.length - 1].count : 0) + 16;
  }

  /** 走位路線上的點。curve[id] 存的是「路線中點」，換算成二次貝茲曲線的控制點 */
  function pathAt(prev, f, id, e) {
    const a = prev.pos[id];
    const b = f.pos[id] || a;
    if (!a) return b;
    const m = f.curve && f.curve[id];
    if (!m) return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
    const c = { x: 2 * m.x - (a.x + b.x) / 2, y: 2 * m.y - (a.y + b.y) / 2 };
    const u = 1 - e;
    return { x: u * u * a.x + 2 * u * e * c.x + e * e * b.x, y: u * u * a.y + 2 * u * e * c.y + e * e * b.y };
  }
  function pathLength(prev, f, id) {
    let L = 0, p = pathAt(prev, f, id, 0);
    for (let s = 1; s <= 24; s++) { const q = pathAt(prev, f, id, s / 24); L += dist(p, q); p = q; }
    return L;
  }
  function controlPoint(prev, f, id) {
    const a = prev.pos[id], b = f.pos[id], m = f.curve && f.curve[id];
    if (!a || !b) return null;
    if (!m) return null;
    return { x: 2 * m.x - (a.x + b.x) / 2, y: 2 * m.y - (a.y + b.y) / 2 };
  }

  function locate(fs, c) {
    let i = -1;
    for (let k = 0; k < fs.length; k++) if (fs[k].count <= c + 1e-9) i = k;
    return i;
  }

  /** 某一拍時每位舞者的位置 */
  function positionsAt(ch, c) {
    const fs = sorted(ch);
    const out = {};
    if (!fs.length) return out;
    const i = locate(fs, c);
    const cur = fs[Math.max(i, 0)];
    const nxt = i >= 0 ? fs[i + 1] : null;
    let t = 0;
    if (nxt && nxt.trans > 0) {
      const s = nxt.count - nxt.trans;
      if (c > s) t = Math.min(1, (c - s) / nxt.trans);
    }
    const e = smooth(t);
    ch.dancers.forEach((d) => {
      const a = cur.pos[d.id] || { x: 0, y: 0 };
      out[d.id] = t > 0 ? pathAt(cur, nxt, d.id, e) : { x: a.x, y: a.y };
    });
    return out;
  }

  /** 給團員手機用：某位舞者在某一拍的狀態 */
  function phaseAt(ch, c, id) {
    const fs = sorted(ch);
    if (!fs.length) return null;
    const i = locate(fs, c);
    if (i < 0) return { state: 'pre', nxt: fs[0], to: fs[0].pos[id] };
    const cur = fs[i], nxt = fs[i + 1], from = cur.pos[id];
    if (!nxt) return { state: 'end', cur, from };
    const to = nxt.pos[id] || from;
    const moveStart = nxt.count - nxt.trans;
    const still = from && to && dist(from, to) < 0.05;
    const base = { cur, nxt, from, to, still, moveStart, arrive: nxt.count, curved: !!(nxt.curve && nxt.curve[id]) };
    if (c < moveStart) return Object.assign(base, { state: 'hold', countsToMove: moveStart - c });
    return Object.assign(base, { state: 'move', countsToArrive: nxt.count - c });
  }

  /** 走位檢查 */
  function runChecks(ch, opt) {
    const o = Object.assign({ minGap: 0.6, collide: 0.45, maxSpeed: 2.5, blockDx: 0.3, blockDy: 2.5 }, opt || {});
    const fs = sorted(ch);
    const ds = ch.dancers;
    const nm = (id) => (ds.find((d) => d.id === id) || {}).name || '?';
    const { w, d: depth } = ch.stage;
    const issues = [];
    fs.forEach((f, fi) => {
      const P = (id) => f.pos[id];
      ds.forEach((d) => {
        const p = P(d.id);
        if (p && (Math.abs(p.x) > w / 2 + 1e-6 || p.y < -1e-6 || p.y > depth + 1e-6)) {
          issues.push({ level: 'error', type: 'bounds', fid: f.id, count: f.count, dancers: [d.id], msg: `${nm(d.id)} 站到舞台外面了` });
        }
      });
      for (let a = 0; a < ds.length; a++) {
        for (let b = a + 1; b < ds.length; b++) {
          const pa = P(ds[a].id), pb = P(ds[b].id);
          if (!pa || !pb) continue;
          const dd = dist(pa, pb);
          if (dd < o.minGap) {
            issues.push({ level: 'warn', type: 'gap', fid: f.id, count: f.count, dancers: [ds[a].id, ds[b].id], msg: `${nm(ds[a].id)} 和 ${nm(ds[b].id)} 靠太近（${dd.toFixed(2)} m）` });
            continue;
          }
          const front = pa.y < pb.y ? ds[a] : ds[b];
          const back = front === ds[a] ? ds[b] : ds[a];
          const pf = P(front.id), pk = P(back.id);
          if (Math.abs(pf.x - pk.x) < o.blockDx && pk.y - pf.y < o.blockDy) {
            issues.push({ level: 'warn', type: 'block', fid: f.id, count: f.count, dancers: [back.id, front.id], msg: `${nm(back.id)} 被前面的 ${nm(front.id)} 擋住，觀眾看不到` });
          }
        }
      }
      if (fi === 0) return;
      const prev = fs[fi - 1];
      const gap = f.count - prev.count;
      if (f.trans > gap) {
        issues.push({ level: 'error', type: 'trans', fid: f.id, count: f.count, dancers: [], msg: `「${f.name}」轉換 ${f.trans} 拍，但和上一個隊形只隔 ${gap} 拍` });
      }
      const moved = ds.filter((d) => prev.pos[d.id] && f.pos[d.id] && dist(prev.pos[d.id], f.pos[d.id]) > 0.05);
      if (f.trans <= 0 && moved.length) {
        issues.push({ level: 'warn', type: 'trans', fid: f.id, count: f.count, dancers: moved.map((d) => d.id), msg: `「${f.name}」沒有設定轉換拍數，會瞬間移動` });
        return;
      }
      const secs = (f.trans * 60) / ch.bpm;
      moved.forEach((d) => {
        const len = pathLength(prev, f, d.id);
        const v = len / secs;
        if (v > o.maxSpeed) {
          issues.push({ level: 'error', type: 'speed', fid: f.id, count: f.count, dancers: [d.id], msg: `${nm(d.id)} 要在 ${f.trans} 拍內走 ${len.toFixed(1)} m（${v.toFixed(1)} m/s），來不及` });
        }
      });
      const seen = new Set();
      const start = f.count - f.trans;
      for (let s = 1; s < 24; s++) {
        const t = s / 24, e = smooth(t);
        for (let a = 0; a < ds.length; a++) {
          for (let b = a + 1; b < ds.length; b++) {
            const ia = ds[a].id, ib = ds[b].id;
            if (!prev.pos[ia] || !prev.pos[ib]) continue;
            const key = ia + '|' + ib;
            if (seen.has(key)) continue;
            if (dist(prev.pos[ia], prev.pos[ib]) < o.collide || dist(f.pos[ia] || prev.pos[ia], f.pos[ib] || prev.pos[ib]) < o.collide) continue;
            if (dist(pathAt(prev, f, ia, e), pathAt(prev, f, ib, e)) < o.collide) {
              seen.add(key);
              const cc = start + t * f.trans;
              issues.push({ level: 'error', type: 'collide', fid: f.id, count: cc, dancers: [ia, ib], msg: `${nm(ia)} 和 ${nm(ib)} 換到「${f.name}」途中會撞到（${countLabel(cc)}）` });
            }
          }
        }
      }
    });
    return issues;
  }

  /** 匈牙利演算法：n×n 成本矩陣最小指派，回傳 ans[row] = col */
  function hungarian(a) {
    const n = a.length;
    const INF = 1e18;
    const u = new Array(n + 1).fill(0), v = new Array(n + 1).fill(0);
    const p = new Array(n + 1).fill(0), way = new Array(n + 1).fill(0);
    for (let i = 1; i <= n; i++) {
      p[0] = i;
      let j0 = 0;
      const minv = new Array(n + 1).fill(INF);
      const used = new Array(n + 1).fill(false);
      do {
        used[j0] = true;
        const i0 = p[j0];
        let delta = INF, j1 = 0;
        for (let j = 1; j <= n; j++) {
          if (used[j]) continue;
          const cur = a[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
        for (let j = 0; j <= n; j++) {
          if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
        }
        j0 = j1;
      } while (p[j0] !== 0);
      do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
    }
    const ans = new Array(n);
    for (let j = 1; j <= n; j++) ans[p[j] - 1] = j - 1;
    return ans;
  }

  /** 把一組「點」分配給舞者：從上一個隊形（沒有就用目前位置）出發，總距離平方最小 */
  function assignPoints(ch, f, pts) {
    const prev = prevOf(ch, f.id);
    const from = prev ? prev.pos : f.pos;
    const ds = ch.dancers.filter((d) => from[d.id]);
    const n = Math.min(ds.length, pts.length);
    const use = ds.slice(0, n);
    const cost = use.map((d) => pts.slice(0, n).map((p) => (from[d.id].x - p.x) ** 2 + (from[d.id].y - p.y) ** 2));
    const ans = hungarian(cost);
    use.forEach((d, i) => { f.pos[d.id] = { x: pts[ans[i]].x, y: pts[ans[i]].y }; });
    f.curve = {};
  }

  /** 一鍵最短走位：保留這個隊形的「點」，重新決定誰站哪個點 */
  function autoAssign(ch, fid) {
    const prev = prevOf(ch, fid);
    const f = ch.formations.find((x) => x.id === fid);
    if (!prev || !f) return null;
    const ds = ch.dancers.filter((d) => prev.pos[d.id] && f.pos[d.id]);
    const total = () => ds.reduce((s, d) => s + dist(prev.pos[d.id], f.pos[d.id]), 0);
    const before = total();
    assignPoints(ch, f, ds.map((d) => f.pos[d.id]));
    return { before, after: total() };
  }

  /** 左右鏡像 */
  function mirrorFormation(ch, fid) {
    const f = ch.formations.find((x) => x.id === fid);
    if (!f) return;
    Object.values(f.pos).forEach((p) => { p.x = -p.x; });
    Object.values(f.curve || {}).forEach((p) => { p.x = -p.x; });
  }

  const TEMPLATES = {
    line: '一排', twoRows: '兩排交錯', v: 'V 字', pyramid: '金字塔', diagonal: '斜線', circle: '圓圈', block: '方陣',
  };
  const r2 = (v) => Math.round(v * 4) / 4;
  /** 依人數產生隊形範本的點位 */
  function templatePoints(kind, n, stage) {
    const W = stage.w - 1, D = stage.d - 1;
    const sp = (count, span) => Math.min(1.5, count > 1 ? span / (count - 1) : 0);
    const row = (count, y, offsetX) => {
      const s = sp(count, W);
      return Array.from({ length: count }, (_, i) => ({ x: r2((i - (count - 1) / 2) * s + (offsetX || 0)), y: r2(y) }));
    };
    const cy = stage.d / 2;
    let pts = [];
    if (kind === 'line') pts = row(n, cy);
    else if (kind === 'twoRows') {
      const front = Math.ceil(n / 2), back = n - front;
      const s = sp(front, W);
      pts = row(front, cy - 0.7).concat(row(back, cy + 0.7).map((p) => ({ x: r2(p.x + (back === front ? s / 2 : 0)), y: p.y })));
    } else if (kind === 'v' || kind === 'pyramid') {
      const step = Math.min(1.2, (W / 2) / Math.max(1, Math.ceil((n - 1) / 2)));
      pts.push({ x: 0, y: r2(kind === 'v' ? 1 : D) });
      for (let i = 1; pts.length < n; i++) {
        const dy = Math.min(0.9, (D - 1) / Math.max(1, Math.ceil((n - 1) / 2)));
        const y = kind === 'v' ? 1 + i * dy : D - i * dy;
        pts.push({ x: r2(-i * step), y: r2(y) });
        if (pts.length < n) pts.push({ x: r2(i * step), y: r2(y) });
      }
    } else if (kind === 'diagonal') {
      for (let i = 0; i < n; i++) {
        const t = n > 1 ? i / (n - 1) : 0.5;
        pts.push({ x: r2(-Math.min(W / 2, n * 0.6) + t * 2 * Math.min(W / 2, n * 0.6)), y: r2(0.8 + t * Math.min(D - 0.8, n * 0.5)) });
      }
    } else if (kind === 'circle') {
      const R = Math.min(D / 2 - 0.2, W / 2, Math.max(1, (n * 0.9) / (2 * Math.PI)));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        pts.push({ x: r2(Math.cos(a) * R), y: r2(cy - Math.sin(a) * R) });
      }
    } else if (kind === 'block') {
      const cols = Math.ceil(Math.sqrt(n * 1.6));
      const rows = Math.ceil(n / cols);
      for (let r = 0; r < rows; r++) {
        const k = Math.min(cols, n - r * cols);
        pts = pts.concat(row(k, cy + (r - (rows - 1) / 2) * 1.2));
      }
    }
    return pts.slice(0, n);
  }
  function applyTemplate(ch, fid, kind) {
    const f = ch.formations.find((x) => x.id === fid);
    if (!f) return;
    assignPoints(ch, f, templatePoints(kind, ch.dancers.length, ch.stage));
  }

  /** 拍數 → 「八拍-拍」，例如 18 → "3-3" */
  function countLabel(c) {
    if (c < -1e-6) return '預備';
    const n = Math.floor(c + 1e-6);
    return `${Math.floor(n / 8) + 1}-${(n % 8) + 1}`;
  }
  function parseCount(s) {
    const m = String(s).trim().match(/^(\d+)\s*[-－.、 ]\s*(\d+)$/);
    if (m) {
      const e = parseInt(m[1], 10), b = parseInt(m[2], 10);
      if (e >= 1 && b >= 1 && b <= 8) return (e - 1) * 8 + (b - 1);
      return null;
    }
    const k = parseInt(s, 10);
    return Number.isFinite(k) && k >= 1 ? (k - 1) * 8 : null;
  }

  /** 位置 → 口語。舞台定位點：中線 0，每 1 公尺記 2 號（0、2、4、6…） */
  function posLabel(p, viewpoint) {
    if (!p) return '—';
    const n = Math.round(Math.abs(p.x) * 2);
    let side = '中線 ';
    if (n !== 0) {
      const left = p.x < 0;
      side = (viewpoint === 'dancer' ? !left : left) ? '左' : '右';
    }
    return `${side}${n}・距台口 ${p.y.toFixed(1)}m`;
  }

  function normalize(ch) {
    const c = Object.assign(shell(), ch || {});
    c.stage = Object.assign({ w: 10, d: 6 }, c.stage || {});
    c.dancers = Array.isArray(c.dancers) ? c.dancers : [];
    c.flags = Array.isArray(c.flags) ? c.flags : [];
    c.absent = Array.isArray(c.absent) ? c.absent.filter((id) => c.dancers.some((d) => d.id === id)) : [];
    c.standIn = c.standIn && typeof c.standIn === 'object' ? c.standIn : {};
    c.formations = Array.isArray(c.formations) && c.formations.length ? c.formations : [newFormation('開場', 0, 0)];
    c.formations.forEach((f) => {
      f.pos = f.pos || {};
      f.curve = f.curve || {};
      f.notes = f.notes || '';
      c.dancers.forEach((d, i) => { if (!f.pos[d.id]) f.pos[d.id] = { x: ((i % 9) - 4), y: 1 }; });
    });
    return c;
  }

  return {
    COLORS, FLAG_TAGS, TEMPLATES, uid, sorted, prevOf, addDancer, removeDancer, createDefault, addFormation, removeFormation,
    totalCounts, pathAt, pathLength, controlPoint, positionsAt, phaseAt, runChecks, hungarian, assignPoints, autoAssign,
    mirrorFormation, templatePoints, applyTemplate, moveWords, displayName, countLabel, parseCount, posLabel, normalize, dist,
  };
});
