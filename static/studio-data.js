// Local, reproducible classification activities. No camera, uploads or model files.
(() => {
  'use strict';

  const {register} = window.Studio;
  const $ = (root, id) => root.querySelector('#sd-' + id);
  const escape = text => String(text).replace(/[&<>"']/g, c =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
  const pct = n => n == null ? '无分母' : Number((100 * n).toFixed(1)) + '%';
  const name = y => y ? '竖纹' : '横纹';
  const modes = {color:'颜色', edge:'方向'};
  const option = (value, label, active) =>
    `<option value="${value}" ${value === active ? 'selected' : ''}>${label}</option>`;
  const table = (titles, rows) => `<div class="sd-scroll"><table><thead><tr>${
    titles.map(title => `<th>${title}</th>`).join('')
  }</tr></thead><tbody>${rows.map(row =>
    '<tr>' + row.map(x => `<td>${x}</td>`).join('') + '</tr>'
  ).join('')}</tbody></table></div>`;

  function downloadCard(file, title, content) {
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
      <style>body{max-width:960px;margin:2em auto;padding:1em;font:16px/1.7 system-ui;color:#292347;overflow-wrap:anywhere}
      .sd-set{display:flex;gap:1em;flex-wrap:wrap;text-align:center}img{display:block;margin:auto}b{color:#b23629}</style>
      <h1>${title}</h1>${content}</html>`;
    const link = document.createElement('a');
    link.download = file + '.html';
    link.href = URL.createObjectURL(new Blob([html], {type:'text/html;charset=utf-8'}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  // Angle from vertical. Read features from pixels, without passing the label to the learner.
  function renderImage(id, angle, blue, random) {
    const size = 48;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    const pixels = img.data;
    const theta = angle * Math.PI / 180;
    const width = 7 + random() * 5;
    const phase = random() * width;
    const ink = blue ? [58, 82, 205] : [214, 119, 45];
    let color = 0, gx = 0, gy = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const proj = x * Math.cos(theta) + y * Math.sin(theta);
        const rgb = Math.sin(2 * Math.PI * (proj + phase) / width) > 0 ? ink : [241, 241, 241];
        const noise = Math.floor(random() * 15) - 7;
        for (let c = 0; c < 3; c++) pixels[i + c] = rgb[c] + noise;
        pixels[i + 3] = 255;
        color += pixels[i + 2] - pixels[i];
        if (x) gx += Math.abs(pixels[i + 1] - pixels[i - 3]);
        if (y) gy += Math.abs(pixels[i + 1] - pixels[i + 1 - size * 4]);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {id, src:canvas.toDataURL(), y:angle === 45 ? null : Number(angle < 45),
      color:color / (size * size * 100), edge:(gx - gy) / (gx + gy || 1)};
  }

  function rng(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  // T is the only training pool. V (selection), E (final) and W (peer review)
  // have disjoint seeds and different rates of the swapped colour association.
  function samples(seed, pool) {
    const offset = {T:0, V:20, E:40, W:60}[pool];
    return Array.from({length:pool === 'T' ? 12 : 6}, (_, i) => {
      const random = rng(seed * 100 + offset + i);
      random(); // Advance once to spread the initial angles of successive seeds.
      const vertical = i % 2 === 0;
      const tilt = 2 + Math.floor(random() * 28);
      const swap = i < {T:0, V:3, E:2, W:4}[pool];
      return renderImage(pool + String(i + 1).padStart(2, '0'),
        vertical ? tilt : 90 - tilt, vertical !== swap, random);
    });
  }

  const trainSet = p => samples(p.seed, 'T').flatMap((img, i) =>
    p.labels[i] === -1 ? [] : [{...img, y:p.labels[i]}]);
  const photo = img => `<img src="${img.src}" alt="条纹样本 ${img.id}" width="76" height="76">`;
  const sigmoid = x => 1 / (1 + Math.exp(-x));
  const predict = (m, img) => sigmoid(m.weight * img[m.mode] + m.bias);
  const judge = (m, img) => Number(predict(m, img) >= 0.5);
  const correct = (m, imgs) => imgs.filter(img => judge(m, img) === img.y).length;
  const describe = m => `${m.id} · ${modes[m.mode]} · ${m.steps} 轮`;

  // Fit a one-feature logistic classifier, updating both weight and intercept.
  function train(p, mode, steps) {
    const previous = p.models.find(m => m.mode === mode && m.steps === steps);
    if (previous) return previous;
    const imgs = trainSet(p);
    const m = {id:`S${p.seed}-M${p.models.length + 1}`, mode, steps, weight:0, bias:0};
    const n = imgs.length;
    for (let step = 0; step < steps; step++) {
      let dw = 0, db = 0;
      for (const img of imgs) {
        const error = predict(m, img) - img.y;
        dw += error * img[mode];
        db += error;
      }
      m.weight -= 0.5 * dw / n;
      m.bias -= 0.5 * db / n;
    }
    m.loss = -imgs.reduce((sum, img) => {
      const score = predict(m, img);
      return sum + Math.log(img.y ? score : 1 - score);
    }, 0) / n;
    p.models.push(m);
    return m;
  }

  const key = 'shengshi.studio.stripes.v1';
  let state = {projects:{}}, temporary = false;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.projects) {
      for (const project of Object.values(saved.projects)) {
        if (validProject(project)) state.projects[project.seed] = project;
      }
      state.active = state.projects[saved.active]?.seed ?? Object.values(state.projects)[0]?.seed;
    }
  } catch { temporary = true; }

  function validProject(p) {
    if (!p || !Number.isInteger(p.seed) || p.seed < 1 || p.seed > 9999 ||
        !Array.isArray(p.labels) || p.labels.length !== 12 ||
        !p.labels.every((v, i) => v === -1 || v === 1 - i % 2) ||
        [0, 1].some(y => p.labels.filter(v => v === y).length < 4)) return false;
    const valid = (m, i) => m && m.id === `S${p.seed}-M${i + 1}` &&
      ['edge','color'].includes(m.mode) && [20,60,160].includes(m.steps) &&
      [m.weight, m.bias, m.loss].every(Number.isFinite) &&
      (!m.probe || (Number.isInteger(m.probe.angle) && [0,1].includes(m.probe.ink)));
    if (!Array.isArray(p.models) || !p.models.every(valid)) return false;
    const exists = id => p.models.some(m => m.id === id);
    return (!p.models.length || exists(p.selected)) && (!p.work || exists(p.work.model)) &&
      (!p.trial || (exists(p.trial.first) && exists(p.trial.second) &&
        (!p.trial.choice || [p.trial.first, p.trial.second].includes(p.trial.choice))));
  }

  function save(root) {
    try {
      localStorage.setItem(key, JSON.stringify(state));
      temporary = false;
    } catch { temporary = true; }
    if ($(root, 'warning')) $(root, 'warning').hidden = !temporary;
  }

  const tally = labels => `竖纹 ${labels.filter(y => y === 1).length} 张 · 横纹 ${
    labels.filter(y => y === 0).length} 张 · 剔除 ${labels.filter(y => y === -1).length} 张`;
  const projectTitle = p => `S${p.seed} · ${tally(p.labels)}`;
  const currentModel = (p, id) => p.models.find(m => m.id === id);
  const modelSelect = (p, id) => `<label>重开已训练的模型<select id="sd-model">${
    p.models.map(m => option(m.id, describe(m), id)).join('')
  }</select></label>`;

  function open(root, activity, render) {
    function refresh() { open(root, activity, render); }
    const projects = Object.values(state.projects);
    const p = state.projects[state.active];
    root.innerHTML = `<div class="sd-body">
      <p class="lab-warn" id="sd-warning" ${temporary ? '' : 'hidden'}>浏览器无法存储，当前更改在刷新后会丢失。请先导出记录。</p>
      ${p ? `<div class="lab-row sd-project">
        <label>本机数据集 <select id="sd-project">${projects.map(project =>
          option(project.seed, projectTitle(project), p.seed)).join('')}</select></label>
        ${activity === 13 ? '<button class="secondary" id="sd-new">采集新一组</button>' : '<a href="#13">检查数据</a>'}
      </div>` : ''}
      <div id="sd-main"></div></div>`;
    const main = $(root, 'main');
    if (p) {
      $(root, 'project').onchange = event => {
        state.active = +event.target.value;
        save(root);
        refresh();
      };
      if (activity === 13) $(root, 'new').onclick = () => collect(main, refresh);
    }
    if (activity === 13 || (p && (activity === 14 || p.models.length))) {
      render(main, p, refresh);
      return;
    }
    const needsModel = activity !== 14;
    main.innerHTML = `<section class="lab-card"><h2>先准备${needsModel ? '训练结果' : '训练集'}</h2>
      <p>${p ? '这组样本还没训练过。' : '本机还没有数据集。'}可以自己完成前置步骤，也可以先跑一次示例。</p>
      <div class="lab-row"><a href="#${p ? 14 : 13}">去${p ? '训练' : '采集与标注'}</a>
      <button id="sd-example">${p ? '用这组数据' : '载入已标注的 S17'}${needsModel ? '并训练颜色模型' : ''}</button></div>
    </section>`;
    $(root, 'example').onclick = () => {
      const project = p || {seed:17, labels:samples(17, 'T').map(img => img.y), models:[]};
      if (needsModel) project.selected = train(project, 'color', 60).id;
      state.active = project.seed;
      state.projects[project.seed] = project;
      save(root);
      refresh();
    };
  }

  function collect(main, refresh) {
    let seed = 17;
    while (state.projects[seed]) seed++;
    main.innerHTML = `<section class="lab-card"><h2>收集条纹小图</h2>
      <p>这是程序原创的 48 × 48 像素图。用同一组号，另一台电脑能生成同样的样本。按条纹更接近竖直还是水平标注，忽略颜色。</p>
      <div class="lab-row"><label>组号 <input id="sd-seed" type="number" min="1" max="9999" value="${seed}" required></label>
        <label><input id="sd-manual" type="checkbox"> 全部自行标注</label>
        <button id="sd-collect">采集 12 张</button></div>
      <p class="lab-note">每组另留 6 张验证图 V、6 张最终测试图 E 和 6 张作品复查图 W。每张图单独生成宽度、角度、位置与噪声，只有 T 组参与训练。</p>
      <div id="sd-draft"></div>
    </section>`;
    const input = $(main, 'seed');
    const draft = $(main, 'draft');
    const manual = $(main, 'manual');
    input.oninput = manual.onchange = () => { draft.innerHTML = ''; };
    $(main, 'collect').onclick = () => {
      if (!input.reportValidity()) return;
      seed = input.valueAsNumber;
      if (state.projects[seed]) {
        state.active = seed;
        save(main.parentElement);
        refresh();
        return;
      }
      const images = samples(seed, 'T');
      const labels = images.map(img => img.y);
      labels[2] = 0;
      labels[6] = null;
      if (manual.checked) labels.fill(null);
      const task = manual.checked ? '逐张标注图片。' : '检查初始标签。有一张漏标，一张错标。';
      draft.innerHTML = `<p>S${seed} · ${task}还可以剔除样本，每类至少保留 4 张。</p>
        <div class="sd-set">${images.map((img, i) =>
          `<label>${img.id}${photo(img)}<select aria-label="${img.id} 标签" data-index="${i}">${
            [['','未标注'],[1,'竖纹'],[0,'横纹'],[-1,'剔除']].map(([v, label]) => option(v, label, labels[i] ?? '')).join('')
          }</select></label>`).join('')}</div>
        <p id="sd-count"></p><div class="lab-row"><button class="secondary" id="sd-check">核对标签</button>
        <button id="sd-save" disabled>保存并锁定数据集</button></div><p id="sd-feedback" aria-live="polite"></p>`;
      const count = $(main, 'count'), feedback = $(main, 'feedback'), saveBtn = $(main, 'save');
      count.textContent = tally(labels);
      draft.onchange = e => {
        labels[e.target.dataset.index] = e.target.value === '' ? null : +e.target.value;
        count.textContent = tally(labels);
        feedback.textContent = '标签已改动，请再次核对。';
        saveBtn.disabled = true;
      };
      $(main, 'check').onclick = () => {
        const issues = images.flatMap((img, i) => labels[i] === null ? [img.id + ' 漏标'] :
          labels[i] !== -1 && labels[i] !== img.y ? [img.id + ' 和生成方向不符'] : []);
        if ([0, 1].some(y => labels.filter(v => v === y).length < 4)) issues.push('每类至少 4 张');
        feedback.textContent = issues.length ? issues.join('，') + '。错标会让模型把正确图案学成另一类。' : '核对通过。保存后保持样本和标签不变，方便复验。';
        saveBtn.disabled = issues.length > 0;
      };
      saveBtn.onclick = () => {
        state.projects[seed] = {seed, labels, models:[]};
        state.active = seed;
        save(main.parentElement);
        refresh();
      };
    };
  }

  register(13, (root, signal) => open(root, 13, (main, p, refresh) => {
    if (!p) return collect(main, refresh);
    const images = samples(p.seed, 'T');
    main.innerHTML = `<section class="lab-card"><h2>S${p.seed} 已核对 · ${tally(p.labels)}</h2>
      <p>所有竖纹都是蓝色，所有横纹都是橙色。遇到蓝色横纹会怎样？用新图试一试。</p>
      <div class="sd-set">${images.map((img, i) =>
        `<div>${img.id}${photo(img)}${p.labels[i] === -1 ? '已剔除' : name(p.labels[i])}</div>`).join('')}</div>
      <p class="lab-note">只有保留的 T 图参与训练。V 验证、E 最终测试、W 作品复查各有 6 张独立生成的新图。把组号和剔除的编号告诉同学，就能在另一台电脑重建数据集。</p>
      <div class="lab-row"><a href="#14">用这组图训练 →</a>
        <button id="sd-album" class="secondary">下载训练与验证图册</button></div></section>`;
    $(root, 'album').onclick = () => {
      const group = (imgs, labels) => `<div class="sd-set">${imgs.map((img, i) =>
        `<div>${img.id}${photo(img)}${labels?.[i] === -1 ? '已剔除' : name(img.y)}</div>`).join('')}</div>`;
      downloadCard('S' + p.seed, '条纹图册 S' + p.seed,
        `<p>在「建立条纹图像数据集」中输入组号 ${p.seed}，按条纹接近竖直还是水平标注。按下方记录剔除图片，核对后保存。小图均由程序生成。</p>
        <h2>训练集 · ${tally(p.labels)}</h2>${group(images, p.labels)}
        <h2>验证集 · 只用于选择模型</h2>${group(samples(p.seed, 'V'))}
        <p>留意与训练集配色相反的图。请勿把验证图加入训练，另有 E 最终测试和 W 作品复查各 6 张独立样本。</p>`);
    };
  }));

  register(14, (root, signal) => open(root, 14, (main, p, refresh) => {
    const m = currentModel(p, p.selected);
    const imgs = trainSet(p);
    main.innerHTML = `<div class="lab-grid"><section class="lab-card">
      <h2>从 ${imgs.length} 张 T 图学习</h2>
      <p>每张图只提取一种特征。颜色看蓝与红的平均差，方向看横向和纵向像素变化的差异。训练时根据标签反复调整权重和偏置，让预测误差变小。</p>
      <div class="lab-row"><label>特征<select id="sd-mode">${Object.entries(modes).map(([v, label]) =>
        option(v, label, m?.mode)).join('')}</select></label>
      <label>训练轮数<select id="sd-steps">${[20,60,160].map(v => option(v, v, m?.steps ?? 60)).join('')}</select></label>
      <button id="sd-train">训练并保存</button></div>
      <p class="lab-note">按组号和训练设置自动保存。相同设置会重开已有模型。</p>
      ${m ? `${modelSelect(p, m.id)}
        <div class="lab-result"><strong>训练集答对 ${correct(m, imgs)} / ${imgs.length}</strong>
        <p>平均损失 0.693 → ${m.loss.toFixed(3)}，越小越贴近已知标签。</p>
        <p>权重 ${m.weight.toFixed(3)}，偏置 ${m.bias.toFixed(3)}。用特征乘权重再加偏置，经 S 形函数转成 0 到 1 的竖纹分数。</p></div>
        <div class="lab-row"><a href="#15">对照验证 →</a><a href="#34">制作作品卡 →</a></div>` : ''}
    </section><section class="lab-card"><h2>试一张训练集外的新图</h2>
      <p>先试蓝色横纹，再保持角度只改颜色。也可以把角度调到接近 45°，看看哪种模型犹豫了。</p>
      <div id="sd-probe"></div></section></div>`;
    $(root, 'train').onclick = () => {
      p.selected = train(p, $(root, 'mode').value, +$(root, 'steps').value).id;
      save(root);
      refresh();
    };
    if (!m) {
      $(root, 'probe').innerHTML = '<p class="lab-note">先训练并保存模型，就能开始预测。</p>';
      return;
    }
    $(root, 'model').onchange = e => { p.selected = e.target.value; save(root); refresh(); };
    $(root, 'probe').innerHTML = `<div class="lab-row"><label>颜色<select id="sd-ink">${
      option(1, '蓝', m.probe?.ink ?? 1) + option(0, '橙', m.probe?.ink)
    }</select></label><label>偏离竖直 <output id="sd-deg"></output>
    <input type="range" min="0" max="90" id="sd-angle" value="${m.probe?.angle ?? 90}"></label></div>
    <div class="lab-row"><div id="sd-img"></div><button id="sd-predict">用 ${m.id} 预测</button></div>
    <div id="sd-answer" aria-live="polite"></div>
    <label>我的改进实验<textarea id="sd-plan" rows="2" maxlength="500" placeholder="保留轮数，改用……特征，再用……图检查……">${
      escape(m.probe?.plan || '')}</textarea></label>
    <button class="secondary" id="sd-remember" disabled>记录预测与计划</button><span role="status" id="sd-saved"></span>`;
    const angle = $(root, 'angle'), ink = $(root, 'ink');
    const remember = $(root, 'remember');
    let img;
    function preview() {
      img = renderImage('D', +angle.value, +ink.value, rng(p.seed * 100 + 80));
      $(root, 'deg').textContent = angle.value + '°';
      $(root, 'img').innerHTML = photo(img);
      $(root, 'answer').innerHTML = '';
      $(root, 'saved').textContent = '';
      remember.disabled = true;
    }
    function run() {
      const score = predict(m, img);
      const pred = judge(m, img);
      const result = img.y === null ? '45° 是人为分类边界，没有唯一答案。' :
        `实际为${name(img.y)}，${pred === img.y ? '预测正确。' : '发生误判。'}`;
      $(root, 'answer').innerHTML = `<p class="lab-result">竖纹分数 ${pct(score)}，预测为${name(pred)}。${result}
        分数达到 50% 判竖纹，越接近 50% 越难区分。</p>
        <details><summary>复算这次预测</summary>
          <p>${m.mode === 'color' ? '颜色特征取每个像素蓝色减红色的平均值，再除以 100。' :
          '把绿色通道相邻像素的绝对差分别沿横向、纵向加总，记为 X、Y。方向特征为 (X − Y) ÷ (X + Y)。'}</p>
          <p>z ≈ ${img[m.mode].toFixed(3)} × ${m.weight.toFixed(3)} + (${m.bias.toFixed(3)})。
          竖纹分数 = 1 ÷ (1 + e<sup>−z</sup>)，其中 e 约为 2.718。</p>
        </details>`;
      remember.disabled = false;
    }
    angle.oninput = ink.onchange = preview;
    $(root, 'predict').onclick = run;
    remember.onclick = () => {
      m.probe = {angle:+angle.value, ink:+ink.value, plan:$(root, 'plan').value};
      save(root);
      $(root, 'saved').textContent = ' 已记录到 ' + m.id;
    };
    preview();
    if (m.probe) run();
  }));

  function evidence(m, imgs) {
    return `<h3>${describe(m)} · 答对 ${correct(m, imgs)} / ${imgs.length}</h3>
      <div class="sd-set">${imgs.map(img => `<div>${img.id}${photo(img)}
        实际${name(img.y)}<br>预测${name(judge(m, img))}
        <br>竖纹 ${pct(predict(m, img))}
        <br>${judge(m, img) === img.y ? '✓ 正确' : '<b>× 错误</b>'}</div>`).join('')}</div>`;
  }

  const preparation = (p, m) => `${projectTitle(p)}。剔除 ${p.labels.flatMap((y, i) =>
    y === -1 ? ['T' + String(i + 1).padStart(2, '0')] : []).join('、') || '无'}。
    ${describe(m)}，权重 ${m.weight.toFixed(5)}，偏置 ${m.bias.toFixed(5)}。竖纹分数达到 50% 判竖纹。`;

  register(15, (root, signal) => open(root, 15, (main, p, refresh) => {
    const trial = p.trial;
    const baseline = currentModel(p, trial?.first ?? p.selected);
    const alternative = baseline.mode === 'color' ? 'edge' : 'color';
    main.innerHTML = `<section class="lab-card">
      <h2>只变一个条件</h2><p>从 ${describe(baseline)} 出发，同一批 T 图、同样轮数和学习率，只把特征改成${modes[alternative]}。用 V 选方案，最后才打开 E。</p>
      <div id="sd-trial"></div></section>`;
    const body = $(main, 'trial');
    if (!trial) {
      body.innerHTML = `<div class="lab-row">${modelSelect(p, baseline.id)}
        <button id="sd-compare">训练对照模型，打开 V 验证</button></div>`;
      $(root, 'model').onchange = e => { p.selected = e.target.value; save(root); refresh(); };
      $(root, 'compare').onclick = () => {
        p.trial = {first:baseline.id, second:train(p, alternative, baseline.steps).id};
        save(root);
        refresh();
      };
      return;
    }
    const other = currentModel(p, trial.second);
    const v = samples(p.seed, 'V');
    body.innerHTML = `<h2>V · 验证记录</h2>${evidence(baseline, v)}${evidence(other, v)}
      <div id="sd-decision"></div>`;
    const decision = $(main, 'decision');
    if (!trial.choice) {
      decision.innerHTML = `<form id="sd-choose"><label>根据验证结果选择<select id="sd-choice" required>
        <option value="">请选择模型</option>${[baseline, other].map(m => option(m.id, describe(m))).join('')}</select></label>
        <label>依据<textarea required maxlength="500" rows="2" id="sd-reason" placeholder="V 组各答对几张？哪一类图拉开了差距？"></textarea></label>
        <p class="lab-note">选择和依据将随本组锁定。看过 E 后若再调参，需要另取一组未见样本。</p>
        <button>锁定选择，打开 E 最终测试</button></form>`;
      $(root, 'choose').onsubmit = e => {
        e.preventDefault();
        const reason = $(root, 'reason').value.trim();
        if (!reason) return;
        trial.choice = $(root, 'choice').value;
        trial.reason = reason;
        save(root);
        refresh();
        $(root, 'decision').scrollIntoView({block:'center'});
      };
      return;
    }
    const chosen = currentModel(p, trial.choice);
    const test = samples(p.seed, 'E');
    decision.innerHTML = `<div class="lab-result"><b>已锁定 ${chosen.id}</b>
      <p>选择依据 · ${escape(trial.reason)}</p></div>
      <h2>E · 最终测试</h2>${evidence(chosen, test)}
      <p>选定模型在 V 答对 ${correct(chosen, v)}/6，在 E 答对 ${correct(chosen, test)}/6。样本很少，结果不能代表所有条纹图。</p>
      <a href="#34">用另外 6 张图制作作品卡 →</a>`;
  }));

  register(34, (root, signal) => open(root, 34, (main, p, refresh) => {
    const work = p.work;
    const m = currentModel(p, work?.model ?? p.trial?.choice ?? p.selected);
    main.innerHTML = `<section class="lab-card"><h2>条纹分类作品卡</h2>
      <p>W 组的 6 张图从未参加训练、验证或最终测试。锁定一个已有模型，用这组新图做独立复查。</p>
      <div id="sd-work"></div></section>`;
    const body = $(main, 'work');
    if (!work) {
      body.innerHTML = `<div class="lab-row">${modelSelect(p, m.id)}
        <button id="sd-open-work">锁定模型，预测 W 组</button></div>`;
      $(root, 'open-work').onclick = () => {
        p.work = {model:$(root, 'model').value, limit:'', use:''};
        save(root);
        refresh();
      };
      return;
    }
    const w = samples(p.seed, 'W');
    const record = `<p>${preparation(p, m)}</p>${evidence(m, w)}
      <p>复查方法 · 在「建立条纹图像数据集」采集同一组号，核对并按上面记录剔除图片。在「训练一个条纹分类器」用相同特征与轮数训练，核对权重和偏置，再到「展示我的分类作品」对照 W 编号、预测和分数。模型编号按本机训练顺序生成。</p>`;
    body.innerHTML = `${record}<form id="sd-share">
      <label>能用在哪里？引用图号说明<textarea id="sd-use" required maxlength="500" rows="2">${escape(work.use)}</textarea></label>
      <label>局限与下一步<textarea id="sd-limit" required maxlength="500" rows="2" placeholder="哪张图错了？即使全对，还有哪些情况没测过？">${escape(work.limit)}</textarea></label>
      <button>保存并下载离线作品卡</button> <span role="status" id="sd-saved"></span>
      <p class="lab-note">文件包含这组图、预测和你写的说明。可直接用浏览器打开，请勿填写个人信息。</p></form>`;
    $(root, 'share').onsubmit = e => {
      e.preventDefault();
      work.limit = $(root, 'limit').value.trim();
      work.use = $(root, 'use').value.trim();
      if (!work.limit || !work.use) return;
      save(root);
      $(root, 'saved').textContent = '已生成 ' + m.id + ' 作品卡';
      downloadCard(m.id, '条纹分类作品卡 ' + m.id,
        `${record}<h2>适用范围</h2><p>${escape(work.use)}</p>
        <h2>局限与下一步</h2><p>${escape(work.limit)}</p>`);
    };
  }));

  function slider(id, title, max, value, step = 1) {
    return `<label>${title} <output id="sd-${id}val">${value}</output>
      <input id="sd-${id}" type="range" min="0" max="${max}" step="${step}" value="${value}"></label>`;
  }

  function controls(root, ids, update) {
    function refresh() {
      const values = ids.map(id => {
        const v = +$(root, id).value;
        if ($(root, id + 'val')) $(root, id + 'val').textContent = v;
        return v;
      });
      update(...values);
    }
    ids.forEach(id => { $(root, id).oninput = refresh; });
    refresh();
  }

  register(16, (root, signal) => {
    const {thresholds, evaluate, groups} = window.MLMetricsCore;
    const threshold = (id, title, value) => `<label>${title} 拦截门槛<select id="sd-${id}">${
      thresholds.map(t => option(t, t, value)).join('')}</select></label>`;
    root.innerHTML = `<section class="lab-card"><h2>校园收件箱 · 同一批 100 条模拟消息</h2>
      <p>广告分数达到门槛就拦截。漏报让广告混进收件箱，误报让同学错过通知。每次错误会扣多少分？试着交换两种扣分。</p>
      <div class="lab-row">${threshold('a','A',0.5)}${threshold('b','B',0.7)}
        ${slider('miss','每次漏报扣',10,1)}${slider('false','每次误报扣',10,3)}</div>
      <div id="sd-results" aria-live="polite"></div>
      <p class="lab-note">准确率 =（正确拦截 + 正确放行）÷ 100。精确率 = 正确拦截 ÷ 所有拦截。召回率 = 正确拦截 ÷ 真实广告。没有拦截时精确率无定义。</p>
      <details><summary>核对 100 条原始记录</summary><div id="sd-raw"></div></details>
    </section>`;
    controls(root, ['a','b','miss','false'], (ta, tb, miss, falseAlarm) => {
      const a = evaluate(ta), b = evaluate(tb);
      const cost = r => r.fn * miss + r.fp * falseAlarm;
      const cheaper = cost(a) === cost(b) ? '总扣分相同' : (cost(a) < cost(b) ? 'A' : 'B') + ' 扣分较少';
      const inbox = (r, name) => `<figure><figcaption>${name} · 漏掉 ${r.fn} 条广告，误拦 ${r.fp} 条通知</figcaption>
        <div class="mail-map" aria-hidden="true">${r.rows.map(item =>
          `<span class="${item.group}" title="${item.id} · ${groups.find(g => g.key === item.group).label}">${item.group === 'fn' ? '漏' : item.group === 'fp' ? '误' : ''}</span>`).join('')}</div></figure>`;
      $(root, 'results').innerHTML = `<div class="lab-grid">${inbox(a,'A')}${inbox(b,'B')}</div>
        <p class="lab-note">每格是一条消息，两个方案按相同顺序排列。浅色格判断正确。调高门槛，找到从「误」变成正确、或从正确变成「漏」的位置。</p>` + table(
        ['方案','正确拦截','漏报','误报','正确放行','准确率','精确率','召回率','总扣分'],
        [a,b].map((r,i) => [i ? 'B' : 'A', r.tp, r.fn, r.fp, r.tn, pct(r.accuracy),
          pct(r.precision), pct(r.recall), `${r.fn}×${miss} + ${r.fp}×${falseAlarm} = ${cost(r)}`])) +
        `<p class="lab-result">${a.accuracy === b.accuracy ? '两方案准确率相同。' : '两方案准确率有差异。'}${cheaper}。${
          a.fp !== b.fp ? '想少漏广告与想少错过通知，会选同一方案吗？' : '试试比较 0.5 与 0.7。'
        }</p>`;
      const label = row => groups.find(g => g.key === row.group).label;
      $(root, 'raw').innerHTML = table(['编号','消息','实际','分数','A','B'],
        a.rows.map((row, i) => [row.id, row.text, row.y ? '广告' : '通知', row.p, label(row), label(b.rows[i])]));
    });
  });

  register(33, (root, signal) => {
    // Each pair represents [correct predictions, sample count].
    const original = [
      {id:'A', light:[81,90], dark:[3,10]},
      {id:'B', light:[19,20], dark:[32,80]}
    ];
    const overall = m => [m.light[0] + m.dark[0], m.light[1] + m.dark[1]];
    const rate = ([right, total]) => right / total;
    const score = pair => `${pair.join('/')}（${pct(rate(pair))}）`;
    root.innerHTML = `<section class="lab-card"><h2>给校园相册选识别模型</h2>
      <p>两队各带来 100 张照片的模拟成绩。A 答对 ${score(overall(original[0]))}，B 答对 ${score(overall(original[1]))}。先记下你的第一判断。</p>
      <div class="lab-row" id="sd-vote"><button>选 A</button><button>选 B</button><button class="secondary">暂时无法判断</button></div>
      <div id="sd-reveal"></div></section>`;
    $(root, 'vote').onclick = e => {
      if (!e.target.matches('button')) return;
      const vote = e.target.textContent;
      $(root, 'vote').hidden = true;
      $(root, 'reveal').innerHTML = `<p>初选 · ${vote}。现在看分组的答对数 / 样本数。</p>
        ${table(['模型','明亮照片','暗光照片','合计'], original.map(m =>
          [m.id, score(m.light), score(m.dark), score(overall(m))]))}
        <p>A 的暗光难例只占 10%，B 却有 80%。虽然 B 在两组中都更准，但它遇到的难题更多。下面让两边拿到相同比例的照片。</p>
        <h2>统一照片比例和计分方法</h2>
        <p>假设组内正确率不变，共 400 张。每错一次扣 1 分，另给需要额外算力的 B 每批加上固定开销。试着把开销从 25 调到 29。</p>
        <div class="lab-row">${slider('light','明亮照片数量',400,240,20)}${slider('fee','B 每批额外扣分',60,25)}</div>
        <div id="sd-balanced" aria-live="polite"></div>
        <p class="lab-note">按组估算答对数 = 该组张数 × 原组正确率。这是按比例推算的结果，真实部署前还应在同一批新照片上实测。</p>`;
      controls(root, ['light','fee'], (light, fee) => {
        const dark = 400 - light;
        const penalties = [];
        const rows = original.map((m, i) => {
          const a = Math.round(light * rate(m.light));
          const b = Math.round(dark * rate(m.dark));
          const errors = 400 - a - b;
          const cost = errors + (i ? fee : 0);
          penalties.push(cost);
          return [m.id, a, b, score([a + b, 400]), errors, cost];
        });
        const winner = penalties[0] === penalties[1] ? '两者扣分相同' :
          (penalties[0] < penalties[1] ? 'A' : 'B') + ' 扣分更少';
        $(root, 'balanced').innerHTML = `<p>给 A 和 B 的同一批照片：明亮 ${light} 张，暗光 ${dark} 张</p>
          <div class="photo-share" aria-hidden="true"><span style="width:${light/4}%"></span></div>` + table(
          ['模型',`明亮 ${light} 张答对`,`暗光 ${dark} 张答对`,'共答对','错误数','总扣分'], rows) +
          `<p class="lab-result">按准确率，B 领先。按总扣分，${winner}。与初选相比，你会改主意吗？</p>`;
      });
    };
  });
})();
