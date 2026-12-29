'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const names = {image:'图片数据集', sentiment:'文本数据集', voice:'声音数据集',detection:'目标检测数据集',tabular:'表格数据集'};
  const glyphs = {image:'image', sentiment:'chat', voice:'mic',detection:'scan',tabular:'database'};
  let items = [], filter = 'all', current = null, desired = null, locked = false, epoch = 0, recording = null, mediaEpoch = 0;
  const node = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const btn = (text, handler, cls = 'secondary-button') => { const n = node('button', cls, text); n.type = 'button'; n.addEventListener('click', handler); return n; };
  const fields = values => new URLSearchParams(values);
  async function request(url, options = {}) {
    let response;
    try { response = await fetch(url, options); }
    catch { throw new Error('无法连接数据集服务，请检查本机服务，刷新核对后再重试。'); }
    let result;
    try { result = await response.json(); }
    catch { throw new Error('无法读取数据集，请确认已启动本机服务，静态预览不提供数据集管理。'); }
    if (!response.ok) throw new Error(typeof result?.detail === 'string' ? result.detail : '操作未完成，请重试。');
    return result;
  }
  function status(text = '', error = false) { $('datasetStatus').textContent = text; $('datasetStatus').classList.toggle('ds-error', error); }
  async function action(task) {
    if(window.DetectionAnnotator?.locked){toast('请等待标注保存完成，保存失败可点击保存标注重试。');return;}
    if (locked) return;
    locked = true; $('datasetsPage').setAttribute('aria-busy', 'true'); controls();
    try { return await task(); } catch (error) { status(error.message, true); toast(error.message); }
    finally { locked = false; $('datasetsPage').setAttribute('aria-busy', 'false'); controls(); }
  }
  function controls() {
    document.querySelectorAll('#datasetsPage button,#datasetsPage input,#datasetsPage textarea,#datasetsSecondaryNav button').forEach(n => { n.disabled = locked || n.dataset.unavailable === 'true'; });
  }
  function dialog({title, description, name, kind, confirm = '确认', danger = false}) {
    return new Promise(resolve => {
      const root = node('dialog', 'ds-dialog'), form = node('form'); root.append(form);
      form.append(node('h2', '', title), node('p', '', description));
      let input, select;
      if (name != null) {
        const label = node('label', '', '名称'); label.htmlFor = 'datasetDialogName'; form.append(label);
        input = node('input'); input.id = 'datasetDialogName'; input.value = name; input.required = true; input.maxLength = 40; form.append(input);
      }
      if (kind != null) {
        const label = node('label', '', '数据类型'); label.htmlFor = 'datasetDialogKind'; form.append(label);
        select = node('select'); select.id = 'datasetDialogKind';
        Object.entries(names).forEach(([value, text]) => { const option = node('option', '', text); option.value = value; select.append(option); });
        select.value = kind; form.append(select);
      }
      const actions = node('div', 'ds-dialog-actions');
      const finish = value => { root.close(); root.remove(); resolve(value); };
      const submit = node('button', danger ? 'secondary-button ds-danger' : 'primary-button', confirm); submit.type = 'submit';
      actions.append(btn('取消', () => finish(null)), submit); form.append(actions);
      form.addEventListener('submit', event => { event.preventDefault(); if (input && !input.value.trim()) { input.focus(); return; } finish({name:input?.value.trim(), kind:select?.value}); });
      root.addEventListener('cancel', event => { event.preventDefault(); finish(null); });
      document.body.append(root); root.showModal(); if (input) input.focus();
    });
  }
  async function confirmAction(description, title = '确认操作') { return Boolean(await dialog({title, description, confirm:'确认', danger:true})); }
  async function loadList() {
    const result = await request('/api/datasets');
    if (!Array.isArray(result)) throw new Error('数据集列表格式有误，请刷新后重试。');
    items = result;
    renderList();
  }
  function renderList() {
    $('datasetTotal').textContent = String(items.length);
    $('datasetSampleTotal').textContent = String(items.reduce((n, item) => n + item.sample_count, 0));
    $('datasetProjectTotal').textContent = String(new Set(items.flatMap(item => item.references.map(ref => ref.id))).size);
    const root = $('datasetLibraryList'); root.replaceChildren();
    const search = $('datasetSearch').value.trim().toLocaleLowerCase();
    const shown = items.filter(item => (filter === 'all' || item.kind === filter) && item.name.toLocaleLowerCase().includes(search));
    if (!shown.length) {
      const empty = node('div', 'ds-empty'); empty.append(node('strong', '', items.length ? '没有找到符合条件的数据集' : '从你的第一份素材开始'), node('p', '', '可以创建图片、文本、声音、目标检测或表格数据集。工作坊里已有项目的素材也会自动出现在这里。')); root.append(empty);
    }
    shown.forEach(item => {
      const card = node('article', 'ds-card'), head = node('div', 'ds-card-top'), iconBox = node('span', 'ds-type-icon');
      iconBox.innerHTML = icon(glyphs[item.kind]);
      const title = node('div'); title.append(node('h2', '', item.name), node('span', 'ds-kind', names[item.kind])); head.append(iconBox, title);
    card.append(head, node('span', 'ds-version-badge', `当前版本 v${item.revision || 0}`), node('p', '', item.kind==='tabular'?`${item.columns.length} 列 · ${item.sample_count} 行 · ${item.references.length} 个关联项目`:`${item.class_count} 个类别 · ${item.sample_count} 个样本 · ${item.references.length} 个关联项目`));
      const actions = node('div', 'ds-card-actions');
      actions.append(btn('管理素材', () => action(() => openDetail(item.id))), btn('用于训练', () => useDataset(item), 'primary-button'), btn('删除', () => removeDataset(item), 'secondary-button ds-danger')); card.append(actions); root.append(card);
    });
    controls();
  }
  async function openDetail(id, revision) {
    stopMedia();
    const ticket = ++epoch;
    const result = await request(`/api/datasets/${id}${revision == null ? '' : `/versions/${revision}`}`);
    if (ticket !== epoch) return;
    // Saving one class must not discard unfinished sentences in the others.
    const drafts = new Map();
    if (current?.dataset.id === id && !current.read_only && !result.read_only) {
      $('datasetLibraryDetail').querySelectorAll('textarea.ds-input').forEach(n => drafts.set(n.dataset.label, n.value));
    }
    current = result; $('datasetLibraryHome').hidden = true; $('datasetLibraryDetail').hidden = false; status(); renderDetail(drafts);
  }
  async function refreshDetail(message) {
    const id = current.dataset.id; await openDetail(id); await loadList(); if (message) status(message);
  }
  function detailSummary({dataset: data, classes, table, images, read_only: readOnly}) {
    const count = table?.total ?? images?.length ?? classes.reduce((n, g) => n + g.samples.length, 0);
    return `${names[data.kind]} · 版本 v${data.revision || 0} · ${count} ${data.kind === 'tabular' ? '行' : '个样本'}${readOnly ? ' · 只读快照' : ''}`;
  }
  function renderDetail(drafts) {
    window.DetectionAnnotator?.dispose();
    const root = $('datasetLibraryDetail'); root.replaceChildren(); root.classList.remove('tb-workshop');
    const {dataset: data, classes, read_only: readOnly} = current;
    const head = node('div', 'ds-detail-head'), title = node('div');
    const summary = node('p', '', detailSummary(current));
    title.append(btn('← 返回数据集', () => action(showHome), 'workshop-link-button'), node('h2', '', data.name), summary);
    head.append(title, btn(readOnly ? '打开当前数据集' : '用于训练', () => readOnly ? action(() => openDetail(data.id)) : useDataset(data), 'primary-button')); root.append(head);
    root.append(node('div', 'ds-warning', readOnly ? '这是训练时保存的样本和类别，后续修改不会改变此版本。' : '这里和训练工作坊共用同一份素材。修改类别或样本会更新数据版本，关联项目需要重新训练；已训练模型、分享链接和训练时的样本快照会保留。'));
    if(!readOnly && current.course_notes){
      const notes=current.course_notes,section=node('details','ds-course-notes');
      section.append(node('summary','','第2课 · 数据说明卡'));
      section.append(node('p','',notes.revision===(data.revision||0)?`已保存 · 对应当前素材版本 v${notes.revision}`:`说明对应旧素材版本 v${notes.revision}，当前为 v${data.revision||0}。请回到第2课重新检查。`));
      for(const [key,label] of Object.entries({task:'任务',rule:'分类规则',variation:'已补充的变化',missing:'还缺少的样本',partner:'同伴检查'}))section.append(node('p','',`${label}：${notes[key]||'未填写'}`));
      root.append(section);
    }
    if (!readOnly) {
      const rename = node('div', 'ds-editor-name'), input = node('input'); input.value = data.name; input.maxLength = 40; input.setAttribute('aria-label', '数据集名称');
      rename.append(input, btn('保存名称', () => action(async () => { await request(`/api/datasets/${data.id}`, {method:'PATCH', body:fields({name:input.value.trim()})}); await refreshDetail('数据集名称已保存。项目名称保持独立。'); }))); root.append(rename);
    }
    if(data.kind==='tabular'){
      window.TabularWorkshop.mountDataset(root,current,()=>refreshDetail('表格已保存为新版本。'),action);
      if(!readOnly){
        root.append(btn('删除数据集',()=>removeDataset(data),'secondary-button ds-danger'));
        const refs=node('section','ds-references');refs.append(node('h3','','关联训练项目'));
        current.references.forEach(ref=>{const row=node('div','ds-ref-row');row.append(node('span','',ref.name),btn('打开项目',()=>window.Workshop.go(ref.id),'workshop-link-button'));refs.append(row);});root.append(refs);
      }
      controls();return;
    }
    if (data.kind === 'detection') window.DetectionAnnotator.mount(root, {detail: current, readOnly, onChange: async value => {
      current = {...current, ...value};
      summary.textContent = detailSummary(current);
      try { await loadList(); status(); } catch (error) { status(error.message, true); }
    }});
    const grid = node('div', 'ds-class-grid');
    if(data.kind!=='detection'){
    classes.forEach(group => {
      const card = node('article', 'ds-class'), header = node('div', 'ds-class-head');
      if (readOnly) header.append(node('strong', '', group.label));
      else {
        const input = node('input'); input.value = group.label; input.maxLength = 40; input.setAttribute('aria-label', `类别名称：${group.label}`);
        input.addEventListener('change', () => action(async () => {
          try {
            const updated = await request(`/api/datasets/${data.id}/classes`, {method:'POST', body:fields({previous:group.label, label:input.value.trim()})});
            const draft = card.querySelector('textarea.ds-input');
            if (draft) {
              const renamed = updated.classes.find(c => !classes.some(old => old.label === c.label));
              draft.dataset.label = renamed?.label ?? group.label;
            }
            await refreshDetail('类别名称已保存。');
          }
          finally { if (input.isConnected) input.value = group.label; }
        })); header.append(input);
      }
      header.append(node('span', '', `${group.samples.length} 个样本`));
      if (!readOnly) {
        const remove = btn('×', () => action(async () => { if (group.samples.length) throw new Error('请先移除这个类别中的样本。'); await request(`/api/datasets/${data.id}/classes`, {method:'POST', body:fields({label:group.label,remove:true})}); await refreshDetail(); }), ''); remove.setAttribute('aria-label', `删除类别 ${group.label}`); header.append(remove);
      }
      card.append(header);
      const samples = node('div', `ds-samples ${data.kind === 'sentiment' ? 'ds-text-samples' : data.kind === 'voice' ? 'ds-audio-samples' : ''}`);
      group.samples.forEach(sample => {
        const row = node('div', 'ds-sample');
        if (data.kind === 'sentiment') row.append(node('p', '', sample.text));
        else if (data.kind === 'image') { const img = node('img'); img.src = sample.url; img.alt = group.label; img.loading = 'lazy'; row.append(img); }
        else { const audio = node('audio'); audio.src = sample.url; audio.controls = true; audio.preload = 'none'; audio.setAttribute('aria-label', group.label); row.append(audio); }
        if (!readOnly) { const remove = btn('×', () => action(async () => { await request(`/api/datasets/${data.id}/samples/${sample.id}`, {method:'DELETE'}); await refreshDetail('样本已移除，训练时的快照仍保留。'); }), ''); remove.setAttribute('aria-label', `移除${group.label}样本`); row.append(remove); }
        samples.append(row);
      }); card.append(samples);
      if (!readOnly) addInputs(card, group, data, drafts.get(group.label));
      grid.append(card);
    });
    root.append(grid);
    }
    if (!readOnly) {
      const actions = node('div', 'ds-footer-actions');
      if(data.kind!=='detection')actions.append(btn('＋ 添加类别', () => action(async () => { let index = classes.length + 1; while (classes.some(g => g.label === `类别${index}`)) index++; await request(`/api/datasets/${data.id}/classes`, {method:'POST', body:fields({label:`类别${index}`})}); await refreshDetail(); })));
      actions.append(btn('删除数据集', () => removeDataset(data), 'secondary-button ds-danger')); root.append(actions);
      const refs = node('section', 'ds-references'); refs.append(node('h3', '', '关联训练项目'));
      if (!current.references.length) refs.append(node('p', '', '尚未关联项目。点击“用于训练”可创建一个项目。'));
      current.references.forEach(ref => { const row = node('div', 'ds-ref-row'); row.append(node('span', '', `${ref.name}${ref.current === false ? '（训练历史引用）' : ''}`), btn('打开项目', () => window.Workshop.go(ref.id), 'workshop-link-button')); refs.append(row); }); root.append(refs);
      const versions = node('section', 'ds-versions'); versions.append(node('h3', '', '训练数据版本'));
      if (!current.versions.length) versions.append(node('p', '', '首次训练后自动保存该次训练的样本快照。旧版训练没有样本快照。'));
      current.versions.forEach(version => { const row = node('div', 'ds-version-row'); row.append(node('span', '', `v${version.revision} · ${version.sample_count} 个样本 · ${new Date(version.created_at).toLocaleString('zh-CN')}`), btn('查看样本快照', () => action(() => openDetail(data.id, version.revision)), 'workshop-link-button')); versions.append(row); }); root.append(versions);
    }
    controls();
  }
  function addInputs(card, group, data, draft = '') {
    const actions = node('div', 'ds-class-actions');
    if (data.kind === 'sentiment') {
      const text = node('textarea', 'ds-input'); text.rows = 3; text.placeholder = '输入训练句子，每行一条'; text.setAttribute('aria-label', `${group.label} 的文本样本`); card.append(text);
      text.dataset.label = group.label; text.value = draft;
      actions.append(btn('添加文本', () => action(async () => { const lines = text.value.split(/\r?\n/).map(t => t.trim()).filter(Boolean); if (!lines.length) throw new Error('请先输入文本，每行一条。'); await uploadTexts(data, group, lines, text); })));
      const file = node('input'); file.type = 'file'; file.accept = '.txt,text/plain'; file.hidden = true;
      file.addEventListener('change', () => action(async () => { const chosen = file.files?.[0]; if (!chosen) return; if (chosen.size > 8 * 1024 * 1024) throw new Error('文件不能超过 8 MB。'); await uploadTexts(data, group, (await chosen.text()).split(/\r?\n/).map(t=>t.trim()).filter(Boolean), text, true); }));
      card.append(file); actions.append(btn('导入 TXT', () => file.click()));
    } else {
      const file = node('input'); file.type = 'file'; file.multiple = true; file.accept = data.kind === 'image' ? 'image/*' : 'audio/*'; file.hidden = true; card.append(file);
      file.addEventListener('change', () => action(async () => {
        const files = [...(file.files || [])]; if (!files.length) return;
        let done = 0;
        try {
          for (const chosen of files) {
            if (chosen.size > 8 * 1024 * 1024) throw new Error('文件不能超过 8 MB。');
            const content = data.kind === 'voice' ? await window.WorkshopAudio.convert(chosen) : chosen;
            await uploadFile(data, group, content);
            status(`正在保存 ${++done}/${files.length} 个样本…`);
          }
        } catch (error) {
          const reason = error.name === 'EncodingError' ? '音频无法读取，请选择有效的音频文件。' : error.message;
          throw new Error(`已确认保存 ${done}/${files.length} 个样本。在“${files[done].name}”处中断，请核对后再上传剩余文件。${reason}`);
        } finally { await refreshDetail(`已保存 ${done} 个样本。`); }
      }));
      actions.append(btn(data.kind === 'image' ? '上传图片' : '上传音频', () => file.click()));
      if (data.kind === 'voice') actions.append(btn('录制 2 秒', () => record(data, group)));
    }
    card.append(actions);
  }
  async function uploadTexts(data, group, lines, field, fromFile = false) {
    if (!lines.length || lines.length > 5000) throw new Error('每次请添加 1–5000 条文本。');
    let done = 0;
    try { for (const text of lines) { await request(`/api/datasets/${data.id}/samples`, {method:'POST',body:fields({label:group.label,text})}); done++; status(`正在保存 ${done}/${lines.length} 条文本…`); } }
    catch (error) {
      throw new Error(`已确认保存 ${done}/${lines.length} 条文本。其余内容已保留在文本框中，请先核对后再提交。${error.message}`);
    } finally {
      const remaining = lines.slice(done).join('\n');
      field.value = fromFile ? [field.value, remaining].filter(Boolean).join('\n') : remaining;
      await refreshDetail(`已保存 ${done} 条文本。`);
    }
  }
  async function uploadFile(data, group, content) {
    const form = new FormData(); form.append('label',group.label); form.append('sample',content,data.kind === 'image' ? 'sample.jpg' : 'sample.wav');
    return request(`/api/datasets/${data.id}/samples`,{method:'POST',body:form});
  }
  async function record(data, group) {
    await action(async () => {
      const ticket = ++mediaEpoch;
      try { const input = await window.WorkshopAudio.open(); if (ticket !== mediaEpoch || document.hidden || $('datasetsPage').hidden) { input.close(); return; } recording = input; status('正在录制，请发出该类别的声音…'); const audio = await input.record(2000); if (ticket !== mediaEpoch) return; await uploadFile(data,group,audio); await refreshDetail('录音已添加。'); }
      finally { stopMedia(); }
    });
  }
  function stopMedia() { mediaEpoch++; if (recording) { recording.close(); recording = null; } document.querySelectorAll('#datasetLibraryDetail audio').forEach(audio => audio.pause?.()); }
  async function showHome() { stopMedia(); window.DetectionAnnotator?.dispose(); ++epoch; current = null; $('datasetLibraryHome').hidden = false; $('datasetLibraryDetail').hidden = true; status(); await loadList(); }
  async function removeDataset(data) {
    const answer = await confirmAction(`删除“${data.name}”？这会删除它的素材和数据版本。被项目或训练历史引用的数据集无法删除。`, '删除数据集');
    if (!answer) return;
    await action(async () => { await request(`/api/datasets/${data.id}`,{method:'DELETE'}); await showHome(); status('数据集已删除。'); });
  }
  async function useDataset(data) {
    const answer = await dialog({title:'用数据集创建训练项目', description:`引用“${data.name}”，素材将共用。可以为同一数据集创建多个项目，比较不同训练参数。`,name:`${data.name}训练项目`, confirm:'创建并进入工作坊'});
    if (!answer) return;
    const result = await action(() => request(`/api/datasets/${data.id}/projects`, {method:'POST',body:fields({name:answer.name})}));
    if (result) window.Workshop.go(result.dataset.id);
  }
  async function open() {
    const target = desired; desired = null;
    await action(async () => { if (target) { await openDetail(target.id,target.revision); await loadList(); } else if (current) { await openDetail(current.dataset.id,current.read_only ? current.dataset.revision : undefined); await loadList(); } else await showHome(); });
  }
  function show(id, revision) { desired = {id,revision}; navigate('datasets'); }
  $('newLibraryDataset').addEventListener('click', async () => {
    const answer = await dialog({title:'创建数据集',description:'先给素材起个名字，再添加类别和样本。',name:'',kind:filter === 'all' ? 'image' : filter,confirm:'创建'});
    if (!answer) return;
    await action(async () => { const data = await request('/api/datasets',{method:'POST',body:fields(answer)}); if(data.kind!=='tabular')for (const label of ['类别1','类别2']) await request(`/api/datasets/${data.id}/classes`,{method:'POST',body:fields({label})}); await openDetail(data.id); await loadList(); status(data.kind==='tabular'?'表格数据集已创建，请上传 CSV 或 Excel。':'数据集已创建，可以修改类别名称并添加素材。'); });
  });
  $('datasetSearch').addEventListener('input', renderList);
  $('refreshDatasetLibrary').addEventListener('click', () => action(async () => { await loadList(); status('数据集列表已刷新。'); }));
  document.querySelectorAll('[data-dataset-kind]').forEach(n => n.addEventListener('click', () => {
    if (locked) return; filter = n.dataset.datasetKind; document.querySelectorAll('[data-dataset-kind]').forEach(other => { const active = other === n; other.classList.toggle('active',active); other.setAttribute('aria-pressed',String(active)); }); action(showHome);
  }));
  window.addEventListener('pagehide', stopMedia); document.addEventListener('visibilitychange', () => { if (document.hidden) stopMedia(); });
  window.DatasetLibrary = {open, show, confirm:confirmAction, stopMedia, get locked() { return locked; }};
})();
