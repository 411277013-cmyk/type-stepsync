/* 團員手機頁：只看自己的走位、跟著隊長的音樂同步；也是隊長的遙控器 */
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const params = new URLSearchParams(location.search);
  const remoteKey = params.get('remote');
  const store = {
    get(k, d) { try { const v = localStorage.getItem('stepsync.' + k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('stepsync.' + k, v); } catch { /* ignore */ } },
  };

  let roomCode = params.get('room') || '';
  let name = store.get('name', '');
  let ch = null, st = null, myId = null;
  let delay = +store.get('delay', 0);
  let flip = store.get('flip', '0') === '1';
  let sync = null, view = null, builtKey = '';
  let lastC = -1, lastCountInBeat = null;
  const cued = new Set();
  let readyId = null;
  // ---------- 自己看隊形（不跟隊長同步，自己播放、拖拉、跳隊形） ----------
  const self = { on: false, playing: false, c: 0, c0: 0, t0: 0, rate: 1 };
  const selfClock = () => (self.playing ? self.c0 + ((performance.now() - self.t0) / 1000) * (ch.bpm / 60) * self.rate : self.c);
  function setSelf(on, why) {
    if (on && !self.on) { self.c = Math.max(0, currentCount()); self.playing = false; }
    self.on = on;
    if (!on) self.playing = false;
    $('#modeSync').classList.toggle('on', !on);
    $('#modeSelf').classList.toggle('on', on);
    $('#selfCtrl').classList.toggle('hidden', !on);
    $('#sPlay').textContent = '▶';
    cued.clear();
    if (why) { banner(why); setTimeout(() => banner(''), 2500); }
  }
  function selfSeek(c) {
    const total = Core.totalCounts(ch);
    self.c = Math.max(0, Math.min(total, c));
    self.c0 = self.c; self.t0 = performance.now();
    cued.clear();
  }
  function renderJump() {
    if (!ch) return;
    $('#sJump').innerHTML = Core.sorted(ch).map((f, i) => `<button data-c="${f.count}"><b>${i + 1}</b>${esc(f.name)}</button>`).join('');
  }
  // ---------- 語音口令：跳舞時不用看手機 ----------
  let voice = store.get('voice', '0') === '1';
  function say(text) {
    if (!voice || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-TW';
      u.rate = 1.25;
      const v = speechSynthesis.getVoices().find((x) => /zh[-_]TW/i.test(x.lang)) || speechSynthesis.getVoices().find((x) => /^zh/i.test(x.lang));
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch { /* 不支援就算了 */ }
  }
  function setVoice(v) {
    voice = v;
    store.set('voice', v ? '1' : '0');
    const b = document.getElementById('btnVoice');
    if (b) { b.classList.toggle('on', v); b.textContent = v ? '語音提示：開' : '語音提示：關'; }
    if (v) say('語音口令已開啟');
  }

  $('#roomInput').value = roomCode;
  $('#nameInput').value = name;
  $('#delay').value = delay; $('#delayVal').textContent = delay;
  updateFlipLabel();

  const screens = ['screenJoin', 'screenPick', 'screenLive', 'screenRemote'];
  const show = (id) => screens.forEach((s) => $('#' + s).classList.toggle('hidden', s !== id));
  const isShown = (id) => !$('#' + id).classList.contains('hidden');

  $('#btnJoin').onclick = () => {
    roomCode = $('#roomInput').value.trim();
    name = $('#nameInput').value.trim();
    if (!/^\d{4}$/.test(roomCode)) { $('#joinMsg').textContent = '房號是 4 位數字'; return; }
    if (!name) { $('#joinMsg').textContent = '請輸入名字，隊長才知道你是誰'; return; }
    store.set('name', name);
    $('#joinMsg').textContent = '連線中…';
    start();
  };
  $('#roomInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#nameInput').focus(); });
  $('#nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btnJoin').click(); });

  function start() {
    if (sync) { sync.send({ type: 'join', room: roomCode, remote: remoteKey || undefined }); return; }
    sync = new SyncClient();
    sync.on('open', () => sync.send({ type: 'join', room: roomCode, remote: remoteKey || undefined }));
    sync.on('error', (m) => { $('#joinMsg').textContent = m.msg; show('screenJoin'); });
    sync.on('joined', (m) => {
      $('#joinMsg').textContent = '';
      st = m.state;
      setChoreo(m.choreo);
      banner(m.hostOnline ? '' : '隊長目前離線，重新連上後會自動同步');
      if (m.remote) { $('#rRoom').textContent = roomCode; show('screenRemote'); return; }
      myId = store.get('me.' + roomCode, myId);
      if (ch && myId && ch.dancers.some((d) => d.id === myId)) goLive(); else showPick();
      reportStats();
    });
    sync.on('choreo', (m) => { setChoreo(m.choreo); if (isShown('screenPick')) showPick(); });
    sync.on('state', (m) => {
      const was = st && st.playing;
      st = m.state;
      renderRemoteToggles();
      if (self.on && st.playing && !was) setSelf(false, '隊長開始播放了，已切回同步');
    });
    sync.on('hostLeft', () => banner('隊長斷線了，等待重新連線…'));
    sync.on('hostBack', () => banner(''));
    sync.on('status', (ok) => {
      $('#mDot').className = 'dot' + (ok ? ' on' : '');
      $('#rDot').className = 'dot' + (ok ? ' on' : '');
      if (!ok) banner('網路斷線，重新連線中…');
    });
    sync.on('clock', (s) => { $('#mRtt').textContent = s.rtt != null ? Math.round(s.rtt) : '-'; });
    sync.on('readyCheck', (m) => {
      if (remoteKey || !myId || !ch) return;
      readyId = m.id;
      const p = Core.positionsAt(ch, Math.max(0, currentCount()))[myId];
      $('#readyPos').textContent = '你的位置：' + Core.posLabel(p, labelView());
      $('#readyOverlay').classList.remove('hidden');
      vibrate([120, 80, 120]);
    });
    setInterval(reportStats, 3000);
  }
  $('#btnReadyOk').onclick = () => {
    if (readyId) sync.send({ type: 'ready', id: readyId });
    readyId = null;
    $('#readyOverlay').classList.add('hidden');
  };

  function reportStats() {
    if (!sync) return;
    const s = sync.stats();
    sync.send({ type: 'stats', name, dancerId: myId, rtt: s.rtt, jitter: s.jitter, offset: sync.offset, delay });
  }

  let chVer = 0, infoKey = '';
  function setChoreo(c) {
    ch = c ? Core.normalize(c) : null;
    if (!ch) return;
    chVer++;
    infoKey = '';
    buildProgress();
    if (self.on) renderJump();
    if (view) buildStage();
    if (myId && !ch.dancers.some((d) => d.id === myId)) { myId = null; showPick(); }
    updateMe();
  }
  function buildStage(force) {
    const key = JSON.stringify(ch.stage) + flip;
    if (force || key !== builtKey) { view.setStage(ch.stage, { rotate: flip }); builtKey = key; }
    view.syncDancers(ch.dancers.map((d) => Object.assign({}, d, { label: Core.displayName(ch, d) })));
  }
  const labelView = () => (flip ? 'dancer' : ch.viewpoint);

  // ---------- 音樂進度條：每個隊形一段，我要移動的換位段落標成亮色 ----------
  function buildProgress() {
    const bar = $('#mProgBar');
    if (!bar || !ch) return;
    const fs = Core.sorted(ch);
    const total = Core.totalCounts(ch);
    let h = '';
    fs.forEach((f, i) => {
      const nxt = fs[i + 1];
      const holdEnd = nxt ? nxt.count - nxt.trans : total;
      h += `<div class="seg-hold" style="left:${(f.count / total) * 100}%;width:${((holdEnd - f.count) / total) * 100}%"><span>${i + 1}</span></div>`;
      if (nxt && nxt.trans > 0) {
        const a = f.pos[myId], b = nxt.pos[myId];
        const mine = a && b && Core.dist(a, b) > 0.05;
        h += `<div class="seg-trans${mine ? ' mine' : ''}" style="left:${((nxt.count - nxt.trans) / total) * 100}%;width:${(nxt.trans / total) * 100}%"></div>`;
      }
    });
    bar.innerHTML = h + '<div id="mProgHead" class="mprog-head"></div>';
    $('#mProgEnd').textContent = `共 ${Math.ceil(total / 8)} 個八拍`;
  }

  // ---------- 身邊的人、接下來（隊形換了才重算） ----------
  function renderInfo(cur, nxt, state) {
    const target = state === 'hold' || state === 'move' ? nxt : cur;
    const me = target.pos[myId];
    $('#mNearTitle').textContent = (target === cur ? '你身邊的人' : `到「${target.name}」時身邊的人`) + (labelView() === 'dancer' ? '（面向台口的左右）' : '（觀眾看過去的左右）');
    const best = {};
    ch.dancers.forEach((d) => {
      if (d.id === myId) return;
      const p = target.pos[d.id];
      if (!p || !me) return;
      const dx = p.x - me.x, dy = p.y - me.y, dist = Math.hypot(dx, dy);
      // 左右跟著目前的視角：面向台口＝舞者自己的左右；觀眾視角＝觀眾看過去的左右
      const leftIsPlus = labelView() === 'dancer';
      let side = null;
      if (Math.abs(dy) < 0.9 && Math.abs(dx) > 0.35) side = (dx > 0) === leftIsPlus ? '左邊' : '右邊';
      else if (Math.abs(dx) < 0.9 && dy < -0.35) side = '前面';
      else if (Math.abs(dx) < 0.9 && dy > 0.35) side = '後面';
      if (side && (!best[side] || dist < best[side].dist)) best[side] = { d, dist };
    });
    const order = ['左邊', '右邊', '前面', '後面'];
    const chips = order.filter((k) => best[k]).map((k) => `<div class="near-chip"><small>${k}</small><i class="sw" style="background:${best[k].d.color}"></i><b>${esc(Core.displayName(ch, best[k].d))}</b><em>${best[k].dist.toFixed(1)} m</em></div>`);
    $('#mNearList').innerHTML = chips.length ? chips.join('') : '<p class="muted small">附近沒有其他人，你是獨立的位置。</p>';

    const fs = Core.sorted(ch);
    const start = fs.indexOf(cur) + 1;
    const ups = fs.slice(start, start + 3);
    $('#mNextList').innerHTML = ups.length ? ups.map((f) => {
      const prev = fs[fs.indexOf(f) - 1];
      const a = prev.pos[myId], b = f.pos[myId];
      const moved = a && b && Core.dist(a, b) > 0.05;
      return `<li class="${moved ? '' : 'still'}"><span class="at">${Core.countLabel(f.count - f.trans)}</span><span class="what"><b>${esc(f.name)}</b>${moved ? `${howMove(a, b)} ${f.trans} 拍，約 ${Core.dist(a, b).toFixed(1)} m` : '不用動'}</span></li>`;
    }).join('') : '<li class="still"><span class="what">這是最後一個隊形了</span></li>';
  }
  function howMove(a, b) {
    const w = Core.moveWords(a, b, labelView());
    return w === '原地' ? '微調位置' : `往${w}走`;
  }
  // 方向箭頭：依照目前畫面的方向（觀眾視角或面向台口）旋轉
  function setArrow(from, to) {
    const el = $('#cueArrow');
    if (!from || !to || Core.dist(from, to) < 0.05) { el.classList.add('hidden'); return; }
    const dx = to.x - from.x, dy = to.y - from.y;
    const sx = flip ? -dx : dx, sy = flip ? dy : -dy;
    el.style.transform = `rotate(${(Math.atan2(sy, sx) * 180) / Math.PI}deg)`;
    el.classList.remove('hidden');
  }

  function showPick() {
    show('screenPick');
    if (!ch) { $('#pickList').innerHTML = ''; $('#pickWait').classList.remove('hidden'); return; }
    $('#pickWait').classList.add('hidden');
    $('#pickList').innerHTML = ch.dancers.map((d) => {
      const abs = ch.absent.includes(d.id);
      return `<button data-id="${d.id}" class="${abs ? 'pick-absent' : ''}"><i class="sw" style="background:${d.color}"></i><span>${esc(d.name)}${abs ? '<small>請假中，來代位請選我</small>' : ''}</span></button>`;
    }).join('');
  }
  $('#pickList').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    myId = b.dataset.id;
    store.set('me.' + roomCode, myId);
    infoKey = '';
    buildProgress();
    goLive();
    reportStats();
  });

  async function goLive() {
    show('screenLive');
    $('#mRoom').textContent = roomCode;
    if (!view) view = new StageView($('#mStage'));
    buildStage(true);
    buildProgress();
    infoKey = '';
    updateMe();
    try { if ('wakeLock' in navigator) await navigator.wakeLock.request('screen'); } catch { /* 不支援就算了 */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && myId) { try { navigator.wakeLock && navigator.wakeLock.request('screen'); } catch { /* ignore */ } }
  });
  function updateMe() {
    if (!ch || !myId) return;
    const d = ch.dancers.find((x) => x.id === myId);
    if (!d) return;
    $('#meName').textContent = ch.absent.includes(d.id) ? `${ch.standIn[d.id] || '代位'}（代 ${d.name}）` : d.name;
    $('#meSwatch').style.background = d.color;
  }

  // ---------- 抽屜 ----------
  const openSheet = (id) => { $$('.sheet').forEach((s) => s.classList.add('hidden')); $('#' + id).classList.remove('hidden'); };
  $$('[data-close]').forEach((b) => { b.onclick = () => b.closest('.sheet').classList.add('hidden'); });
  $('#btnMenu').onclick = () => openSheet('sheetMenu');
  $('#btnVoice').onclick = () => setVoice(!voice);
  $('#modeSync').onclick = () => setSelf(false);
  $('#modeSelf').onclick = () => { setSelf(true); renderJump(); };
  $('#sPlay').onclick = () => {
    if (self.playing) { self.c = selfClock(); self.playing = false; $('#sPlay').textContent = '▶'; return; }
    if (self.c >= Core.totalCounts(ch) - 0.01) self.c = 0;
    self.c0 = self.c; self.t0 = performance.now(); self.playing = true;
    $('#sPlay').textContent = '❚❚';
    if (window.Beeper) window.Beeper.ensure();
  };
  const jumpF = (dir) => {
    const fs = Core.sorted(ch), c = selfClock();
    const t = dir > 0 ? fs.find((f) => f.count > c + 0.01) : [...fs].reverse().find((f) => f.count < c - 0.5);
    selfSeek(t ? t.count : dir > 0 ? fs[fs.length - 1].count : 0);
  };
  $('#sPrev').onclick = () => jumpF(-1);
  $('#sNext').onclick = () => jumpF(1);
  document.querySelectorAll('[data-srate]').forEach((b) => {
    b.onclick = () => {
      if (self.playing) { self.c0 = selfClock(); self.t0 = performance.now(); }
      self.rate = +b.dataset.srate;
      document.querySelectorAll('[data-srate]').forEach((x) => x.classList.toggle('on', x === b));
    };
  });
  $('#sJump').onclick = (e) => { const b = e.target.closest('button'); if (b) selfSeek(+b.dataset.c); };
  // 點進度條：自己看隊形時可以跳到那個位置
  $('#mProgBar').addEventListener('pointerdown', (e) => {
    if (!self.on) { setSelf(true); renderJump(); }
    const r = $('#mProgBar').getBoundingClientRect();
    selfSeek(((e.clientX - r.left) / r.width) * Core.totalCounts(ch));
  });
  setVoice(false); // 瀏覽器要求使用者先按一下才能發聲，所以每次進來預設關閉
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => {};
  $('#btnRepick').onclick = () => { $('#sheetMenu').classList.add('hidden'); showPick(); };
  $('#delay').addEventListener('input', (e) => {
    delay = +e.target.value;
    $('#delayVal').textContent = delay;
    store.set('delay', delay);
  });
  function updateFlipLabel() { $('#btnFlip').textContent = flip ? '切換成觀眾視角' : '切換成面向台口'; }
  $('#btnFlip').onclick = () => {
    flip = !flip;
    store.set('flip', flip ? '1' : '0');
    updateFlipLabel();
    if (view && ch) buildStage(true);
    if (!$('#sheetMine').classList.contains('hidden')) $('#btnMine').click(); // 走位表跟著換視角
    infoKey = '';
  };

  // 回報問題
  let flagTag = null, flagCount = 0;
  $('#flagTags').innerHTML = Core.FLAG_TAGS.map((t) => `<button data-tag="${t}">${t}</button>`).join('');
  $('#btnFlag').onclick = () => {
    flagCount = Math.max(0, currentCount());
    flagTag = null;
    $('#flagAt').textContent = Core.countLabel(flagCount);
    $('#flagText').value = '';
    $$('#flagTags button').forEach((b) => b.classList.remove('on'));
    $('#btnSendFlag').disabled = true;
    openSheet('sheetFlag');
  };
  $('#flagTags').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    flagTag = b.dataset.tag;
    $$('#flagTags button').forEach((x) => x.classList.toggle('on', x === b));
    $('#btnSendFlag').disabled = false;
  });
  $('#btnSendFlag').onclick = () => {
    sync.send({ type: 'flag', count: flagCount, tag: flagTag, text: $('#flagText').value.trim(), dancerId: myId });
    $('#sheetFlag').classList.add('hidden');
    banner('已傳給隊長');
    setTimeout(() => banner(''), 1800);
  };

  // 我的走位表
  $('#btnMine').onclick = () => {
    const fs = Core.sorted(ch);
    const c = currentCount();
    $('#mineList').innerHTML = fs.map((f, i) => {
      const prev = fs[i - 1];
      const p = f.pos[myId];
      const moved = prev && prev.pos[myId] && p && Core.dist(prev.pos[myId], p) > 0.05;
      const how = !prev ? '開場位置' : moved ? `從 ${Core.countLabel(f.count - f.trans)} 開始${howMove(prev.pos[myId], p)} ${f.trans} 拍${f.curve[myId] ? '（走弧線）' : ''}` : '不用動';
      const now = c >= f.count && (!fs[i + 1] || c < fs[i + 1].count);
      return `<li style="${now ? 'background:rgba(255,178,63,.1)' : ''}"><span class="at">${Core.countLabel(f.count)}</span>
        <span><b>${esc(f.name)}</b><br>${Core.posLabel(p, labelView())}<br><span class="muted small">${how}</span>
        ${f.notes ? `<br><span class="note">${esc(f.notes)}</span>` : ''}</span></li>`;
    }).join('');
    openSheet('sheetMine');
  };

  function banner(msg) {
    ['#banner', '#rBanner'].forEach((s) => { $(s).textContent = msg; $(s).classList.toggle('hidden', !msg); });
  }

  // ---------- 遙控器 ----------
  $$('[data-cmd]').forEach((b) => {
    b.onclick = () => {
      sync.send({ type: 'cmd', cmd: b.dataset.cmd, value: b.dataset.value ? +b.dataset.value : undefined });
      vibrate([30]);
    };
  });
  function renderRemoteToggles() {
    if (!st) return;
    $('#rLoop').classList.toggle('on', !!st.loop);
    $('#rCountIn').classList.toggle('on', !!st.countIn);
    $('#rMetro').classList.toggle('on', !!st.metronome);
    $$('.rrate').forEach((b) => b.classList.toggle('on', +b.dataset.value === (st.rate || 1)));
    $('#rPlay').textContent = st.playing ? '❚❚' : '▶';
  }

  // ---------- 同步計時 ----------
  function currentCount() {
    if (self.on) return selfClock(); // 自己看隊形時用自己的時鐘
    if (!st) return 0;
    if (!st.playing) return st.anchorCount;
    return st.anchorCount + ((sync.serverNow() - delay - st.anchorServer) / 1000) * (st.bpm / 60) * (st.rate || 1);
  }
  function vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch { /* iPhone 不支援震動 */ } }
  function cue(kind) {
    const el = document.body;
    el.classList.remove('flash-prep', 'flash-go');
    void el.offsetWidth;
    el.classList.add(kind === 'go' ? 'flash-go' : 'flash-prep');
    vibrate(kind === 'go' ? [250] : [80, 60, 80]);
  }
  const beats = (n) => { const k = Math.ceil(n - 1e-6); return k <= 0 ? '0' : String(k); };

  function frame() {
    if (ch && isShown('screenRemote')) {
      const c = currentCount();
      $('#rCount').textContent = st && st.playing && st.countInFrom != null && c < st.countInTo ? String(Math.floor(c - st.countInFrom) + 5) : Core.countLabel(c);
      const fs = Core.sorted(ch);
      let cur = fs[0];
      fs.forEach((f) => { if (f.count <= Math.max(0, c) + 1e-6) cur = f; });
      $('#rName').textContent = `${fs.indexOf(cur) + 1}. ${cur.name}`;
    }
    if (ch && myId && view && isShown('screenLive')) {
      const c = currentCount();
      const playingNow = self.on ? self.playing : st && st.playing;
      if (self.on && self.playing && selfClock() >= Core.totalCounts(ch)) { self.c = Core.totalCounts(ch); self.playing = false; $('#sPlay').textContent = '▶'; }
      if (c < lastC - 1) cued.clear();
      lastC = c;
      const vp = labelView();
      const cc = Math.max(0, c);
      const pos = Core.positionsAt(ch, cc);
      const ph = Core.phaseAt(ch, cc, myId);
      $('#mCount').textContent = Core.countLabel(c);
      const paths = [];
      let main = '', sub = '', next = '', note = '', cls = ph ? ph.state : '';
      let target = null;
      const inCountIn = !self.on && playingNow && st.countInFrom != null && c < st.countInTo;
      if (inCountIn) {
        const n = Math.floor(c - st.countInFrom) + 5;
        main = String(n);
        cls = 'countin';
        sub = '準備，' + Core.posLabel(pos[myId], vp);
        if (n !== lastCountInBeat) { lastCountInBeat = n; vibrate([40]); }
      } else if (!ph) {
        main = '等待開始';
      } else if (ph.state === 'end') {
        main = '最後隊形';
        sub = '停在 ' + Core.posLabel(ph.from, vp);
        note = ph.cur.notes;
      } else if (ph.state === 'hold') {
        main = ph.still ? '原地' : `再 ${beats(ph.countsToMove)} 拍移動`;
        sub = '現在 ' + Core.posLabel(ph.from, vp);
        next = ph.still
          ? `下一個隊形「${ph.nxt.name}」你不用動`
          : `${Core.countLabel(ph.moveStart)} 開始走 ${ph.nxt.trans} 拍${ph.curved ? '（走弧線）' : ''}，到 ${Core.posLabel(ph.to, vp)}`;
        note = ph.nxt.notes || ph.cur.notes;
        if (!ph.still) {
          paths.push({ from: ph.from, to: ph.to, mid: ph.nxt.curve[myId], faint: ph.countsToMove > 4, bold: ph.countsToMove <= 4 });
          target = ph.to;
        }
        const key = 'p' + ph.nxt.id;
        if (playingNow && !ph.still && ph.countsToMove <= 2 && !cued.has(key)) { cued.add(key); cue('prep'); }
        const vkey = 'v' + ph.nxt.id;
        if (playingNow && !ph.still && ph.countsToMove <= 4 && !cued.has(vkey)) { cued.add(vkey); say(`準備${howMove(ph.from, ph.to)}${ph.nxt.trans}拍`); }
        if (!ph.still && ph.countsToMove <= 2) cls += ' soon';
      } else if (ph.state === 'move') {
        main = ph.still ? '原地' : '走！';
        sub = ph.still ? '' : `到 ${Core.posLabel(ph.to, vp)}`;
        next = ph.still ? '' : `還有 ${beats(ph.countsToArrive)} 拍到位`;
        note = ph.nxt.notes;
        if (!ph.still) {
          paths.push({ from: ph.from, to: ph.to, mid: ph.nxt.curve[myId], bold: true });
          target = ph.to;
        }
        const key = 'g' + ph.nxt.id;
        if (playingNow && !ph.still && !cued.has(key) && c - ph.moveStart < 0.5) { cued.add(key); cue('go'); say('走'); }
      }
      if (!inCountIn) lastCountInBeat = null;
      // 箭頭
      if (!inCountIn && ph && (ph.state === 'hold' || ph.state === 'move') && !ph.still) setArrow(ph.state === 'move' ? pos[myId] : ph.from, ph.to);
      else setArrow(null, null);
      if (ph && ph.state === 'hold' && !ph.still) next += `（約 ${Core.dist(ph.from, ph.to).toFixed(1)} m）`;
      // 八拍燈
      const beat = c >= 0 ? Math.floor(c + 1e-6) % 8 : -1;
      document.querySelectorAll('#mBeats i').forEach((el, i) => { el.classList.toggle('on', i === beat); });
      // 進度條
      const fsAll = Core.sorted(ch);
      const total = Core.totalCounts(ch);
      let curF = fsAll[0];
      fsAll.forEach((f) => { if (f.count <= cc + 1e-6) curF = f; });
      const nxtF = fsAll[fsAll.indexOf(curF) + 1];
      const head = document.getElementById('mProgHead');
      if (head) head.style.left = Math.min(100, (cc / total) * 100) + '%';
      $('#mProgName').textContent = `隊形 ${fsAll.indexOf(curF) + 1} / ${fsAll.length}「${curF.name}」`;
      $('#mProgAt').textContent = Core.countLabel(c);
      const stTxt = self.on ? (self.playing ? `自己練習中${self.rate !== 1 ? `・${self.rate}×` : ''}` : '自己練習（暫停）') : !st ? '等待隊長播放' : st.playing ? `播放中${(st.rate || 1) !== 1 ? `・${st.rate}×` : ''}${st.loop ? '・循環這段' : ''}` : '隊長暫停中';
      $('#mStatus').textContent = stTxt;
      $('#mStatus').classList.toggle('onair', !self.on && !!(st && st.playing));
      $('#mStatus').classList.toggle('selfm', self.on);
      document.querySelectorAll('#sJump button').forEach((b) => b.classList.toggle('on', +b.dataset.c === curF.count));
      // 身邊的人、接下來
      const key = `${chVer}|${curF.id}|${ph ? ph.state : ''}|${flip}|${myId}`;
      if (key !== infoKey) { infoKey = key; renderInfo(curF, nxtF || curF, ph ? ph.state : 'end'); }
      $('#cue').className = 'cue ' + cls;
      document.body.dataset.st = cls.includes('move') && ph && !ph.still ? 'move' : cls.includes('soon') ? 'soon' : '';
      $('#cueMain').textContent = main;
      $('#cueSub').textContent = sub;
      $('#cueNext').textContent = next;
      $('#cueNote').textContent = note ? `備註：${note}` : '';
      view.drawPaths(paths);
      view.update(pos, { self: myId, targets: target ? { [myId]: target } : null, absent: new Set(ch.absent.filter((x) => x !== myId)) });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  if (roomCode && (name || remoteKey)) { $('#joinMsg').textContent = '連線中…'; start(); }
  else if (roomCode) $('#nameInput').focus();
})();
