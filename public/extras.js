/* 進階功能：影片對照（把走位疊在排練影片上）、匯出隊形影片、隊形總覽、分享連結
 * 透過 editor.js 提供的 window.SS 讀寫舞碼與播放狀態。
 */
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SS = window.SS;
  const spb = () => 60 / SS.ch.bpm;
  const store = {
    get(k, d) { try { const v = localStorage.getItem('stepsync.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('stepsync.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
  };

  function modal(id, title, bodyHtml, wide) {
    let m = document.getElementById(id);
    if (!m) {
      m = document.createElement('div');
      m.id = id;
      m.className = 'modal' + (wide ? ' wide' : '');
      m.setAttribute('role', 'dialog');
      m.setAttribute('aria-label', title);
      m.innerHTML = `<div class="modal-box"><div class="modal-head"><h2>${title}</h2><button class="icon modal-x" aria-label="關閉">✕</button></div><div class="modal-body">${bodyHtml}</div></div>`;
      document.body.appendChild(m);
      m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('.modal-x')) close(m); });
    }
    m.classList.remove('hidden');
    return m;
  }
  function close(m) { m.classList.add('hidden'); m.dispatchEvent(new Event('closed')); }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.modal:not(.hidden)').forEach(close);
  });

  // ======================= 隊形總覽 =======================
  function miniSvg(ch, f, prev) {
    const { w, d } = ch.stage;
    let s = `<svg viewBox="${-w / 2 - 0.3} -0.3 ${w + 0.6} ${d + 0.6}" xmlns="http://www.w3.org/2000/svg">`;
    s += `<rect x="${-w / 2}" y="0" width="${w}" height="${d}" rx=".1" fill="#25232B" stroke="rgba(243,238,228,.15)" stroke-width=".04"/>`;
    s += `<line x1="0" y1="0" x2="0" y2="${d}" stroke="#F0457E" stroke-opacity=".45" stroke-width=".04" stroke-dasharray=".15 .12"/>`;
    s += `<line x1="${-w / 2}" y1="${d}" x2="${w / 2}" y2="${d}" stroke="#FFB23F" stroke-width=".09"/>`;
    ch.dancers.forEach((dd) => {
      const p = f.pos[dd.id];
      if (!p) return;
      const a = prev && prev.pos[dd.id];
      if (a && Core.dist(a, p) > 0.05) s += `<line x1="${a.x}" y1="${d - a.y}" x2="${p.x}" y2="${d - p.y}" stroke="${dd.color}" stroke-opacity=".5" stroke-width=".05" stroke-dasharray=".12 .1"/>`;
    });
    ch.dancers.forEach((dd) => {
      const p = f.pos[dd.id];
      if (!p) return;
      const abs = ch.absent.includes(dd.id);
      s += `<circle cx="${p.x}" cy="${d - p.y}" r=".3" fill="${dd.color}" fill-opacity="${abs ? 0.15 : 1}" stroke="${abs ? '#F3EEE4' : 'rgba(0,0,0,.4)'}" stroke-width=".04" ${abs ? 'stroke-dasharray=".08 .06"' : ''}/>`;
      s += `<text x="${p.x}" y="${d - p.y + 0.02}" font-size=".26" text-anchor="middle" dominant-baseline="central" fill="#1E1720" font-weight="900">${esc([...dd.name][0] || '')}</text>`;
    });
    return s + '</svg>';
  }
  function openBoard() {
    const ch = SS.ch;
    const fs = Core.sorted(ch);
    const m = modal('boardModal', '隊形總覽', `<div class="board-bar"><span id="boardSum" class="muted"></span>
      <span class="spacer"></span><button id="boardPrint" class="ghost small">列印走位表</button><button id="boardVideo" class="primary small">匯出隊形影片</button></div>
      <div id="boardGrid" class="board-grid"></div>`, true);
    const iss = SS.issues;
    $('#boardSum', m).textContent = `${ch.title}：${fs.length} 個隊形、${ch.dancers.length} 位舞者、全長 ${Math.ceil(Core.totalCounts(ch) / 8)} 個八拍、${iss.filter((i) => i.level === 'error').length} 個要改的問題`;
    $('#boardGrid', m).innerHTML = fs.map((f, i) => {
      const prev = fs[i - 1];
      const n = iss.filter((x) => x.fid === f.id);
      const bad = n.some((x) => x.level === 'error');
      return `<button class="board-card ${f.id === SS.selId ? 'sel' : ''}" data-id="${f.id}">
        <div class="bc-head"><span class="no">${i + 1}</span><b>${esc(f.name)}</b><span class="bc-at">${Core.countLabel(f.count)}</span></div>
        ${miniSvg(ch, f, prev)}
        <div class="bc-foot">${i === 0 ? '開場' : `轉換 ${f.trans} 拍`}${n.length ? `<span class="${bad ? 'bad' : 'warn'}">${n.length} 個問題</span>` : '<span class="good">沒問題</span>'}</div>
        ${f.notes ? `<div class="bc-note">${esc(f.notes)}</div>` : ''}
      </button>`;
    }).join('');
    $('#boardGrid', m).onclick = (e) => {
      const c = e.target.closest('.board-card');
      if (!c) return;
      SS.selectFormation(c.dataset.id);
      close(m);
    };
    $('#boardPrint', m).onclick = () => { SS.save(); window.open('print.html', '_blank'); };
    $('#boardVideo', m).onclick = () => { close(m); openExport(); };
  }
  $('#btnBoard').onclick = openBoard;

  // ======================= 分享連結 =======================
  async function openShare() {
    const m = modal('shareModal', '分享給團員', `<p class="muted">團員打開這個連結，就能在家看隊形動畫和自己的走位表，不需要開排練房。之後改了隊形，要重新產生一次連結。</p>
      <div class="share-row"><div id="shareQr" class="qr"></div><div class="share-info"><div id="shareUrl" class="share-url">產生中…</div>
      <button id="shareCopy" class="primary">複製連結</button> <a id="shareOpen" class="ghost-link" target="_blank" rel="noopener">打開看看</a></div></div>`);
    $('#shareUrl', m).textContent = '產生中…';
    $('#shareQr', m).innerHTML = '';
    try {
      SS.save();
      const r = await fetch('/api/share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(SS.ch) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || '產生失敗');
      const url = `${location.origin}/view.html?id=${j.id}`;
      $('#shareUrl', m).textContent = url;
      $('#shareOpen', m).href = url;
      if (window.QRCode) new QRCode($('#shareQr', m), { text: url, width: 150, height: 150, colorDark: '#131418', colorLight: '#F3EEE4' });
      $('#shareCopy', m).onclick = async () => {
        try { await navigator.clipboard.writeText(url); SS.toast('已複製，可以貼到 LINE 群組'); } catch { SS.toast('請手動選取連結複製'); }
      };
    } catch (err) {
      $('#shareUrl', m).textContent = `沒辦法產生連結：${err.message}。請確認伺服器有在執行。`;
    }
  }
  $('#btnShare').onclick = openShare;

  // ======================= 畫布版舞台（匯出影片用） =======================
  function drawTop(ctx, X, Y, W, H, ch, c) {
    const { w, d } = ch.stage;
    const pad = 0.6;
    const k = Math.min(W / (w + pad * 2), H / (d + pad * 2 + 0.6));
    const ox = X + W / 2, oy = Y + (H - (d + 0.6) * k) / 2;
    const P = (p) => [ox + p.x * k, oy + (d - p.y) * k];
    // 地板
    const g = ctx.createLinearGradient(0, oy, 0, oy + d * k);
    g.addColorStop(0, '#1C1D22'); g.addColorStop(1, '#22232A');
    ctx.fillStyle = g;
    ctx.fillRect(ox - (w / 2) * k, oy, w * k, d * k);
    const rg = ctx.createRadialGradient(ox, oy + (d / 2) * k, 0, ox, oy + (d / 2) * k, w * 0.45 * k);
    rg.addColorStop(0, 'rgba(255,227,176,.14)'); rg.addColorStop(1, 'rgba(255,227,176,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(ox - (w / 2) * k, oy, w * k, d * k);
    ctx.strokeStyle = 'rgba(243,238,228,.07)';
    ctx.lineWidth = 1;
    for (let x = -w / 2 + 1; x < w / 2; x++) { ctx.beginPath(); ctx.moveTo(ox + x * k, oy); ctx.lineTo(ox + x * k, oy + d * k); ctx.stroke(); }
    for (let y = 1; y < d; y++) { ctx.beginPath(); ctx.moveTo(ox - (w / 2) * k, oy + y * k); ctx.lineTo(ox + (w / 2) * k, oy + y * k); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(128,84,237,.6)'; ctx.setLineDash([k * 0.14, k * 0.12]);
    ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox, oy + d * k); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = '#8054ED'; ctx.lineWidth = Math.max(2, k * 0.05); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(ox - (w / 2) * k, oy + d * k); ctx.lineTo(ox + (w / 2) * k, oy + d * k); ctx.stroke(); ctx.shadowBlur = 0;
    // 定位點
    ctx.font = `800 ${k * 0.22}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let x = Math.ceil(-w / 2); x <= w / 2; x++) {
      const n = Math.round(Math.abs(x) * 2);
      ctx.fillStyle = n === 0 ? '#8054ED' : '#2C2D35';
      roundRect(ctx, ox + x * k - k * 0.19, oy + d * k + k * 0.27, k * 0.38, k * 0.3, k * 0.04); ctx.fill();
      ctx.fillStyle = n === 0 ? '#fff' : '#9C9CAD'; ctx.fillText(String(n), ox + x * k, oy + d * k + k * 0.43);
    }
    // 下一步路線
    const fs = Core.sorted(ch);
    let cur = fs[0];
    fs.forEach((f) => { if (f.count <= c + 1e-6) cur = f; });
    const nxt = fs[fs.indexOf(cur) + 1];
    const pos = Core.positionsAt(ch, Math.max(0, c));
    if (nxt && c >= nxt.count - nxt.trans - 6) {
      ctx.setLineDash([k * 0.12, k * 0.09]); ctx.lineWidth = Math.max(1.5, k * 0.04);
      ch.dancers.forEach((dd) => {
        const a = cur.pos[dd.id], b = nxt.pos[dd.id];
        if (!a || !b || Core.dist(a, b) < 0.05) return;
        ctx.strokeStyle = dd.color; ctx.globalAlpha = 0.6;
        ctx.beginPath();
        const start = c >= nxt.count - nxt.trans ? (c - (nxt.count - nxt.trans)) / nxt.trans : 0;
        for (let s = 0; s <= 20; s++) {
          const t = start + (1 - start) * (s / 20);
          const q = Core.pathAt(cur, nxt, dd.id, t);
          const [x, y] = P(q);
          s ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
      });
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    // 舞者
    ch.dancers.forEach((dd) => {
      const p = pos[dd.id];
      if (!p) return;
      const [x, y] = P(p);
      const abs = ch.absent.includes(dd.id);
      ctx.globalAlpha = abs ? 0.35 : 0.18;
      ctx.fillStyle = dd.color; ctx.beginPath(); ctx.arc(x, y, k * 0.46, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = abs ? 0.25 : 1;
      ctx.beginPath(); ctx.arc(x, y, k * 0.28, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#131418'; ctx.font = `900 ${k * 0.24}px "Noto Sans TC", sans-serif`;
      ctx.fillText([...dd.name][0] || '', x, y + 1);
      ctx.font = `500 ${k * 0.18}px "Noto Sans TC", sans-serif`;
      ctx.lineWidth = k * 0.05; ctx.strokeStyle = '#131418'; ctx.strokeText(Core.displayName(ch, dd), x, y + k * 0.5);
      ctx.fillStyle = '#F3EEE4'; ctx.fillText(Core.displayName(ch, dd), x, y + k * 0.5);
    });
    return { cur, nxt };
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function drawExportFrame(ctx, W, H, ch, c, label) {
    const bg = ctx.createRadialGradient(W * 0.4, -H * 0.1, 0, W * 0.4, -H * 0.1, Math.max(W, H));
    bg.addColorStop(0, '#2A2240'); bg.addColorStop(0.6, '#131418');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const portrait = H > W;
    const u = Math.min(W, H) / 1080;
    // 品牌
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#F3EEE4'; ctx.font = `800 ${44 * u}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('StepSync', 60 * u, 90 * u);
    ctx.fillStyle = '#A89DAE'; ctx.font = `500 ${28 * u}px "Noto Sans TC", sans-serif`;
    ctx.fillText(ch.title, 60 * u, 136 * u);
    // 舞台
    const top = portrait ? 470 * u : 200 * u;
    const area = portrait ? [30 * u, top, W - 60 * u, H - top - 420 * u] : [W * 0.34, 60 * u, W * 0.64, H - 150 * u];
    const { cur, nxt } = drawTop(ctx, area[0], area[1], area[2], area[3], ch, c);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    // 直式：下方列出接下來的隊形
    if (portrait) {
      const fsAll = Core.sorted(ch);
      const i0 = fsAll.indexOf(cur);
      const ups = fsAll.slice(i0, i0 + 3);
      let y = H - 330 * u;
      ctx.font = `500 ${26 * u}px "Noto Sans TC", sans-serif`;
      ctx.fillStyle = '#A89DAE';
      ctx.fillText('接下來', 60 * u, y - 46 * u);
      ups.forEach((f, j) => {
        const x = 60 * u + j * ((W - 120 * u) / 3);
        ctx.fillStyle = j === 0 ? 'rgba(128,84,237,.32)' : 'rgba(243,238,228,.07)';
        roundRect(ctx, x, y - 30 * u, (W - 120 * u) / 3 - 16 * u, 96 * u, 14 * u); ctx.fill();
        ctx.fillStyle = '#B9A4FF'; ctx.font = `800 ${40 * u}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(Core.countLabel(f.count), x + 18 * u, y + 14 * u);
        ctx.fillStyle = '#F3EEE4'; ctx.font = `700 ${26 * u}px "Noto Sans TC", sans-serif`;
        ctx.fillText(`${fsAll.indexOf(f) + 1}. ${f.name}`.slice(0, 9), x + 18 * u, y + 52 * u);
      });
    }
    // 拍數與隊形
    const cx = 60 * u, cy = portrait ? 380 * u : 400 * u;
    ctx.fillStyle = '#ECECF1'; ctx.shadowBlur = 0;
    ctx.font = `900 ${(portrait ? 220 : 200) * u}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(label || Core.countLabel(c), cx, cy);
    ctx.shadowBlur = 0;
    const fs = Core.sorted(ch);
    const moving = nxt && c >= nxt.count - nxt.trans;
    ctx.fillStyle = '#F3EEE4'; ctx.font = `700 ${46 * u}px "Noto Sans TC", sans-serif`;
    const nameY = portrait ? cy + 0 : cy + 80 * u;
    const nameX = portrait ? W * 0.52 : cx;
    if (portrait) { ctx.fillText(moving ? `→ ${nxt.name}` : `${fs.indexOf(cur) + 1}. ${cur.name}`, nameX, cy - 70 * u); }
    else ctx.fillText(moving ? `→ ${nxt.name}` : `${fs.indexOf(cur) + 1}. ${cur.name}`, nameX, nameY);
    ctx.fillStyle = '#A89DAE'; ctx.font = `500 ${30 * u}px "Noto Sans TC", sans-serif`;
    const sub = nxt ? (moving ? `換位中，再 ${Math.max(0, Math.ceil(nxt.count - c - 1e-6))} 拍到位` : `下一個：${nxt.name}`) : '最後一個隊形';
    if (portrait) ctx.fillText(sub, nameX, cy - 18 * u); else ctx.fillText(sub, nameX, nameY + 50 * u);
    const note = moving ? nxt.notes : cur.notes;
    if (note) { ctx.fillStyle = '#5FD4BC'; if (portrait) ctx.fillText(note, nameX, cy + 30 * u); else ctx.fillText(note, nameX, nameY + 100 * u); }
    // 底部進度
    const total = Core.totalCounts(ch);
    const by = H - 90 * u;
    ctx.fillStyle = 'rgba(243,238,228,.12)'; roundRect(ctx, 60 * u, by, W - 120 * u, 10 * u, 5 * u); ctx.fill();
    ctx.fillStyle = '#8054ED'; roundRect(ctx, 60 * u, by, (W - 120 * u) * Math.min(1, Math.max(0, c) / total), 10 * u, 5 * u); ctx.fill();
    fs.forEach((f) => { ctx.fillStyle = '#F3EEE4'; ctx.beginPath(); ctx.arc(60 * u + (W - 120 * u) * (f.count / total), by + 5 * u, 7 * u, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillStyle = '#A89DAE'; ctx.font = `500 ${24 * u}px "Noto Sans TC", sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('▼ 觀眾 ▼', portrait ? W / 2 : area[0] + area[2] / 2, portrait ? H - 130 * u : H - 30 * u);
  }

  // ======================= 匯出隊形影片 =======================
  let rec = null;
  function openExport() {
    const ch = SS.ch;
    const m = modal('exportModal', '匯出隊形影片', `
      <div class="export">
        <div class="export-preview"><canvas id="expCanvas"></canvas></div>
        <div class="export-side">
          <label class="row">比例<select id="expRatio"><option value="p">直式 9:16（IG 限動、Reels）</option><option value="l">橫式 16:9（投影、YouTube）</option></select></label>
          <label class="row">範圍<select id="expRange"><option value="all">整支舞</option><option value="sel">只有目前選的隊形那段</option></select></label>
          <label class="row"><span>加上音樂</span><input id="expAudio" type="checkbox" ${SS.hasAudio ? 'checked' : 'disabled'}></label>
          <p class="tip" id="expTip"></p>
          <div class="progress"><div id="expBar"></div></div>
          <p id="expStatus" class="muted small"></p>
          <button id="expStart" class="primary block">開始錄製</button>
          <a id="expDownload" class="primary block btnlink hidden" download>下載影片</a>
        </div>
      </div>`, true);
    m.addEventListener('closed', stopExport, { once: true });
    const cv = $('#expCanvas', m);
    const setSize = () => {
      const p = $('#expRatio', m).value === 'p';
      cv.width = p ? 1080 : 1920; cv.height = p ? 1920 : 1080;
      cv.classList.toggle('land', !p);
      drawExportFrame(cv.getContext('2d'), cv.width, cv.height, ch, rangeOf().a);
    };
    const rangeOf = () => {
      if ($('#expRange', m).value === 'sel') {
        const fs = Core.sorted(ch);
        const f = fs.find((x) => x.id === SS.selId) || fs[0];
        const prev = fs[fs.indexOf(f) - 1];
        return { a: prev ? prev.count : 0, b: f.count + 4 };
      }
      return { a: 0, b: Core.totalCounts(ch) };
    };
    const tip = () => {
      const r = rangeOf();
      const secs = ((r.b - r.a) * spb()).toFixed(0);
      $('#expTip', m).textContent = `影片長度約 ${secs} 秒，會即時錄製，錄的時候請不要切換分頁。${SS.hasAudio ? '' : '（還沒載入音樂，所以影片沒有聲音）'}`;
    };
    $('#expRatio', m).onchange = setSize;
    $('#expRange', m).onchange = () => { setSize(); tip(); };
    $('#expDownload', m).classList.add('hidden');
    $('#expBar', m).style.width = '0';
    $('#expStatus', m).textContent = '';
    $('#expStart', m).textContent = '開始錄製';
    $('#expStart', m).onclick = () => (rec ? stopExport(true) : startExport(m, cv, rangeOf()));
    setSize(); tip();
  }
  function pickMime() {
    const list = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    return list.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
  }
  async function startExport(m, cv, range) {
    if (!window.MediaRecorder || !cv.captureStream) { SS.toast('這個瀏覽器不支援錄影，請用電腦版 Chrome'); return; }
    if (SS.playing) SS.pause();
    try { await document.fonts.ready; } catch { /* ignore */ }
    const ch = SS.ch;
    const ctx = cv.getContext('2d');
    const stream = cv.captureStream(30);
    let audioEl = null, actx = null;
    if ($('#expAudio', m).checked && SS.hasAudio) {
      audioEl = new Audio(SS.audio.src);
      actx = new (window.AudioContext || window.webkitAudioContext)();
      const src = actx.createMediaElementSource(audioEl);
      const dest = actx.createMediaStreamDestination();
      src.connect(dest); // 只錄進影片，不從喇叭放出來
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      audioEl.currentTime = Math.max(0, range.a * spb() + ch.offset);
    }
    const mime = pickMime();
    const chunks = [];
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6e6 } : undefined);
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec = { mr, audioEl, actx, raf: 0, done: false };
    mr.onstop = () => {
      const type = mr.mimeType || mime || 'video/webm';
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type });
      const a = $('#expDownload', m);
      a.href = URL.createObjectURL(blob);
      a.download = `${ch.title}-隊形.${ext}`;
      if (rec && rec.done) {
        a.classList.remove('hidden');
        $('#expStatus', m).textContent = `完成！${(blob.size / 1024 / 1024).toFixed(1)} MB，${ext.toUpperCase()} 格式。${ext === 'webm' ? 'IG 不吃 WebM 的話，可以先丟進 CapCut 再匯出。' : ''}`;
      }
      if (actx) actx.close();
      rec = null;
      $('#expStart', m).textContent = '重新錄製';
    };
    mr.start(250);
    if (audioEl) await audioEl.play().catch(() => {});
    const t0 = performance.now();
    $('#expStart', m).textContent = '停止';
    $('#expDownload', m).classList.add('hidden');
    const loop = () => {
      if (!rec) return;
      const c = audioEl ? (audioEl.currentTime - ch.offset) / spb() : range.a + (performance.now() - t0) / 1000 / spb();
      drawExportFrame(ctx, cv.width, cv.height, ch, c);
      const pr = (c - range.a) / (range.b - range.a);
      $('#expBar', m).style.width = Math.min(100, pr * 100) + '%';
      $('#expStatus', m).textContent = `錄製中… ${Math.round(Math.min(1, pr) * 100)}%`;
      if (c >= range.b) { rec.done = true; stopExport(); return; }
      rec.raf = requestAnimationFrame(loop);
    };
    loop();
  }
  function stopExport() {
    if (!rec) return;
    cancelAnimationFrame(rec.raf);
    if (rec.audioEl) rec.audioEl.pause();
    if (rec.mr.state !== 'inactive') rec.mr.stop();
  }

  // ======================= 影片對照 =======================
  // 4 個點的單應性矩陣（homography）：舞台座標(公尺) → 影片像素
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i], { x: u, y: v } = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const n = 8;
    for (let i = 0; i < n; i++) {
      let mx = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[mx][i])) mx = r;
      [A[i], A[mx]] = [A[mx], A[i]]; [b[i], b[mx]] = [b[mx], b[i]];
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const f = A[r][i] / A[i][i];
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    return b.map((v, i) => v / A[i][i]);
  }
  const applyH = (h, p) => {
    const w = h[6] * p.x + h[7] * p.y + 1;
    return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
  };
  window.StepSyncHomography = { homography, applyH }; // 給測試用
  window.SSUI = { modal, close, roundRect };

  const CORNERS = ['台口左邊（觀眾看過去的左前角）', '台口右邊（右前角）', '舞台後方右邊（右後角）', '舞台後方左邊（左後角）'];
  const V = { cal: store.get('vcal', null), points: [], calibrating: false, offset: store.get('voffset', 0), H: null, opts: store.get('vopts', { marks: true, paths: true, names: true, grid: true, alpha: 0.85 }), drag: -1 };

  function openVideo() {
    const m = modal('videoModal', '影片對照', `
      <div class="vwrap">
        <div class="vstage" id="vStage">
          <video id="vVideo" playsinline preload="auto"></video>
          <canvas id="vCanvas"></canvas>
          <div id="vEmpty" class="vempty"><p>選一段排練影片，最好是從觀眾的位置拍、看得到整個舞台。</p><label class="primary btnlink">選擇影片<input id="vFile" type="file" accept="video/*" hidden></label></div>
          <div id="vGuide" class="vguide hidden"></div>
        </div>
        <div class="vside">
          <div class="vcount"><span id="vCount">1-1</span><small id="vForm"></small></div>
          <h3 class="sub">1. 校正舞台</h3>
          <p class="tip" style="margin-top:0">在影片上依序點舞台的 4 個角，系統就知道影片裡的舞台在哪。校正完可以拖曳角落微調。</p>
          <button id="vCal" class="block">開始校正</button>
          <h3 class="sub">2. 對齊音樂</h3>
          <label class="row">影片中第一拍在<span class="unit"><input id="vOffset" type="number" step="0.05" min="0" style="width:80px">秒</span></label>
          <button id="vSetOffset" class="ghost block small">影片播到第一拍時按這裡</button>
          <h3 class="sub">3. 要顯示什麼</h3>
          <label class="row"><span>該站的位置（地標）</span><input type="checkbox" data-o="marks"></label>
          <label class="row"><span>接下來的走位路線</span><input type="checkbox" data-o="paths"></label>
          <label class="row"><span>名字</span><input type="checkbox" data-o="names"></label>
          <label class="row"><span>舞台格線</span><input type="checkbox" data-o="grid"></label>
          <label class="row">透明度<input id="vAlpha" type="range" min="0.2" max="1" step="0.05" style="width:120px"></label>
          <h3 class="sub">4. 記錄</h3>
          <div class="vbtns">
            <select id="vTag" aria-label="問題類型">${Core.FLAG_TAGS.map((t) => `<option>${t}</option>`).join('')}</select>
            <button id="vFlag">在這一拍插旗</button>
          </div>
          <button id="vShot" class="ghost block">截圖（影片＋走位）</button>
          <label class="filebtn block-file">換一段影片<input id="vFile2" type="file" accept="video/*" hidden></label>
        </div>
      </div>
      <div class="vctrl">
        <button id="vPlay" class="play small-play" aria-label="播放">▶</button>
        <input id="vSeek" type="range" min="0" max="100" step="0.01" value="0" aria-label="影片位置">
        <span id="vTime" class="muted small">0:00</span>
        <div class="seg small" role="group" aria-label="速度"><button data-vr="0.5">0.5×</button><button data-vr="0.75">0.75×</button><button data-vr="1" class="on">1×</button></div>
      </div>`, true);
    const video = $('#vVideo', m), canvas = $('#vCanvas', m), stage = $('#vStage', m);
    if (m.dataset.ready) { m._resize(); return; }
    m.dataset.ready = '1';
    m._resize = resize;
    m.addEventListener('closed', () => video.pause());

    const load = (file) => {
      if (!file) return;
      video.src = URL.createObjectURL(file);
      $('#vEmpty', m).classList.add('hidden');
      video.addEventListener('loadedmetadata', () => {
        $('#vSeek', m).max = video.duration;
        resize();
        if (!V.cal) startCal();
        else computeH();
      }, { once: true });
    };
    $('#vFile', m).onchange = (e) => load(e.target.files[0]);
    $('#vFile2', m).onchange = (e) => load(e.target.files[0]);
    $('#vOffset', m).value = V.offset;
    $('#vOffset', m).onchange = (e) => { V.offset = Math.max(0, +e.target.value || 0); store.set('voffset', V.offset); };
    $('#vSetOffset', m).onclick = () => { V.offset = Math.round(video.currentTime * 100) / 100; $('#vOffset', m).value = V.offset; store.set('voffset', V.offset); SS.toast(`影片第 ${V.offset} 秒 = 第一拍`); };
    m.querySelectorAll('[data-o]').forEach((el) => {
      el.checked = !!V.opts[el.dataset.o];
      el.onchange = () => { V.opts[el.dataset.o] = el.checked; store.set('vopts', V.opts); };
    });
    $('#vAlpha', m).value = V.opts.alpha;
    $('#vAlpha', m).oninput = (e) => { V.opts.alpha = +e.target.value; store.set('vopts', V.opts); };
    $('#vCal', m).onclick = startCal;
    $('#vPlay', m).onclick = () => { if (!video.src) return; video.paused ? video.play() : video.pause(); };
    video.onplay = () => { $('#vPlay', m).textContent = '❚❚'; };
    video.onpause = () => { $('#vPlay', m).textContent = '▶'; };
    $('#vSeek', m).oninput = (e) => { video.currentTime = +e.target.value; };
    m.querySelectorAll('[data-vr]').forEach((b) => {
      b.onclick = () => { video.playbackRate = +b.dataset.vr; m.querySelectorAll('[data-vr]').forEach((x) => x.classList.toggle('on', x === b)); };
    });
    $('#vFlag', m).onclick = () => {
      const c = countNow();
      SS.addFlag(Math.max(0, c), $('#vTag', m).value, '從影片對照標記');
      SS.toast(`已在 ${Core.countLabel(c)} 插旗：${$('#vTag', m).value}`);
    };
    $('#vShot', m).onclick = () => {
      if (!video.videoWidth) return;
      const out = document.createElement('canvas');
      out.width = video.videoWidth; out.height = video.videoHeight;
      const o = out.getContext('2d');
      o.drawImage(video, 0, 0);
      drawOverlay(o, (p) => p, out.width / 900);
      out.toBlob((b) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = `${SS.ch.title}-${Core.countLabel(countNow())}.png`;
        a.click();
      }, 'image/png');
    };
    const cvPoint = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.addEventListener('pointerdown', (e) => {
      if (!video.videoWidth) return;
      const p = cvPoint(e);
      if (V.calibrating) {
        V.points.push(toVideo(p));
        if (V.points.length === 4) {
          V.cal = V.points.slice();
          V.calibrating = false;
          store.set('vcal', V.cal);
          computeH();
          SS.toast('校正完成！可以拖曳角落微調');
        }
        guide();
        return;
      }
      if (V.cal) {
        const i = V.cal.findIndex((q) => { const s = toScreen(q); return Math.hypot(s.x - p.x, s.y - p.y) < 22; });
        if (i >= 0) { V.drag = i; canvas.setPointerCapture(e.pointerId); }
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (V.drag < 0) return;
      V.cal[V.drag] = toVideo(cvPoint(e));
      computeH();
    });
    canvas.addEventListener('pointerup', () => { if (V.drag >= 0) { V.drag = -1; store.set('vcal', V.cal); } });
    new ResizeObserver(resize).observe(stage);

    function startCal() {
      if (!video.videoWidth) { SS.toast('先選一段影片'); return; }
      V.calibrating = true;
      V.points = [];
      video.pause();
      guide();
    }
    function guide() {
      const g = $('#vGuide', m);
      g.classList.toggle('hidden', !V.calibrating);
      if (V.calibrating) g.innerHTML = `<b>${V.points.length + 1} / 4</b> 點舞台的 <b>${CORNERS[V.points.length]}</b>`;
      $('#vCal', m).textContent = V.cal ? '重新校正' : '開始校正';
    }
    function computeH() {
      const { w, d } = SS.ch.stage;
      const src = [{ x: -w / 2, y: 0 }, { x: w / 2, y: 0 }, { x: w / 2, y: d }, { x: -w / 2, y: d }];
      V.H = V.cal ? homography(src, V.cal.map((q) => ({ x: q.x * video.videoWidth, y: q.y * video.videoHeight }))) : null;
    }
    // 影片在畫布上的實際位置（object-fit: contain）
    let box = { x: 0, y: 0, w: 1, h: 1 };
    function resize() {
      const r = stage.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = r.width * dpr; canvas.height = r.height * dpr;
      const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
      const k = Math.min(r.width / vw, r.height / vh);
      box = { x: (r.width - vw * k) / 2, y: (r.height - vh * k) / 2, w: vw * k, h: vh * k };
    }
    const toVideo = (p) => ({ x: (p.x - box.x) / box.w, y: (p.y - box.y) / box.h }); // 0..1
    const toScreen = (q) => ({ x: box.x + q.x * box.w, y: box.y + q.y * box.h });
    const countNow = () => (video.currentTime - V.offset) / spb();

    function drawOverlay(ctx, pxToCanvas, u) {
      // pxToCanvas：影片像素 → 畫布座標
      const ch = SS.ch;
      if (!V.H) return;
      const S = (p) => pxToCanvas(applyH(V.H, p));
      const { w, d } = ch.stage;
      const c = countNow();
      const pos = Core.positionsAt(ch, Math.max(0, c));
      ctx.save();
      ctx.globalAlpha = V.opts.alpha;
      if (V.opts.grid) {
        ctx.lineWidth = 1.2 * u;
        const line = (a, b, col) => { ctx.strokeStyle = col; ctx.beginPath(); const p1 = S(a), p2 = S(b); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke(); };
        for (let x = -w / 2; x <= w / 2 + 1e-6; x += 1) line({ x, y: 0 }, { x, y: d }, Math.abs(x) < 1e-6 ? 'rgba(240,69,126,.8)' : 'rgba(243,238,228,.35)');
        for (let y = 0; y <= d + 1e-6; y += 1) line({ x: -w / 2, y }, { x: w / 2, y }, y === 0 ? '#FFB23F' : 'rgba(243,238,228,.35)');
      }
      const fs = Core.sorted(ch);
      let cur = fs[0];
      fs.forEach((f) => { if (f.count <= c + 1e-6) cur = f; });
      const nxt = fs[fs.indexOf(cur) + 1];
      const moving = nxt && c >= nxt.count - nxt.trans;
      const target = moving ? nxt : cur;
      // 該站的位置：地標膠帶 ✕
      if (V.opts.marks) {
        ch.dancers.forEach((dd) => {
          const p = target.pos[dd.id];
          if (!p) return;
          const s = 0.2;
          const a = S({ x: p.x - s, y: p.y - s }), b = S({ x: p.x + s, y: p.y + s }), e = S({ x: p.x - s, y: p.y + s }), f = S({ x: p.x + s, y: p.y - s });
          ctx.strokeStyle = dd.color; ctx.lineWidth = 5 * u; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.moveTo(e.x, e.y); ctx.lineTo(f.x, f.y); ctx.stroke();
        });
      }
      // 走位路線
      if (V.opts.paths && nxt && c >= nxt.count - nxt.trans - 8) {
        ctx.setLineDash([10 * u, 7 * u]); ctx.lineWidth = 3 * u;
        ch.dancers.forEach((dd) => {
          const a = cur.pos[dd.id], b = nxt.pos[dd.id];
          if (!a || !b || Core.dist(a, b) < 0.05) return;
          ctx.strokeStyle = dd.color;
          ctx.beginPath();
          for (let s = 0; s <= 24; s++) {
            const q = S(Core.pathAt(cur, nxt, dd.id, s / 24));
            s ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
          }
          ctx.stroke();
        });
        ctx.setLineDash([]);
      }
      // 現在應該在的位置：地上的光圈
      ch.dancers.forEach((dd) => {
        const p = pos[dd.id];
        if (!p) return;
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const t = (i / 24) * Math.PI * 2;
          const q = S({ x: p.x + Math.cos(t) * 0.32, y: p.y + Math.sin(t) * 0.32 });
          i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
        }
        ctx.closePath();
        ctx.fillStyle = dd.color + '55'; ctx.fill();
        ctx.strokeStyle = dd.color; ctx.lineWidth = 2.5 * u; ctx.stroke();
        if (V.opts.names) {
          const q = S(p);
          const label = Core.displayName(ch, dd);
          ctx.font = `700 ${15 * u}px "Noto Sans TC", sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          const tw = ctx.measureText(label).width + 12 * u;
          ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(30,23,32,.85)';
          roundRect(ctx, q.x - tw / 2, q.y - 34 * u, tw, 22 * u, 6 * u); ctx.fill();
          ctx.fillStyle = dd.color; ctx.fillText(label, q.x, q.y - 15 * u);
          ctx.globalAlpha = V.opts.alpha;
        }
      });
      ctx.restore();
      return { cur, nxt, moving };
    }

    function frame() {
      if (m.classList.contains('hidden')) { requestAnimationFrame(frame); return; }
      const ctx = canvas.getContext('2d');
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (video.videoWidth) {
        const k = box.w / video.videoWidth;
        const info = drawOverlay(ctx, (p) => ({ x: box.x + p.x * k, y: box.y + p.y * k }), Math.max(0.7, box.w / 900));
        // 校正點
        const pts = V.calibrating ? V.points : V.cal || [];
        pts.forEach((q, i) => {
          const s = toScreen(q);
          ctx.fillStyle = '#FFB23F'; ctx.beginPath(); ctx.arc(s.x, s.y, 11, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#241A20'; ctx.font = '900 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(i + 1), s.x, s.y + 1);
        });
        const c = countNow();
        $('#vCount', m).textContent = Core.countLabel(c);
        $('#vForm', m).textContent = info ? (info.moving ? `換位中 → ${info.nxt.name}` : info.cur.name) : V.cal ? '' : '還沒校正';
        $('#vSeek', m).value = video.currentTime;
        const t = video.currentTime;
        $('#vTime', m).textContent = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    guide();
  }
  $('#btnVideo').onclick = openVideo;

  $('#fileMenu').addEventListener('click', (e) => {
    if (e.target.dataset.act === 'video') openExport();
  });
})();
