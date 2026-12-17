/* 編排頁（隊長端）：編排、播放、排練模式、排練房 */
(function () {
  const KEY = 'stepsync.choreo';
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let ch = load() || Core.createDefault();
  ch.checks = ch.checks || { minGap: 0.6, maxSpeed: 2.5 };
  let selId = Core.sorted(ch)[0].id;
  let count = 0;
  let issues = [];
  let selected = new Set();
  let view3d = false, rehearse = false;

  // 播放
  let playing = false, rate = 1, countIn = true, metronome = false, loop = null;
  let anchorPerf = 0, anchorCount = 0, startCount = 0, audioStarted = false, lastBeat = null;
  let hasAudio = false, peaks = null, duration = 0;
  const audio = $('#audio');

  const view = new StageView($('#stage'));
  const timeline = new Timeline($('#timeline'), {
    onSeek: (c, done) => {
      if (playing) { if (done) jumpTo(c); else { count = c; } return; }
      const near = ch.formations.find((f) => Math.abs(f.count - c) < 0.6);
      if (near && near.id !== selId) { selId = near.id; renderInspector(); renderTimelineData(); }
      seek(near ? near.count : c, done);
    },
    onSelect: (id) => selectFormation(id),
  });

  // 排練房
  let sync = null, room = null, remoteKey = null, stateTimer = null;
  let members = [], ready = null;
  const netLog = [];

  // ---------- 存檔與復原 ----------
  function load() {
    try { const s = localStorage.getItem(KEY); return s ? Core.normalize(JSON.parse(s)) : null; } catch { return null; }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(ch)); } catch { /* 存不了就略過 */ } }
  const hist = { stack: [], idx: -1 };
  function commit() {
    const s = JSON.stringify(ch);
    if (hist.stack[hist.idx] === s) return;
    hist.stack = hist.stack.slice(0, hist.idx + 1);
    hist.stack.push(s);
    if (hist.stack.length > 100) hist.stack.shift();
    hist.idx = hist.stack.length - 1;
    updateUndo();
  }
  function undo(step) {
    const i = hist.idx + step;
    if (i < 0 || i >= hist.stack.length) return;
    hist.idx = i;
    ch = Core.normalize(JSON.parse(hist.stack[i]));
    if (!ch.formations.find((f) => f.id === selId)) selId = Core.sorted(ch)[0].id;
    selected.clear();
    refreshAll(false);
    updateUndo();
  }
  function updateUndo() {
    $('#btnUndo').disabled = hist.idx <= 0;
    $('#btnRedo').disabled = hist.idx >= hist.stack.length - 1;
  }

  // ---------- 共用 ----------
  const sel = () => ch.formations.find((f) => f.id === selId);
  const labeled = () => ch.dancers.map((d) => Object.assign({}, d, { label: Core.displayName(ch, d) }));
  const spb = () => 60 / ch.bpm;
  const editable = () => !playing && !rehearse && !view3d && sel() && Math.abs(count - sel().count) < 1e-6;
  function maxCount() {
    const t = Core.totalCounts(ch);
    return hasAudio && duration ? Math.max(t, Math.ceil((duration - ch.offset) / spb())) : t;
  }
  function formationAt(c) {
    const fs = Core.sorted(ch);
    let cur = fs[0];
    fs.forEach((f) => { if (f.count <= c + 1e-6) cur = f; });
    return cur;
  }

  let saveTimer = null;
  function changed(rebuildLists) {
    issues = Core.runChecks(ch, ch.checks);
    renderIssues();
    if (rebuildLists) { renderFormations(); renderDancers(); }
    renderInspector();
    renderTimelineData();
    renderStage();
    commit();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { save(); pushChoreo(); }, 250);
  }
  function refreshAll() {
    renderSettings();
    rebuildStage();
    issues = Core.runChecks(ch, ch.checks);
    renderIssues(); renderFormations(); renderDancers(); renderInspector(); renderFlags();
    renderTimelineData();
    seek(sel().count);
    save(); pushChoreo();
  }

  // ---------- 舞台 ----------
  function rebuildStage() {
    view.setStage(ch.stage, { mode: view3d ? '3d' : '2d' });
    view.syncDancers(labeled());
    renderStage();
  }
  function renderStage() {
    view.syncDancers(labeled());
    const pos = Core.positionsAt(ch, Math.max(0, count));
    const rings = new Set();
    const paths = [], handles = [];
    const f = sel();
    if (editable()) {
      const red = new Set();
      issues.filter((i) => i.fid === f.id).forEach((i) => {
        i.dancers.forEach((d) => rings.add(d));
        if (i.type === 'collide' || i.type === 'speed') i.dancers.forEach((d) => red.add(d));
      });
      const prev = Core.prevOf(ch, f.id);
      if (prev) {
        ch.dancers.forEach((d) => {
          const a = prev.pos[d.id], b = f.pos[d.id];
          if (!a || !b || Core.dist(a, b) < 0.05) return;
          const mid = f.curve[d.id];
          paths.push({ from: a, to: b, mid, red: red.has(d.id) });
          handles.push({ id: d.id, at: mid || { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, curved: !!mid });
        });
      }
    } else if (!view3d) {
      // 播放中／排練模式：顯示「下一步要走去哪」
      const fs = Core.sorted(ch);
      const cur = formationAt(count);
      const nxt = fs[fs.indexOf(cur) + 1];
      if (nxt && count >= nxt.count - nxt.trans - 8) {
        ch.dancers.forEach((d) => {
          const a = cur.pos[d.id], b = nxt.pos[d.id];
          if (a && b && Core.dist(a, b) > 0.05) paths.push({ from: pos[d.id], to: b, mid: count < nxt.count - nxt.trans ? nxt.curve[d.id] : null, faint: true });
        });
      }
    }
    view.drawPaths(paths);
    view.drawHandles(handles);
    view.update(pos, { rings, selected: editable() ? selected : null, targets: editable() ? f.pos : null, absent: new Set(ch.absent) });
    renderHud();
    timeline.draw(count);
    $('#hint').textContent = view3d ? '觀眾席視角只能看，要改位置請切回俯視'
      : rehearse ? '' : playing ? '' : editable() ? '' : '目前在兩個隊形中間，點一個隊形才能拖曳';
    $$('.flist li').forEach((el) => el.classList.toggle('sel', el.dataset.id === selId));
  }

  function renderHud() {
    const fs = Core.sorted(ch);
    const cur = formationAt(Math.max(0, count));
    const nxt = fs[fs.indexOf(cur) + 1];
    $('#hudCount').textContent = Core.countLabel(count);
    const idx = fs.indexOf(cur) + 1;
    const moving = nxt && count >= nxt.count - nxt.trans - 1e-6;
    $('#hudNow').textContent = moving ? `換位中 → ${nxt.name}` : `${idx}. ${cur.name}`;
    if (nxt) {
      const left = Math.ceil(nxt.count - nxt.trans - count - 1e-6);
      $('#hudNext').textContent = moving ? `再 ${Math.max(0, Math.ceil(nxt.count - count - 1e-6))} 拍到位` : `下一個是「${nxt.name}」，再 ${left} 拍開始走`;
    } else $('#hudNext').textContent = '最後一個隊形';
    const note = moving ? nxt.notes : cur.notes;
    $('#hudNote').textContent = note ? `備註：${note}` : '';
  }

  // ---------- 拖曳（人、多選、曲線把手） ----------
  const svg = $('#stage');
  let drag = null;
  const snap = (p, e) => ($('#snap').checked && !e.altKey ? { x: Math.round(p.x * 4) / 4, y: Math.round(p.y * 4) / 4 } : p);
  const clampP = (p) => ({ x: Math.max(-ch.stage.w / 2, Math.min(ch.stage.w / 2, p.x)), y: Math.max(0, Math.min(ch.stage.d, p.y)) });
  svg.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.handle');
    const g = e.target.closest('.dancer');
    if (!h && !g) { if (editable()) { selected.clear(); renderStage(); } return; }
    if (!editable()) { flashHint(); return; }
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    if (h) { drag = { handle: h.dataset.hid }; return; }
    const id = g.dataset.id;
    if (e.shiftKey) { selected.has(id) ? selected.delete(id) : selected.add(id); }
    else if (!selected.has(id)) selected = new Set([id]);
    const start = view.toStage(e.clientX, e.clientY);
    const f = sel();
    drag = { start, ids: [...selected], orig: Object.fromEntries([...selected].map((k) => [k, { ...f.pos[k] }])), moved: false };
    renderStage();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const f = sel();
    const p = view.toStage(e.clientX, e.clientY);
    if (drag.handle) {
      f.curve[drag.handle] = clampP(snap(p, e));
    } else {
      let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (drag.ids.length === 1) {
        const q = clampP(snap({ x: drag.orig[drag.ids[0]].x + dx, y: drag.orig[drag.ids[0]].y + dy }, e));
        f.pos[drag.ids[0]] = q;
      } else {
        if ($('#snap').checked && !e.altKey) { dx = Math.round(dx * 4) / 4; dy = Math.round(dy * 4) / 4; }
        drag.ids.forEach((k) => { f.pos[k] = clampP({ x: drag.orig[k].x + dx, y: drag.orig[k].y + dy }); });
      }
      drag.moved = true;
    }
    renderStage();
  });
  const endDrag = () => { if (drag) { const moved = drag.handle || drag.moved; drag = null; if (moved) changed(false); } };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);
  svg.addEventListener('dblclick', (e) => {
    const h = e.target.closest('.handle');
    if (h && editable()) { delete sel().curve[h.dataset.hid]; changed(false); toast('改回直線走位'); }
  });
  function flashHint() { const h = $('#hint'); h.classList.remove('flash'); void h.offsetWidth; h.classList.add('flash'); }

  // ---------- 播放 ----------
  function clock() { return anchorCount + ((performance.now() - anchorPerf) / 1000 / spb()) * rate; }
  function reanchor(c) { anchorCount = c; anchorPerf = performance.now(); }
  function startAudio(c) {
    const t = c * spb() + ch.offset;
    if (t < 0) return;
    audio.currentTime = t;
    audio.playbackRate = rate;
    audio.play().catch(() => {});
    audioStarted = true;
  }
  function play() {
    Beeper.ensure();
    if (count >= maxCount() - 0.01) count = 0;
    startCount = count;
    playing = true;
    audioStarted = false;
    lastBeat = null;
    reanchor(countIn ? startCount - 4 : startCount);
    if (hasAudio && !countIn) startAudio(startCount);
    $('#btnPlay').textContent = '❚❚';
    $('#btnPlay').setAttribute('aria-label', '暫停');
    renderStage();
    broadcastState();
    clearInterval(stateTimer);
    stateTimer = setInterval(broadcastState, 2000);
  }
  function pause() {
    playing = false;
    if (hasAudio) audio.pause();
    clearInterval(stateTimer);
    $('#countin').classList.add('hidden');
    $('#btnPlay').textContent = '▶';
    $('#btnPlay').setAttribute('aria-label', '播放');
    count = Math.max(0, count);
    const near = ch.formations.find((f) => Math.abs(f.count - count) < 0.5);
    if (near) { selId = near.id; count = near.count; renderInspector(); }
    renderStage();
    broadcastState();
  }
  function togglePlay() { playing ? pause() : play(); }
  function jumpTo(c) {
    c = Math.max(0, Math.min(maxCount(), c));
    count = c;
    startCount = c;
    reanchor(c);
    lastBeat = null;
    $('#countin').classList.add('hidden');
    if (hasAudio) startAudio(c);
    renderStage();
    broadcastState();
  }
  function seek(c, broadcast) {
    count = Math.max(0, Math.min(maxCount(), c));
    if (hasAudio) audio.currentTime = Math.max(0, count * spb() + ch.offset);
    renderStage();
    if (broadcast !== false) broadcastState();
  }
  function tick() {
    if (playing) {
      let c = clock();
      if (hasAudio) {
        if (!audioStarted && c >= startCount) startAudio(c);
        else if (audioStarted && !audio.paused) {
          const ac = (audio.currentTime - ch.offset) / spb();
          if (Math.abs(ac - c) * spb() > 0.08) { reanchor(ac); c = ac; }
        }
      }
      const b = Math.floor(c + 1e-6);
      if (b !== lastBeat) {
        lastBeat = b;
        if (c < startCount - 1e-6) {
          const n = b - (startCount - 4) + 5;
          $('#countin').textContent = String(n);
          $('#countin').classList.remove('hidden', 'pop'); void $('#countin').offsetWidth; $('#countin').classList.add('pop');
          Beeper.beep(n === 8 ? 1320 : 880, 0.1, 0.4);
        } else {
          $('#countin').classList.add('hidden');
          if (metronome) Beeper.beep(b % 8 === 0 ? 1500 : 1000, 0.05, b % 8 === 0 ? 0.35 : 0.2);
        }
      }
      if (loop && c >= loop.b) { jumpTo(loop.a); c = loop.a; }
      if (c >= maxCount()) { count = maxCount(); pause(); }
      else { count = c; renderStage(); }
    }
    requestAnimationFrame(tick);
  }
  audio.addEventListener('ended', () => { if (playing) pause(); });

  function stepFormation(dir) {
    const fs = Core.sorted(ch);
    const c = count;
    let target;
    if (dir > 0) target = fs.find((f) => f.count > c + 0.01);
    else target = [...fs].reverse().find((f) => f.count < c - (playing ? 1 : 0.01));
    if (!target) target = dir > 0 ? fs[fs.length - 1] : fs[0];
    if (playing) jumpTo(target.count); else selectFormation(target.id);
  }
  function toggleLoop() {
    if (loop) { loop = null; }
    else {
      const fs = Core.sorted(ch);
      const cur = formationAt(Math.max(0, count));
      const nxt = fs[fs.indexOf(cur) + 1];
      loop = { a: cur.count, b: nxt ? nxt.count + 1 : cur.count + 16 };
      if (!playing) seek(loop.a);
    }
    $('#tLoop').classList.toggle('on', !!loop);
    renderTimelineData();
    broadcastState();
  }
  function setRate(r) {
    if (playing) reanchor(clock());
    rate = r;
    audio.playbackRate = r;
    $$('[data-rate]').forEach((b) => b.classList.toggle('on', +b.dataset.rate === r));
    broadcastState();
  }
  function setToggle(name, v) {
    if (name === 'countIn') { countIn = v; $('#tCountIn').classList.toggle('on', v); }
    if (name === 'metronome') { metronome = v; $('#tMetro').classList.toggle('on', v); Beeper.ensure(); }
    broadcastState();
  }

  $('#btnPlay').onclick = togglePlay;
  $('#btnPrev').onclick = () => stepFormation(-1);
  $('#btnNext').onclick = () => stepFormation(1);
  $$('[data-rate]').forEach((b) => { b.onclick = () => setRate(+b.dataset.rate); });
  $('#tCountIn').onclick = () => setToggle('countIn', !countIn);
  $('#tMetro').onclick = () => setToggle('metronome', !metronome);
  $('#tLoop').onclick = toggleLoop;

  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { if (typing) return; e.preventDefault(); undo(e.shiftKey ? 1 : -1); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { if (typing) return; e.preventDefault(); undo(1); return; }
    if (typing) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
    if (e.key === ',') stepFormation(-1);
    if (e.key === '.') stepFormation(1);
    if (e.key === 'Escape') { selected.clear(); renderStage(); }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (arrows[e.key] && editable() && selected.size) {
      e.preventDefault();
      const s = e.shiftKey ? 1 : 0.25;
      const [dx, dy] = arrows[e.key];
      selected.forEach((k) => { const p = sel().pos[k]; sel().pos[k] = clampP({ x: p.x + dx * s, y: p.y + dy * s }); });
      changed(false);
    }
  });

  // ---------- 音樂 ----------
  $('#fileMusic').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    audio.src = URL.createObjectURL(file);
    hasAudio = true;
    $('#musicName').textContent = file.name;
    try {
      const r = await Beeper.peaks(await file.arrayBuffer(), 3000);
      if (r) { peaks = r.peaks; duration = r.duration; }
    } catch { toast('這個音樂檔無法分析波形，但還是可以播放'); }
    audio.addEventListener('loadedmetadata', () => { if (!duration) duration = audio.duration; renderTimelineData(); }, { once: true });
    renderTimelineData();
    seek(count);
  });
  let taps = [];
  $('#btnTap').onclick = () => {
    const t = performance.now();
    if (taps.length && t - taps[taps.length - 1] > 2000) taps = [];
    taps.push(t);
    Beeper.beep(1000, 0.04, 0.15);
    if (taps.length >= 4) {
      const iv = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
      ch.bpm = Math.round((60000 / iv) * 10) / 10;
      $('#bpm').value = ch.bpm;
      changed(false);
    }
    $('#btnTap').textContent = taps.length >= 4 ? `BPM ${ch.bpm}` : `再點 ${4 - taps.length} 下`;
  };
  $('#bpm').addEventListener('change', (e) => { const v = parseFloat(e.target.value); if (v >= 40 && v <= 240) { ch.bpm = v; changed(false); seek(count); } });
  $('#offset').addEventListener('change', (e) => { const v = parseFloat(e.target.value); if (v >= 0) { ch.offset = v; changed(false); seek(count); } });
  $('#btnSetOffset').onclick = () => {
    if (!hasAudio) { toast('先載入音樂，播放到第一拍時再按'); return; }
    ch.offset = Math.round(audio.currentTime * 100) / 100;
    $('#offset').value = ch.offset;
    changed(false);
    toast(`第一拍設在 ${ch.offset} 秒`);
  };

  // ---------- 時間軸 ----------
  function renderTimelineData() {
    const bad = new Set(issues.filter((i) => i.level === 'error').map((i) => i.fid));
    timeline.setData({ ch, max: maxCount(), peaks, duration, loop, bad, selId });
  }

  // ---------- 隊形 ----------
  function selectFormation(id) {
    if (playing) pause();
    selId = id;
    selected.clear();
    renderInspector();
    renderTimelineData();
    seek(sel().count);
  }
  function renderFormations() {
    const fs = Core.sorted(ch);
    const bad = new Set(issues.filter((i) => i.level === 'error').map((i) => i.fid));
    $('#formationList').innerHTML = fs.map((f, i) => `
      <li data-id="${f.id}" class="${f.id === selId ? 'sel' : ''}">
        <span class="no">${i + 1}</span>
        <span class="nm">${esc(f.name)}</span>
        ${bad.has(f.id) ? '<span class="dotbad" title="有走位問題"></span>' : ''}
        <span class="at">${Core.countLabel(f.count)}</span>
      </li>`).join('');
  }
  $('#formationList').addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (li) selectFormation(li.dataset.id);
  });
  function renderInspector() {
    const f = sel();
    if (!f) return;
    const fs = Core.sorted(ch);
    const i = fs.indexOf(f);
    const tpl = Object.entries(Core.TEMPLATES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    const box = $('#inspector');
    const active = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    box.innerHTML = `
      <div class="insp-head"><span class="no big">${i + 1}</span><input data-k="name" value="${esc(f.name)}" aria-label="隊形名稱"></div>
      <div class="insp-grid">
        <label>抵達<input data-k="count" value="${Core.countLabel(f.count)}" ${i === 0 ? 'disabled' : ''}></label>
        <label>轉換<span class="unit"><input data-k="trans" type="number" min="0" max="64" value="${f.trans}" ${i === 0 ? 'disabled' : ''}>拍</span></label>
      </div>
      <textarea data-k="notes" rows="2" placeholder="這段的備註，例如「第 2 拍手打開」，會顯示在團員手機上">${esc(f.notes)}</textarea>
      <div class="insp-actions">
        <button data-act="auto" ${i === 0 ? 'disabled' : ''} title="重新決定誰站哪個點，讓全隊走最少的路">自動分配</button>
        <button data-act="mirror" title="整個隊形左右翻過來">左右鏡像</button>
        <select data-act="tpl" aria-label="套用範本"><option value="">套用範本…</option>${tpl}</select>
        <button data-act="from" title="從這個隊形開始播放">從這裡播</button>
        ${fs.length > 1 ? '<button data-act="del" class="danger">刪除</button>' : ''}
      </div>`;
    if (active) { const el = box.querySelector(`[data-k="${active}"]`); if (el) el.focus(); }
  }
  $('#inspector').addEventListener('change', (e) => {
    const f = sel();
    const k = e.target.dataset.k;
    if (k === 'name') { f.name = e.target.value.trim() || f.name; changed(true); return; }
    if (k === 'notes') { f.notes = e.target.value.trim(); changed(false); return; }
    if (k === 'trans') { f.trans = Math.max(0, Math.round(parseFloat(e.target.value) || 0)); changed(true); return; }
    if (k === 'count') {
      const c = Core.parseCount(e.target.value);
      if (c === null || c <= 0) { toast('請用「八拍-拍」的格式，例如 3-1'); e.target.value = Core.countLabel(f.count); return; }
      if (ch.formations.some((x) => x !== f && x.count === c)) { toast('這一拍已經有其他隊形了'); e.target.value = Core.countLabel(f.count); return; }
      f.count = c;
      changed(true); seek(f.count);
      return;
    }
    if (e.target.dataset.act === 'tpl' && e.target.value) {
      Core.applyTemplate(ch, f.id, e.target.value);
      toast(`已套用「${Core.TEMPLATES[e.target.value]}」，並自動分配最短走位`);
      changed(false);
    }
  });
  $('#inspector').addEventListener('click', (e) => {
    const act = e.target.dataset.act;
    const f = sel();
    if (act === 'auto') {
      const r = Core.autoAssign(ch, f.id);
      changed(false);
      if (r) toast(`全隊總共要走的距離：${r.before.toFixed(1)} m → ${r.after.toFixed(1)} m`);
    }
    if (act === 'mirror') { Core.mirrorFormation(ch, f.id); changed(false); }
    if (act === 'from') { seek(f.count); play(); }
    if (act === 'del') {
      if (!confirm(`刪除隊形「${f.name}」？`)) return;
      Core.removeFormation(ch, f.id);
      selId = Core.sorted(ch)[0].id;
      changed(true); seek(sel().count);
    }
  });
  $('#btnAddFormation').onclick = () => {
    const f = Core.addFormation(ch, selId);
    selId = f.id;
    changed(true);
    seek(f.count);
    toast('已複製目前的隊形，拖曳調整位置吧');
  };

  // ---------- 舞者 ----------
  function renderDancers() {
    $('#dancerList').innerHTML = ch.dancers.map((d) => `
      <li data-id="${d.id}">
        <input type="color" value="${d.color}" data-k="color" aria-label="顏色">
        <input class="dname" value="${esc(d.name)}" data-k="name" maxlength="12" aria-label="名字">
        <label class="absent-toggle" title="今天沒來"><input type="checkbox" data-k="absent" ${ch.absent.includes(d.id) ? 'checked' : ''}>請假</label>
        <button class="icon del" title="刪除" aria-label="刪除">✕</button>
        ${ch.absent.includes(d.id) ? `<input class="standin" data-k="standin" maxlength="12" placeholder="誰來代位？（可留空＝空位）" value="${esc(ch.standIn[d.id] || '')}">` : ''}
      </li>`).join('');
    const n = ch.absent.length;
    $('#absentNote').textContent = n ? `今天 ${n} 人請假。空位會用虛線圈標出來，團員手機也看得到；代位的人在手機上選那位舞者就好。` : '';
  }
  $('#dancerList').addEventListener('change', (e) => {
    const d = ch.dancers.find((x) => x.id === e.target.closest('li').dataset.id);
    if (e.target.dataset.k === 'name') d.name = e.target.value.trim() || d.name;
    if (e.target.dataset.k === 'color') d.color = e.target.value;
    if (e.target.dataset.k === 'absent') {
      ch.absent = e.target.checked ? [...new Set([...ch.absent, d.id])] : ch.absent.filter((x) => x !== d.id);
      if (!e.target.checked) delete ch.standIn[d.id];
      changed(true);
      return;
    }
    if (e.target.dataset.k === 'standin') { const v = e.target.value.trim(); if (v) ch.standIn[d.id] = v; else delete ch.standIn[d.id]; }
    changed(false);
  });
  $('#dancerList').addEventListener('click', (e) => {
    if (!e.target.classList.contains('del')) return;
    const d = ch.dancers.find((x) => x.id === e.target.closest('li').dataset.id);
    if (!confirm(`刪除舞者「${d.name}」？所有隊形裡的他都會一起刪掉`)) return;
    Core.removeDancer(ch, d.id);
    selected.delete(d.id);
    changed(true);
  });
  $('#btnAddDancer').onclick = () => { Core.addDancer(ch); changed(true); };

  // ---------- 檢查 ----------
  function renderIssues() {
    const errs = issues.filter((i) => i.level === 'error').length;
    $('#issueBadge').textContent = issues.length || '';
    $('#issueBadge').className = 'badge' + (errs ? ' bad' : issues.length ? ' warn' : '');
    const fs = Core.sorted(ch);
    $('#issueList').innerHTML = issues.length
      ? issues.map((i, k) => {
        const f = fs.find((x) => x.id === i.fid);
        return `<button class="issue ${i.level}" data-k="${k}"><span class="lvl">${i.level === 'error' ? '要改' : '注意'}</span>
          <span><span class="msg">${esc(i.msg)}</span><span class="where">${esc(f ? f.name : '')}，${Core.countLabel(i.count)}</span></span></button>`;
      }).join('')
      : '<div class="allgood">目前沒有走位問題</div>';
  }
  $('#issueList').addEventListener('click', (e) => {
    const el = e.target.closest('.issue');
    if (!el) return;
    const i = issues[+el.dataset.k];
    selectFormation(i.fid);
    selected = new Set(i.dancers);
    renderStage();
  });

  // ---------- 設定 ----------
  function renderSettings() {
    $('#title').value = ch.title;
    $('#bpm').value = ch.bpm;
    $('#offset').value = ch.offset;
    $('#stageW').value = ch.stage.w;
    $('#stageD').value = ch.stage.d;
    $('#viewpoint').value = ch.viewpoint || 'audience';
    $('#chkGap').value = ch.checks.minGap;
    $('#chkSpeed').value = ch.checks.maxSpeed;
  }
  $('#title').addEventListener('change', (e) => { ch.title = e.target.value.trim() || '新舞碼'; changed(false); });
  $('#stageW').addEventListener('change', (e) => { ch.stage.w = Math.max(4, Math.min(30, +e.target.value || 10)); rebuildStage(); changed(false); });
  $('#stageD').addEventListener('change', (e) => { ch.stage.d = Math.max(3, Math.min(20, +e.target.value || 6)); rebuildStage(); changed(false); });
  $('#viewpoint').addEventListener('change', (e) => { ch.viewpoint = e.target.value; changed(false); });
  $('#chkGap').addEventListener('change', (e) => { ch.checks.minGap = Math.max(0.2, +e.target.value || 0.6); changed(false); });
  $('#chkSpeed').addEventListener('change', (e) => { ch.checks.maxSpeed = Math.max(0.5, +e.target.value || 2.5); changed(false); });

  function showTab(name) {
    $$('.tabs button').forEach((x) => x.classList.toggle('on', x.dataset.tab === name));
    $$('.tab').forEach((t) => t.classList.toggle('hidden', t.id !== 'tab-' + name));
  }
  $$('.tabs button').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });

  // ---------- 模式與視角 ----------
  function setRehearse(v) {
    rehearse = v;
    document.body.classList.toggle('rehearse', v);
    $('#modeEdit').classList.toggle('on', !v);
    $('#modeRehearse').classList.toggle('on', v);
    if (v) { selected.clear(); showTab('room'); } else showTab('formations');
    setTimeout(() => timeline.resize(), 50);
    renderStage();
  }
  $('#modeEdit').onclick = () => setRehearse(false);
  $('#modeRehearse').onclick = () => setRehearse(true);
  function set3d(v) {
    view3d = v;
    $('#view2d').classList.toggle('on', !v);
    $('#view3d').classList.toggle('on', v);
    rebuildStage();
  }
  $('#view2d').onclick = () => set3d(false);
  $('#view3d').onclick = () => set3d(true);
  $('#btnUndo').onclick = () => undo(-1);
  $('#btnRedo').onclick = () => undo(1);

  // ---------- 檔案 ----------
  $('#btnFile').onclick = (e) => { e.stopPropagation(); $('#fileMenu').classList.toggle('hidden'); };
  document.addEventListener('click', () => $('#fileMenu').classList.add('hidden'));
  $('#fileMenu').addEventListener('click', (e) => {
    const act = e.target.dataset.act;
    if (act === 'new' && confirm('開一個新舞碼？目前的內容會被取代（可以先匯出備份）')) setChoreo(Core.createDefault());
    if (act === 'import') $('#fileImport').click();
    if (act === 'export') download(`${ch.title}.json`, JSON.stringify(ch, null, 2), 'application/json');
    if (act === 'print') { save(); window.open('print.html', '_blank'); }
  });
  $('#fileImport').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { setChoreo(Core.normalize(JSON.parse(await file.text()))); toast('已匯入'); } catch { toast('檔案格式不對，請選 StepSync 匯出的 .json'); }
    e.target.value = '';
  });
  function setChoreo(c) {
    ch = c;
    ch.checks = ch.checks || { minGap: 0.6, maxSpeed: 2.5 };
    selId = Core.sorted(ch)[0].id;
    selected.clear();
    loop = null;
    refreshAll();
    commit();
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  let toastTimer;
  function toast(msg) {
    let t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
  }

  // ---------- 排練房（隊長端） ----------
  function openRoom() {
    showTab('room');
    if (sync) return;
    $('#roomOff').classList.add('hidden');
    $('#roomOn').classList.remove('hidden');
    $('#btnRoom').textContent = '排練房';
    sync = new SyncClient();
    sync.on('open', () => {
      let saved = {};
      try { saved = JSON.parse(sessionStorage.getItem('stepsync.host') || '{}'); } catch { /* ignore */ }
      sync.send({ type: 'create', room: saved.room, hostKey: saved.hostKey });
    });
    sync.on('created', (m) => {
      room = m.room;
      remoteKey = m.remoteKey;
      try { sessionStorage.setItem('stepsync.host', JSON.stringify({ room: m.room, hostKey: m.hostKey })); } catch { /* ignore */ }
      $('#roomCode').textContent = room;
      $('#btnRoom').textContent = `排練房 ${room}`;
      const url = `${location.origin}/join.html?room=${room}`;
      $('#roomUrl').textContent = url;
      makeQr($('#qr'), url, 132);
      const rurl = `${location.origin}/join.html?room=${room}&remote=${remoteKey}`;
      $('#remoteUrl').textContent = rurl;
      makeQr($('#qrRemote'), rurl, 132);
      pushChoreo(); broadcastState();
    });
    sync.on('status', (ok) => {
      $('#roomStatus').className = 'dot' + (ok ? ' on' : '');
      $('#roomStatusText').textContent = ok ? '已連線' : '斷線，重新連線中';
    });
    sync.on('clock', (s) => {
      $('#myRtt').textContent = s.rtt != null ? s.rtt.toFixed(1) : '-';
      $('#myJitter').textContent = s.jitter != null ? s.jitter.toFixed(1) : '-';
    });
    sync.on('members', (m) => {
      members = m.list;
      const t = new Date().toISOString();
      members.forEach((x) => { if (x.rtt != null) netLog.push([t, x.name || `#${x.id}`, x.rtt, x.jitter, x.offset, x.delay]); });
      renderMembers();
    });
    sync.on('cmd', (m) => handleCmd(m.cmd, m.value));
    sync.on('flag', (m) => {
      ch.flags.push({ id: Core.uid('g'), count: m.count, tag: m.tag, text: m.text, from: m.from, dancerId: m.dancerId, time: Date.now(), done: false });
      changed(false);
      renderFlags();
      toast(`${m.from} 回報：${m.tag}（${Core.countLabel(m.count || 0)}）`);
    });
    sync.on('ready', (m) => {
      if (!ready || m.id !== ready.id) return;
      ready.ok.add(m.memberId);
      renderMembers();
    });
  }
  $('#btnRoom').onclick = openRoom;
  $('#btnRoom2').onclick = openRoom;
  $('#btnRemoteQr').onclick = () => $('#remoteBox').classList.toggle('hidden');
  function makeQr(el, text, size) {
    el.innerHTML = '';
    if (window.QRCode) new QRCode(el, { text, width: size, height: size, colorDark: '#1E1720', colorLight: '#F3EEE4' });
    // 沒網路時 QR code 函式庫載不到：留空（CSS 會隱藏），團員可以直接輸入房號
  }
  function renderMembers() {
    const dancersOnly = members.filter((x) => !x.remote);
    const okCount = ready ? dancersOnly.filter((x) => ready.ok.has(x.id)).length : 0;
    $('#readyStatus').textContent = ready ? `${okCount} / ${dancersOnly.length} 人已就位` : `${dancersOnly.length} 人在線上`;
    $('#readyStatus').classList.toggle('allok', !!ready && dancersOnly.length > 0 && okCount === dancersOnly.length);
    $('#memberRows').innerHTML = members.length ? members.map((x) => {
      const d = ch.dancers.find((y) => y.id === x.dancerId);
      const r = x.remote ? '—' : ready ? (ready.ok.has(x.id) ? '<span class="ok">✓</span>' : '<span class="wait">等待</span>') : '';
      return `<tr><td>${esc(x.name || '#' + x.id)}</td>
        <td>${x.remote ? '<span class="muted">遙控器</span>' : d ? `<i class="sw" style="background:${d.color}"></i>${esc(d.name)}` : '<span class="muted">還沒選</span>'}</td>
        <td>${r}</td><td>${x.rtt != null ? Math.round(x.rtt) + ' ms' : '-'}</td></tr>`;
    }).join('') : '<tr><td colspan="4" class="muted">還沒有人加入。請團員掃 QR code，或打開網址輸入房號。</td></tr>';
  }
  $('#btnReady').onclick = () => startReadyCheck();
  function startReadyCheck() {
    if (!sync || !room) { toast('先開排練房'); return; }
    ready = { id: Core.uid('r'), ok: new Set() };
    sync.send({ type: 'readyCheck', id: ready.id });
    renderMembers();
  }
  function renderFlags() {
    const open = ch.flags.filter((f) => !f.done).length;
    $('#flagBadge').textContent = open || '';
    $('#flagBadge').className = 'badge' + (open ? ' bad' : '');
    $('#flagList').innerHTML = ch.flags.length ? ch.flags.slice().reverse().map((f) => `
      <div class="flag ${f.done ? 'done' : ''}" data-id="${f.id}">
        <button class="flag-main" data-act="go"><b>${esc(f.tag)}</b> ${esc(f.from)}${f.text ? `：${esc(f.text)}` : ''}<span class="where">${Core.countLabel(f.count || 0)}</span></button>
        <button class="link small" data-act="done">${f.done ? '復原' : '已處理'}</button>
      </div>`).join('') : '<p class="muted small">排練時團員按手機上的「回報問題」，會出現在這裡和時間軸上。</p>';
  }
  $('#flagList').addEventListener('click', (e) => {
    const el = e.target.closest('.flag');
    if (!el) return;
    const f = ch.flags.find((x) => x.id === el.dataset.id);
    const act = e.target.closest('[data-act]') && e.target.closest('[data-act]').dataset.act;
    if (act === 'done') { f.done = !f.done; changed(false); renderFlags(); }
    if (act === 'go') { if (playing) pause(); seek(Math.max(0, (f.count || 0) - 4)); }
  });
  $('#btnClearFlags').onclick = () => { ch.flags = ch.flags.filter((f) => !f.done); changed(false); renderFlags(); };

  function handleCmd(cmd, value) {
    if (cmd === 'toggle') togglePlay();
    else if (cmd === 'prev') stepFormation(-1);
    else if (cmd === 'next') stepFormation(1);
    else if (cmd === 'loop') toggleLoop();
    else if (cmd === 'rate' && [0.5, 0.75, 1].includes(+value)) setRate(+value);
    else if (cmd === 'countIn') setToggle('countIn', !countIn);
    else if (cmd === 'metronome') setToggle('metronome', !metronome);
    else if (cmd === 'ready') startReadyCheck();
    else if (cmd === 'restart') { const a = loop ? loop.a : formationAt(count).count; if (playing) pause(); seek(a); play(); }
  }
  function pushChoreo() { if (sync && room) sync.send({ type: 'choreo', choreo: ch }); }
  function broadcastState() {
    if (!sync || !room) return;
    const c = playing ? clock() : count;
    sync.send({
      type: 'state',
      state: {
        playing, anchorServer: sync.serverNow(), anchorCount: c, bpm: ch.bpm, rate,
        countInFrom: playing && c < startCount ? startCount - 4 : null, countInTo: startCount,
        loop, countIn, metronome,
      },
    });
  }
  $('#btnCsv').onclick = () => {
    if (!netLog.length) { toast('還沒有量測資料，等團員加入幾秒後再匯出'); return; }
    const rows = [['time', 'member', 'rtt_ms', 'jitter_ms', 'clock_offset_ms', 'manual_delay_ms'], ...netLog];
    download(`stepsync-network-${room}.csv`, '﻿' + rows.map((r) => r.join(',')).join('\n'), 'text/csv');
  };

  // ---------- 給 extras.js（影片對照、匯出影片、總覽、分享）用的介面 ----------
  window.SS = {
    get ch() { return ch; }, get count() { return count; }, get playing() { return playing; },
    get hasAudio() { return hasAudio; }, get issues() { return issues; }, get selId() { return selId; },
    audio, seek: (c) => seek(c), play, pause, toast, download, save,
    changed: (r) => changed(r), selectFormation: (id) => selectFormation(id),
    addFlag(count, tag, text) { ch.flags.push({ id: Core.uid('g'), count, tag, text, from: '影片對照', time: Date.now(), done: false }); changed(false); renderFlags(); },
  };

  // ---------- 啟動 ----------
  refreshAll();
  commit();
  requestAnimationFrame(tick);
  window.addEventListener('resize', () => timeline.resize());
})();
