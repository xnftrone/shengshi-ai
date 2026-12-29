'use strict';
(() => {
  const $=id=>document.getElementById(id), root=$('detectionWorkshop');
  let project=null,detail=null,model=null,locked=false,active=false,points=[],previewFile=null,historical=false;
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
  const button=(text,fn,cls='secondary-button')=>{const n=el('button',cls,text);n.type='button';n.addEventListener('click',fn);return n;};
  const fields=value=>new URLSearchParams(value);
  const pct=v=>v==null?'未记录':`${(v*100).toFixed(1)}%`;
  const request=window.Workshop.request;
  const sourceId=()=>project?.dataset_id;
  function status(text){const n=$('detTrainingStatus');if(n)n.textContent=text;}
  async function action(task){if(locked||window.DetectionAnnotator.locked){toast('请等待标注保存或训练完成。');return;}locked=true;controls();try{return await task();}catch(error){status(error.message);toast(error.message);}finally{locked=false;controls();}}
  function controls(){root.querySelectorAll('[data-model-action]').forEach(n=>n.dataset.unavailable=String(!model));root.querySelectorAll('button,input,select').forEach(n=>n.disabled=locked||n.dataset.unavailable==='true');if($('detTrain'))$('detTrain').disabled=locked||!project;if($('detEvaluate'))$('detEvaluate').disabled=locked||!model;}
  function show(){active=true;root.hidden=false;$('workshopEditor').hidden=true;$('workshopHistory').hidden=true;$('workshopTitle').textContent='目标检测训练';$('workshopDescription').textContent='给物体画框、告诉 AI 位置，训练属于自己的轻量检测模型。';document.querySelectorAll('#workshopSecondaryNav .secondary-item').forEach(n=>{const selected=n.id==='detectionWorkshopNav';n.classList.toggle('active',selected);n.setAttribute('aria-pressed',String(selected));});}
  async function open(id,modelId){
    window.TabularWorkshop?.leave();
    window.Workshop.stopMedia();window.DetectionAnnotator.dispose();show();
    if(id){detail=await request(`/api/workshop/datasets/${id}`);project=detail.dataset;model=detail.model_current&&detail.latest_model?await request(`/api/workshop/models/${detail.latest_model.id}`):null;}
    else if(project){detail=await request(`/api/workshop/datasets/${project.id}`);project=detail.dataset;model=detail.model_current&&detail.latest_model?await request(`/api/workshop/models/${detail.latest_model.id}`):null;}
    historical=Boolean(modelId);if(modelId)model=await request(`/api/workshop/models/${modelId}`);
    render();await loadChoices();if(project)mount();
  }
  async function loadChoices(){
    const projects=await request('/api/workshop/datasets'),sources=await request('/api/datasets');
    const fill=(id,items,placeholder)=>{const select=$(id);if(!select)return;select.replaceChildren(el('option','',placeholder));select.firstChild.value='';items.forEach(item=>{const option=el('option','',`${item.name} · ${item.sample_count} 张`);option.value=item.id;select.append(option);});};
    fill('detProjectSelect',projects.filter(p=>p.kind==='detection'),'打开已保存检测项目');fill('detSourceSelect',sources.filter(p=>p.kind==='detection'),'选择已有目标检测数据集');
    if(project)$('detProjectSelect').value=project.id;
  }
  function mount(){
    const holder=$('detAnnotation');if(!holder)return;holder.replaceChildren();
    window.DetectionAnnotator.mount(holder,{detail:{...detail,dataset:detail.source||{...detail.dataset,id:sourceId()}},onChange:async updated=>{
      detail={...detail,...updated,source:updated.dataset};project.revision=updated.dataset.revision;model=null;historical=false;
      root.querySelector('.workshop-source-bar strong').textContent=`数据集：${updated.dataset.name} · v${project.revision}`;
      points=[];renderCharts();status('标注已更新，请重新训练。历史模型和训练数据版本会保留。');$('detResult')?.replaceChildren();renderMetrics();controls();
    }});
  }
  function render(){
    previewFile=null;
    root.replaceChildren();const toolbar=el('div','workshop-project-bar'),name=el('input');name.id='detProjectName';name.placeholder='请给目标检测项目起个名字';name.maxLength=40;name.value=project?.name||'';name.setAttribute('aria-label','目标检测项目名称');
    const picker=el('select');picker.id='detProjectSelect';picker.setAttribute('aria-label','打开目标检测项目');picker.addEventListener('change',()=>action(()=>open(picker.value)));
    toolbar.append(name,button(project?'保存名称':'创建项目',()=>action(async()=>{
      const title=name.value.trim();if(!title)throw new Error('请先给目标检测项目起个名字。');
      if(project)await request(`/api/workshop/datasets/${project.id}`,{method:'PATCH',body:fields({name:title})});
      else{project=await request('/api/workshop/datasets',{method:'POST',body:fields({name:title,kind:'detection'})});for(const label of ['类别1','类别2'])await request(`/api/workshop/datasets/${project.id}/classes`,{method:'POST',body:fields({label})});}
      await open(project.id);
    })),button('新建项目',()=>action(async()=>{project=null;detail=null;model=null;await open();})),picker);root.append(toolbar);
    const source=el('div','workshop-source-bar'),select=el('select');select.id='detSourceSelect';select.setAttribute('aria-label','选择目标检测数据集');source.append(el('strong','',project?`数据集：${project.dataset_name} · v${project.revision}`:'可新建素材，或引用已有检测数据集'),select,button('引用此数据集',async()=>{
      if(!select.value)return;const title=name.value.trim();if(!title){toast('请先填写项目名称。');return;}
      if(project&&!await window.DatasetLibrary.confirm('更换引用的数据集？原数据和训练记录会保留，新训练使用所选标注。','更换检测数据集'))return;
      await action(async()=>{if(project)await request(`/api/workshop/datasets/${project.id}/source`,{method:'POST',body:fields({source_dataset_id:select.value})});else project=await request('/api/workshop/datasets',{method:'POST',body:fields({name:title,kind:'detection',source_dataset_id:select.value})});await open(project.id);});
    }));if(project)source.append(button('在数据集里管理',()=>window.DatasetLibrary.show(sourceId())));root.append(source);
    root.append(el('p','ds-warning','YOLO11n 预训练模型约 5.4 MB，CPU 微调检测网络。小样本会保护已学会的基础特征，并逐步开始训练。可先用学习率 0.001、320 像素、批次 2、20 轮；建议每类 20–50 张不同场景图片并完整画框。'));
    const annotation=el('div');annotation.id='detAnnotation';root.append(annotation);if(!project)annotation.append(el('p','ds-empty','先创建项目，再上传图片、修改类别名称并画框。'));
    const parameters=el('fieldset','det-parameters');parameters.id='detParameters';const settings=project?.settings||{};
    function field(title,id,options,value){const label=el('label','',title),input=el(options?'select':'input');input.id=id;if(options)options.forEach(([val,text])=>{const option=el('option','',text??String(val));option.value=String(val);input.append(option);});else{input.type='number';input.min=1;input.max=100;}input.value=String(value);label.append(input);parameters.append(label);return input;}
    field('学习率','detRate',[[.0001],[.001],[.005],[.01]],settings.learning_rate||.001);field('训练轮次（1–100）','detEpochs',null,settings.epochs||20);field('批次大小','detBatch',[[1],[2],[4],[8]],settings.batch_size||2);field('图片尺寸','detSize',[[320,'320 · CPU 推荐'],[416],[512],[640]],settings.image_size||320);field('验证集比例','detSplit',[[.2,'20%'],[.3,'30%']],settings.validation_split||.2);
    const resume=el('label'),check=el('input');check.id='detResume';check.type='checkbox';check.checked=detail?.latest_model?.algorithm==='yolo11n-detection-v2';resume.append(check,document.createTextNode('从项目最近检测权重继续微调'));parameters.append(resume);root.append(parameters);
    if(detail?.latest_model&&detail.latest_model.algorithm!=='yolo11n-detection-v2')root.append(el('p','ds-warning','此项目使用旧版训练方式。再次训练会从通用预训练模型重新开始，使用改进的小样本训练方式；原模型仍保留在历史记录中。'));
    const actions=el('div','det-training-actions'),trainButton=button('训练目标检测模型',train,'primary-button');trainButton.id='detTrain';const text=el('p','');text.id='detTrainingStatus';text.setAttribute('role','status');actions.append(trainButton,text);root.append(actions);
    const metrics=el('div','det-metrics');metrics.id='detMetrics';root.append(metrics);const charts=el('div','det-preview');charts.id='detCharts';root.append(charts);points=model?.curve||[];renderMetrics();renderCharts();
    const preview=el('section','det-preview');preview.append(el('h2','','用新图片测试与导出'),el('p','','预测不会加入训练数据。图片中可能有多个目标，也可能没有达到阈值的目标。'));
    const file=el('input');file.type='file';file.accept='image/*';file.setAttribute('aria-label','目标检测新测试图片');file.addEventListener('change',()=>{previewFile=file.files?.[0]||null;$('detResult').replaceChildren();});const evaluate=button('开始检测',()=>action(async()=>{if(!previewFile)throw new Error('请先上传一张新的测试图片。');if(previewFile.size>8*1024*1024)throw new Error('图片不能超过 8 MB。');const form=new FormData();form.append('sample',previewFile,previewFile.name);const result=await request(`/api/workshop/models/${model.id}/evaluate`,{method:'POST',body:form});const output=$('detResult');output.replaceChildren();const image=el('img');image.src=result.image;image.alt='学生模型的目标检测结果';output.append(image,el('p','',result.objects.length?result.objects.map(o=>`${o.label} ${pct(o.score)}`).join(' · '):'没有检测到超过阈值的目标。'),el('p','',result.score_note));}));evaluate.id='detEvaluate';preview.append(file,evaluate);
    const result=el('div','det-results');result.id='detResult';preview.append(result);root.append(preview);
    for(const [format,title] of [['bundle','导出 ONNX 完整包'],['onnx','导出 ONNX'],['pt','导出训练权重 PT']]){const download=button(title,()=>action(async()=>{
      if(model)await window.Workshop.download(`/api/workshop/models/${model.id}/export?format=${format}`,`检测模型-${model.id}.${format==='bundle'?'zip':format}`);
    }));download.dataset.modelAction='true';download.dataset.unavailable=String(!model);preview.append(download);}
    const share=button('生成分享链接',()=>action(async()=>{const value=await request(`/api/workshop/models/${model.id}/deploy`,{method:'POST'}),p=el('p'),a=el('a','',`${window.location.origin}${value.path}`);a.href=value.path;a.target='_blank';a.rel='noopener';p.append(a,el('span','',' · 网站保持运行时在本机使用'));preview.append(p);}));share.dataset.modelAction='true';share.dataset.unavailable=String(!model);preview.append(share);
    root.append(el('p','det-history-note','历史模型、训练数据版本和删除项目，可在左侧“历史训练记录”查看。mAP50：IoU 0.5 下平均精度；mAP50–95：多种 IoU 阈值的平均精度。小验证集结果波动较大，请继续用新图片测试。'));status(historical?'正在预览历史模型。继续训练使用项目最近权重。':detail?.latest_model&&!model?'数据集已有更新，请重新训练；历史模型仍保留。':'准备好图片与完整标注后，即可开始训练。');controls();
  }
  function renderMetrics(){const root=$('detMetrics');if(!root)return;root.replaceChildren();if(!model)return;const m=model.metrics||{};root.append(el('strong','',`mAP50 ${pct(m['metrics/mAP50(B)'])}`),el('strong','',`mAP50–95 ${pct(m['metrics/mAP50-95(B)'])}`),el('strong','',`查准率 ${pct(m['metrics/precision(B)'])}`),el('strong','',`查全率 ${pct(m['metrics/recall(B)'])}`),el('small','',`${model.training_count} 张训练 / ${model.validation_count} 张验证 · 数据 v${model.revision}`));}
  function renderCharts(){
    const root=$('detCharts');if(!root)return;root.replaceChildren();root.hidden=!points.length;if(!points.length)return;
    root.append(el('h3','','检测模型学习曲线'));const ns='http://www.w3.org/2000/svg';
    for(const [title,keys,max] of [['训练 / 验证损失',['loss','validation_loss'],Math.max(.1,...points.flatMap(p=>[p.loss,p.validation_loss]))*1.1],['验证 mAP50 / mAP50–95',['map50','map50_95'],1]]){
      root.append(el('p','',title));const svg=document.createElementNS(ns,'svg');svg.classList.add('det-curve');svg.setAttribute('viewBox','0 0 600 220');svg.setAttribute('role','img');svg.setAttribute('aria-label',title);const make=(tag,attrs)=>{const n=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([key,value])=>n.setAttribute(key,String(value)));return n;};
      for(let i=0;i<=4;i++){const y=15+(1-i/4)*170;svg.append(make('line',{x1:45,x2:580,y1:y,y2:y}));const label=make('text',{x:3,y:y+4});label.textContent=(max*i/4).toFixed(2);svg.append(label);}
      keys.forEach((key,index)=>{const coords=points.map(p=>`${45+p.epoch/Math.max(1,...points.map(v=>v.epoch))*535},${185-(p[key]||0)/max*170}`);svg.append(make('polyline',{points:coords.join(' '),fill:'none',stroke:index?'#5aa18f':'#a37bc8','stroke-width':2}));});const caption=make('text',{x:450,y:210});caption.textContent=`轮次 · ${points.at(-1).epoch}`;svg.append(caption);root.append(svg);
    }
  }
  async function train(){await action(async()=>{
    window.DetectionAnnotator.dispose();$('detAnnotation').replaceChildren(el('p','ds-warning','正在训练，标注暂时锁定。可在下方查看实时进度。'));points=[];renderCharts();
    try{
      const params={learning_rate:$('detRate').value,epochs:$('detEpochs').value,batch_size:$('detBatch').value,image_size:$('detSize').value,validation_split:$('detSplit').value,continue_training:String($('detResume').checked),stream:'true'};
      if(!Number.isInteger(Number(params.epochs))||params.epochs<1||params.epochs>100)throw new Error('训练轮次应为 1–100 的整数。');
      const response=await window.Workshop.fetchWorkshop(`/api/workshop/datasets/${project.id}/train`,{method:'POST',body:fields(params)});
      if(!response.body||!response.headers.get('content-type')?.includes('ndjson'))throw new Error('无法读取训练进度，请检查本机服务。');
      const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',completed=null;
      const handle=line=>{if(!line.trim())return;const event=JSON.parse(line);if(event.type==='error')throw new Error(event.message);if(['detection_prepare','detection_export'].includes(event.type))status(event.message);if(event.type==='detection_epoch'){points.push(event.point);renderCharts();status(`第 ${event.point.epoch}/${event.epochs} 轮 · 损失 ${event.point.loss.toFixed(3)} · 验证 mAP50 ${pct(event.point.map50)}`);}if(event.type==='complete')completed=event.model;};
      try{while(true){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let index;while((index=buffer.indexOf('\n'))>=0){handle(buffer.slice(0,index));buffer=buffer.slice(index+1);}}buffer+=decoder.decode();if(buffer.trim())handle(buffer);}catch(error){
        if(error instanceof SyntaxError||error instanceof TypeError)throw new Error('训练连接中断，请稍后在历史训练记录查看结果。');
        throw error;
      }finally{reader.releaseLock();}
      if(!completed)throw new Error('训练连接中断，请稍后在历史训练记录查看结果。');
      detail=await request(`/api/workshop/datasets/${project.id}`);project=detail.dataset;model=completed;historical=false;render();await loadChoices();status('训练完成，已保存最佳检测模型和训练数据版本。');
    }catch(error){
      points=model?.curve||[];
      renderCharts();
      throw error;
    }finally{if(!window.DetectionAnnotator.locked&&project)mount();}
  });}
  function forget(id){
    if(project?.id!==id)return;
    project=detail=model=previewFile=null;points=[];historical=false;
  }
  function leave(){if(locked)return;active=false;root.hidden=true;window.DetectionAnnotator.dispose();$('workshopEditor').hidden=false;}
  $('detectionWorkshopNav').addEventListener('click',()=>{if(window.Workshop.locked||window.DatasetLibrary.locked||window.DetectionAnnotator.locked||window.TabularWorkshop?.locked||locked){toast('请等待当前操作完成。');return;}action(()=>open());});
  window.DetectionWorkshop={open,leave,forget,get active(){return active;},get locked(){return locked;}};
})();
