'use strict';
(() => {
  const prompts = [
    ['红苹果', 'a photo of a single red apple on a wooden table, soft daylight, close up'],
    ['蓝色茶壶', 'a photo of a single blue teapot on a wooden table, soft daylight, close up'],
    ['湖上帆船', 'a watercolor painting of a white sailboat on a blue lake, distant mountains']
  ];
  function text(tag, content) {
    const el = document.createElement(tag);
    el.textContent = content;
    return el;
  }

  // Standalone on the experience page, or mounted by a lesson with an abort signal.
  function mount(root, {mode = 0, signal} = {}) {
    const compare = mode === 31;
    const compose = mode === 30;
    const inClass = compare || compose;
    const instructions = compare
      ? '先生成基准图 A。再固定模型和其余参数，只改变描述或随机种子中的一项。记录你预测会改变的细节。'
      : '先指定主体、场景和画面风格。看过第一张后，找一个没画对的细节，只修改相关的词再试一次。';
    root.innerHTML = `<div class="pl-lab">
      <div class="pl-work">
        <form class="pl-form">
          ${inClass ? '' : `<h2>你想画什么？</h2><p>${instructions}</p>`}
          <div class="pl-examples" aria-label="填入示例描述"></div>
          <label>发给模型的描述
            <textarea name="prompt" maxlength="320" rows="4" required></textarea>
          </label>
          <p class="pl-muted pl-meaning"></p>
          ${compare ? '<label>第二次只改<select name="factor"><option value="seed">随机种子</option><option value="prompt">描述</option></select></label>' : ''}
          <label>随机种子<input type="number" name="seed" value="42" min="0" max="2147483647" required></label>
          <div class="pl-actions">
            <button type="submit">生成图片 A</button>
            <button type="button" class="pl-reset" hidden>重新开始对照</button>
          </div>
          <p class="pl-message" role="status" aria-live="polite"></p>
          <details><summary>随机种子是什么？</summary><p>种子决定初始噪声，就像作画时的起稿。同一种子便于对比，但设备和推理版本改变也会影响画面。</p></details>
          <div class="pl-service" role="status">正在检查本机服务…</div>
        </form>
        <section class="pl-view" aria-label="本次生成记录">
          <div class="pl-empty">
            <strong>图片将在这里显示</strong>
          </div>
          <label class="pl-swipe" hidden>拖动分界线，对齐同一位置看变化（左 A，右 B）
            <input type="range" min="0" max="100" value="50">
          </label>
          <div class="pl-gallery"></div>
          <p class="pl-diff" hidden></p>
          <div class="pl-check" hidden>
            <label>${compare ? '你观察到的差异和不确定性' : '图里哪些细节符合描述？下一次想怎样改？'}
              <textarea rows="3" maxlength="1000" placeholder="对照描述和实际画面，写出具体证据。"></textarea>
            </label>
            <button type="button">下载实验记录</button>
            <p class="pl-muted">记录包含实际描述、参数和你的观察。图片单独保存，关闭页面前请下载。</p>
          </div>
        </section>
      </div></div>`;
    const get = selector => root.querySelector(selector);
    const form = get('form');
    const {prompt, seed, factor} = form.elements;
    const submit = get('[type=submit]');
    const reset = get('.pl-reset');
    const status = get('.pl-message');
    const service = get('.pl-service');
    const examples = get('.pl-examples');
    const gallery = get('.pl-gallery');
    const notes = get('.pl-check textarea');
    const diff = get('.pl-diff');
    let records = [];
    let busy = false;
    let timer = 0;
    let controller;
    function meaning() {
      const index = prompts.findIndex(([, value]) => value === prompt.value.trim());
      get('.pl-meaning').textContent = ['木桌上的一个红苹果，柔和日光，近景。','木桌上的一把蓝色茶壶，柔和日光，近景。','水彩画：蓝色湖面上有白帆，远处是群山。'][index] ||
        '模型更擅长英文。描述中请勿填写个人信息。';
    }
    prompt.value = prompts[0][1];
    prompt.oninput = meaning;
    meaning();
    for (const [label, description] of prompts) {
      const btn = text('button', label);
      btn.type = 'button';
      btn.onclick = () => { prompt.value = description; meaning(); prompt.focus(); };
      examples.append(btn);
    }
    function updateControls() {
      meaning();
      const fixed = compare && records.length;
      prompt.readOnly = !!fixed && factor.value === 'seed';
      seed.readOnly = !!fixed && factor.value === 'prompt';
      prompt.disabled = seed.disabled = busy;
      if (compare) factor.disabled = busy;
      for (const btn of examples.children) btn.disabled = busy || prompt.readOnly;
      reset.hidden = !records.length;
      reset.disabled = busy;
      submit.disabled = busy;
      submit.textContent = busy ? '正在生成…' : records.length ? '生成图片 B' : '生成图片 A';
      form.setAttribute('aria-busy', String(busy));
    }
    function setFactor() {
      if (!compare || !records.length) return;
      const a = records[0];
      if (factor.value === 'seed') {
        prompt.value = a.prompt;
        seed.value = (a.seed + 1) % 2147483648;
      } else {
        seed.value = a.seed;
        prompt.value = a.prompt;
      }
      updateControls();
      if (inClass) window.Studio.hint(root, factor.value === 'seed' ? '种子已自动更换。直接生成 B，画面会有哪些变化？' :
        '种子已固定。只改描述中的一个词，再生成 B。');
    }
    if (factor) factor.onchange = setFactor;
    function message(content, error = false) {
      status.classList.toggle('pl-error', error);
      status.textContent = content;
    }
    const offline = '当前没有连接生图接口。请在本机启动带生图依赖的网站，再试一次。';
    fetch('/api/image-lab/status', {signal}).then(async response => {
      if (!response.ok) throw new Error();
      const info = await response.json();
      if (signal?.aborted || busy || records.length) return;
      service.textContent = info.configured
        ? info.model + ' · ' + info.width + ' × ' + info.height + ' · ' + info.steps + ' 步，首次生成需要载入模型。'
        : info.detail;
    }).catch(() => { if (!signal?.aborted && !busy && !records.length) service.textContent = offline; });
    function download(name, url) {
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
    }
    get('.pl-check button').onclick = () => {
      const entries = records.map(({image, ...info}) => info);
      const data = JSON.stringify({images:entries, observation:notes.value}, null, 2);
      const url = URL.createObjectURL(new Blob([data], {type:'application/json'}));
      download('图像实验记录.json', url);
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    };
    function showRecords() {
      if (inClass) window.Studio.hint(root, !records.length ? '' : records.length === 2 ?
        '拖动分界线看同一位置，左边是 A，右边是 B。' :
        compare ? '种子已自动更换。直接生成 B，画面会有哪些变化？' :
        '只改一个细节，例如把 red 换成 green。再生成图片 B。');
      gallery.replaceChildren();
      const swipe = get('.pl-swipe');
      swipe.hidden = !(compose || compare) || records.length !== 2 ||
        records[0].width !== records[1].width || records[0].height !== records[1].height;
      gallery.classList.toggle('pl-overlay', !swipe.hidden);
      const split = swipe.querySelector('input');
      split.value = 50;
      split.oninput = () => gallery.style.setProperty('--split', split.value + '%');
      split.oninput();
      get('.pl-empty').hidden = !!records.length;
      get('.pl-check').hidden = !records.length;
      diff.hidden = records.length < 2;
      for (const [i, info] of records.entries()) {
        const name = i === 0 ? 'A' : 'B';
        const card = document.createElement('figure');
        const img = new Image();
        img.alt = '本次生成的图 ' + name + '，描述为 ' + info.prompt;
        img.src = info.image;
        const save = text('button', '下载 ' + name + ' · PNG');
        save.type = 'button';
        save.onclick = () => download(name + '-' + info.seed + '.png', info.image);
        const caption = text('figcaption', name + '　' + info.prompt);
        const stats = text('p', `种子 ${info.seed} · ${info.seconds} 秒 · ${info.width} × ${info.height}`);
        const model = text('small', `${info.model} · ${info.device} · ${info.scheduler} · ${info.steps} 步 · 引导系数 ${info.guidance}`);
        card.append(img, caption, stats, model, save);
        gallery.append(card);
      }
      if (records.length === 2) {
        const [a, b] = records;
        const other = ['model','device','scheduler','steps','guidance','width','height'].filter(k => a[k] !== b[k]);
        const changed = [a.prompt !== b.prompt && '描述', a.seed !== b.seed && '随机种子'].filter(Boolean);
        const setting = other.length ? '模型或其他运行参数发生变化，不能作单变量判断。请重新开始。'
          : changed.length ? '两次改变了' + changed.join('和') + '。其余列出的设置相同。'
          : '两次列出的设置相同。';
        diff.textContent = setting + (a.sha256 === b.sha256 ? '两个 PNG 的文件内容相同。'
          : '两个 PNG 的文件内容不同。请对照实际画面，不能仅凭两张图推断普遍规律。');
      }
    }
    reset.onclick = () => {
      if (busy) return;
      if (!window.confirm('重新开始会清空这两张图和实验记录，继续吗？')) return;
      records = [];
      notes.value = '';
      showRecords();
      updateControls();
      message('已清空结果，保留当前输入。');
    };
    function abort() {
      controller?.abort();
      clearInterval(timer);
    }
    signal?.addEventListener('abort', abort, {once:true});
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy || signal?.aborted) return;
      const data = {prompt:prompt.value.trim(), seed:Number(seed.value)};
      if (!data.prompt) return message('请写下你想生成的画面。', true);
      const a = records[0];
      if (a && compare && (data.prompt !== a.prompt) === (data.seed !== a.seed)) {
        return message('请按选定的条件改变一项，其他设置与 A 保持一致。', true);
      }
      if (a && compose && a.prompt === data.prompt) {
        return message('请修改描述后再生成第二张，留意想改善的细节。', true);
      }
      busy = true;
      controller = new AbortController();
      updateControls();
      const started = performance.now();
      const generating = () => {
        const seconds = Math.floor((performance.now() - started) / 1000);
        message('本机正在生成' + (a ? ' B' : ' A') + '，已等待 ' + seconds + ' 秒。' +
          (records.length ? '当前显示的是之前的结果。' : '第一次可能需要加载模型。'));
      };
      generating();
      timer = setInterval(generating, 1000);
      const timeout = setTimeout(() => controller.abort(), 300000);
      try {
        const response = await fetch('/api/image-lab/generate', {
          method:'POST', signal:controller.signal,
          headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
        });
        const info = await response.json().catch(() => null);
        if (!response.ok) throw new Error(info?.detail || offline);
        if (!info || info.prompt !== data.prompt || info.seed !== data.seed ||
          !info.image?.startsWith('data:image/png;base64,') || !info.model || !info.sha256) {
          throw new Error('服务器没有返回和本次输入匹配的图片。');
        }
        const img = new Image();
        img.src = info.image;
        await img.decode().catch(() => { throw new Error('图片数据损坏。'); });
        if (signal?.aborted) return;
        records = a ? [a, info] : [info];
        service.textContent = '本机模型 · ' + info.model;
        showRecords();
        if (!a) setFactor();
        message(a ? '已生成 B。请对照下方记录。' : '已生成 A。' +
          (compare ? '试着只改变一项，再生成 B。' : '修改描述后再生成一张。'));
      } catch (error) {
        if (signal?.aborted) return;
        const reason = error.name === 'AbortError' ? '等待超时，后台可能仍在运行。' :
          error instanceof TypeError ? offline : error.message;
        message(reason + (records.length ? ' 旧图仍保留。' : '') + ' 可保留输入重试。', true);
      } finally {
        clearTimeout(timeout);
        clearInterval(timer);
        busy = false;
        if (!signal?.aborted) {
          updateControls();
          if (status.classList.contains('pl-error')) submit.textContent = '保留输入重试';
        }
      }
    };
    updateControls();
  }

  window.PromptLab = {mount};
  const page = document.getElementById('promptLab');
  if (page) mount(page);
})();
