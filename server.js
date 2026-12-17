// StepSync 伺服器：提供靜態網頁 + WebSocket 排練房（時鐘校正、狀態廣播）
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const PUB = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon',
};

// ---------- 分享連結：把舞碼存起來，給團員在家複習 ----------
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const SHARE_FILE = path.join(DATA, 'shares.json');
const shares = new Map();
try { Object.entries(JSON.parse(fs.readFileSync(SHARE_FILE, 'utf8'))).forEach(([k, v]) => shares.set(k, v)); } catch { /* 第一次啟動沒有檔案 */ }
let saveTimer = null;
function persistShares() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(SHARE_FILE, JSON.stringify(Object.fromEntries(shares))); } catch (e) { console.warn('share save failed', e.message); }
  }, 500);
}
function shareId() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  let id;
  do { id = Array.from({ length: 8 }, () => abc[Math.floor(Math.random() * abc.length)]).join(''); } while (shares.has(id));
  return id;
}
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); }
function handleApi(req, res, u) {
  if (u === '/api/share' && req.method === 'POST') {
    let body = '', size = 0;
    req.on('data', (c) => { size += c.length; if (size > 1024 * 1024) { json(res, 413, { error: '舞碼太大' }); req.destroy(); } else body += c; });
    req.on('end', () => {
      if (res.writableEnded) return;
      let ch;
      try { ch = JSON.parse(body); } catch { return json(res, 400, { error: '格式不對' }); }
      if (!ch || !Array.isArray(ch.dancers) || !Array.isArray(ch.formations)) return json(res, 400, { error: '不是 StepSync 舞碼' });
      delete ch.flags; // 團員回報只留在隊長那邊
      const id = shareId();
      shares.set(id, { ch, at: Date.now() });
      if (shares.size > 2000) shares.delete(shares.keys().next().value);
      persistShares();
      json(res, 200, { id });
    });
    return true;
  }
  const m = u.match(/^\/api\/share\/([a-z0-9]{8})$/);
  if (m && req.method === 'GET') {
    const s = shares.get(m[1]);
    if (!s) json(res, 404, { error: '找不到這個分享連結，可能已經過期' }); else json(res, 200, s);
    return true;
  }
  return false;
}

