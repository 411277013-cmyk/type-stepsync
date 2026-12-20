/* 原版對照（K-pop cover 用）：原版練習室影片 vs 我們拍的影片
 * 並排／上下／疊影、自動對齊音樂、鏡像、慢速、A-B 循環、逐格、筆記、匯出對比影片。
 * 影片只在這台電腦上播放，不會上傳。
 */
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const { modal, close, roundRect } = window.SSUI;
  const toast = (m) => window.SS.toast(m);
  const store = {
    get(k, d) { try { const v = localStorage.getItem('stepsync.cmp.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('stepsync.cmp.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
  };
  const fmt = (t) => {
    if (!Number.isFinite(t)) return '0:00.0';
    const s = Math.max(0, t);
    return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  };

  /* -------- 自動對齊：比對兩段音樂的「節奏起伏」找時間差 --------
   * 1. 每 20 ms 算一次音量（RMS），得到音量曲線
   * 2. 取「音量突然變大」的部分（onset），代表鼓點、拍子
   * 3. 交叉相關（cross-correlation）：把我們的曲線在原版上滑動，找最吻合的位置
   */
  const FR = 50; // 每秒 50 格
  function envelope(buf) {
    const data = buf.getChannelData(0);
    const hop = Math.floor(buf.sampleRate / FR);
    const n = Math.floor(data.length / hop);
    const env = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = i * hop; j < (i + 1) * hop; j += 2) s += data[j] * data[j];
      env[i] = Math.sqrt(s / (hop / 2));
    }
    return onsetFrom(env);
  }
  /** 音量曲線 → 標準化後的「音量突然變大」曲線 */
  function onsetFrom(env) {
    const n = env.length;
    const on = new Float32Array(n);
    for (let i = 1; i < n; i++) on[i] = Math.max(0, env[i] - env[i - 1]);
    let mean = 0;
    for (let i = 0; i < n; i++) mean += on[i];
    mean /= n || 1;
    let sd = 0;
    for (let i = 0; i < n; i++) { on[i] -= mean; sd += on[i] * on[i]; }
    sd = Math.sqrt(sd / (n || 1)) || 1;
    for (let i = 0; i < n; i++) on[i] /= sd;
    return on;
  }
  /** 回傳 { offset: 我們的時間 − 原版時間（秒）, score: 0~1 吻合度 } */
  function crossAlign(a, b) {
    // 只拿我們影片中間最多 40 秒來比，速度快、也避開開頭結尾的雜音
    const maxLen = 40 * FR;
    const bStart = b.length > maxLen ? Math.floor((b.length - maxLen) / 2) : 0;
    const seg = b.subarray(bStart, bStart + Math.min(maxLen, b.length));
    return alignSeg(a, seg, bStart);
  }
  /** seg = 我們影片從第 bStart 格開始的一段 */
  function alignSeg(a, seg, bStart) {
    let best = -Infinity, bestLag = 0, second = -Infinity;
    const scores = [];
    for (let lag = -seg.length + FR; lag < a.length - FR; lag++) {
      let s = 0, cnt = 0;
      for (let i = 0; i < seg.length; i++) {
        const j = i + lag;
        if (j < 0 || j >= a.length) continue;
        s += a[j] * seg[i];
        cnt++;
      }
      if (cnt < FR * 3) continue;
      const v = s / cnt;
      scores.push([lag, v]);
      if (v > best) { best = v; bestLag = lag; }
    }
    scores.forEach(([lag, v]) => { if (Math.abs(lag - bestLag) > FR / 2 && v > second) second = v; });
    // 我們的第 (bStart + i) 格 ＝ 原版的第 (i + lag) 格
    const offset = (bStart - bestLag) / FR;
    const score = best > 0 ? Math.max(0, Math.min(1, (best - Math.max(0, second)) / best)) : 0;
    return { offset, score };
  }
  async function decode(file) {
    const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 44100, 44100);
    const ab = await file.arrayBuffer();
    return ctx.decodeAudioData(ab);
  }
  // 備案：手機上直接解碼常失敗（iPhone 影片檔大、格式特殊），改成在背景用 2 倍速、無聲播放，邊播邊量音量
  const LIVE_RATE = 2;
  function makeProbe(file, ctx) {
    const v = document.createElement('video');
    v.playsInline = true; v.preload = 'auto'; v.setAttribute('playsinline', '');
    v.src = URL.createObjectURL(file);
    v.style.cssText = 'position:fixed;left:-20px;top:-20px;width:2px;height:2px;opacity:0;pointer-events:none';
    document.body.appendChild(v);
    // 在使用者按下按鈕的當下就接到「音量 0」的線路，iPhone 才允許之後在背景播放，而且不會發出聲音
    const src = ctx.createMediaElementSource(v);
    const proc = ctx.createScriptProcessor(512, 1, 1);
    const mute = ctx.createGain(); mute.gain.value = 0;
    src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    const ready = v.play().then(() => v.pause()).catch(() => {});
    return { v, proc, ready, done() { try { v.pause(); src.disconnect(); proc.disconnect(); } catch (e) {} URL.revokeObjectURL(v.src); v.remove(); } };
  }
  const waitEv = (el, ev, ms) => new Promise((r) => { const t = setTimeout(r, ms); el.addEventListener(ev, () => { clearTimeout(t); r(); }, { once: true }); });
  async function liveOnset(ctx, probe, fromSec, durSec, onTick) {
    const { v, proc } = probe;
    await probe.ready; // 等「先試播一下」結束，免得它把正式播放暫停
    if (v.readyState < 1) await waitEv(v, 'loadedmetadata', 8000);
    if (!v.duration) throw new Error('no metadata');
    const from = Math.max(0, Math.min(fromSec, v.duration - 1));
    const end = Math.min(v.duration, from + durSec);
    v.currentTime = from; await waitEv(v, 'seeked', 2000);
    const perFrame = ctx.sampleRate / FR / LIVE_RATE;
    const rms = []; let acc = 0, total = 0, inFrame = 0;
    proc.onaudioprocess = (e) => {
      if (v.paused || v.seeking) return;
      const d = e.inputBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        acc += d[i] * d[i]; inFrame++; total++;
        if (total >= (rms.length + 1) * perFrame) { rms.push(Math.sqrt(acc / inFrame)); acc = 0; inFrame = 0; }
      }
    };
    v.playbackRate = LIVE_RATE; v.muted = false;
    await v.play();
    await new Promise((res, rej) => {
      let last = -1, still = 0;
      const iv = setInterval(() => {
        onTick && onTick(v.currentTime - from, end - from);
        if (v.ended || v.currentTime >= end - 0.05) { clearInterval(iv); res(); return; }
        if (v.paused) v.play().catch(() => {});
        if (v.currentTime === last) { if (++still > 20) { clearInterval(iv); rej(new Error('stalled')); } } else still = 0; // 卡住 5 秒就放棄
        last = v.currentTime;
      }, 250);
    });
    v.pause(); proc.onaudioprocess = null;
    let sum = 0; rms.forEach((x) => { sum += x; });
    if (rms.length < FR * 2 || sum === 0) throw new Error('silent');
    return { on: onsetFrom(Float32Array.from(rms)), fromFrames: Math.round(from * FR) };
  }
  window.StepSyncAlign = { envelope, crossAlign }; // 給測試用

  // ---------------------------------------------------------------
  const S = {
    files: { a: null, b: null },
    offset: store.get('offset', 0), // 我們的時間 = 原版時間 + offset
    layout: store.get('layout', 'side'),
    mirror: store.get('mirror', { a: false, b: false }),
    alpha: store.get('alpha', 0.5),
    audio: store.get('audio', 'a'),
    rate: 1,
    loop: null,
    notes: store.get('notes', []),
    rec: null,
  };

  function open() {
    const m = modal('cmpModal', '原版對照', `
      <div class="cmp">
        <div class="cmp-main">
          <div class="cmp-view layout-${S.layout}" id="cmpView">
            <div class="cmp-pane" data-k="a">
              <video id="cmpA" playsinline preload="auto"></video>
              <div class="cmp-tag">原版</div>
              <label class="cmp-pick primary btnlink">選原版影片<input type="file" accept="video/*" data-pick="a" hidden></label>
              <button class="cmp-clear" data-clear="a" title="移除這支影片，重新選" aria-label="移除原版影片"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span>換影片</span></button>
            </div>
            <div class="cmp-pane" data-k="b">
              <video id="cmpB" playsinline preload="auto"></video>
              <div class="cmp-tag ours">我們</div>
              <label class="cmp-pick primary btnlink">選我們拍的影片<input type="file" accept="video/*" data-pick="b" hidden></label>
              <button class="cmp-clear" data-clear="b" title="移除這支影片，重新選" aria-label="移除我們的影片"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span>換影片</span></button>
            </div>
          </div>
          <div class="cmp-ctrl">
            <button class="icon big" data-act="back" title="退一格（←）" aria-label="退一格"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 6l-7 6 7 6z" fill="currentColor"/><path d="M20 6l-7 6 7 6z" fill="currentColor"/></svg></button>
            <button id="cmpPlay" class="play small-play" aria-label="播放">▶</button>
            <button class="icon big" data-act="fwd" title="進一格（→）" aria-label="進一格"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 6l7 6-7 6z" fill="currentColor"/><path d="M4 6l7 6-7 6z" fill="currentColor"/></svg></button>
            <div class="cmp-seek">
              <div id="cmpMarks" class="cmp-marks"></div>
              <input id="cmpSeek" type="range" min="0" max="100" step="0.01" value="0" aria-label="時間">
            </div>
            <span id="cmpTime" class="cmp-time">0:00.0</span>
          </div>
          <div class="cmp-ctrl2">
            <div class="seg small" role="group" aria-label="速度">
              <button data-rate="0.25">0.25×</button><button data-rate="0.5">0.5×</button><button data-rate="0.75">0.75×</button><button data-rate="1" class="on">1×</button>
            </div>
            <button data-act="setA" class="ghost small">設 A 點</button>
            <button data-act="setB" class="ghost small">設 B 點</button>
            <button data-act="clearLoop" class="ghost small">取消循環</button>
            <span id="cmpLoop" class="muted small"></span>
          </div>
        </div>
        <div class="cmp-side">
          <h3 class="sub" style="margin-top:0">畫面</h3>
          <div class="seg small cmp-layout" role="group" aria-label="排列">
            <button data-layout="side">左右</button><button data-layout="stack">上下</button><button data-layout="onion">疊影</button>
          </div>
          <label class="row" id="cmpAlphaRow">疊影透明度<input id="cmpAlpha" type="range" min="0.1" max="0.9" step="0.05" style="width:120px"></label>
          <label class="row"><span>原版鏡像（跟鏡子同方向）</span><input type="checkbox" data-mirror="a"></label>
          <label class="row"><span>我們的影片鏡像</span><input type="checkbox" data-mirror="b"></label>
          <label class="row">聲音用<select id="cmpAudio"><option value="a">原版</option><option value="b">我們的</option><option value="none">靜音</option></select></label>

          <h3 class="sub">對齊</h3>
          <button id="cmpAuto" class="primary block">自動對齊（比對音樂）</button>
          <p id="cmpAlignMsg" class="tip"></p>
          <div class="cmp-offset">
            <span>時間差</span><b id="cmpOff">0.00</b><span>秒</span>
            <button data-nudge="-0.1" class="ghost small">−0.1</button><button data-nudge="-0.02" class="ghost small">−0.02</button>
            <button data-nudge="0.02" class="ghost small">+0.02</button><button data-nudge="0.1" class="ghost small">+0.1</button>
          </div>
          <p class="tip" style="margin-top:4px">自動對不準的話：暫停在一個明顯的動作（例如拍手、跳起來），按 ±0.1／±0.02，把我們的影片調到同一個動作就好。</p>

          <h3 class="sub">筆記</h3>
          <div class="cmp-note-add"><input id="cmpNoteText" maxlength="60" placeholder="例如：副歌手位太低"><button id="cmpNoteAdd">記下</button></div>
          <ul id="cmpNotes" class="cmp-notes"></ul>

          <h3 class="sub">輸出</h3>
          <button id="cmpShot" class="ghost block">截圖（兩邊並排）</button>
          <button id="cmpRec" class="ghost block">錄成對比影片</button>
          <div class="progress"><div id="cmpBar"></div></div>
          <p id="cmpRecMsg" class="muted small"></p>
          <a id="cmpDl" class="primary block btnlink hidden" download>下載對比影片</a>
          <p class="tip">影片只在這台電腦上播放，不會上傳。原版影片請自己準備檔案。快捷鍵：空白鍵播放，← → 逐格，[ ] 設 A／B 點。</p>
        </div>
      </div>`, true);
    if (m.dataset.ready) return;
    m.dataset.ready = '1';
    setup(m);
  }
  $('#btnCompare').onclick = open;
  // 給鏡子跟跳用：把錄好的影片直接放進對照，並設定好時間差
  window.SSCompare = {
    open,
    getOriginal: () => S.files.a,
    load(kind, file, offset) {
      open();
      const m = document.getElementById('cmpModal');
      const inp = m.querySelector(`[data-pick=${kind}]`);
      const dt = new DataTransfer();
      dt.items.add(file);
      inp.files = dt.files;
      inp.onchange();
      if (offset != null && m._setOffset) m._setOffset(offset);
    },
  };

  function setup(m) {
    const A = $('#cmpA', m), B = $('#cmpB', m);
    const view = $('#cmpView', m);
    const has = () => !!(A.src && B.src && A.duration && B.duration);
    m.addEventListener('closed', () => { A.pause(); B.pause(); });

    // ---------- 選檔 ----------
    m.querySelectorAll('[data-pick]').forEach((inp) => {
      inp.onchange = () => {
        const f = inp.files[0];
        if (!f) return;
        const k = inp.dataset.pick;
        S.files[k] = f;
        const v = k === 'a' ? A : B;
        if (v.src && v.src.startsWith('blob:')) URL.revokeObjectURL(v.src);
        v.src = URL.createObjectURL(f);
        inp.closest('.cmp-pane').classList.add('loaded');
        v.addEventListener('loadedmetadata', () => {
          $('#cmpSeek', m).max = A.duration || 100;
          if (S.files.a && S.files.b) { $('#cmpAlignMsg', m).textContent = '兩支影片都選好了，按「自動對齊」讓系統找時間差。'; }
          sync(true); renderMarks();
        }, { once: true });
      };
    });
    // 選錯影片：按「換影片」移除，再重新選
    m.querySelectorAll('[data-clear]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const k = btn.dataset.clear;
        const v = k === 'a' ? A : B;
        A.pause(); B.pause();
        if (v.src && v.src.startsWith('blob:')) URL.revokeObjectURL(v.src);
        v.removeAttribute('src'); v.load();
        S.files[k] = null;
        const pane = btn.closest('.cmp-pane');
        pane.classList.remove('loaded');
        const inp = pane.querySelector('[data-pick]'); inp.value = '';
        $('#cmpAlignMsg', m).textContent = k === 'a' ? '原版影片已移除，請重新選一支。' : '我們的影片已移除，請重新選一支。';
        inp.click();
      };
    });
    // 可以把影片直接拖進去
    m.querySelectorAll('.cmp-pane').forEach((pane) => {
      pane.addEventListener('dragover', (e) => { e.preventDefault(); pane.classList.add('drop'); });
      pane.addEventListener('dragleave', () => pane.classList.remove('drop'));
      pane.addEventListener('drop', (e) => {
        e.preventDefault(); pane.classList.remove('drop');
        const f = e.dataTransfer.files[0];
        if (!f || !f.type.startsWith('video')) return;
        const inp = pane.querySelector('[data-pick]');
        const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; inp.onchange();
      });
      pane.addEventListener('click', (e) => {
        if (e.target.closest('label') || e.target.closest('.cmp-clear')) return;
        if (pane.classList.contains('loaded')) togglePlay();
      });
    });

    // ---------- 畫面設定 ----------
    function applyView() {
      view.className = `cmp-view layout-${S.layout}`;
      m.querySelectorAll('[data-layout]').forEach((b) => b.classList.toggle('on', b.dataset.layout === S.layout));
      $('#cmpAlphaRow', m).style.display = S.layout === 'onion' ? '' : 'none';
      B.style.opacity = S.layout === 'onion' ? S.alpha : 1;
      A.classList.toggle('mirror', S.mirror.a);
      B.classList.toggle('mirror', S.mirror.b);
      A.muted = S.audio !== 'a';
      B.muted = S.audio !== 'b';
    }
    m.querySelectorAll('[data-layout]').forEach((b) => { b.onclick = () => { S.layout = b.dataset.layout; store.set('layout', S.layout); applyView(); }; });
    $('#cmpAlpha', m).value = S.alpha;
    $('#cmpAlpha', m).oninput = (e) => { S.alpha = +e.target.value; store.set('alpha', S.alpha); applyView(); };
    m.querySelectorAll('[data-mirror]').forEach((c) => {
      c.checked = !!S.mirror[c.dataset.mirror];
      c.onchange = () => { S.mirror[c.dataset.mirror] = c.checked; store.set('mirror', S.mirror); applyView(); };
    });
    $('#cmpAudio', m).value = S.audio;
    $('#cmpAudio', m).onchange = (e) => { S.audio = e.target.value; store.set('audio', S.audio); applyView(); };
    applyView();

    // ---------- 同步播放：原版是主時鐘，我們的影片 = 原版時間 + offset ----------
    let seekLead = 0.25, seekT0 = 0, lastHard = 0;
    B.addEventListener('seeked', () => {
      if (!seekT0) return;
      const d = (performance.now() - seekT0) / 1000 * S.rate;
      seekLead = Math.min(1, Math.max(0.05, seekLead * 0.5 + d * 0.5));
      seekT0 = 0;
    });
    function sync(force) {
      if (!B.duration) return;
      const want = A.currentTime + S.offset;
      const out = want < 0 || want > B.duration;
      B.classList.toggle('out', out);
      if (out) { if (!B.paused) B.pause(); return; }
      // 播放中盡量不去動「我們」的影片：一直改速度或一直跳都會讓畫面卡頓。
      // 只有差超過 0.25 秒才跳一次（多跳一點預估讀取時間），且至少隔 1.5 秒才會再跳。
      const diff = B.currentTime - want;
      if (force) {
        B.currentTime = want;
      } else if (Math.abs(diff) > 0.25) {
        const now = performance.now();
        if (!B.seeking && now - lastHard > 1500) {
          lastHard = now; seekT0 = now;
          B.currentTime = Math.min(B.duration, want + (A.paused ? 0 : seekLead));
        }
      }
      if (B.playbackRate !== S.rate) B.playbackRate = S.rate;
      if (!A.paused && B.paused) B.play().catch(() => {});
    }
    function play() {
      if (!A.src) { toast('先選原版影片'); return; }
      A.playbackRate = B.playbackRate = S.rate;
      sync(true);
      A.play().catch(() => {});
      if (B.src) B.play().catch(() => {});
    }
    function pause() { A.pause(); B.pause(); sync(true); }
    function togglePlay() { A.paused ? play() : pause(); }
    function seek(t) { A.currentTime = Math.max(0, Math.min(A.duration || 0, t)); sync(true); }
    A.onplay = () => { $('#cmpPlay', m).textContent = '❚❚'; };
    A.onpause = () => { $('#cmpPlay', m).textContent = '▶'; B.pause(); };
    A.onended = () => B.pause();
    $('#cmpPlay', m).onclick = togglePlay;
    $('#cmpSeek', m).oninput = (e) => seek(+e.target.value);
    m.querySelectorAll('[data-rate]').forEach((b) => {
      b.onclick = () => {
        S.rate = +b.dataset.rate;
        A.playbackRate = B.playbackRate = S.rate;
        m.querySelectorAll('[data-rate]').forEach((x) => x.classList.toggle('on', x === b));
      };
    });
    const step = (d) => { pause(); seek(A.currentTime + d); };
    m.querySelector('[data-act=back]').onclick = () => step(-1 / 30);
    m.querySelector('[data-act=fwd]').onclick = () => step(1 / 30);
    m.querySelector('[data-act=setA]').onclick = () => setLoop('a');
    m.querySelector('[data-act=setB]').onclick = () => setLoop('b');
    m.querySelector('[data-act=clearLoop]').onclick = () => { S.loop = null; renderLoop(); };
    function setLoop(which) {
      const t = A.currentTime;
      S.loop = S.loop || { a: 0, b: A.duration || t + 5 };
      S.loop[which] = t;
      if (S.loop.b <= S.loop.a + 0.2) S.loop.b = Math.min(A.duration, S.loop.a + 4);
      renderLoop();
    }
    function renderLoop() {
      $('#cmpLoop', m).textContent = S.loop ? `循環 ${fmt(S.loop.a)} → ${fmt(S.loop.b)}` : '';
      renderMarks();
    }

    // ---------- 對齊 ----------
    function setOffset(v) {
      S.offset = Math.round(v * 1000) / 1000;
      store.set('offset', S.offset);
      $('#cmpOff', m).textContent = (S.offset >= 0 ? '+' : '') + S.offset.toFixed(2);
      sync(true);
    }
    setOffset(S.offset);
    m._setOffset = setOffset;
    m.querySelectorAll('[data-nudge]').forEach((b) => { b.onclick = () => setOffset(S.offset + +b.dataset.nudge); });
    $('#cmpAuto', m).onclick = async () => {
      if (!S.files.a || !S.files.b) { toast('兩支影片都要先選好'); return; }
      const msg = $('#cmpAlignMsg', m);
      msg.textContent = '分析音樂中…影片越長越久，大約幾秒到十幾秒。';
      $('#cmpAuto', m).disabled = true;
      // 先在按下的當下準備好背景播放器（iPhone 需要），直接解碼失敗才會用到
      let ctx = null, pa = null, pb = null;
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        ctx.resume();
        pa = makeProbe(S.files.a, ctx); pb = makeProbe(S.files.b, ctx);
      } catch (e) { ctx = null; }
      const cleanup = () => { pa && pa.done(); pb && pb.done(); ctx && ctx.close && ctx.close().catch(() => {}); };
      try {
        let r;
        const big = S.files.a.size + S.files.b.size > 300 * 1024 * 1024; // 太大的檔案直接解碼容易失敗
        try {
          if (big) throw new Error('too big');
          const [ba, bb] = await Promise.all([decode(S.files.a), decode(S.files.b)]);
          await new Promise((res) => setTimeout(res, 30));
          r = crossAlign(envelope(ba), envelope(bb));
        } catch (decodeErr) {
          if (!ctx) throw decodeErr;
          const dA = Math.min(A.duration || 180, 180), dB = B.duration || 40;
          const fromB = dB > 40 ? (dB - 40) / 2 : 0;
          const est = Math.ceil(Math.max(dA, Math.min(40, dB)) / LIVE_RATE);
          msg.textContent = `改用背景播放的方式聽音樂（不會出聲），大約要 ${est} 秒，請稍等…`;
          const tick = (t, T) => { msg.textContent = `背景聽音樂中（不會出聲）… ${Math.min(100, Math.round(t / T * 100))}%`; };
          const [la, lb] = await Promise.all([liveOnset(ctx, pa, 0, dA, tick), liveOnset(ctx, pb, fromB, 40)]);
          r = alignSeg(la.on, lb.on, lb.fromFrames);
        }
        cleanup();
        setOffset(r.offset);
        const ok = r.score > 0.15;
        msg.textContent = ok
          ? `對齊好了！${r.offset <= 0 ? `我們的影片是從原版第 ${Math.abs(r.offset).toFixed(2)} 秒的地方開始拍` : `我們的影片在原版開始前 ${r.offset.toFixed(2)} 秒就在錄了`}（吻合度 ${Math.round(r.score * 100)}%）。可以用下面的按鈕微調。`
          : `找到的時間差是 ${r.offset.toFixed(2)} 秒，但吻合度偏低（${Math.round(r.score * 100)}%），可能現場太吵。建議暫停在明顯的動作，用 ± 按鈕手動對齊。`;
      } catch (err) {
        cleanup();
        msg.textContent = '這個影片的聲音沒辦法分析（可能沒有聲音軌，或瀏覽器不允許），請暫停在明顯的動作，用下面的 ± 按鈕手動對齊。';
      }
      $('#cmpAuto', m).disabled = false;
    };
    // ---------- 筆記 ----------
    function renderNotes() {
      const list = S.notes.slice().sort((x, y) => x.t - y.t);
      $('#cmpNotes', m).innerHTML = list.length ? list.map((n) => `<li data-id="${n.id}"><button class="cmp-note-go" data-act="go"><b>${fmt(n.t)}</b> ${esc(n.text)}</button><button class="icon" data-act="del" aria-label="刪除">✕</button></li>`).join('')
        : '<li class="muted small">看到要修的地方，暫停後打字記下來，之後點一下就能跳回來。</li>';
      renderMarks();
    }
    $('#cmpNoteAdd', m).onclick = () => {
      const text = $('#cmpNoteText', m).value.trim();
      if (!text) { $('#cmpNoteText', m).focus(); return; }
      S.notes.push({ id: Date.now().toString(36), t: A.currentTime, text });
      store.set('notes', S.notes);
      $('#cmpNoteText', m).value = '';
      renderNotes();
    };
    $('#cmpNoteText', m).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#cmpNoteAdd', m).click(); e.stopPropagation(); });
    $('#cmpNoteText', m).addEventListener('focus', () => pause());
    $('#cmpNotes', m).onclick = (e) => {
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      const act = e.target.closest('[data-act]') && e.target.closest('[data-act]').dataset.act;
      if (act === 'del') { S.notes = S.notes.filter((n) => n.id !== li.dataset.id); store.set('notes', S.notes); renderNotes(); }
      if (act === 'go') { const n = S.notes.find((x) => x.id === li.dataset.id); pause(); seek(n.t); }
    };
    function renderMarks() {
      const d = A.duration;
      const box = $('#cmpMarks', m);
      if (!d) { box.innerHTML = ''; return; }
      let h = '';
      if (S.loop) h += `<div class="cmp-loopbar" style="left:${(S.loop.a / d) * 100}%;width:${((S.loop.b - S.loop.a) / d) * 100}%"></div>`;
      S.notes.forEach((n) => { h += `<div class="cmp-flag" style="left:${(n.t / d) * 100}%" title="${esc(n.text)}"></div>`; });
      box.innerHTML = h;
    }
    renderNotes();

    // ---------- 截圖、錄影 ----------
    function composite(ctx, W, H) {
      ctx.fillStyle = '#131418'; ctx.fillRect(0, 0, W, H);
      const head = 70;
      const half = (W - 30) / 2;
      const draw = (v, x, mirror, label, color) => {
        const vw = v.videoWidth || 16, vh = v.videoHeight || 9;
        const k = Math.min(half / vw, (H - head - 20) / vh);
        const w = vw * k, h = vh * k;
        const dx = x + (half - w) / 2, dy = head + (H - head - 20 - h) / 2;
        ctx.save();
        if (mirror) { ctx.translate(dx + w, dy); ctx.scale(-1, 1); ctx.drawImage(v, 0, 0, w, h); } else ctx.drawImage(v, dx, dy, w, h);
        ctx.restore();
        ctx.fillStyle = color; roundRect(ctx, dx + 14, dy + 14, 96, 40, 10); ctx.fill();
        ctx.fillStyle = '#131418'; ctx.font = '700 22px "Noto Sans TC", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, dx + 62, dy + 35);
      };
      if (A.videoWidth) draw(A, 10, S.mirror.a, '原版', '#F3EEE4');
      if (B.videoWidth && !B.classList.contains('out')) draw(B, 20 + half, S.mirror.b, '我們', '#B9A4FF');
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#F3EEE4'; ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('StepSync', 24, head / 2);
      ctx.fillStyle = '#A89DAE'; ctx.font = '500 22px "Noto Sans TC", sans-serif';
      ctx.fillText(`原版對照  ${fmt(A.currentTime)}${S.rate !== 1 ? `  ${S.rate}×` : ''}`, 190, head / 2);
    }
    $('#cmpShot', m).onclick = () => {
      if (!A.videoWidth) { toast('先選原版影片'); return; }
      const cv = document.createElement('canvas');
      cv.width = 1920; cv.height = 1080;
      composite(cv.getContext('2d'), cv.width, cv.height);
      cv.toBlob((b) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = `原版對照-${fmt(A.currentTime).replace(/[:.]/g, '-')}.png`;
        a.click();
      }, 'image/png');
    };
    $('#cmpRec', m).onclick = () => (S.rec ? stopRec() : startRec());
    function startRec() {
      if (!has()) { toast('兩支影片都要先選好'); return; }
      const cv = document.createElement('canvas');
      cv.width = 1920; cv.height = 1080;
      const ctx = cv.getContext('2d');
      const stream = cv.captureStream(30);
      const src = S.audio === 'b' ? B : A;
      try {
        const cap = src.captureStream ? src.captureStream() : src.mozCaptureStream ? src.mozCaptureStream() : null;
        if (cap) cap.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch { /* 沒有聲音也可以錄 */ }
      const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
      const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const chunks = [];
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8e6 } : undefined);
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const range = S.loop ? { a: S.loop.a, b: S.loop.b } : { a: 0, b: A.duration };
      const savedLoop = S.loop;
      S.loop = null;
      mr.onstop = () => {
        S.loop = savedLoop;
        const type = mr.mimeType || mime || 'video/webm';
        const ext = type.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunks, { type });
        const a = $('#cmpDl', m);
        a.href = URL.createObjectURL(blob);
        a.download = `原版對照.${ext}`;
        a.classList.remove('hidden');
        $('#cmpRecMsg', m).textContent = `完成！${(blob.size / 1024 / 1024).toFixed(1)} MB，${ext.toUpperCase()}。`;
        $('#cmpRec', m).textContent = '錄成對比影片';
        S.rec = null;
      };
      pause();
      seek(range.a);
      $('#cmpDl', m).classList.add('hidden');
      $('#cmpRec', m).textContent = '停止錄影';
      S.rec = { mr, cv, ctx, range };
      setTimeout(() => { mr.start(250); play(); }, 300);
      toast(S.audio === 'none' ? '錄影中（目前設定靜音，影片不會有聲音）' : '錄影中，請不要切換分頁');
    }
    function stopRec() {
      if (!S.rec) return;
      pause();
      if (S.rec.mr.state !== 'inactive') S.rec.mr.stop();
    }

    // ---------- 鍵盤 ----------
    document.addEventListener('keydown', (e) => {
      if (m.classList.contains('hidden') || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'range') return;
      if (e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); togglePlay(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopImmediatePropagation(); step(-1 / 30); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); step(1 / 30); }
      else if (e.key === '[') setLoop('a');
      else if (e.key === ']') setLoop('b');
    }, true);

    // ---------- 每一格 ----------
    function frame() {
      if (!m.classList.contains('hidden') && A.src) {
        if (!A.paused) sync(false);
        if (S.loop && !A.paused && A.currentTime >= S.loop.b) seek(S.loop.a);
        $('#cmpSeek', m).value = A.currentTime;
        $('#cmpTime', m).textContent = `${fmt(A.currentTime)} / ${fmt(A.duration)}`;
        if (S.rec) {
          composite(S.rec.ctx, S.rec.cv.width, S.rec.cv.height);
          const pr = (A.currentTime - S.rec.range.a) / (S.rec.range.b - S.rec.range.a);
          $('#cmpBar', m).style.width = Math.min(100, pr * 100) + '%';
          $('#cmpRecMsg', m).textContent = `錄影中… ${Math.round(Math.min(1, pr) * 100)}%`;
          if (A.currentTime >= S.rec.range.b - 0.05 || A.ended) stopRec();
        }
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
})();
