'use strict';
(() => {
  const $=id=>document.getElementById(id),token=location.hash.slice(1),fields=Object.create(null);let busy=false;
  // A second share URL can change only the fragment, leaving the old form mounted.
  window.addEventListener('hashchange',()=>location.reload());
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);return n;};
  async function request(options){
    if(!token)throw Error('分享链接无效或已删除。');
    let r,v;
    try{
      r=await fetch('/api/tabular/share/'+encodeURIComponent(token),options);
      v=await r.json();
    }catch{throw Error('无法读取模型数据，请检查本机服务后重试。');}
    if(!r.ok)throw Error(typeof v?.detail==='string'?v.detail:'操作未完成。');
    return v;
  }
  request().then(info=>{$('title').textContent=info.name;$('description').textContent=`使用你的线索，${info.task==='classification'?'判断':'预测'}“${info.target}”。`;
    info.fields.forEach(f=>{const label=el('label',f.name);let n;if(f.type==='category'){n=el('select');[['','未知 / 空值'],...f.categories.map(c=>[c,c])].forEach(([v,text])=>{const o=el('option',text);o.value=v;n.append(o);});}else{n=el('input');n.type='number';n.step='any';n.placeholder='可留空，使用训练中位数';}fields[f.name]=n;n.addEventListener('input',()=>{if(!busy)$('result').textContent='输入已修改，请重新预测。';});label.append(n);$('fields').append(label);});$('form').hidden=false;
  }).catch(e=>{$('description').textContent=e.message;});
  $('form').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;busy=true;$('predict').disabled=true;$('result').textContent='正在预测…';Object.values(fields).forEach(n=>n.disabled=true);try{const result=await request({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rows:[Object.fromEntries(Object.entries(fields).map(([k,n])=>[k,n.value]))]})});const answer=result.results[0];$('result').replaceChildren(el('h2',typeof answer.value==='number'?Number(answer.value.toFixed(4)):answer.value));(answer.probabilities||[]).forEach(p=>$('result').append(el('p',`${p.label}：${(p.value*100).toFixed(1)}%`)));if(answer.probabilities)$('result').append(el('p','类别概率是模型估计，不代表结果必然正确。'));result.warnings.forEach(w=>$('result').append(el('p',w)));}catch(error){$('result').textContent=error.message;}finally{busy=false;$('predict').disabled=false;Object.values(fields).forEach(n=>n.disabled=false);}});
})();
