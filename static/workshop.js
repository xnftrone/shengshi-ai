'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const colors = ['#b393d2', '#7faaa0', '#d6aa7d', '#cc96aa', '#8cadd1', '#a8b77b'];
  const types = {
    detection: {name:'目标检测训练'},
    tabular: {name:'表格数据训练'},
    image: {name: '图片分类器', project: '我的图片分类项目', description: '给 AI 看一些不同类别的图片，教它分辨你的世界。', labels: ['类别1', '类别2'], hint: '尽量使用不同的图片。猫狗等任务每类建议 30 张以上，变化角度、场景和光线。', algorithm: '可选轻快的 MobileNetV4 或从魔塔下载的 DINOv2 Small 图像特征，训练自己的分类层。特征骨干固定，首次提取较慢。模型更大、轮次更多都不保证更高准确率。'},
    sentiment: {name: '情感分析小工具', project: '我的情感分析项目', description: '用你自己的句子，教 AI 读懂开心、生气、难过和中性。', labels: ['开心', '生气', '难过', '中性'], hint: '支持多行句子或导入 CSV/TXT。每种情绪多写不同表达，包含否定句和相似情境。', algorithm: '默认使用字符 TF-IDF 特征训练线性分类器；也可选择 BGE-small-zh-v1.5 中文语义特征。两者都使用学生样本训练分类层，BGE 预训练权重保持固定。效果请看验证集与新样本，语义模型不保证每个任务都更准确。'},
    voice: {name: '训练声音分类器', project: '我的声音分类项目', description: '给不同声音起个名字，教 AI 识别你的声音世界。', labels: ['类别1', '类别2'], hint: '点击类别名称即可修改，例如拍手、口哨或乐器声。每类建议录制 5 次以上，每段 1–2 秒。', algorithm: '从录音中提取轻量声学特征训练分类层。所有类别由你命名，也可添加环境声类别帮助排除噪声。'}
  };
  let kind = 'image', dataset = null, model = null, groups = [], datasets = [], locked = false, historyView = false;
  let trainingCurve = [];
  let sources = [], requestedProject = null;
  let camera = null, recorder = null, mediaEpoch = 0, predictionFile = null, previewUrl = null;
  let gameRunning = false, gameFrame = 0, gameScore = 0, gameY = 0, gameVelocity = 0, duckUntil = 0;
  let obstacles = [], spawnAt = 0, lastTime = 0, gameOver = false, listening = false;
  const canvas = $('dinoCanvas'), ctx = canvas.getContext('2d');
  const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; };
  const button = (text, onClick, className = 'tm-sample-button', glyph) => {
    const node = el('button', className); node.type = 'button'; if (glyph) { const span = el('span'); span.innerHTML = icon(glyph); node.append(span); } node.append(document.createTextNode(text)); node.addEventListener('click', onClick); return node;
  };
  async function fetchWorkshop(url, options) {
    let response;
    try { response = await fetch(url, options); }
    catch { throw new Error('无法连接训练工作坊，请检查本机服务后重试。'); }
    if (response.ok) return response;
    const error = await response.json().catch(() => null);
    if (typeof error?.detail === 'string' && error.detail.trim()) throw new Error(error.detail);
    if (response.status === 429) throw new Error('训练工作坊正忙，请稍后重试。');
    if (response.status === 503) throw new Error('训练工作坊暂不可用。静态预览不含训练服务，请启动本机服务后重试。');
    throw new Error('操作没有完成，请检查输入和本机服务后重试。');
  }
  async function readResult(response) {
    try { return await response.json(); }
    catch { throw new Error('训练工作坊返回的数据无法读取，请检查本机服务后重试。'); }
  }
  async function request(url, options) {
    return readResult(await fetchWorkshop(url, options));
  }
  async function download(url, name) {
    const response = await fetchWorkshop(url);
    if (response.headers.get('content-type')?.includes('text/html')) throw new Error('导出失败，请检查本机服务后重试。');
    const blob = await response.blob();
    const link = el('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  const fields = values => new URLSearchParams(values);
  function renderCurves(points, bestEpoch) {
    trainingCurve = points;
    $('workshopCurves').hidden = points.length === 0;
    const ns = 'http://www.w3.org/2000/svg';
    const svgNode = (tag, attributes, text) => {
      const node = document.createElementNS(ns, tag);
      Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)));
      if (text != null) node.textContent = String(text);
      return node;
    };
    const draw = (id, metric, validationMetric, probability) => {
      const svg = $(id); svg.replaceChildren();
      const width = 560, height = 240, left = 51, top = 20, right = 18, bottom = 38;
      const plotWidth = width - left - right, plotHeight = height - top - bottom;
      const finite = points.flatMap(point => [point[metric], point[validationMetric]]).filter(value => typeof value === 'number' && Number.isFinite(value));
      const maximum = probability ? 1 : Math.max(.1, ...finite) * 1.08;
      const maxEpoch = Math.max(1, ...points.map(point => point.epoch));
      const x = epoch => left + epoch / maxEpoch * plotWidth;
      const y = value => top + plotHeight * (1 - value / maximum);
      for (let i = 0; i <= 4; i++) {
        const value = maximum * i / 4, position = y(value);
        svg.append(svgNode('line', {x1:left, y1:position, x2:width-right, y2:position, class:'chart-grid'}));
        svg.append(svgNode('text', {x:left-9, y:position+4, 'text-anchor':'end', class:'chart-label'}, probability ? Math.round(value*100)+'%' : value.toFixed(2)));
      }
      for (let i = 0; i <= 4; i++) {
        const epoch = Math.round(maxEpoch * i / 4);
        svg.append(svgNode('text', {x:x(epoch), y:height-17, 'text-anchor':'middle', class:'chart-label'}, epoch));
      }
      svg.append(svgNode('text', {x:width-right, y:height-1, 'text-anchor':'end', class:'chart-label'}, '训练轮次'));
      [[metric, 'chart-training'], [validationMetric, 'chart-validation']].forEach(([key, className]) => {
        const values = points.filter(point => typeof point[key] === 'number' && Number.isFinite(point[key]));
        if (!values.length) return;
        svg.append(svgNode('polyline', {points:values.map(point=>`${x(point.epoch).toFixed(2)},${y(point[key]).toFixed(2)}`).join(' '), class:className, fill:'none'}));
        const last = values[values.length-1];
        svg.append(svgNode('circle', {cx:x(last.epoch), cy:y(last[key]), r:3, class:className}));
      });
      if (bestEpoch != null) svg.append(svgNode('line', {x1:x(bestEpoch), y1:top, x2:x(bestEpoch), y2:height-bottom, class:'chart-selected'}));
    };
    draw('workshopLossChart', 'loss', 'validation_loss', false);
    draw('workshopAccuracyChart', 'accuracy', 'validation_accuracy', true);
    const last = points[points.length - 1];
    $('workshopCurveStatus').textContent = last ? `第 ${last.epoch} 轮${bestEpoch != null ? ` · 保存第 ${bestEpoch} 轮模型` : ''}` : '等待训练';
    $('workshopCurveTable').replaceChildren();
    points.filter((_, index) => index === 0 || index === points.length-1 || index % Math.max(1, Math.ceil(points.length/20)) === 0).forEach(point => {
      const row = el('tr');
      [point.epoch, point.loss.toFixed(4), point.validation_loss == null ? '—' : point.validation_loss.toFixed(4), `${Math.round(point.accuracy*100)}%`, point.validation_accuracy == null ? '—' : `${Math.round(point.validation_accuracy*100)}%`].forEach(value => row.append(el('td', '', String(value))));
      $('workshopCurveTable').append(row);
    });
  }
  async function trainStream(url, options) {
    const response = await fetchWorkshop(url, options);
    if (!response.body?.getReader || !response.headers?.get('content-type')?.includes('ndjson')) return readResult(response);
    const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '', result = null;
    const handle = line => {
      if (!line.trim()) return;
      let event;
      try { event = JSON.parse(line); }
      catch { throw new Error('训练进度无法读取，请稍后从历史训练记录查看结果。'); }
      if (event.type === 'error') throw new Error(event.message);
      if (event.type === 'features') $('workshopModelStatus').textContent = `正在准备训练特征 ${event.done}/${event.total}，首次提取可能需要稍等…`;
      if (event.type === 'epoch') {
        renderCurves([...trainingCurve, event.point]);
        $('workshopModelStatus').textContent = `训练 ${event.point.epoch}/${event.epochs} 轮 · 损失 ${event.point.loss.toFixed(4)} · 准确率 ${Math.round(event.point.accuracy*100)}%`;
      }
      if (event.type === 'complete') result = event.model;
    };
    try {
      while (true) {
        const {done, value} = await reader.read(); if (done) break;
        buffer += decoder.decode(value, {stream:true});
        let index; while ((index = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0,index); buffer = buffer.slice(index+1); handle(line); }
      }
      buffer += decoder.decode(); if (buffer.trim()) handle(buffer);
    } catch (error) {
      if (error instanceof TypeError) throw new Error('训练连接已中断。后台训练可能仍在运行，请稍后从历史训练记录查看结果。');
      throw error;
    } finally { reader.releaseLock(); }
    if (!result?.id) throw new Error('训练连接已中断。后台训练可能仍在运行，请稍后从历史训练记录查看结果。');
    return result;
  }
  async function action(work) {
    if (locked) return;
    locked = true; setControls();
    try { return await work(); } catch (error) { toast(error.message || '操作失败，请重试。'); }
    finally { locked = false; setControls(); }
  }
  function setControls() {
    $('workshopClasses').querySelectorAll('button,input,textarea').forEach(node => { node.disabled = locked; });
    $('addWorkshopClass').disabled = locked; $('createDatasetButton').disabled = locked;
    $('workshopDatasetList').disabled = locked; $('workshopName').disabled = locked;
    $('saveWorkshopName').disabled = locked;
    $('workshopSourceSelect').disabled = locked;
    $('workshopUseSource').disabled = locked || !$('workshopSourceSelect').value;
    $('workshopOpenSource').disabled = locked || !dataset;
    $('workshopParameters').disabled = locked;
    $('workshopExportFormat').disabled = locked;
    $('workshopHistoryList').querySelectorAll('button').forEach(node => { node.disabled = locked; });
    $('trainWorkshopButton').disabled = locked || !$('workshopName').value.trim() || groups.length < 2 || groups.some(group => !group.samples.length);
    $('workshopEvaluation').disabled = !model || locked;
    $('exportWorkshopButton').disabled = !model || locked; $('deployWorkshopButton').disabled = !model || locked;
    $('dinoVoice').disabled = !model || locked;
  }
  function updateSummary() {
    const count = groups.reduce((total, group) => total + group.samples.length, 0);
    $('workshopSampleStatus').textContent = `${count} 个样本`;
    $('workshopTrainingSummary').textContent = `${groups.length} 个类别 · ${count} 个样本`;
    $('workshopDatasetStatus').textContent = dataset ? '已保存到本机' : '添加样本时自动保存';
    $('workshopSourceLabel').textContent = dataset ? `数据集：${dataset.dataset_name || dataset.name} · v${dataset.revision || 0}` : '数据集：创建项目后自动保存';
    setControls();
  }
  function invalidate() {
    model = null; stopMedia(); $('voiceGame').hidden = true;
    $('workshopModelStatus').textContent = '样本已更新，请重新训练';
    $('workshopPreviewBadge').textContent = '尚未训练'; $('workshopPreviewEmpty').hidden = false;
    $('workshopMetrics').hidden = true;
    renderCurves([]);
    $('workshopOutput').hidden = true; $('workshopShare').hidden = true; $('workshopPredictionBars').replaceChildren();
    setControls();
  }
  function reset() {
    stopMedia(); dataset = null; model = null; historyView = false;
    groups = types[kind].labels.map(label => ({label, samples: []}));
    $('workshopName').value = '';
    $('workshopLearningRate').value = '0.01'; $('workshopEpochs').value = '50'; $('workshopBatchSize').value = '16'; $('workshopValidationSplit').value = '0.2'; $('workshopContinueTraining').checked = false;
    $('workshopModelStatus').textContent = '等待添加样本'; $('workshopTitle').textContent = types[kind].name;
    $('workshopDescription').textContent = types[kind].description; $('workshopSampleHint').textContent = types[kind].hint;
    $('workshopAlgorithmHint').textContent = types[kind].algorithm;
    $('workshopPreviewBadge').textContent = '尚未训练'; $('workshopPreviewEmpty').hidden = false;
    $('workshopOutput').hidden = true; $('workshopShare').hidden = true; $('voiceGame').hidden = true;
    $('workshopMetrics').hidden = true;
    renderCurves([]);
    $('workshopBackboneField').hidden = kind !== 'image'; $('workshopImageBackbone').value = 'mobilenet';
    $('workshopTextBackboneField').hidden = kind !== 'sentiment'; $('workshopTextBackbone').value = 'tfidf';
    $('workshopEditor').hidden = false; $('workshopHistory').hidden = true;
    $('workshopPredictionBars').replaceChildren(); renderClasses(); renderPreview(); renderProjects(); renderSources(); updateSummary();
    document.querySelectorAll('#workshopSecondaryNav [data-kind]').forEach(node => {
      const active = node.dataset.kind === kind; node.classList.toggle('active', active); node.setAttribute('aria-pressed', String(active));
    });
    $('workshopHistoryButton').classList.remove('active'); $('workshopHistoryButton').setAttribute('aria-pressed', 'false');
  }
  async function loadProjects() {
    const items = await request('/api/workshop/datasets');
    if (!Array.isArray(items)) throw new Error('无法读取项目列表，请刷新重试。');
    datasets = items;
    renderProjects(); renderHistory();
    if (window.DatasetLibrary) {
      const available = await request('/api/datasets');
      if (!Array.isArray(available)) throw new Error('无法读取数据集列表，请刷新重试。');
      sources = available;
      renderSources();
    }
  }
  function renderSources() {
    const select = $('workshopSourceSelect'), prior = select.value; select.replaceChildren(el('option', '', '选择已有数据集')); select.firstChild.value = '';
    sources.filter(item => item.kind === kind).forEach(item => { const option = el('option', '', `${item.name} · ${item.sample_count} 个样本`); option.value = item.id; select.append(option); });
    select.value = sources.some(item => item.id === prior && item.kind === kind) ? prior : '';
    setControls();
  }
  function renderProjects() {
    const root = $('workshopDatasetList'); root.replaceChildren(el('option', '', '选择已保存项目')); root.firstChild.value = '';
    datasets.filter(item => item.kind === kind).forEach(item => { const option = el('option', '', `${item.name} · ${item.sample_count} 个样本`); option.value = item.id; root.append(option); });
    if (dataset) root.value = dataset.id;
  }
  async function ensureDataset(newProject = false) {
    const name = $('workshopName').value.trim();
    if (!name) { $('workshopName').focus(); throw new Error('请先给这个训练项目起一个名称。'); }
    if (dataset && !newProject) {
      if (dataset.name !== name) dataset = await request(`/api/workshop/datasets/${dataset.id}`, {method: 'PATCH', body: fields({name})});
      return;
    }
    const created = await request('/api/workshop/datasets', {method: 'POST', body: fields({name, kind})});
    if (dataset) { reset(); $('workshopName').value = name; }
    dataset = created;
    for (const group of groups) await request(`/api/workshop/datasets/${dataset.id}/classes`, {method: 'POST', body: fields({label: group.label})});
    dataset = (await request(`/api/workshop/datasets/${dataset.id}`)).dataset;
    await loadProjects(); updateSummary();
  }
  async function refreshSamples() {
    const detail = await request(`/api/workshop/datasets/${dataset.id}`);
    // Saving a class reorders the list. Keep pending text with its label.
    const drafts = new Map(groups.map(group => [group.label, group.draft]));
    dataset = detail.dataset;
    groups = detail.classes;
    for (const group of groups) group.draft = drafts.get(group.label);
    renderClasses(); updateSummary(); await loadProjects();
  }
  function showMetrics(result) {
    const root = $('workshopMetrics'); root.hidden = false; root.replaceChildren();
    root.append(el('strong', '', `训练集准确率 ${result.accuracy == null ? '旧版未记录' : Math.round(result.accuracy * 100) + '%'}`));
    root.append(el('strong', '', result.validation_accuracy == null ? '验证集：未划分或样本不足' : `验证集准确率 ${Math.round(result.validation_accuracy * 100)}%`));
    root.append(el('small', '', `训练 ${result.training_count ?? result.sample_count ?? '未记录'} · 验证 ${result.validation_count || 0} · 共 ${result.sample_count ?? '未记录'} 个样本`));
    if (result.best_epoch) root.append(el('small', '', `采用第 ${result.best_epoch} 轮模型`));
    if (result.kind === 'sentiment' && result.algorithm) root.append(el('small', '', `文本特征：${result.text_backbone === 'bge-small-zh-v1.5' ? 'BGE-small-zh-v1.5' : '字符 TF-IDF'}`));
    if (result.resume_note) root.append(el('small', '', result.resume_note));
    if (result.dataset_version) root.append(el('small', '', `训练数据：${result.dataset_version.name} · v${result.dataset_version.revision}`));
  }
  function restoreModel(result) {
    model = result; $('workshopModelStatus').textContent = `已恢复模型 · ${result.accuracy == null ? '旧版未记录准确率' : '训练集准确率 ' + Math.round(result.accuracy * 100) + '%'}`;
    $('workshopPreviewBadge').textContent = result.algorithm ? '模型已就绪' : '旧版模型'; $('workshopPreviewEmpty').hidden = true;
    $('workshopOutput').hidden = false; $('workshopOutput').textContent = '可以立即测试、导出，也可以调整样本和参数后继续训练。';
    $('voiceGame').hidden = kind !== 'voice'; showMetrics(result); setControls();
    renderCurves(result.curve || [], result.best_epoch);
    updateGameLabels();
    const actual = $('workshopActualLabel');
    if (actual) { actual.replaceChildren(el('option', '', '真实类别（可选，用于核对）')); actual.firstChild.value = ''; (result.labels || []).forEach(label => { const option = el('option', '', label); option.value = label; actual.append(option); }); }
  }
  async function openProject(id) {
    stopMedia();
    const detail = await request(`/api/workshop/datasets/${id}`);
    if(detail.dataset.kind==='detection'){await window.DetectionWorkshop.open(id);return;}
    if(detail.dataset.kind==='tabular'){await window.TabularWorkshop.open(id);return;}
    window.TabularWorkshop?.leave();
    window.DetectionWorkshop?.leave();
    kind = detail.dataset.kind; reset(); dataset = detail.dataset;
    groups = detail.classes;
    $('workshopName').value = dataset.name;
    if (dataset.settings) {
      const rate = String(dataset.settings.learning_rate);
      if (!Array.from($('workshopLearningRate').options).some(option => option.value === rate)) { const option = el('option', '', rate); option.value = rate; $('workshopLearningRate').append(option); }
      $('workshopLearningRate').value = String(dataset.settings.learning_rate);
      $('workshopEpochs').value = String(dataset.settings.epochs);
      $('workshopBatchSize').value = String(dataset.settings.batch_size);
      $('workshopValidationSplit').value = String(dataset.settings.validation_split);
      $('workshopImageBackbone').value = dataset.settings.image_backbone || 'mobilenet';
      $('workshopTextBackbone').value = dataset.settings.text_backbone || 'tfidf';
    }
    $('workshopContinueTraining').checked = Boolean(detail.latest_model && detail.latest_model.dataset_id === dataset.dataset_id);
    renderClasses(); renderPreview(); renderProjects(); updateSummary();
    if (detail.latest_model && detail.model_current) restoreModel(await request(`/api/workshop/models/${detail.latest_model.id}`));
    else $('workshopModelStatus').textContent = detail.latest_model ? '数据集已有更新，请重新训练；历史模型和样本版本仍可查看' : '项目已打开，准备好后开始训练';
    renderSources();
  }
  const percent = value => value == null ? '未划分' : `${Math.round(value * 100)}%`;
  function dateText(value) { return value ? new Date(value).toLocaleString('zh-CN', {hour12: false}) : '旧版记录'; }
  function tableScore(run){const score=v=>run.task==='classification'?percent(v?.accuracy):v?`MAE ${Number(v.mae).toFixed(3)}`:'未检查';return `预测“${run.target}” · 训练 ${score(run.training_metrics)} / 验证 ${score(run.validation_metrics)}`;}
  function renderHistory() {
    const root = $('workshopHistoryList'); root.replaceChildren();
    if (!datasets.length) { root.append(el('div', 'history-empty', '还没有项目。选择左侧训练类型，给第一个项目起个名字吧。')); return; }
    datasets.forEach(item => {
      const card = el('article', 'history-card'); const head = el('div', 'history-card-heading');
      const title = el('div'); title.append(el('span', 'history-kind', types[item.kind]?.name || item.kind), el('h2', '', item.name));
      const state = el('span', 'history-state', item.training_count ? `已训练 ${item.training_count} 次` : '草稿'); head.append(title, state);
      card.append(head, el('p', '', `${item.sample_count} 个样本 · 更新于 ${dateText(item.updated_at || item.created_at)}`));
      if (item.dataset_name) card.append(el('p', 'ds-reference-note', `数据集：${item.dataset_name} · 当前 v${item.revision || 0}`));
      if (item.latest_model) card.append(el('p', 'history-metrics', item.kind==='tabular'?tableScore(item.latest_model):item.kind==='detection' ? `最近训练：mAP50 ${percent(item.latest_model.metrics?.['metrics/mAP50(B)'])} · mAP50–95 ${percent(item.latest_model.metrics?.['metrics/mAP50-95(B)'])}${item.model_current?'':' · 标注有更新'}` : `最近训练：训练集 ${percent(item.latest_model.accuracy)} · 验证集 ${percent(item.latest_model.validation_accuracy)}${item.model_current ? '' : ' · 样本有更新'}`));
      const actions = el('div', 'history-actions');
      actions.append(button('打开项目 / 编辑与继续训练', () => action(() => openProject(item.id)), 'secondary-button', 'pen'));
      actions.append(button('查看每次训练', () => action(async () => {
        const existing = card.querySelector('.history-runs'); if (existing) { existing.remove(); return; }
        const detail = await request(`/api/workshop/datasets/${item.id}`); const list = el('div', 'history-runs');
        if (!detail.history.length) list.append(el('p', '', '还没有训练结果，打开项目即可开始。'));
        detail.history.forEach(run => {
          const row = el('div', 'history-run');
          row.append(el('p', '', item.kind==='tabular'?`${dateText(run.created_at)} · ${tableScore(run)}`:item.kind==='detection' ? `${dateText(run.created_at)} · mAP50 ${percent(run.metrics?.['metrics/mAP50(B)'])} / mAP50–95 ${percent(run.metrics?.['metrics/mAP50-95(B)'])}` : `${dateText(run.created_at)} · 训练 ${percent(run.accuracy)} / 验证 ${percent(run.validation_accuracy)}`));
          if(item.kind==='tabular'){row.append(el('small','',`${run.algorithm} · 数据 ${run.dataset_name} v${run.revision}`),button('查看训练表格版本',()=>window.DatasetLibrary?.show(run.dataset_id,run.revision),'workshop-link-button'));}
          else if (run.settings) row.append(el('small', '', `学习率 ${run.settings.learning_rate} · ${run.settings.epochs} 轮 · 批次 ${run.settings.batch_size}`));
          if (run.dataset_version) {
            row.append(el('small', '', `训练数据：${run.dataset_version.name} · v${run.dataset_version.revision} · ${run.dataset_version.sample_count} 个样本`));
            row.append(button('查看训练样本', () => window.DatasetLibrary?.show(run.dataset_version.dataset_id, run.dataset_version.revision), 'workshop-link-button'));
          } else if(item.kind!=='tabular')row.append(el('small', '', '旧版训练未保存样本快照'));
          if (item.kind === 'sentiment' && run.algorithm) row.append(el('small', '', `文本特征：${run.text_backbone === 'bge-small-zh-v1.5' ? 'BGE-small-zh-v1.5' : '字符 TF-IDF'}`));
          row.append(button('查看这个版本', () => action(async () => {
            if(item.kind==='detection'){await window.DetectionWorkshop.open(item.id,run.id);return;}
            if(item.kind==='tabular'){await window.TabularWorkshop.open(item.id,run.id);return;}
            await openProject(item.id); const restored = await request(`/api/workshop/models/${run.id}`); restoreModel(restored);
            $('workshopOutput').textContent = '正在预览历史版本。继续训练默认基于项目最近一次模型，旧版本标签与当前样本可能不同。';
          }), 'workshop-link-button')); list.append(row);
        }); card.append(list);
      }), 'workshop-link-button'));
      const remove = button('删除项目', () => {
        const existing = card.querySelector('.history-delete'); if (existing) return;
        const confirmation = el('div', 'history-delete'); confirmation.append(el('p', '', `删除“${item.name}”？该项目的模型和分享链接会删除，数据集和样本会保留在“数据集”菜单。`));
        confirmation.append(button('确认删除此项目', () => action(async () => {
          await request(`/api/workshop/datasets/${item.id}`, {method: 'DELETE'});
          if (dataset?.id === item.id) { dataset = null; model = null; }
          window.DetectionWorkshop.forget(item.id);
          window.TabularWorkshop.forget(item.id);
          await loadProjects(); toast('项目已删除。');
        }), 'history-danger'), button('取消', () => confirmation.remove(), 'workshop-link-button')); card.append(confirmation);
      }, 'history-delete-button'); actions.append(remove); card.append(actions); root.append(card);
    });
    setControls();
  }
  async function showHistory() {
    if(window.DetectionAnnotator?.locked||window.DetectionWorkshop?.locked||window.TabularWorkshop?.locked){toast('请等待保存或训练完成。');return;}
    if (locked) return;
    window.DetectionWorkshop?.leave();window.TabularWorkshop?.leave();
    stopMedia(); historyView = true;
    $('workshopEditor').hidden = true; $('workshopHistory').hidden = false;
    $('workshopTitle').textContent = '历史训练记录'; $('workshopDescription').textContent = '每一个项目、每一次学习，都可以从这里继续。';
    document.querySelectorAll('#workshopSecondaryNav .secondary-item').forEach(node => { const active = node.id === 'workshopHistoryButton'; node.classList.toggle('active', active); node.setAttribute('aria-pressed', String(active)); });
    await action(loadProjects);
  }
  function renderClasses() {
    const root = $('workshopClasses'); root.replaceChildren();
    groups.forEach((group, index) => {
      const card = el('article', 'tm-class-card'); card.style.setProperty('--class-color', colors[index % colors.length]);
      const head = el('div', 'tm-class-header'); const input = el('input'); input.value = group.label; input.maxLength = 40; input.setAttribute('aria-label', `类别 ${index + 1} 的名称`);
      input.addEventListener('change', () => action(async () => {
        const next = input.value.trim();
        if (!next || groups.some(other => other !== group && other.label === next)) { input.value = group.label; throw new Error('类别名称不能为空或重复。'); }
        if (next === group.label) { input.value = next; return; }
        if (dataset) {
          await request(`/api/workshop/datasets/${dataset.id}/classes`, {method: 'POST', body: fields({label: next, previous: group.label})});
          group.label = next; invalidate(); await refreshSamples();
        } else { group.label = next; invalidate(); renderClasses(); }
      }).then(() => { input.value = group.label; }));
      const remove = button('×', () => action(async () => {
        if (group.samples.length) throw new Error('请先移除这个类别中的样本，再删除类别。');
        if (groups.length <= 2) throw new Error('请保留至少两个类别。');
        if (dataset) await request(`/api/workshop/datasets/${dataset.id}/classes`, {method: 'POST', body: fields({label: group.label, remove: true})});
        groups = groups.filter(item => item !== group); invalidate();
        if (dataset) await refreshSamples(); else { renderClasses(); updateSummary(); }
      }), 'tm-icon-button'); remove.setAttribute('aria-label', `删除类别 ${group.label}`);
      head.append(el('i', 'tm-class-dot'), input, el('span', 'tm-class-count', `${group.samples.length} 个样本`), remove);
      const body = el('div', 'tm-class-body');
      if (kind === 'sentiment') {
        const text = el('textarea', 'tm-text-input'); text.rows = 3; text.placeholder = `输入“${group.label}”的句子，每行一条`; text.setAttribute('aria-label', `${group.label} 的训练文本`);
        text.value = group.draft || '';
        text.addEventListener('input', () => { group.draft = text.value; });
        const add = button('添加文本样本', () => action(async () => {
          const lines = text.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
          if (!lines.length) throw new Error('请先输入训练句子。');
          if (lines.length > 100) throw new Error('每次最多添加 100 条文本。');
          await addSentences(group, lines, text);
        }), 'tm-sample-button', 'text');
        const importFile = el('input'); importFile.type = 'file'; importFile.accept = '.csv,.txt'; importFile.hidden = true;
        importFile.addEventListener('change', () => action(async () => {
          const file = importFile.files?.[0]; if (!file) return;
          if (file.size > 1024 * 1024) throw new Error('文本文件请控制在 1 MB 以内。');
          const content = (await file.text()).replace(/^\uFEFF/, '');
          const lines = content.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
          const csv = file.name.toLowerCase().endsWith('.csv');
          let useLabelColumn = false;
          if (csv && /^label\s*,\s*text$/i.test(lines[0] || '')) { lines.shift(); useLabelColumn = true; }
          const values = lines.map(line => {
            if (!csv) return line;
            const comma = line.indexOf(','); return useLabelColumn && comma >= 0 ? line.slice(comma + 1).replace(/^"|"$/g, '').replace(/""/g, '"') : line.replace(/^"|"$/g, '').replace(/""/g, '"');
          });
          if (!values.length || values.length > 1000) throw new Error('每次导入 1–1000 条文本。');
          await addSentences(group, values);
        }));
        body.append(text, add, button('导入 CSV / TXT', () => importFile.click(), 'tm-sample-button', 'upload'), importFile);
      } else {
        const row = el('div', 'tm-sample-buttons'); const file = el('input'); file.type = 'file'; file.hidden = true; file.multiple = true;
        file.accept = kind === 'image' ? 'image/jpeg,image/png,image/webp,image/bmp' : 'audio/*';
        file.addEventListener('change', () => { const files = Array.from(file.files || []); action(() => uploadFiles(group, files)); file.value = ''; });
        row.append(button('上传样本', () => file.click(), 'tm-sample-button', 'upload'));
        row.append(kind === 'image' ? button('摄像头', () => openCamera(body, group), 'tm-sample-button', 'camera') : button('录制 1.5 秒', event => recordSample(group, event.currentTarget), 'tm-sample-button', 'mic'));
        body.append(row, file);
      }
      const samples = el('div', kind === 'image' ? 'tm-thumbnails' : 'tm-sample-list');
      group.samples.slice(-30).forEach(sample => {
        const item = el('div', kind === 'image' ? 'tm-thumb' : 'tm-text-sample');
        if (kind === 'image') { const image = el('img'); image.src = sample.url; image.alt = `${group.label} 的训练图片`; image.loading = 'lazy'; item.append(image); }
        else if (kind === 'voice') { const audio = el('audio'); audio.controls = true; audio.preload = 'none'; audio.src = sample.url; audio.setAttribute('aria-label', `${group.label} 的录音`); item.append(audio); }
        else item.append(document.createTextNode(sample.text));
        const remove = button('×', () => action(async () => { await request(`/api/workshop/datasets/${dataset.id}/samples/${sample.id}`, {method: 'DELETE'}); invalidate(); await refreshSamples(); }), 'tm-remove-sample'); remove.setAttribute('aria-label', `移除 ${group.label} 的一个样本`); item.append(remove); samples.append(item);
      });
      if (group.samples.length > 30) samples.append(el('p', 'tm-column-note', `显示最近 30 个，共 ${group.samples.length} 个样本`));
      body.append(samples);
      if (!group.samples.length) body.append(el('div', 'tm-sample-empty', kind === 'image' ? '还没有图片，上传或拍摄第一张吧' : kind === 'voice' ? '还没有声音，录下一段试试' : '为这种情绪写下第一句话'));
      card.append(head, body); root.append(card);
    });
    updateSummary();
  }
  async function addSentences(group, lines, editor) {
    await ensureDataset();
    let saved = 0;
    try {
      for (const line of lines) {
        const form = new FormData();
        form.append('label', group.label);
        form.append('text', line);
        await request(`/api/workshop/datasets/${dataset.id}/samples`, {method: 'POST', body: form});
        saved++;
        if (saved === 1) invalidate();
      }
    } catch (error) {
      if (!editor) group.draft = [group.draft, ...lines.slice(saved)].filter(Boolean).join('\n');
      throw new Error(`已添加 ${saved}/${lines.length} 条，剩余内容已保留，请核对后重试。${error.message}`);
    } finally {
      if (editor) editor.value = group.draft = lines.slice(saved).join('\n');
      if (saved) await refreshSamples();
      else if (!editor) renderClasses();
    }
  }
  async function uploadFiles(group, files) {
    if (!files.length) return;
    if (files.length > 500) throw new Error('每次最多上传 500 个样本。');
    await ensureDataset();
    let saved = 0;
    try {
      for (const file of files) {
        if (file.size > 8 * 1024 * 1024) throw new Error(`“${file.name}”超过 8 MB。`);
        const form = new FormData(); form.append('label', group.label);
        form.append('sample', kind === 'voice' ? await window.WorkshopAudio.convert(file) : file, kind === 'voice' ? 'sample.wav' : file.name);
        await request(`/api/workshop/datasets/${dataset.id}/samples`, {method: 'POST', body: form});
        saved++;
        if (saved === 1) invalidate();
      }
    } finally { if (saved) await refreshSamples(); }
  }
  async function openCamera(body, group) {
    if (locked) return;
    stopMedia(); const token = mediaEpoch;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('当前浏览器无法开启摄像头。');
      const stream = await navigator.mediaDevices.getUserMedia({video: {width: 640, height: 480}, audio: false});
      if (token !== mediaEpoch || $('workshopPage').hidden) { stream.getTracks().forEach(track => track.stop()); return; }
      const panel = el('div', 'tm-camera'); const video = el('video'); video.autoplay = true; video.muted = true; video.playsInline = true; video.srcObject = stream;
      camera = {stream, panel};
      panel.append(video, button('拍摄并添加', () => action(async () => {
        if (!video.videoWidth) throw new Error('摄像头还没有准备好，请稍等。');
        const target = el('canvas'); target.width = video.videoWidth; target.height = video.videoHeight; target.getContext('2d').drawImage(video, 0, 0);
        const blob = await new Promise(resolve => target.toBlob(resolve, 'image/jpeg', .9)); stopMedia();
        if (!blob) throw new Error('没有拍到图片，请重试。');
        await uploadFiles(group, [new File([blob], 'camera.jpg', {type: 'image/jpeg'})]);
      }), 'secondary-button'), button('关闭', stopMedia, 'secondary-button')); body.append(panel);
    } catch (error) { toast(error.name === 'NotAllowedError' ? '需要允许摄像头权限才能拍摄。' : error.message); }
  }
  async function captureAudio(duration = 1500) {
    stopMedia(); const token = mediaEpoch; const input = await window.WorkshopAudio.open();
    if (token !== mediaEpoch || $('workshopPage').hidden) { input.close(); throw new Error('录音已取消。'); }
    recorder = input;
    try { return await input.record(duration); } finally { input.close(); if (recorder === input) recorder = null; }
  }
  function recordSample(group, control) {
    return action(async () => {
      control.textContent = '正在录音，请发声…'; control.classList.add('recording');
      try {
        const audio = await captureAudio(); await ensureDataset();
        const form = new FormData(); form.append('label', group.label); form.append('sample', audio, 'recording.wav');
        await request(`/api/workshop/datasets/${dataset.id}/samples`, {method: 'POST', body: form}); invalidate(); await refreshSamples();
      } finally { control.textContent = '录制 1.5 秒'; control.classList.remove('recording'); }
    });
  }
  function clearPrediction() {
    $('workshopPredictionBars').replaceChildren();
    $('workshopOutput').textContent = '';
    $('workshopOutput').hidden = true;
  }
  function renderPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = null; predictionFile = null;
    const root = $('workshopPreviewForm'); root.replaceChildren();
    if (kind === 'sentiment') {
      const text = el('textarea'); text.id = 'workshopTestText'; text.addEventListener('input', clearPrediction); text.rows = 4; text.placeholder = '输入一句未参与训练的新句子…'; text.setAttribute('aria-label', '新的测试文本'); root.append(text);
    } else {
      const label = el('label', 'tm-preview-input'); const glyph = el('span'); glyph.innerHTML = icon(kind === 'image' ? 'image-plus' : 'mic');
      const file = el('input'); file.type = 'file'; file.accept = kind === 'image' ? 'image/*' : 'audio/*'; file.id = 'workshopTestFile'; file.setAttribute('aria-label', '选择新的测试样本');
      file.addEventListener('change', () => action(async () => {
        const chosen = file.files?.[0];
        if (!chosen) return;
        clearPrediction();
        predictionFile = null;
        $('workshopTestMedia').hidden = true;
        predictionFile = kind === 'voice' ? await window.WorkshopAudio.convert(chosen) : chosen;
        showPreviewFile();
      }));
      label.append(glyph, el('span', '', kind === 'image' ? '上传一张新的测试图片' : '上传一段新的测试声音'), file); root.append(label);
      if (kind === 'voice') root.append(button('录制测试声音（1.5 秒）', event => action(async () => { const control = event.currentTarget; control.textContent = '正在录音…'; try { predictionFile = await captureAudio(); clearPrediction(); $('workshopTestFile').value = ''; showPreviewFile(); } finally { control.textContent = '录制测试声音（1.5 秒）'; } }), 'tm-sample-button', 'mic'));
      const media = el(kind === 'image' ? 'img' : 'audio', kind === 'image' ? 'tm-preview-image' : ''); media.id = 'workshopTestMedia'; media.hidden = true; if (kind === 'voice') { media.controls = true; media.style.width = '100%'; } else media.alt = '新的测试图片'; root.append(media);
    }
    const actual = el('select'); actual.id = 'workshopActualLabel'; actual.addEventListener('change', clearPrediction); actual.setAttribute('aria-label', '测试样本的真实类别（可选）'); actual.style.cssText = 'width:100%;margin:10px 0;padding:8px;border:1px solid #e8e0ef;border-radius:6px;color:#9a84aa;font-size:10px;background:#fff';
    actual.append(el('option', '', '真实类别（可选，用于核对）')); actual.firstChild.value = '';
    groups.forEach(group => { const option = el('option', '', group.label); option.value = group.label; actual.append(option); }); root.append(actual);
  }
  function showPreviewFile() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(predictionFile); const media = $('workshopTestMedia'); media.src = previewUrl; media.hidden = false;
  }
  async function train() {
    await action(async () => {
      if (groups.length < 2 || groups.some(group => !group.samples.length)) throw new Error('至少两个类别，并且每个类别都需要样本。');
      let completed = false;
      stopMedia(); renderCurves([]); $('workshopProgress').hidden = false; $('workshopModelStatus').textContent = '训练中，请稍等…';
      try {
        await ensureDataset();
        const settings = {learning_rate: $('workshopLearningRate').value, epochs: $('workshopEpochs').value,
          batch_size: $('workshopBatchSize').value, validation_split: $('workshopValidationSplit').value,
          continue_training: String($('workshopContinueTraining').checked), image_backbone: $('workshopImageBackbone').value || 'mobilenet',
          text_backbone: $('workshopTextBackbone').value || 'tfidf', stream: 'true'};
        const epochs = Number(settings.epochs);
        if (!Number.isInteger(epochs) || epochs < 1 || epochs > 300) throw new Error('训练轮次应为 1–300 的整数。');
        const trained = await trainStream(`/api/workshop/datasets/${dataset.id}/train`, {method: 'POST', body: fields(settings)});
        if (!trained?.id) throw new Error('未收到完整模型，请到历史训练记录核对结果。');
        model = trained;
        completed = true;
        $('workshopModelStatus').textContent = `训练完成 · ${model.sample_count} 个样本 · 训练集准确率 ${Math.round(model.accuracy * 100)}%`;
        $('workshopPreviewBadge').textContent = '模型已就绪'; $('workshopPreviewEmpty').hidden = true;
        $('workshopOutput').hidden = false; $('workshopOutput').textContent = '训练完成！添加一个新样本，试试模型的判断。';
        $('workshopShare').hidden = true; $('workshopPredictionBars').replaceChildren(); renderPreview();
        $('voiceGame').hidden = kind !== 'voice';
        showMetrics(model); $('workshopContinueTraining').checked = true;
        renderCurves(model.curve || trainingCurve, model.best_epoch); updateGameLabels();
        await loadProjects();
        const refreshed = datasets.find(item => item.id === dataset.id); if (refreshed) dataset = refreshed; updateSummary();
      } catch (error) {
        if (completed) $('workshopModelStatus').textContent += '。项目列表刷新失败，请稍后刷新历史记录。';
        else {
          renderCurves(model?.curve || [], model?.best_epoch);
          $('workshopModelStatus').textContent = '本次训练未完成。' + error.message + (model ? ' 仍可使用上次的模型。' : '');
        }
        throw error;
      }
      finally { $('workshopProgress').hidden = true; }
    });
  }
  async function evaluate() {
    await action(async () => {
      if (!model) return;
      const form = new FormData();
      if (kind === 'sentiment') { const text = $('workshopTestText').value.trim(); if (!text) throw new Error('请先输入新的测试句子。'); form.append('text', text); }
      else { if (!predictionFile) throw new Error('请先上传或录制一个新的测试样本。'); if (predictionFile.size > 8 * 1024 * 1024) throw new Error('测试样本不能超过 8 MB。'); form.append('sample', predictionFile, kind === 'voice' ? 'test.wav' : 'test.jpg'); }
      clearPrediction();
      $('workshopOutput').hidden = false; $('workshopOutput').textContent = '正在测试…';
      let result;
      try {
        result = await request(`/api/workshop/models/${model.id}/evaluate`, {method: 'POST', body: form});
        if (typeof result?.label !== 'string') throw new Error('没有收到预测结果，请重试。');
      } catch (error) {
        $('workshopOutput').textContent = '测试未完成。' + error.message;
        throw error;
      }
      const actual = $('workshopActualLabel').value;
      $('workshopOutput').textContent = `预测：${result.label}${actual ? ` · ${actual === result.label ? '判断正确 ✓' : `实际为“${actual}”，可补充训练样本后重试`}` : ''}`;
      const root = $('workshopPredictionBars'); root.replaceChildren();
      const predictions = result.predictions || [{label: result.label, score: result.confidence}];
      predictions.sort((a,b) => b.score - a.score).forEach(prediction => {
        const row = el('div', 'tm-prediction'); const title = el('div'); title.append(el('span', '', prediction.label), el('span', '', `${result.score_type === 'softmax' ? '模型概率' : '参考得分'} ${Math.round(prediction.score * 100)}%`));
        const track = el('div', 'tm-prediction-track'), fill = el('i'); fill.style.width = `${Math.max(0, Math.min(100, prediction.score * 100))}%`; track.append(fill); row.append(title, track); root.append(row);
      });
    });
  }
  function stopMedia() {
    mediaEpoch++;
    if (camera) { camera.stream.getTracks().forEach(track => track.stop()); camera.panel.remove(); camera = null; }
    if (recorder) { recorder.close(); recorder = null; }
    document.querySelectorAll('#workshopClasses audio, #workshopPreviewForm audio').forEach(audio => { if (audio.pause) audio.pause(); });
    stopGameListening(); pauseGame();
  }
  function pauseGame() { gameRunning = false; if (gameFrame) cancelAnimationFrame(gameFrame); gameFrame = 0; $('dinoStart').textContent = gameOver ? '重新开始' : '开始游戏'; }
  function jump() { if (gameRunning && gameY <= .1) { gameVelocity = 520; duckUntil = 0; } }
  function duck() { if (gameRunning) duckUntil = performance.now() + 750; }
  function updateGameLabels() {
    const labels = model?.labels || groups.map(group=>group.label);
    ['workshopJumpLabel', 'workshopDuckLabel'].forEach((id, index) => {
      const select = $(id), prior = select.value; select.replaceChildren();
      labels.forEach(label => { const option = el('option', '', label); option.value = label; select.append(option); });
      select.value = labels.includes(prior) ? prior : labels[index] || labels[0] || '';
    });
    $('dinoStatus').textContent = '选择哪个类别控制跳跃、哪个类别控制下蹲，再开启声音控制。';
  }
  function drawGame() {
    if (!ctx) return;
    const floor = 178, crouch = performance.now() < duckUntil && gameY < .1, height = crouch ? 24 : 42;
    ctx.fillStyle = '#faf8fd'; ctx.fillRect(0, 0, 720, 220); ctx.strokeStyle = '#ddd2e8'; ctx.beginPath(); ctx.moveTo(0, floor); ctx.lineTo(720, floor); ctx.stroke();
    ctx.fillStyle = '#9680b9'; ctx.fillRect(84, floor - height - gameY, crouch ? 56 : 35, height);
    ctx.fillRect(105, floor - height - gameY - (crouch ? 0 : 10), 28, 20); ctx.fillStyle = '#faf8fd'; ctx.fillRect(124, floor - height - gameY - (crouch ? -4 : 6), 4, 4);
    ctx.fillStyle = '#9680b9'; ctx.fillRect(88, floor - gameY, 6, 6); ctx.fillRect(107, floor - gameY, 6, 6);
    obstacles.forEach(obstacle => { ctx.fillStyle = obstacle.fly ? '#c795af' : '#91aea6'; ctx.fillRect(obstacle.x, obstacle.y, obstacle.width, obstacle.height); if (obstacle.fly) { ctx.fillRect(obstacle.x + 10, obstacle.y - 7, 20, 7); } else { ctx.fillRect(obstacle.x - 7, obstacle.y + 8, 7, 10); ctx.fillRect(obstacle.x + obstacle.width, obstacle.y + 13, 6, 9); } });
    if (ctx.fillText) { ctx.fillStyle = '#a395b3'; ctx.font = '12px Microsoft YaHei'; ctx.fillText(`得分 ${Math.floor(gameScore)}   ·   键盘 ↑ 跳跃 / ↓ 下蹲 · 声音按下方映射`, 20, 27); if (gameOver || !gameRunning) { ctx.fillStyle = '#8b75a7'; ctx.font = '16px Microsoft YaHei'; ctx.fillText(gameOver ? '碰到了！点击重新开始再试一次' : '准备好了吗？开始一场声音冒险', 220, 94); } }
  }
  function loop(time) {
    if (!gameRunning) return;
    const dt = Math.min(.04, (time - lastTime) / 1000 || .016); lastTime = time; gameScore += dt * 10;
    gameVelocity -= 1450 * dt; gameY = Math.max(0, gameY + gameVelocity * dt); if (gameY === 0) gameVelocity = 0;
    const speed = Math.min(400, 210 + gameScore * .4); spawnAt -= dt;
    if (spawnAt <= 0) { const fly = Math.random() > .55; obstacles.push({x: 740, y: fly ? 123 : 143, width: fly ? 42 : 20, height: fly ? 20 : 35, fly}); spawnAt = 1.8 + Math.random() * 1.3; }
    const crouch = performance.now() < duckUntil && gameY < .1, player = {x: 88, y: 178 - (crouch ? 24 : 42) - gameY, width: crouch ? 49 : 38, height: crouch ? 24 : 42};
    for (const obstacle of obstacles) { obstacle.x -= speed * dt; if (player.x + player.width - 5 > obstacle.x && player.x + 5 < obstacle.x + obstacle.width && player.y + player.height - 3 > obstacle.y && player.y + 4 < obstacle.y + obstacle.height) { gameOver = true; pauseGame(); stopGameListening(); } }
    obstacles = obstacles.filter(obstacle => obstacle.x > -80); drawGame(); if (gameRunning) gameFrame = requestAnimationFrame(loop);
  }
  function startGame() { if (gameRunning) { pauseGame(); stopGameListening(); drawGame(); return; } if (gameOver || !gameScore) { gameScore = 0; gameY = 0; gameVelocity = 0; obstacles = []; spawnAt = 1.7; gameOver = false; } gameRunning = true; lastTime = performance.now(); $('dinoStart').textContent = '暂停游戏'; gameFrame = requestAnimationFrame(loop); }
  function stopGameListening() { listening = false; $('dinoVoice').textContent = '开启声音控制'; }
  async function gameListen() {
    if (listening) { stopMedia(); return; }
    if (!model || kind !== 'voice') { toast('请先完成声音模型的训练。'); return; }
    if ($('workshopJumpLabel').value === $('workshopDuckLabel').value) { toast('跳跃和下蹲请选择不同的声音类别。'); return; }
    stopMedia(); const token = mediaEpoch; const targetModel = model.id;
    try {
      const input = await window.WorkshopAudio.open(); if (token !== mediaEpoch) { input.close(); return; } recorder = input;
      listening = true; $('dinoVoice').textContent = '关闭声音控制'; if (!gameRunning) startGame();
      $('dinoStatus').textContent = '正在使用你训练的声音模型监听…';
      while (listening && token === mediaEpoch && model?.id === targetModel) {
        const blob = await input.record(1000); if (!listening || token !== mediaEpoch) break;
        const form = new FormData(); form.append('sample', blob, 'command.wav');
        let result;
        try { result = await request(`/api/workshop/models/${targetModel}/evaluate`, {method: 'POST', body: form}); }
        catch (error) { if (/安静|声音/.test(error.message)) continue; throw error; }
        if (!listening || token !== mediaEpoch) break;
        $('dinoStatus').textContent = `你的模型听到：${result.label} · ${Math.round(result.confidence * 100)}%`;
        if (result.confidence >= .55) { if (result.label === $('workshopJumpLabel').value) jump(); else if (result.label === $('workshopDuckLabel').value) duck(); }
      }
    } catch (error) { if (token === mediaEpoch) $('dinoStatus').textContent = error.message; }
    finally { if (token === mediaEpoch) { if (recorder) { recorder.close(); recorder = null; } stopGameListening(); } }
  }
  document.querySelectorAll('#workshopSecondaryNav [data-kind]').forEach(node => node.addEventListener('click', () => {
    if(window.DetectionAnnotator?.locked||window.DetectionWorkshop?.locked||window.TabularWorkshop?.locked){toast('请等待保存或训练完成。');return;}
    if (locked) { toast('正在处理当前项目，请稍等。'); return; }
    const fromDetection=window.DetectionWorkshop?.active||window.TabularWorkshop?.active;
    window.TabularWorkshop?.leave();
    window.DetectionWorkshop?.leave();
    if (kind === node.dataset.kind && !historyView&&!fromDetection) return;
    kind = node.dataset.kind; reset(); loadProjects().catch(error => toast(error.message));
  }));
  $('addWorkshopClass').addEventListener('click', () => action(async () => {
    let index = groups.length + 1; while (groups.some(group => group.label === `类别 ${index}`)) index++;
    const label = `类别 ${index}`; if (dataset) await request(`/api/workshop/datasets/${dataset.id}/classes`, {method: 'POST', body: fields({label})});
    groups.push({label, samples: []}); invalidate();
    if (dataset) await refreshSamples(); else { renderClasses(); updateSummary(); }
  }));
  $('createDatasetButton').addEventListener('click', () => action(async () => { const name = $('workshopName').value.trim(); if (!name) throw new Error('请先输入新项目名称。'); await ensureDataset(true); toast('新项目已创建。'); }));
  $('saveWorkshopName').addEventListener('click', () => action(async () => { await ensureDataset(); await loadProjects(); toast('项目名称已保存。'); }));
  $('workshopName').addEventListener('input', setControls);
  $('workshopHistoryButton').addEventListener('click', showHistory);
  $('refreshWorkshopHistory').addEventListener('click', () => action(loadProjects));
  $('workshopDatasetList').addEventListener('change', () => action(async () => {
    const id = $('workshopDatasetList').value; if (id) await openProject(id);
  }));
  $('trainWorkshopButton').addEventListener('click', train); $('evaluateWorkshopButton').addEventListener('click', evaluate);
  $('exportWorkshopButton').addEventListener('click', () => action(async () => {
    if (!model) return;
    const format = $('workshopExportFormat').value || 'bundle';
    if (!model.algorithm && format !== 'json') throw new Error('旧版模型请重新训练一次，再导出 ONNX。');
    await download(`/api/workshop/models/${model.id}/export?format=${format}`,
      `我的AI模型-${model.id}.${format === 'bundle' ? 'zip' : format}`);
  }));
  $('deployWorkshopButton').addEventListener('click', () => action(async () => {
    if (!model) return; const result = await request(`/api/workshop/models/${model.id}/deploy`, {method: 'POST'});
    const root = $('workshopShare'); root.hidden = false; root.replaceChildren(el('span', '', '分享体验页面已生成')); const link = el('a', '', '打开我的模型 ↗'); link.href = result.path; link.target = '_blank'; link.rel = 'noopener'; root.append(link);
    root.append(el('small', '', `${window.location.origin}${result.path}`), el('small', '', '当前链接在这台电脑上可用，网站需保持运行。'));
  }));
  $('dinoStart').addEventListener('click', startGame); $('dinoVoice').addEventListener('click', gameListen);
  $('dinoJump').addEventListener('click', jump); $('dinoDuck').addEventListener('click', duck);
  document.addEventListener('keydown', event => { if ($('voiceGame').hidden || $('workshopPage').hidden || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return; if (event.key === 'ArrowUp' || event.key === ' ') { event.preventDefault(); jump(); } if (event.key === 'ArrowDown') { event.preventDefault(); duck(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopMedia(); });
  window.addEventListener('pagehide', () => { stopMedia(); if (previewUrl) URL.revokeObjectURL(previewUrl); });
  $('workshopSourceSelect').addEventListener('change', setControls);
  $('workshopOpenSource').addEventListener('click', () => { if (dataset) window.DatasetLibrary?.show(dataset.dataset_id || dataset.id); });
  $('workshopUseSource').addEventListener('click', async () => {
    if (locked) return;
    const source = $('workshopSourceSelect').value; if (!source) return;
    const name = $('workshopName').value.trim(); if (!name) { toast('请先填写训练项目名称。'); $('workshopName').focus(); return; }
    if (dataset && !(await window.DatasetLibrary.confirm('更换这个项目引用的数据集？原数据集会保留，训练历史仍可查看，新训练将使用所选素材。', '更换数据集'))) return;
    await action(async () => {
      if (dataset) await request(`/api/workshop/datasets/${dataset.id}/source`, {method:'POST',body:fields({source_dataset_id:source})});
      else dataset = await request('/api/workshop/datasets', {method:'POST',body:fields({name,kind,source_dataset_id:source})});
      await loadProjects(); await openProject(dataset.id); toast('已引用数据集，项目参数与模型独立保存。');
    });
  });
  window.Workshop = {
    request, fetchWorkshop, download,
    async open() {
      await action(async () => {
        await loadProjects();
        const target = requestedProject;
        requestedProject = null;
        if (target) await openProject(target);
        else if (window.TabularWorkshop?.active) await window.TabularWorkshop.open();
        else if (window.DetectionWorkshop?.active) await window.DetectionWorkshop.open();
        else if (dataset && !historyView) {
          if (datasets.some(item => item.id === dataset.id)) await openProject(dataset.id);
          else { reset(); toast('原项目已删除，请选择其他项目。'); }
        }
      });
    },
    go(id) { requestedProject = id; navigate('workshop'); }, stopMedia,
    get locked() { return locked; }
  };
  reset(); drawGame();
})();