const server = http.createServer((req, res) => {
  let u;
  try { u = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (u === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (u.startsWith('/api/') && handleApi(req, res, u)) return;
  if (u === '/' || u === '/index.html') u = '/home.html';
  if (u === '/app' || u === '/app/') u = '/editor.html';
  if (u === '/join') u = '/join.html';
  const fp = path.normalize(path.join(PUB, u));
  if (!fp.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2 * 1024 * 1024 });
const rooms = new Map(); // code -> room
let nextId = 1;

function newCode() {
  let c;
  do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c));
  return c;
}
function send(ws, o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
function broadcast(room, o) { const s = JSON.stringify(o); room.members.forEach((m) => { if (m.readyState === 1) m.send(s); }); }
function memberList(room) {
  return [...room.members].map((m) => Object.assign({ id: m.id }, m.info));
}
function notifyHost(room) { send(room.host, { type: 'members', list: memberList(room) }); }

wss.on('connection', (ws) => {
  ws.id = nextId++;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; }); // 協定層的 ping/pong（偵測斷線），和下方時鐘校正的 ping 不同

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const room = ws.room;
    switch (m.type) {
      // 時鐘校正：回傳伺服器收到時的時間
      case 'ping':
        return send(ws, { type: 'pong', t0: m.t0, ts: Date.now() });

      // 隊長開房（或斷線後用 hostKey 收回原本的房間）
      case 'create': {
        let r = m.room && rooms.get(String(m.room));
        if (!r || r.hostKey !== m.hostKey) {
          r = {
            code: newCode(), hostKey: key(), remoteKey: key(),
            host: null, members: new Set(), choreo: null, state: null, emptySince: null,
          };
          rooms.set(r.code, r);
        }
        if (r.host && r.host !== ws) { try { r.host.close(); } catch { /* ignore */ } }
        r.host = ws; ws.room = r; ws.role = 'host';
        send(ws, { type: 'created', room: r.code, hostKey: r.hostKey, remoteKey: r.remoteKey });
        notifyHost(r);
        broadcast(r, { type: 'hostBack' });
        return;
      }
      case 'choreo':
        if (ws.role !== 'host' || !room) return;
        room.choreo = m.choreo;
        return broadcast(room, { type: 'choreo', choreo: m.choreo });
      case 'state':
        if (ws.role !== 'host' || !room) return;
        room.state = m.state;
        return broadcast(room, { type: 'state', state: m.state });

      // 團員加入
      case 'join': {
        const r = rooms.get(String(m.room || '').trim());
        if (!r) return send(ws, { type: 'error', msg: '找不到這個排練房，請確認房號' });
        if (m.remote && m.remote !== r.remoteKey) return send(ws, { type: 'error', msg: '遙控器連結已失效，請重新掃描隊長畫面上的遙控器 QR code' });
        if (room && room !== r) room.members.delete(ws);
        ws.room = r; ws.role = 'member';
        ws.isRemote = !!m.remote;
        ws.info = ws.info || { name: ws.isRemote ? '遙控器' : '', dancerId: null };
        ws.info.remote = ws.isRemote;
        r.members.add(ws);
        send(ws, { type: 'joined', room: r.code, choreo: r.choreo, state: r.state, hostOnline: !!r.host, remote: ws.isRemote });
        return notifyHost(r);
      }
      // 遙控器 → 隊長
      case 'cmd':
        if (!ws.isRemote || !room) return;
        return send(room.host, { type: 'cmd', cmd: String(m.cmd || ''), value: m.value });
      // 團員回報走位問題 → 隊長
      case 'flag':
        if (ws.role !== 'member' || !room) return;
        return send(room.host, {
          type: 'flag', from: (ws.info && ws.info.name) || `#${ws.id}`, dancerId: m.dancerId || null,
          count: num(m.count), tag: String(m.tag || '').slice(0, 10), text: String(m.text || '').slice(0, 80),
        });
      // 就位檢查：隊長發起 → 全體；團員回覆 → 隊長
      case 'readyCheck':
        if (ws.role !== 'host' || !room) return;
        return broadcast(room, { type: 'readyCheck', id: String(m.id || '') });
      case 'ready':
        if (ws.role !== 'member' || !room) return;
        return send(room.host, { type: 'ready', memberId: ws.id, id: String(m.id || '') });
      // 團員回報自己選的舞者與網路量測
      case 'stats':
        if (ws.role !== 'member' || !room) return;
        ws.info = {
          remote: ws.isRemote, name: ws.isRemote ? '遙控器' : String(m.name || '').slice(0, 20), dancerId: ws.isRemote ? null : m.dancerId || null,
          rtt: num(m.rtt), offset: num(m.offset), jitter: num(m.jitter), delay: num(m.delay),
        };
        return notifyHost(room);
      default:
    }
  });

  ws.on('close', () => {
    const r = ws.room;
    if (!r) return;
    if (ws.role === 'host' && r.host === ws) { r.host = null; broadcast(r, { type: 'hostLeft' }); }
    if (ws.role === 'member') { r.members.delete(ws); notifyHost(r); }
  });
});

function key() { return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); }
function num(v) { return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null; }

// 每 15 秒：清掉沒回應的連線；沒人的房間 30 分鐘後刪除
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
  const now = Date.now();
  for (const [c, r] of rooms) {
    if (!r.host && r.members.size === 0) {
      if (!r.emptySince) r.emptySince = now;
      else if (now - r.emptySince > 30 * 60 * 1000) rooms.delete(c);
    } else r.emptySince = null;
  }
}, 15000).unref();

server.listen(PORT, () => console.log(`StepSync running on http://localhost:${PORT}`));
module.exports = server;
