'use strict';
(() => {
  const NS='http://www.w3.org/2000/svg', states={unlabeled:'未标注',labeled:'已标注',empty:'确认无目标'};
  let active=null;
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
  const svg=(tag,attrs)=>{const n=document.createElementNS(NS,tag);Object.entries(attrs).forEach(([k,v])=>n.setAttribute(k,v));return n;};
  const button=(text,fn,cls='secondary-button')=>{const n=el('button',cls,text);n.type='button';n.addEventListener('click',fn);return n;};
  async function request(url,options={}){const response=await fetch(url,options),value=await response.json();if(!response.ok)throw new Error(typeof value.detail==='string'?value.detail:'保存未完成。');return value;}
  function mount(container,{detail,onChange=()=>{},readOnly=false}){
    active?.destroy();
    let current=detail, selected=detail.images[0]?.id, selectedBox=-1,mode='draw',classId=detail.classes[0]?.id,undo=[],drag=null,timer=null,saving=false,pending=false,error=false,disposed=false;
    const image=()=>current.images.find(row=>row.id===selected),classes=()=>current.classes;
    const root=el('section','det-editor');root.setAttribute('aria-label','目标检测图片标注工具');container.append(root);
    let board,boxLayer,statusNode,inspector,film,filter='all',controls=[],inspectorControls=[];
    const message=text=>{if(statusNode)statusNode.textContent=text;};
    function disabled(){[...controls,...inspectorControls].forEach(n=>n.disabled=saving);root.setAttribute('aria-busy',String(saving));}
    async function change(task){if(saving||pending){toast('请等待当前标注保存后再修改素材或类别。');renderInspector();return;}saving=true;disabled();try{await task();}catch(e){message(e.message);toast(e.message);renderInspector();}finally{saving=false;disabled();}}
    async function refresh(){const previous=selected;current=await request(`/api/datasets/${current.dataset.id}`);selected=current.images.some(row=>row.id===previous)?previous:current.images[0]?.id;if(!current.classes.some(c=>c.id===classId))classId=current.classes[0]?.id;undo=[];selectedBox=-1;render();await onChange(current);}
    async function save(){
      clearTimeout(timer);timer=null;if(saving||disposed||drag)return;
      const row=image();if(!row||!pending)return;
      saving=true;disabled();message('正在保存标注…');
      try{
        const result=await request(`/api/datasets/${current.dataset.id}/annotations/${row.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({boxes:row.boxes,status:row.status,expected_revision:row.annotation_revision})});
        Object.assign(row,result);pending=false;error=false;current.dataset.revision=(current.dataset.revision||0)+1;
        message('标注已自动保存');renderFilm();await onChange(current);
      }catch(e){error=true;message('保存失败：'+e.message+'；点击“保存标注”重试。');toast(e.message);}
      finally{saving=false;disabled();}
    }
    function changed(){pending=true;error=false;clearTimeout(timer);message('准备保存…');timer=setTimeout(save,450);renderBoxes();renderInspector();}
    const remember=()=>{undo.push(JSON.stringify({boxes:image().boxes,status:image().status}));if(undo.length>30)undo.shift();};
    function render(){
      root.replaceChildren();controls=[];
      const toolbar=el('div','det-toolbar'),upload=el('input');upload.type='file';upload.accept='image/*';upload.multiple=true;upload.hidden=true;
      upload.addEventListener('change',()=>change(async()=>{const files=[...(upload.files||[])];if(files.length>300)throw new Error('每次最多上传 300 张图片。');let done=0;try{for(const file of files){if(file.size>8*1024*1024)throw new Error('每张图片不能超过 8 MB。');const form=new FormData();form.append('label','图片');form.append('sample',file,file.name);await request(`/api/datasets/${current.dataset.id}/samples`,{method:'POST',body:form});message(`正在上传 ${++done}/${files.length}…`);}}finally{await refresh();message(`已上传 ${done} 张，请逐张标注。`);}}));
      const add=button('上传图片',()=>upload.click());if(!readOnly){toolbar.append(add,upload);controls.push(add);}
      const filterSelect=el('select');filterSelect.setAttribute('aria-label','按标注状态筛选');[['all','全部图片'],...Object.entries(states)].forEach(([value,text])=>{const option=el('option','',text);option.value=value;filterSelect.append(option);});filterSelect.value=filter;filterSelect.addEventListener('change',()=>{filter=filterSelect.value;renderFilm();});toolbar.append(filterSelect);
      if(!readOnly){
        const draw=button('画框',()=>{mode='draw';renderBoard();message('选择类别后，拖动画框。');}),select=button('选择 / 移动',()=>{mode='select';renderBoard();message('点击框可选中，拖动框移动，拖动角点调整大小。');}),back=button('撤销',()=>{if(saving||!undo.length)return;Object.assign(image(),JSON.parse(undo.pop()));selectedBox=-1;changed();}),saveButton=button('保存标注',save);
        const reload=button('重新载入标注',async()=>{if(saving)return;if(pending&&!await window.DatasetLibrary.confirm('放弃本页尚未保存的框，重新载入已保存标注？','重新载入'))return;pending=false;error=false;clearTimeout(timer);await change(refresh);});
        toolbar.append(draw,select,back,saveButton,reload);controls.push(draw,select,back,saveButton,reload);
      }
      statusNode=el('span','det-save-status',readOnly?'训练时的只读标注':pending?'准备保存…':'标注会自动保存');statusNode.setAttribute('role','status');toolbar.append(statusNode);root.append(toolbar);
      const layout=el('div','det-layout');film=el('div','det-film');film.setAttribute('aria-label','待标注图片列表');board=el('div','det-board');inspector=el('aside','det-inspector');layout.append(film,board,inspector);root.append(layout);
      root.append(el('p','det-help',readOnly?'这些框和类别来自当时训练的数据版本。':'先选类别，再拖动画框。一张图片可以有多个类别、多个目标。切到“选择 / 移动”可移动或拖动角点调整大小；Delete 删除选中的框，Ctrl+Z 撤销。请框出所有目标，再确认完成；没有目标的图片请单独确认。'));
      renderFilm();renderBoard();renderInspector();disabled();
    }
    function renderFilm(){
      film.replaceChildren();current.images.filter(row=>filter==='all'||row.status===filter).forEach(row=>{
        const item=button('',()=>{if(pending||saving){toast('标注正在保存，请稍等；保存失败时可点击保存标注重试。');return;}selected=row.id;selectedBox=-1;undo=[];renderFilm();renderBoard();renderInspector();},'det-thumb'+(row.id===selected?' active':''));
        const thumbnail=el('img');thumbnail.src=row.url;thumbnail.alt=row.name;thumbnail.loading='lazy';item.append(thumbnail,el('strong','',row.name),el('small','',`${states[row.status]} · ${row.boxes.length} 个框`));film.append(item);
      });if(!film.children.length)film.append(el('p','det-empty','暂无图片'));
    }
    function point(event,surface){const rect=surface.getBoundingClientRect(),row=image();const scale=Math.min(rect.width/row.width,rect.height/row.height);const left=(rect.width-row.width*scale)/2,top=(rect.height-row.height*scale)/2;return {x:Math.max(0,Math.min(1,(event.clientX-rect.left-left)/scale/row.width)),y:Math.max(0,Math.min(1,(event.clientY-rect.top-top)/scale/row.height))};}
    function renderBoard(){
      board.replaceChildren();const row=image();if(!row){board.append(el('p','det-empty',readOnly?'此版本没有图片':'上传图片后，即可在这里画框标注。'));return;}
      const surface=svg('svg',{viewBox:`0 0 ${row.width} ${row.height}`,role:'img','aria-label':`标注图片：${row.name}`,'data-mode':mode});surface.append(svg('image',{href:row.url,width:row.width,height:row.height}));boxLayer=svg('g',{});surface.append(boxLayer);board.append(surface);renderBoxes();
      if(readOnly)return;
      surface.addEventListener('pointerdown',event=>{
        if(saving||error||drag||event.button>0)return;event.preventDefault();const start=point(event,surface),target=event.target, index=target.dataset.index==null?-1:Number(target.dataset.index),corner=target.dataset.corner;
        if(mode==='select'&&index>=0){remember();selectedBox=index;classId=row.boxes[index].class_id;drag={start,index,box:{...row.boxes[index]},corner};}
        else if(mode==='draw'){
          if(!classes().length){toast('请先添加类别。');return;}remember();selectedBox=row.boxes.length;row.boxes.push({class_id:classId??classes()[0].id,x:start.x,y:start.y,width:0,height:0});drag={start,index:selectedBox,newBox:true};
        }else{selectedBox=-1;renderBoxes();renderInspector();return;}
        clearTimeout(timer); // Never autosave a half-drawn box.
        drag.pointerId=event.pointerId;
        surface.setPointerCapture?.(event.pointerId);renderBoxes();renderInspector();
      });
      surface.addEventListener('pointermove',event=>{
        if(!drag||event.pointerId!==drag.pointerId)return;const p=point(event,surface),b=row.boxes[drag.index],start=drag.start;
        if(drag.newBox){b.x=Math.min(p.x,start.x);b.y=Math.min(p.y,start.y);b.width=Math.abs(p.x-start.x);b.height=Math.abs(p.y-start.y);}
        else if(drag.corner){const original=drag.box,opposite={x:drag.corner.includes('w')?original.x+original.width:original.x,y:drag.corner.includes('n')?original.y+original.height:original.y};b.x=Math.min(p.x,opposite.x);b.y=Math.min(p.y,opposite.y);b.width=Math.abs(p.x-opposite.x);b.height=Math.abs(p.y-opposite.y);}
        else{b.x=Math.max(0,Math.min(1-b.width,drag.box.x+p.x-start.x));b.y=Math.max(0,Math.min(1-b.height,drag.box.y+p.y-start.y));}renderBoxes();
      });
      const end=event=>{
        if(!drag||event.pointerId!==drag.pointerId)return;
        const {index,box,newBox}=drag,b=row.boxes[index];
        drag=null;
        const unchanged=box&&['x','y','width','height'].every(key=>Math.abs(b[key]-box[key])<1e-9);
        if(event.type==='pointercancel'||unchanged||b.width*row.width<3||b.height*row.height<3){
          // A click selects a confirmed box. It must not invalidate its review.
          Object.assign(row,JSON.parse(undo.pop()));
          if(newBox)selectedBox=-1;
          renderBoxes();renderInspector();
          if(pending)timer=setTimeout(save,450);
          return;
        }
        row.status='unlabeled';changed();
      };
      surface.addEventListener('pointerup',end);surface.addEventListener('pointercancel',end);
    }
    function renderBoxes(){
      if(!boxLayer)return;boxLayer.replaceChildren();const row=image();if(!row)return;
      const stroke=Math.max(row.width/350,2),handle=Math.max(row.width/100,6);
      row.boxes.forEach((b,index)=>{
        const cls=classes().find(c=>c.id===b.class_id)||{label:'未知类别',color:'#8b5cf6'},x=b.x*row.width,y=b.y*row.height,w=b.width*row.width,h=b.height*row.height;
        const rect=svg('rect',{x,y,width:w,height:h,fill:selectedBox===index?cls.color+'22':'transparent',stroke:cls.color,'stroke-width':selectedBox===index?stroke*1.7:stroke,'data-index':index});boxLayer.append(rect);
        const label=svg('text',{x:x+4,y:Math.max(16,y+18),fill:cls.color,'font-size':Math.max(13,row.width/55),'font-weight':'600','paint-order':'stroke',stroke:'white','stroke-width':2,'pointer-events':'none'});label.textContent=cls.label;boxLayer.append(label);
        if(selectedBox===index&&!readOnly&&mode==='select')[[x,y,'nw'],[x+w,y,'ne'],[x,y+h,'sw'],[x+w,y+h,'se']].forEach(([hx,hy,corner])=>boxLayer.append(svg('rect',{x:hx-handle/2,y:hy-handle/2,width:handle,height:handle,fill:'white',stroke:cls.color,'stroke-width':stroke,'data-index':index,'data-corner':corner})));
      });
    }
    function renderInspector(){
      controls=controls.filter(n=>n.isConnected);inspectorControls=[];
      inspector.replaceChildren();const row=image();inspector.append(el('h3','','目标类别'));
      if(!readOnly){const select=el('select');select.setAttribute('aria-label','当前画框类别');classes().forEach(cls=>{const option=el('option','',cls.label);option.value=String(cls.id);select.append(option);});select.value=String(classId??classes()[0]?.id??'');select.addEventListener('change',()=>{classId=Number(select.value);if(selectedBox>=0&&mode==='select'&&!saving){remember();row.boxes[selectedBox].class_id=classId;row.status='unlabeled';changed();}});inspector.append(select);controls.push(select);}
      const list=el('div','det-classes');classes().forEach(cls=>{
        const item=el('div','det-class'),dot=el('i');dot.style.background=cls.color;item.append(dot);
        if(readOnly)item.append(el('span','',cls.label));else{
          const input=el('input');input.value=cls.label;input.maxLength=40;input.setAttribute('aria-label',`类别名称 ${cls.label}`);input.addEventListener('change',()=>change(async()=>{await request(`/api/datasets/${current.dataset.id}/classes`,{method:'POST',body:new URLSearchParams({label:input.value.trim(),previous:cls.label})});await refresh();}));item.append(input);controls.push(input);
          const remove=button('×',()=>change(async()=>{await request(`/api/datasets/${current.dataset.id}/classes`,{method:'POST',body:new URLSearchParams({label:cls.label,remove:true})});await refresh();}),'');remove.setAttribute('aria-label',`删除类别 ${cls.label}`);item.append(remove);controls.push(remove);
        }list.append(item);
      });inspector.append(list);
      if(!readOnly){const add=button('＋ 添加类别',()=>change(async()=>{let index=classes().length+1;while(classes().some(c=>c.label===`类别${index}`))index++;await request(`/api/datasets/${current.dataset.id}/classes`,{method:'POST',body:new URLSearchParams({label:`类别${index}`})});await refresh();}));inspector.append(add);controls.push(add);}
      if(!row)return;
      inspector.append(el('h3','','本图标注'),el('p','det-annotation-state',`${states[row.status]} · ${row.boxes.length} 个框`));
      row.boxes.forEach((box,index)=>{const cls=classes().find(c=>c.id===box.class_id),line=el('div','det-box-row'+(selectedBox===index?' active':''));line.append(button(`${index+1}. ${cls?.label||'未知'}`,()=>{selectedBox=index;classId=box.class_id;mode='select';renderBoard();renderInspector();},''));if(!readOnly){const remove=button('删除',()=>{if(saving)return;remember();row.boxes.splice(index,1);selectedBox=-1;row.status='unlabeled';changed();},'');line.append(remove);controls.push(remove);}inspector.append(line);});
      if(!readOnly){
        const done=button('确认标注完成',()=>{if(saving)return;if(!row.boxes.length){toast('请先画框，或点击确认无目标。');return;}remember();row.status='labeled';changed();save();}),empty=button('确认无目标',()=>{if(saving)return;if(row.boxes.length){toast('请先删除本图所有框。');return;}remember();row.status='empty';changed();save();});
        const remove=button('删除图片',async()=>{if(saving||pending)return;if(!await window.DatasetLibrary.confirm(`删除“${row.name}”和当前标注？训练时快照会保留。`,'删除图片'))return;await change(async()=>{await request(`/api/datasets/${current.dataset.id}/samples/${row.id}`,{method:'DELETE'});await refresh();});},'secondary-button ds-danger');inspector.append(done,empty,remove);controls.push(done,empty,remove);
      }disabled();
    }
    const key=event=>{if(disposed||readOnly||saving||drag||root.closest('[hidden]')||/INPUT|TEXTAREA|SELECT/.test(event.target.tagName))return;if(event.key==='Delete'&&selectedBox>=0){event.preventDefault();remember();image().boxes.splice(selectedBox,1);selectedBox=-1;image().status='unlabeled';changed();}if((event.ctrlKey||event.metaKey)&&event.key==='z'&&undo.length){event.preventDefault();Object.assign(image(),JSON.parse(undo.pop()));selectedBox=-1;changed();}};
    const beforeUnload=event=>{if(pending||saving){event.preventDefault();event.returnValue='';}};
    document.addEventListener('keydown',key);window.addEventListener('beforeunload',beforeUnload);render();
    const api={get locked(){return pending||saving||Boolean(drag);},destroy(){disposed=true;clearTimeout(timer);document.removeEventListener('keydown',key);window.removeEventListener('beforeunload',beforeUnload);root.remove();if(active===api)active=null;}};
    active=api;return api;
  }
  window.DetectionAnnotator={mount,get locked(){return Boolean(active?.locked);},dispose(){active?.destroy();}};
})();
