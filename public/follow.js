/* 鏡子跟跳：一邊播原版練習室影片，一邊是自己的鏡頭（像照鏡子）
 * 可以倒數 5678 再開始、慢速、循環一段、把每一次跳的錄下來，
 * 錄好的影片可以一鍵丟到「原版對照」，時間差已經自動對好。
 */
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const { modal } = window.SSUI;
  const toast = (m) => window.SS.toast(m);
  const fmt = (t) => `${Math.floor(Math.max(0, t) / 60)}:${(Math.max(0, t) % 60).toFixed(1).padStart(4, '0')}`;
  const F = {
    stream: null, layout: 'side', mirrorCam: true, mirrorOrig: false, alpha: 0.45,
    rate: 1, countIn: true, loop: null, rec: null, takes: [], facing: 'user', origFile: null,
  };

  function open() {
    const m = modal('followModal', '鏡子跟跳', `
      <div class="cmp">
        <div class="cmp-main">
          <div class="cmp-view layout-side" id="flView">
            <div class="cmp-pane" data-k="a">
              <video id="flOrig" playsinline preload="auto"></video>
              <div class="cmp-tag">原版</div>
              <div class="fl-pick">
                <label class="primary btnlink">選原版影片<input type="file" accept="video/*" id="flFile" hidden></label>
                <button id="flUseCmp" class="ghost small hidden">用「原版對照」裡的影片</button>
              </div>
            </div>
            <div class="cmp-pane cam" data-k="b">
              <video id="flCam" playsinline muted autoplay></video>
              <div class="cmp-tag ours">鏡子</div>
              <div class="fl-pick" id="flCamPick"><button id="flCamOn" class="primary">打開鏡頭</button><p class="muted small" id="flCamMsg">瀏覽器會詢問能不能用相機，請按「允許」。</p></div>
              <div id="flRecDot" class="fl-recdot hidden">● 錄影中</div>
            </div>
            <div id="flCount" class="countin-ov hidden"></div>
          </div>
          <div class="cmp-ctrl">
            <button id="flPlay" class="play small-play" aria-label="播放">▶</button>
            <button id="flRec" class="fl-recbtn" aria-label="錄下這次">●<span>錄下這次</span></button>
            <div class="cmp-seek"><div id="flMarks" class="cmp-marks"></div><input id="flSeek" type="range" min="0" max="100" step="0.01" value="0" aria-label="時間"></div>
            <span id="flTime" class="cmp-time">0:00.0</span>
          </div>
          <div class="cmp-ctrl2">
            <div class="seg small" role="group" aria-label="速度">
              <button data-frate="0.5">0.5×</button><button data-frate="0.75">0.75×</button><button data-frate="1" class="on">1×</button>
            </div>
            <button data-fl="setA" class="ghost small">設 A 點</button>
            <button data-fl="setB" class="ghost small">設 B 點</button>
            <button data-fl="clear" class="ghost small">取消循環</button>
            <span id="flLoop" class="muted small"></span>
          </div>
        </div>
        <div class="cmp-side">
          <h3 class="sub" style="margin-top:0">畫面</h3>
          <div class="seg small cmp-layout" role="group" aria-label="排列">
            <button data-flayout="side" class="on">左右</button><button data-flayout="onion">把原版疊在鏡子上</button>
          </div>
          <label class="row" id="flAlphaRow" style="display:none">原版透明度<input id="flAlpha" type="range" min="0.15" max="0.85" step="0.05" style="width:120px"></label>
          <label class="row"><span>鏡頭鏡像（像照鏡子）</span><input type="checkbox" id="flMirCam" checked></label>
          <label class="row"><span>原版鏡像</span><input type="checkbox" id="flMirOrig"></label>
          <label class="row">用哪個鏡頭<select id="flCamSel" style="max-width:170px"><option value="">預設鏡頭</option></select></label>
          <button id="flFlip" class="ghost block small">切換前／後鏡頭（手機用）</button>
          <p id="flCamHint" class="tip hidden" style="margin-top:6px">畫面是黑的嗎？試試換上面的鏡頭、推開筆電鏡頭的擋板，或關掉 LINE／Teams 等正在用鏡頭的程式。</p>
          <h3 class="sub">開始前</h3>
          <label class="row"><span>倒數 5、6、7、8 再開始</span><input type="checkbox" id="flCountIn" checked></label>
          <p class="tip" style="margin-top:0">按「錄下這次」會先倒數，接著原版開始播、同時錄下鏡頭。有設 A、B 點的話，只錄那一段。</p>
          <h3 class="sub">這次練習錄的</h3>
          <ul id="flTakes" class="fl-takes"></ul>
          <p class="tip">錄好的影片按「拿去對照」，會直接打開「原版對照」，兩邊已經自動對齊。影片只存在這台電腦上，關掉網頁就會消失，要留的記得下載。</p>
        </div>
      </div>`, true);
    if (m.dataset.ready) { refreshUseCmp(m); return; }
    m.dataset.ready = '1';
    setup(m);
    refreshUseCmp(m);
  }
  function refreshUseCmp(m) {
    const f = window.SSCompare && window.SSCompare.getOriginal();
    $('#flUseCmp', m).classList.toggle('hidden', !f || f === F.origFile);
  }
  const btn = document.getElementById('btnFollow');
  if (btn) btn.onclick = open;
  window.SSFollow = { open };

  function setup(m) {
    const O = $('#flOrig', m), C = $('#flCam', m), view = $('#flView', m);
    m.addEventListener('closed', () => {
      O.pause();
      if (F.rec) stopRec(m);
      if (F.stream) { F.stream.getTracks().forEach((t) => t.stop()); F.stream = null; C.srcObject = null; $('#flCamPick', m).classList.remove('hidden'); }
    });

    // ---------- 原版 ----------
    const loadOrig = (file) => {
      if (!file) return;
      F.origFile = file;
      O.src = URL.createObjectURL(file);
      O.closest('.cmp-pane').classList.add('loaded');
      O.addEventListener('loadedmetadata', () => { $('#flSeek', m).max = O.duration; marks(); }, { once: true });
      refreshUseCmp(m);
    };
    $('#flFile', m).onchange = (e) => loadOrig(e.target.files[0]);
    $('#flUseCmp', m).onclick = () => loadOrig(window.SSCompare.getOriginal());
    const pane = O.closest('.cmp-pane');
    pane.addEventListener('dragover', (e) => { e.preventDefault(); pane.classList.add('drop'); });
    pane.addEventListener('dragleave', () => pane.classList.remove('drop'));
    pane.addEventListener('drop', (e) => { e.preventDefault(); pane.classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f && f.type.startsWith('video')) loadOrig(f); });

    // ---------- 鏡頭 ----------
    async function camOn() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        $('#flCamMsg', m).textContent = '這個網址不能用相機。請用 localhost 或部署後的 https 網址打開。';
        return;
      }
      if (F.stream) F.stream.getTracks().forEach((t) => t.stop());
      const video = F.deviceId
        ? { deviceId: { exact: F.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { facingMode: F.facing, width: { ideal: 1280 }, height: { ideal: 720 } };
      try {
        F.stream = await navigator.mediaDevices.getUserMedia({ video, audio: true });
      } catch {
        try { F.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false }); } catch (err) {
          $('#flCamMsg', m).textContent = '打不開相機：請確認瀏覽器網址列左邊的相機權限是「允許」，而且沒有其他程式正在用相機。';
          return;
        }
      }
      C.srcObject = F.stream;
      C.play().catch(() => {});
      $('#flCamPick', m).classList.add('hidden');
      $('#flCamHint', m).classList.remove('hidden');
      listCams();
      // 2.5 秒後檢查畫面是不是一片純色，之後每 5 秒再檢查一次（推開擋板後提示會自己消失）
      setTimeout(checkBlack, 2500);
      clearInterval(F.checkTimer);
      F.checkTimer = setInterval(checkBlack, 5000);
    }
    async function listCams() {
      try {
        const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        const cur = F.stream && F.stream.getVideoTracks()[0] && F.stream.getVideoTracks()[0].getSettings().deviceId;
        $('#flCamSel', m).innerHTML = devs.map((d, i) => `<option value="${d.deviceId}" ${d.deviceId === cur ? 'selected' : ''}>${(d.label || `鏡頭 ${i + 1}`).replace(/[<>&"]/g, '')}</option>`).join('') || '<option value="">預設鏡頭</option>';
      } catch { /* ignore */ }
    }
    function checkBlack() {
      if (!F.stream || !C.videoWidth) return;
      const cv = document.createElement('canvas');
      cv.width = 64; cv.height = 36;
      const ctx = cv.getContext('2d');
      ctx.drawImage(C, 0, 0, 64, 36);
      const d = ctx.getImageData(0, 0, 64, 36).data;
      // 整個畫面幾乎同一個顏色（全黑或一片灰）＝鏡頭被擋住或被關掉
      const n = d.length / 4;
      let sum = 0, sq = 0;
      for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += v; sq += v * v; }
      const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
      if (sd < 4) {
        toast('鏡頭畫面是一片純色，可能被擋住了');
        $('#flCamHint', m).innerHTML = '<b>鏡頭畫面是一片純色，通常是被硬體擋住了：</b><br>1. 推開鏡頭上方的小滑蓋（Lenovo 叫 ThinkShutter）<br>2. 按鍵盤上有相機圖示的鍵（常見 F8／F9／F10，有的要加 Fn）<br>3. 打開 Lenovo Vantage，關掉「相機隱私模式」<br>4. 關掉 LINE、Teams 等正在用鏡頭的程式';
        $('#flCamHint', m).classList.add('warn');
      } else {
        $('#flCamHint', m).classList.remove('warn');
      }
    }
    $('#flCamSel', m).onchange = (e) => { F.deviceId = e.target.value || null; camOn(); };
    $('#flCamOn', m).onclick = camOn;
    $('#flFlip', m).onclick = () => { F.facing = F.facing === 'user' ? 'environment' : 'user'; F.deviceId = null; if (F.stream) camOn(); };

    // ---------- 畫面 ----------
    function applyView() {
      view.className = `cmp-view layout-${F.layout === 'onion' ? 'onion fl-onion' : 'side'}`;
      m.querySelectorAll('[data-flayout]').forEach((b) => b.classList.toggle('on', b.dataset.flayout === F.layout));
      $('#flAlphaRow', m).style.display = F.layout === 'onion' ? '' : 'none';
      O.style.opacity = F.layout === 'onion' ? F.alpha : 1;
      C.classList.toggle('mirror', F.mirrorCam);
      O.classList.toggle('mirror', F.mirrorOrig);
    }
    m.querySelectorAll('[data-flayout]').forEach((b) => { b.onclick = () => { F.layout = b.dataset.flayout; applyView(); }; });
    $('#flAlpha', m).value = F.alpha;
    $('#flAlpha', m).oninput = (e) => { F.alpha = +e.target.value; applyView(); };
    $('#flMirCam', m).onchange = (e) => { F.mirrorCam = e.target.checked; applyView(); };
    $('#flMirOrig', m).onchange = (e) => { F.mirrorOrig = e.target.checked; applyView(); };
    $('#flCountIn', m).onchange = (e) => { F.countIn = e.target.checked; };
    applyView();

    // ---------- 播放 ----------
    async function countIn() {
      if (!F.countIn) return;
      const el = $('#flCount', m);
      for (const n of [5, 6, 7, 8]) {
        el.textContent = n;
        el.classList.remove('hidden', 'pop'); void el.offsetWidth; el.classList.add('pop');
        Beeper.beep(n === 8 ? 1320 : 880, 0.1, 0.4);
        await new Promise((r) => setTimeout(r, 500 / F.rate));
      }
      el.classList.add('hidden');
    }
    async function play() {
      if (!O.src) { toast('先選原版影片'); return; }
      Beeper.ensure();
      await countIn();
      O.playbackRate = F.rate;
      O.play().catch(() => {});
    }
    const pause = () => O.pause();
    O.onplay = () => { $('#flPlay', m).textContent = '❚❚'; };
    O.onpause = () => { $('#flPlay', m).textContent = '▶'; };
    O.onended = () => { if (F.rec) stopRec(m); };
    $('#flPlay', m).onclick = () => (O.paused ? play() : pause());
    $('#flSeek', m).oninput = (e) => { O.currentTime = +e.target.value; };
    m.querySelectorAll('[data-frate]').forEach((b) => {
      b.onclick = () => { F.rate = +b.dataset.frate; O.playbackRate = F.rate; m.querySelectorAll('[data-frate]').forEach((x) => x.classList.toggle('on', x === b)); };
    });
    const setLoop = (k) => {
      F.loop = F.loop || { a: 0, b: O.duration || 10 };
      F.loop[k] = O.currentTime;
      if (F.loop.b <= F.loop.a + 0.2) F.loop.b = Math.min(O.duration, F.loop.a + 4);
      $('#flLoop', m).textContent = `循環 ${fmt(F.loop.a)} → ${fmt(F.loop.b)}`;
      marks();
    };
    m.querySelector('[data-fl=setA]').onclick = () => setLoop('a');
    m.querySelector('[data-fl=setB]').onclick = () => setLoop('b');
    m.querySelector('[data-fl=clear]').onclick = () => { F.loop = null; $('#flLoop', m).textContent = ''; marks(); };
    function marks() {
      const d = O.duration;
      $('#flMarks', m).innerHTML = d && F.loop ? `<div class="cmp-loopbar" style="left:${(F.loop.a / d) * 100}%;width:${((F.loop.b - F.loop.a) / d) * 100}%"></div>` : '';
    }

    // ---------- 錄影 ----------
    $('#flRec', m).onclick = () => (F.rec ? stopRec(m) : startRec());
    async function startRec() {
      if (!O.src) { toast('先選原版影片'); return; }
      if (!F.stream) { await camOn(); if (!F.stream) return; }
      if (!window.MediaRecorder) { toast('這個瀏覽器不支援錄影，請用電腦版 Chrome'); return; }
      O.pause();
      if (F.loop) O.currentTime = F.loop.a;
      Beeper.ensure();
      await countIn();
      const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
      const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const chunks = [];
      const mr = new MediaRecorder(F.stream, mime ? { mimeType: mime, videoBitsPerSecond: 5e6 } : undefined);
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const rec = { mr, t0: 0, chunks, mime };
      F.rec = rec;
      mr.onstart = () => {
        rec.t0 = O.currentTime;
        O.playbackRate = F.rate;
        O.play().catch(() => {});
      };
      mr.onstop = () => {
        const type = mr.mimeType || mime || 'video/webm';
        const ext = type.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunks, { type });
        const n = F.takes.length + 1;
        F.takes.push({
          n, blob, ext, t0: rec.t0, t1: O.currentTime, rate: F.rate,
          url: URL.createObjectURL(blob),
          file: new File([blob], `跟跳第${n}次.${ext}`, { type }),
        });
        F.rec = null;
        $('#flRec', m).classList.remove('on');
        $('#flRec', m).querySelector('span').textContent = '錄下這次';
        $('#flRecDot', m).classList.add('hidden');
        renderTakes();
        toast(`第 ${n} 次錄好了`);
      };
      mr.start(500);
      $('#flRec', m).classList.add('on');
      $('#flRec', m).querySelector('span').textContent = '停止錄影';
      $('#flRecDot', m).classList.remove('hidden');
    }
    function renderTakes() {
      $('#flTakes', m).innerHTML = F.takes.length ? F.takes.slice().reverse().map((t) => `
        <li data-n="${t.n}"><div><b>第 ${t.n} 次</b><span class="muted small"> 原版 ${fmt(t.t0)}～${fmt(t.t1)}${t.rate !== 1 ? `，${t.rate}×` : ''}</span></div>
        <div class="fl-take-btns"><button data-take="cmp" class="primary small" ${t.rate !== 1 ? 'title="慢速錄的影片和原版速度不同，對照時只能看動作，不會完全同步"' : ''}>拿去對照</button>
        <a class="ghost-link small" href="${t.url}" download="跟跳第${t.n}次.${t.ext}">下載</a></div></li>`).join('')
        : '<li class="muted small">還沒有錄影。按下方紅色的「錄下這次」開始。</li>';
    }
    $('#flTakes', m).onclick = (e) => {
      const b = e.target.closest('[data-take=cmp]');
      if (!b) return;
      const t = F.takes.find((x) => x.n === +b.closest('li').dataset.n);
      O.pause();
      if (F.stream) { F.stream.getTracks().forEach((x) => x.stop()); F.stream = null; C.srcObject = null; $('#flCamPick', m).classList.remove('hidden'); }
      m.classList.add('hidden');
      // 我們的影片第 0 秒 = 原版第 t0 秒 → 時間差 = −t0
      if (F.origFile) window.SSCompare.load('a', F.origFile);
      setTimeout(() => window.SSCompare.load('b', t.file, -t.t0), 300);
      toast('已放進原版對照，時間差自動設好了');
    };
    renderTakes();

    function frame() {
      if (!m.classList.contains('hidden') && O.src) {
        if (F.loop && !O.paused && O.currentTime >= F.loop.b) {
          if (F.rec) stopRec(m); else O.currentTime = F.loop.a;
        }
        $('#flSeek', m).value = O.currentTime;
        $('#flTime', m).textContent = `${fmt(O.currentTime)} / ${fmt(O.duration)}`;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  function stopRec(m) {
    if (!F.rec) return;
    $('#flOrig', m).pause();
    if (F.rec.mr.state !== 'inactive') F.rec.mr.stop();
  }
})();
