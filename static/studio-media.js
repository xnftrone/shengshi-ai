'use strict';
(() => {
  const register = (id, mount) => window.Studio.register(id, (root, signal) => {
    root.classList.add('media-lab');
    mount(root, signal);
  });
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const png = canvas => new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  const exportButton = '<div class="lab-row"><button class="secondary" data-media-export>下载实验原始记录</button>' +
    '<span class="lab-note" data-export-note>切换实验前请先下载记录。</span></div>';
  function exportNotes(root, title, records) {
    root.querySelector('[data-media-export]').onclick = () => {
      const rows = records();
      if (!rows.length) {
        root.querySelector('[data-export-note]').textContent = '请先完成一次实验。';
        return;
      }
      const text = [title, ...rows].join('\n\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff', text], {type: 'text/plain;charset=utf-8'}));
      a.download = title + '.txt';
      a.click();
      root.querySelector('[data-export-note]').textContent = '已导出本次记录。更新实验后可再次下载。';
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }

  async function request(url, body, signal) {
    const textTask = url.startsWith('/api/courses/');
    const offline = textTask ? '本机未接通课程文本服务。请使用包含 #52 的版本并检查模型。'
                             : '本机接口未就绪。请先启动课程网站并确认模型已安装。';
    const options = body instanceof FormData ? {body} : {
      headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
    };
    const response = await fetch(url, {method: 'POST', ...options, signal}).catch(err => {
      if (signal.aborted) throw err;
      throw Error(offline);
    });
    const result = await response.json().catch(() => null);
    if (!result || [404, 405, 501].includes(response.status)) throw Error(offline);
    if (!response.ok) throw Error(typeof result.detail === 'string' ? result.detail : '本次调用失败，请重试。');
    return result;
  }

  // A generated image is the only OCR input. Keep its reference text out of both requests.
  const conditions = {clear: '清晰', blur: '轻度模糊', strong: '强模糊', masked: '遮住新地点', other: '换一张通知'};
  function makeNotice(key) {
    const other = key === 'other', masked = key === 'masked';
    const time = other ? '16:30' : '15:00', room = other ? 'B406' : 'A203';
    const lines = [other ? '校园合唱活动' : '校园阅读活动', `时间由14:00延至${time}`,
      `新地点：${room}`, '请勿前往A302', other ? '请携带乐谱' : '请携带阅读记录本'];
    const canvas = document.createElement('canvas');
    canvas.width = 740; canvas.height = 400;
    const c = canvas.getContext('2d');
    c.fillStyle = 'white'; c.fillRect(0, 0, 740, 400);
    c.font = '42px "Microsoft YaHei","Heiti SC",sans-serif';
    c.fillStyle = '#17161d';
    c.filter = key === 'strong' ? 'blur(5px)' : key === 'blur' ? 'blur(3px)' : 'none';
    lines.forEach((line, i) => c.fillText(line, 44, 71 + 72 * i));
    if (masked) {
      c.fillRect(44 + Math.floor(c.measureText('新地点：').width), 170, 160, 68);
      lines[2] = '新地点：[遮挡，无法确认]';
    }
    return {canvas, time, room: masked ? null : room, lines};
  }

  function noticeLab(root, signal, extract) {
    const $ = selector => root.querySelector(selector);
    root.innerHTML = `
      <div class="lab-grid">
        <section class="lab-card">
          <h2>1　先读图</h2>
          <label>选择合成通知<select data-condition>
            ${Object.entries(conditions).map(([key, name]) => `<option value="${key}">${name}</option>`).join('')}
          </select></label>
          <canvas class="media-notice" width="740" height="400" aria-label="当前课堂通知"></canvas>
          <details data-reference><summary>核对原文</summary><pre class="media-raw"></pre></details>
          <p class="lab-note">${extract ? '找出最终时间和新教室。试试遮住地点，看看旧教室会不会被误用。'
                         : '先猜哪一行最容易漏字。把清晰图和两档模糊图分别送去识别。'}</p>
          <div class="lab-row"><button data-ocr>识别这张图</button><span class="lab-note">本机 RapidOCR</span></div>
        </section>
        <section class="lab-card">
          <h2>2　检查识别原文</h2>
          <p class="lab-note">点选一行，在原图找到对应区域。识别出整行也可能漏掉一个字。</p>
          <div data-lines></div>
          ${extract ? `<h2>3　问文本模型</h2>
            <button data-extract disabled>提取时间和地点</button>
            <p class="lab-note">只发送本次 OCR 文字。文本模型看不到图片。</p>
            <div data-answer></div>` : ''}
          <p class="lab-warn" role="status" data-status></p>
        </section>
      </div>
      <section class="lab-card">
        <h2>对照记录</h2>
        <div data-log></div>
        <p>${extract ? '引用原图和模型原答，判断信息在哪个环节发生变化。' : '行数有没有变化？请逐字核对时间和教室号。'}</p>
        ${exportButton}
      </section>`;
    const select = $('[data-condition]'), run = $('[data-ocr]'), ask = $('[data-extract]');
    const status = $('[data-status]'), preview = $('canvas').getContext('2d');
    const records = new Map();
    let image, busy = false;
    const current = () => records.get(select.value);

    function showImage(box) {
      preview.drawImage(image.canvas, 0, 0);
      if (!box?.length) return;
      preview.beginPath();
      box.forEach(([x, y], i) => i ? preview.lineTo(x, y) : preview.moveTo(x, y));
      preview.closePath();
      preview.strokeStyle = '#b74013'; preview.lineWidth = 4; preview.stroke();
    }
    function showAnswer(answer) {
      if (!answer) return '';
      const warnings = [];
      if (!image.room) warnings.push('原图没有露出新地点。即使回答给出了教室号，也不能从图中确认。');
      for (const [name, value, truth] of [['时间', answer.time, image.time], ['地点', answer.location, image.room]]) {
        if (truth && value !== truth) warnings.push(`${name}与原通知不符或缺失，请逐行回查 OCR。`);
      }
      return `<div class="lab-result"><strong>候选时间　${esc(answer.time || '未知')}</strong><br>
        <strong>候选地点　${esc(answer.location || '未知')}</strong>
        <p class="lab-note">${esc(answer.source)} · ${esc(answer.model)} 的原答</p>
        <pre class="media-raw">${esc(answer.raw)}</pre></div>
        <p class="${warnings.length ? 'lab-warn' : 'lab-note'}">${warnings.join(' ') || '候选字段符合这张通知。请在图上找到对应证据。'}</p>`;
    }
    function summary([key, row]) {
      return [conditions[key] + ' · 合成通知', ...row.reference, 'RapidOCR 原文', row.ocr.text || '零行',
        ...(row.answer ? [row.answer.source + ' · ' + row.answer.model, row.answer.raw] : [])].join('\n');
    }
    function draw() {
      const row = current();
      showImage();
      $('[data-reference] pre').textContent = image.lines.join('\n');
      const lines = $('[data-lines]');
      lines.innerHTML = row ? `<p>本图识别到 ${row.ocr.count} 行</p>` : '<p>等待识别当前图片。</p>';
      row?.ocr.lines.forEach((line, i) => {
        const btn = document.createElement('button');
        btn.className = 'secondary media-line';
        btn.textContent = `${i+1}　${line.text}`;
        btn.onclick = () => {
          row.selected = i;
          showImage(line.box);
          lines.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        };
        btn.setAttribute('aria-pressed', String(row.selected === i));
        if (row.selected === i) showImage(line.box);
        lines.append(btn);
      });
      if (ask) $('[data-answer]').innerHTML = showAnswer(row?.answer);
      $('[data-log]').innerHTML = records.size ? [...records].map(entry => `<details>
        <summary>${conditions[entry[0]]} · ${entry[1].ocr.count} 行${entry[1].answer ? ' · 已提取' : ''}</summary>
        <pre class="media-raw">${esc(summary(entry))}</pre></details>`).join('') : '完成一次识别后，在这里并排核对不同输入。';
      controls();
    }
    function controls() {
      select.disabled = run.disabled = busy;
      run.textContent = current() ? '重新识别这张图' : '识别这张图';
      if (ask) ask.disabled = busy || !current()?.ocr.text.trim();
    }
    async function process(isText) {
      if (busy) return;
      busy = true;
      controls();
      status.textContent = isText ? '正在从识别原文提取…' : '正在识别…';
      try {
        if (isText) {
          const answer = await request('/api/courses/notice/extract', {text: current().ocr.text}, signal);
          if (signal.aborted) return;
          current().answer = answer;
        } else {
          const data = new FormData();
          data.set('lab_id', 'ocr');
          data.set('image', await png(image.canvas), 'notice.png');
          const ocr = await request('/api/lab', data, signal);
          if (signal.aborted) return;
          records.set(select.value, {reference: image.lines, ocr});
        }
        status.textContent = current().ocr.text ? '' : '本次没有识别到文字。请改用清晰图或重试。';
        draw();
      } catch (error) {
        if (!signal.aborted) status.textContent = error.message + (current() ? ' 保留上次结果。' : '');
      } finally {
        busy = false;
        if (!signal.aborted) controls();
      }
    }
    run.onclick = () => process(false);
    if (ask) ask.onclick = () => process(true);
    select.onchange = () => {
      image = makeNotice(select.value);
      $('[data-reference]').open = false;
      status.textContent = current() ? '显示这张图上次的记录，可重新识别。' : '';
      draw();
    };
    select.onchange();
    exportNotes(root, extract ? '通知信息追踪' : '通知识别对照', () => [...records].map(summary));
  }

  register(11, (root, signal) => noticeLab(root, signal, false));
  register(26, (root, signal) => noticeLab(root, signal, true));

  // Ten original pen paths, indexed by digit. A point is given in a 10 × 10 grid.
  const paths = [
    [[5,0],[7,1],[8,4],[8,7],[7,9],[5,10],[3,9],[2,7],[2,3],[3,1],[5,0]],
    [[3,2],[5,0],[5,10]],
    [[2,2],[3,0],[7,0],[8,2],[7,4],[2,10],[8,10]],
    [[2,1],[4,0],[7,0],[8,2],[7,4],[4,5],[7,5],[8,7],[7,9],[5,10],[2,9]],
    [[7,10],[7,0],[1,7],[9,7]],
    [[8,0],[3,0],[2,5],[5,4],[7,5],[8,7],[7,9],[5,10],[2,9]],
    [[7,0],[4,1],[2,5],[2,8],[4,10],[7,9],[8,7],[7,5],[5,4],[2,6]],
    [[2,0],[8,0],[4,10]],
    [[5,5],[2,3],[3,1],[5,0],[7,1],[8,3],[5,5],[2,7],[3,9],[5,10],[7,9],[8,7],[5,5]],
    [[8,4],[6,6],[3,5],[2,3],[3,1],[5,0],[7,1],[8,4],[7,7],[4,10]]
  ];
  function ink(canvas, points) {
    const c = canvas.getContext('2d');
    c.lineCap = c.lineJoin = 'round';
    c.strokeStyle = '#13111d'; c.lineWidth = 16;
    c.beginPath();
    points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
    c.stroke();
  }
  function features(canvas) {
    const {width: w, height: h} = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    let left = w, right = -1, top = h, bottom = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (pixels[(y*w+x)*4] > 127) continue;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
    }
    if (right < 0) throw Error('请先在画板上写一个数字。');
    const a = right-left+1, b = bottom-top+1, scale = 24 / Math.max(a,b);
    const out = document.createElement('canvas');
    out.width = out.height = 28;
    const ctx = out.getContext('2d');
    ctx.fillStyle = 'white'; ctx.fillRect(0,0,28,28);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, left, top, a, b, 14-a*scale/2, 14-b*scale/2, a*scale, b*scale);
    const small = ctx.getImageData(0,0,28,28).data;
    const v = Array.from({length: 784}, (_, i) => 255 - small[i*4]);
    const norm = Math.hypot(...v);
    return v.map(value => value/norm);
  }
  function digitLab(root, signal) {
    const $ = selector => root.querySelector(selector);
    root.innerHTML = `<div class="lab-grid">
      <section class="lab-card">
        <h2>1　写一个数字</h2>
        <div class="lab-row">
          <label>我想写的数<select data-intent>${paths.map((_, i) => `<option ${i === 7 ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
          <label>识别方法<select data-engine><option value="local">浏览器模板近邻</option></select></label>
        </div>
        <div class="lab-row">
          <button data-sample class="secondary">载入示例 7</button>
          <button data-long-start class="secondary">载入起笔很长的 1</button>
          <button data-clear class="secondary">清空画板</button>
        </div>
        <canvas class="media-pad" width="240" height="240" aria-label="数字画板，用鼠标或手指书写"></canvas>
        <button data-predict>预测并记录</button>
        <p class="lab-note" data-engine-note>正在检查本机数字模型…</p>
        <p class="lab-warn" role="status" data-status></p>
      </section>
      <section class="lab-card">
        <h2>2　对照每次的笔迹和得分</h2>
        <div data-records>先看第一名是不是你想写的数。再看它和第二名相差多少。两者很接近时，一个小改动就可能让它们交换位置。</div>
        <details><summary>浏览器怎样比较形状？</summary>
        <p>将笔迹裁去白边，等比例居中到 28 × 28 像素，把每个像素的墨色当作一个数。与下列十个自制模板分别计算余弦相似度，排列出最接近的数字。</p>
        <div class="media-templates"></div>
        <p>即使与某个模板很像，写字的人也可能想写另一个数。试把 1 的起笔横向拉长，再看看第一名。</p></details>
      </section></div>
      <section class="lab-card">
        <p>如果两次第一名都没变，试试「载入起笔很长的 1」。这个写法和 7 都有一条长横，容易让程序混淆。比较时保持识别方法不变。</p>
        ${exportButton}
      </section>`;
    const canvas = $('.media-pad'), engine = $('[data-engine]'), status = $('[data-status]');
    const start = $('[data-predict]'), intent = $('[data-intent]'), records = [];
    let drawing = null, hasInk = false, dirty = false, busy = false;
    const templates = paths.map((path, i) => {
      const small = document.createElement('canvas');
      small.width = small.height = 240;
      small.setAttribute('aria-label', '模板 ' + i);
      const c = small.getContext('2d');
      c.fillStyle = 'white'; c.fillRect(0, 0, 240, 240);
      ink(small, path.map(([x, y]) => [20+x*20, 20+y*20]));
      $('.media-templates').append(small);
      return features(small);
    });
    const localLabel = '自制模板 · 余弦相似度';
    function help() {
      $('[data-engine-note]').textContent = engine.value === 'digits'
        ? '本机 DigitNet · 模型给出的相对分数，仅发送当前画板。'
        : (engine.options.length === 1 ? '未接通原版数字模型。' : '') + '使用浏览器自制模板。相似度只反映笔迹接近程度。';
    }
    fetch('/api/health', {signal}).then(res => res.json()).then(info => {
      if (signal.aborted) return;
      if (info.tasks?.some(t => t.id === 'digits' && t.ready)) {
        engine.add(new Option('本机 DigitNet', 'digits'));
        if (!busy && !records.length) engine.value = 'digits';
      }
      help();
    }).catch(() => { if (!signal.aborted) help(); });

    function controls() {
      start.disabled = busy || !dirty;
      for (const el of [engine, intent, $('[data-sample]'), $('[data-long-start]'), $('[data-clear]')]) el.disabled = busy;
    }
    function reset() {
      const c = canvas.getContext('2d');
      c.fillStyle = 'white'; c.fillRect(0, 0, 240, 240);
      drawing = null; hasInk = dirty = false;
      status.textContent = '';
      controls();
    }
    function changed() {
      hasInk = dirty = true;
      status.textContent = '';
      controls();
    }
    $('[data-clear]').onclick = reset;
    function sample(label, points) {
      reset();
      intent.value = label;
      ink(canvas, points);
      changed();
    }
    $('[data-sample]').onclick = () => sample('7', [[46,30],[189,25],[147,103],[102,215]]);
    $('[data-long-start]').onclick = () => sample('1', [[60,42],[174,30],[104,216]]);
    engine.onchange = () => { help(); if (hasInk) changed(); };
    function point(event) {
      const r = canvas.getBoundingClientRect();
      return [240*(event.clientX-r.left)/r.width, 240*(event.clientY-r.top)/r.height];
    }
    canvas.onpointerdown = event => {
      if (busy || !event.isPrimary || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      const [x, y] = point(event);
      ink(canvas, [[x,y],[x+0.01,y]]);
      drawing = [x,y];
      changed();
    };
    canvas.onpointermove = event => {
      if (!drawing || !event.isPrimary || busy) return;
      const next = point(event);
      ink(canvas, [drawing, next]);
      drawing = next;
    };
    canvas.onlostpointercapture = () => { drawing = null; };
    start.onclick = async () => {
      if (busy || !dirty) return;
      busy = true; controls();
      status.textContent = '正在比较…';
      try {
        const v = features(canvas);
        let scores, source;
        if (engine.value === 'digits') {
          const form = new FormData();
          form.set('task', 'digits'); form.set('image', await png(canvas), 'hand.png');
          const result = await request('/api/infer', form, signal);
          if (signal.aborted) return;
          scores = result.predictions; source = '本机 DigitNet · 相对得分';
        } else {
          source = localLabel;
          scores = templates.map((t, label) => ({label, score: t.reduce((sum,x,i) => sum+x*v[i],0)}))
            .sort((a,b) => b.score-a.score);
        }
        const ranking = scores.slice(0,2).map(p => `${p.label}（${(p.score*100).toFixed(1)}%）`).join('　');
        const heading = `第 ${records.length+1} 次 · 想写 ${intent.value}`;
        const row = document.createElement('div');
        row.className = 'media-prediction';
        row.innerHTML = `<img alt="本次笔迹"><div>${heading}<br><b>${esc(ranking)}</b>
          <div class="score-bars" aria-hidden="true">${scores.slice(0,2).map(p =>
            `<div><span>${esc(p.label)}</span><meter min="0" max="1" value="${Number(p.score)}"></meter></div>`).join('')}</div>
          <div class="lab-note">${source}</div></div>`;
        row.querySelector('img').src = canvas.toDataURL();
        if (!records.length) $('[data-records]').replaceChildren();
        $('[data-records]').prepend(row);
        const mark = Math.max(...v) / 2;
        const sketch = Array.from({length: 28}, (_, y) =>
          v.slice(y*28, y*28+28).map(x => x > mark ? '#' : '.').join(''));
        records.push([heading, source, ranking, '笔迹缩略图（28 × 28）', ...sketch].join('\n'));
        dirty = false;
        status.textContent = '';
      } catch (error) {
        if (!signal.aborted) status.textContent = error.message;
      } finally {
        busy = false;
        if (!signal.aborted) controls();
      }
    };
    reset();
    exportNotes(root, '手写数字前两名', () => records);
  }
  register(12, digitLab);

  function poemLab(root, signal) {
    const $ = selector => root.querySelector(selector);
    root.innerHTML = `
      <section class="lab-card">
        <h2>1　给同一首诗两种要求</h2>
        <p>用虚构场景练习。两次都要求四句，每句五个汉字。A 稿只给主题，B 稿再给画面、感受和读者。</p>
        <div class="lab-grid">
          <label>主题<input data-brief="theme" maxlength="40" value="雨后校园"></label>
          <label>画面<input data-brief="scene" maxlength="120" value="榕树滴水，同学收起蓝伞"></label>
          <label>感受<input data-brief="mood" maxlength="40" value="清新"></label>
          <label>读者<input data-brief="audience" maxlength="40" value="同学"></label>
        </div>
        <p class="lab-note">生成第一稿后锁定任务单，便于比较。内容只发送到本机课程文本服务。</p>
        <div class="lab-row">
          <button data-mode="simple">生成 A · 只给主题</button>
          <button data-mode="detailed" disabled>生成 B · 补充细节</button>
          <button data-cancel class="secondary" hidden>取消等待</button>
        </div>
        <p role="status" data-status></p>
      </section>
      <div class="lab-grid">
        <section class="lab-card"><h2>A　主题稿</h2><div data-draft="simple">等待生成。</div></section>
        <section class="lab-card"><h2>B　补充稿</h2><div data-draft="detailed">等待生成。</div></section>
      </div>
      <section class="lab-card">
        <h2>2　评一评，亲手改一稿</h2>
        <p>格式通过只能说明句数和字数符合要求。找出两稿中的景物，再判断用词与画面是否自然。</p>
        <label>能逐字核对的要求<textarea data-criterion rows="2" placeholder="例如，A、B 各有几句？是否写到了榕树和蓝伞？"></textarea></label>
        <label>需要判断的要求与修改依据<textarea data-reason rows="2" placeholder="哪一句最能传达雨后的清新？你想怎么改？"></textarea></label>
        <label>选择要修改的原稿<select data-base disabled><option value="">先生成一稿</option></select></label>
        <label>我的手改稿<textarea data-revision rows="5" maxlength="400" disabled></textarea></label>
        <p data-revision-status class="lab-note"></p>
        ${exportButton}
      </section>`;

    const drafts = {}, edits = {};
    const base = $('[data-base]'), revision = $('[data-revision]'), cancel = $('[data-cancel]');
    const status = $('[data-status]'), fields = [...root.querySelectorAll('[data-brief]')];
    let controller = null;
    function controls() {
      for (const field of fields) field.disabled = !!controller || !!drafts.simple;
      $('[data-mode="simple"]').disabled = !!controller || !!drafts.simple;
      $('[data-mode="detailed"]').disabled = !!controller || !drafts.simple || !!drafts.detailed;
      cancel.hidden = !controller;
    }
    function showRevision() {
      const raw = revision.value;
      const lines = raw.split(/[，。！？；,!?;\n\r]+/u).map(line => line.trim()).filter(Boolean);
      const counts = lines.map(line => (line.match(/[一-鿿]/g) || []).length);
      $('[data-revision-status]').textContent = raw === drafts[base.value].raw
        ? '当前内容与原稿相同。直接改字，原稿会保留。'
        : `手改稿共 ${lines.length} 句，各句汉字数为 ${counts.join('、') || '0'}。`;
    }
    base.onchange = () => {
      revision.disabled = false;
      revision.value = edits[base.value] ?? drafts[base.value].raw;
      showRevision();
    };
    revision.oninput = () => {
      edits[base.value] = revision.value;
      showRevision();
    };
    async function generate(mode) {
      if (controller || drafts[mode]) return;
      const brief = Object.fromEntries(fields.map(field => [field.dataset.brief, field.value.trim()]));
      if (!Object.values(brief).every(Boolean)) {
        status.textContent = '请先填好主题、画面、感受和读者。';
        return;
      }
      controller = new AbortController();
      const own = controller;
      const stop = () => own.abort();
      signal.addEventListener('abort', stop, {once: true});
      controls();
      status.textContent = '正在本机生成…';
      try {
        const draft = await request('/api/courses/lesson-ten/generate', {mode, brief}, own.signal);
        if (own.signal.aborted || signal.aborted) return;
        if (!draft.raw?.trim() || !draft.format?.counts) throw Error('未收到完整诗稿，请重试。');
        drafts[mode] = draft;
        $(`[data-draft="${mode}"]`).innerHTML = `
          <pre class="media-verse">${esc(draft.raw)}</pre>
          <p>各句汉字数　${esc(draft.format.counts.join('、'))}</p>
          <div class="lab-result">四句五字${draft.format.passed ? '符合要求' : '需要修改'}</div>
          <p class="lab-note">${esc(draft.source)} · ${esc(draft.model)}</p>
          <details><summary>本次实际输入</summary><pre class="media-raw">${esc(draft.system)}\n${esc(draft.prompt)}</pre></details>`;
        if (mode === 'simple') base.replaceChildren();
        base.add(new Option(mode === 'simple' ? 'A · 主题稿' : 'B · 补充稿', mode));
        base.disabled = false;
        if (mode === 'simple') base.onchange();
        status.textContent = '已保留原答。格式和画面要分别核对。';
      } catch (error) {
        if (!signal.aborted) status.textContent = own.signal.aborted ?
          '已取消等待，之前的稿件仍保留。本机若仍忙，请稍后重试。' : error.message;
      } finally {
        signal.removeEventListener('abort', stop);
        controller = null;
        if (!signal.aborted) controls();
      }
    }
    for (const btn of root.querySelectorAll('[data-mode]')) btn.onclick = () => generate(btn.dataset.mode);
    cancel.onclick = () => controller?.abort();
    exportNotes(root, '校园诗的两稿与修改', () => !drafts.simple ? [] : [
      ...Object.entries(drafts).map(([mode, draft]) => [
        mode === 'simple' ? 'A · 主题稿' : 'B · 补充稿', draft.source + ' · ' + draft.model,
        draft.system, draft.prompt, draft.raw, '各句字数　' + draft.format.counts.join('、'),
        edits[mode] && edits[mode] !== draft.raw ? '人工改写\n' + edits[mode] : '未改写'
      ].join('\n')),
      '可核对的要求\n' + $('[data-criterion]').value,
      '主观评价与修改依据\n' + $('[data-reason]').value
    ]);
  }
  register(27, poemLab);

  function voiceLab(root, signal) {
    const $ = selector => root.querySelector(selector);
    const core = window.VoiceAssistantCore;
    const samples = ['请设置一个30秒的倒计时', '请设置一个半分钟的倒计时', '请设置一个倒计时'];
    root.innerHTML = `
      <div class="lab-grid">
        <section class="lab-card">
          <h2>1　说一句或输入文字</h2>
          <p>目标是倒计时 30 秒。试试两种说法，再删掉时长，看解析器如何处理。</p>
          <div class="lab-row">
            <button data-mic>开始录音</button>
            <button data-stop-mic hidden class="secondary">取消录音或识别</button>
          </div>
          <p class="lab-note">点击后才请求麦克风。录音只发送到本机语音接口，不写入实验记录。</p>
          <p data-mic-status role="status"></p>
          <div class="lab-row">${['30 秒', '半分钟', '缺时长'].map((label, i) =>
            `<button class="secondary" data-phrase="${i}">文字 · ${label}</button>`).join('')}</div>
          <p data-origin class="lab-note"></p>
          <label>交给解析器的文字<textarea rows="2" maxlength="500" data-command>${samples[0]}</textarea></label>
          <button data-parse>解析动作</button>
        </section>
        <section class="lab-card">
          <h2>2　核对后再执行</h2>
          <div data-intent class="lab-result" role="status">等你解析指令。</div>
          <p class="media-clock" data-clock>00:00</p>
          <div class="lab-row">
            <button data-execute disabled>确认启动</button>
            <button data-stop-timer class="secondary" disabled>停止计时</button>
          </div>
          <p>比较你原本说的话、机器转写的原文和解析出的秒数。秒数正确但还没确认时，计时器不会启动。</p>
        </section>
      </div>
      <section class="lab-card">
        <h2>3　定位差异</h2>
        <div data-log></div>
        <p>比较输入途径、转写、解析和执行。使用文字时只能评价解析和执行环节。</p>
        ${exportButton}
      </section>`;
    const timer = new core.Timer(), rows = [];
    const mic = $('[data-mic]'), cancel = $('[data-stop-mic]'), command = $('[data-command]');
    const start = $('[data-execute]'), stop = $('[data-stop-timer]'), parse = $('[data-parse]');
    let transcript = null, current = null, interval;
    function source() {
      if (!transcript) return '文字备用 · 没有测试语音识别';
      return `${transcript.model} 转写原文「${transcript.text}」${command.value !== transcript.text ? ' · 已人工改字' : ''}`;
    }
    function describe(row) {
      return [row.source, '输入「' + row.text + '」', row.intent, row.action].join(' → ');
    }
    function displayRows() {
      $('[data-log]').innerHTML = rows.map(row => `<p>${esc(describe(row))}</p>`).join('');
    }
    function stopTimer() {
      clearInterval(interval);
      if (current && timer.state !== 'idle') {
        current.action = timer.state === 'done' ? '计时结束' : '曾启动，已停止';
        displayRows();
      }
      timer.cancel();
      $('[data-clock]').textContent = '00:00';
      stop.disabled = true;
    }
    function reset() {
      stopTimer();
      current = null;
      start.disabled = true;
      $('[data-origin]').textContent = source();
      $('[data-intent]').textContent = '等待解析当前文字。';
    }
    const recorder = new window.CourseRecorder(({phase, message}) => {
      if (signal.aborted) return;
      $('[data-mic-status]').textContent = message;
      mic.textContent = phase === 'recording' ? '说完了，识别文字' : '开始录音';
      mic.disabled = phase === 'starting' || phase === 'recognizing';
      cancel.hidden = phase === 'idle';
      parse.disabled = command.disabled = phase !== 'idle';
    }, result => {
      if (signal.aborted) return;
      transcript = result;
      command.value = result.text;
      reset();
    });
    mic.onclick = () => {
      if (recorder.phase === 'recording') return recorder.finish();
      if (transcript) command.value = '';
      transcript = null;
      reset();
      recorder.start();
    };
    cancel.onclick = () => recorder.cancel();
    for (const button of root.querySelectorAll('[data-phrase]')) button.onclick = () => {
      if (recorder.phase !== 'idle') recorder.cancel();
      transcript = null;
      command.value = samples[button.dataset.phrase];
      reset();
    };
    command.oninput = reset;
    parse.onclick = () => {
      reset();
      const parsed = core.parse(command.value);
      const canStart = parsed.type === 'timer' && parsed.action === 'start';
      const intent = canStart ? `拟启动倒计时 ${parsed.seconds} 秒` : parsed.message || '这句话没有给出可执行的计时指令。';
      current = {text: command.value, source: source(), intent, seconds: parsed.seconds, action: '未启动'};
      rows.push(current);
      $('[data-intent]').textContent = intent;
      start.disabled = !canStart;
      displayRows();
    };
    function tick() {
      if (timer.tick()) return stopTimer();
      const secs = Math.ceil(timer.left()/1000);
      $('[data-clock]').textContent = [Math.floor(secs/60),secs%60].map(n => String(n).padStart(2,'0')).join(':');
    }
    start.onclick = () => {
      if (!current?.seconds) return;
      timer.start(current.seconds);
      current.action = '已启动';
      start.disabled = true;
      stop.disabled = false;
      tick();
      interval = setInterval(tick, 200);
      displayRows();
    };
    stop.onclick = stopTimer;
    function leave() {
      if (recorder.phase !== 'idle') recorder.cancel('已停止录音。仍可用文字参加实验。');
      stopTimer();
    }
    signal.addEventListener('abort', leave, {once: true});
    window.addEventListener('pagehide', leave, {signal});
    document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); }, {signal});
    reset();
    exportNotes(root, '指令解析与执行', () => rows.map(describe));
  }
  register(28, voiceLab);
})();
