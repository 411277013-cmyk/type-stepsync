/* 首頁：照片載入（沒有照片時顯示佔位說明）＋手機示範（真實的團員介面邏輯） */
(function () {
  // ---------- 照片：放在 public/assets/images/ ，檔名對應 data-img ----------
  const personIcon = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="14" r="8" fill="currentColor"/><path d="M32 24c-6 0-10 4-11 9l-4 13 6 2 4-10 1 22h8l1-22 4 10 6-2-4-13c-1-5-5-9-11-9z" fill="currentColor"/></svg>';
  document.querySelectorAll('.ph[data-img]').forEach((fig) => {
    const empty = document.createElement('div');
    empty.className = 'ph-empty';
    empty.innerHTML = `${fig.classList.contains('shot') ? '' : personIcon}<span>${fig.dataset.label}</span><span style="opacity:.7;font-weight:500">assets/images/${fig.dataset.img}</span>`;
    fig.appendChild(empty);
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.onload = () => { fig.prepend(img); fig.classList.add('has'); };
    img.src = `assets/images/${fig.dataset.img}`;
  });

  // 結尾區塊的背景照片
  const fb = document.getElementById('finalBg');
  if (fb) { const im = new Image(); im.onload = () => { fb.style.backgroundImage = `url(${im.src})`; fb.classList.add('has'); }; im.src = 'assets/images/final-bg.webp'; }

  // ---------- 手機示範：用網站內建的示範舞碼即時播放 ----------
  const ch = Core.createDefault();
  const fs = Core.sorted(ch);
  const total = Core.totalCounts(ch);
  const spb = 60 / ch.bpm;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t0 = performance.now();
  const $ = (id) => document.getElementById(id);
  const how = (a, b) => { const w = Core.moveWords(a, b, 'audience'); return w === '原地' ? '微調位置' : `往${w}走`; };

  function setupPhone(prefix, dancer) {
    $(prefix + 'Dot').style.background = dancer.color;
    $(prefix + 'Name').textContent = dancer.name;
    return { prefix, dancer, beats: [...document.querySelectorAll(`#${prefix}Beats i`)], key: '' };
  }
  const phones = [setupPhone('p', ch.dancers[2]), setupPhone('g', ch.dancers[2])];

  // 首頁主視覺手機裡的小舞台
  const stage = $('pStage');
  const W = ch.stage.w, D = ch.stage.d;
  let base = `<rect x="${-W / 2}" y="0" width="${W}" height="${D}" rx=".25" fill="rgba(255,255,255,.04)"/>`;
  for (let x = -W / 2 + 1; x < W / 2; x++) base += `<line x1="${x}" y1="0" x2="${x}" y2="${D}" stroke="${x === 0 ? 'rgba(185,123,255,.7)' : 'rgba(255,255,255,.07)'}" stroke-width=".03"/>`;
  base += `<line x1="${-W / 2}" y1="${D}" x2="${W / 2}" y2="${D}" stroke="#B97BFF" stroke-width=".07"/>`;
  stage.innerHTML = base + '<g id="pStageG"></g>';
  const stageG = $('pStageG');

  function renderPhone(ph, c) {
    const me = ph.dancer.id;
    const st = Core.phaseAt(ch, c, me);
    const screen = $(ph.prefix + 'Screen'), card = $(ph.prefix + 'Card'), arrow = $(ph.prefix + 'Arrow');
    $(ph.prefix + 'Count').textContent = Core.countLabel(c);
    const beat = Math.floor(c + 1e-6) % 8;
    ph.beats.forEach((el, i) => el.classList.toggle('on', i === beat));
    let main = '原地', sub = '', state = '';
    if (st.state === 'hold' && !st.still) {
      const k = Math.ceil(st.countsToMove - 1e-6);
      main = `再 ${k} 拍移動`;
      sub = `${Core.countLabel(st.moveStart)} 開始${how(st.from, st.to)} ${st.nxt.trans} 拍`;
      if (k <= 2) state = 'soon';
    } else if (st.state === 'move' && !st.still) {
      main = '走！';
      sub = `到 ${Core.posLabel(st.to, 'audience')}`;
      state = 'move';
    } else {
      main = st.state === 'end' ? '最後隊形' : '原地';
      sub = Core.posLabel(st.from || st.to, 'audience');
    }
    $(ph.prefix + 'Main').textContent = main;
    $(ph.prefix + 'Sub').textContent = sub;
    card.className = 'p-card' + (state ? ' ' + state : '');
    screen.className = 'phone-screen' + (state ? ' st-' + state : '');
    if ((st.state === 'hold' || st.state === 'move') && !st.still) {
      const dx = st.to.x - st.from.x, dy = st.to.y - st.from.y;
      arrow.style.transform = `rotate(${(Math.atan2(-dy, dx) * 180) / Math.PI}deg)`;
      arrow.classList.remove('hide');
    } else arrow.classList.add('hide');
    // 接下來（只有大手機有）
    const nextBox = $(ph.prefix + 'Next');
    if (nextBox) {
      let cur = fs[0];
      fs.forEach((f) => { if (f.count <= c + 1e-6) cur = f; });
      if (ph.key !== cur.id) {
        ph.key = cur.id;
        const ups = fs.slice(fs.indexOf(cur) + 1, fs.indexOf(cur) + 3);
        nextBox.innerHTML = ups.length ? ups.map((f) => {
          const prev = fs[fs.indexOf(f) - 1];
          const a = prev.pos[me], b = f.pos[me];
          return `<p><b>${Core.countLabel(f.count - f.trans)}</b><span>${f.name}　${a && b && Core.dist(a, b) > 0.05 ? how(a, b) + ' ' + f.trans + ' 拍' : '不用動'}</span></p>`;
        }).join('') : '<p><span>這是最後一個隊形</span></p>';
      }
    }
  }

  const minis = [...document.querySelectorAll('.mini')];
  const miniDancers = [ch.dancers[0], ch.dancers[2], ch.dancers[4]];

  function frame() {
    const c = reduce ? fs[1].count - 2 : ((performance.now() - t0) / 1000 / spb) % total;
    phones.forEach((ph) => renderPhone(ph, c));
    // 主視覺手機的小舞台
    const pos = Core.positionsAt(ch, c);
    const me = phones[0].dancer.id;
    stageG.innerHTML = ch.dancers.map((d) => {
      const q = pos[d.id];
      const isMe = d.id === me;
      return `<circle cx="${q.x}" cy="${D - q.y}" r="${isMe ? 0.42 : 0.3}" fill="${d.color}" opacity="${isMe ? 1 : 0.45}" stroke="${isMe ? '#FFFFFF' : 'none'}" stroke-width=".08"/>`;
    }).join('');
    // 三支小手機：同一個拍數、各自的狀態
    minis.forEach((m, i) => {
      m.querySelector('.mcnt').textContent = Core.countLabel(c);
      const st = Core.phaseAt(ch, c, miniDancers[i].id);
      const em = m.querySelector('em');
      if (st.state === 'move' && !st.still) { em.textContent = '走！'; em.className = 'move'; }
      else if (st.state === 'hold' && !st.still) { em.textContent = `再 ${Math.ceil(st.countsToMove - 1e-6)} 拍`; em.className = st.countsToMove <= 2 ? 'soon' : ''; }
      else { em.textContent = '原地'; em.className = ''; }
    });
    if (!reduce) requestAnimationFrame(frame);
  }
  frame();
})();
