process.env.PORT = 18080;
const server = require('../server.js');
const WebSocket = require('ws');
const assert = require('assert');
const open = () => new Promise(r => { const w = new WebSocket('ws://localhost:18080/ws'); w.q=[]; w.on('message', d => { const m=JSON.parse(d); (w.waiters||[]).slice().forEach(f=>f(m)); w.q.push(m); }); w.on('open', () => r(w)); });
const wait = (w, type) => new Promise(r => { const hit = w.q.find(m=>m.type===type); if (hit) { w.q.splice(w.q.indexOf(hit),1); return r(hit);} w.waiters=w.waiters||[]; const f = m => { if (m.type===type) { w.waiters.splice(w.waiters.indexOf(f),1); w.q.splice(w.q.indexOf(m),1); r(m);} }; w.waiters.push(f); });
(async () => {
  const host = await open();
  host.send(JSON.stringify({type:'ping', t0: 1})); const p = await wait(host,'pong'); assert.ok(p.ts > 0);
  host.send(JSON.stringify({type:'create'})); const c = await wait(host,'created'); assert.match(c.room, /^\d{4}$/);
  host.send(JSON.stringify({type:'choreo', choreo:{title:'t'}}));
  host.send(JSON.stringify({type:'state', state:{playing:true, anchorCount:3}}));
  await new Promise(r=>setTimeout(r,50));
  const mem = await open();
  mem.send(JSON.stringify({type:'join', room: c.room})); const j = await wait(mem,'joined');
  assert.strictEqual(j.choreo.title,'t'); assert.strictEqual(j.state.anchorCount,3);
  mem.send(JSON.stringify({type:'stats', name:'小明', dancerId:'d1', rtt:12.345}));
  let ml; do { ml = await wait(host,'members'); } while (!ml.list.length || !ml.list[0].name);
  assert.strictEqual(ml.list[0].name,'小明'); assert.strictEqual(ml.list[0].rtt, 12.3);
  host.send(JSON.stringify({type:'state', state:{playing:false, anchorCount:9}}));
  const s = await wait(mem,'state'); assert.strictEqual(s.state.anchorCount,9);
  const bad = await open(); bad.send(JSON.stringify({type:'join', room:'0000'})); const e = await wait(bad,'error'); assert.ok(e.msg);
  // host reconnect reclaims room
  host.close(); await wait(mem,'hostLeft');
  const host2 = await open(); host2.send(JSON.stringify({type:'create', room:c.room, hostKey:c.hostKey}));
  const c2 = await wait(host2,'created'); assert.strictEqual(c2.room, c.room); await wait(mem,'hostBack');
  // remote control
  const rem = await open(); rem.send(JSON.stringify({type:'join', room:c.room, remote:'wrong'})); assert.ok((await wait(rem,'error')).msg);
  rem.send(JSON.stringify({type:'join', room:c.room, remote:c2.remoteKey})); const rj = await wait(rem,'joined'); assert.strictEqual(rj.remote,true);
  rem.send(JSON.stringify({type:'cmd', cmd:'toggle'})); const cmd = await wait(host2,'cmd'); assert.strictEqual(cmd.cmd,'toggle');
  mem.send(JSON.stringify({type:'cmd', cmd:'toggle'})); // members cannot control
  // flag + ready check
  mem.send(JSON.stringify({type:'flag', count:12.5, tag:'來不及', dancerId:'d1'})); const fl = await wait(host2,'flag');
  assert.strictEqual(fl.from,'小明'); assert.strictEqual(fl.tag,'來不及');
  host2.send(JSON.stringify({type:'readyCheck', id:'r1'})); const rc = await wait(mem,'readyCheck'); assert.strictEqual(rc.id,'r1');
  mem.send(JSON.stringify({type:'ready', id:'r1'})); const rd = await wait(host2,'ready'); assert.strictEqual(rd.id,'r1');
  await new Promise(r=>setTimeout(r,100)); assert.ok(!host2.q.some(m=>m.type==='cmd'), 'member cmd must be ignored');
  const sh = await (await fetch('http://localhost:18080/api/share', { method:'POST', body: JSON.stringify({ title:'t', dancers:[], formations:[], flags:[{a:1}] }) })).json();
  assert.match(sh.id, /^[a-z0-9]{8}$/);
  const got = await (await fetch('http://localhost:18080/api/share/' + sh.id)).json();
  assert.strictEqual(got.ch.title, 't'); assert.ok(!got.ch.flags, 'flags stripped');
  assert.strictEqual((await fetch('http://localhost:18080/api/share/zzzzzzzz')).status, 404);
  assert.strictEqual((await fetch('http://localhost:18080/api/share', { method:'POST', body:'nope' })).status, 400);
  const res = await fetch('http://localhost:18080/'); assert.strictEqual(res.status,200);
  assert.ok((await res.text()).includes('StepSync'), 'root serves home page');
  const app = await fetch('http://localhost:18080/app'); assert.ok((await app.text()).includes('editor.js'), '/app serves editor');
  const res2 = await fetch('http://localhost:18080/../server.js'); assert.notStrictEqual(res2.status,200);
  console.log('ALL ROOM TESTS PASSED'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
