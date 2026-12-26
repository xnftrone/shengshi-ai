'use strict';
(() => {
  const $=id=>document.getElementById(id), C=window.VoiceAssistantCore;
  const outline=[
    ['AI初体验——它真的看懂、听懂了吗？','用图片和语音给校园 AI 小助手做上岗测试。'],
    ['给AI准备好数据','创建数据集，检查类别、数量与样本质量。'],
    ['训练我的第一个图片分类器','用自己的样本训练、预测，再改进。'],
    ['高分就代表学会了吗？','区分训练、验证和独立测试，寻找模型的盲点。'],
    ['让AI预测一个数','从误差与损失推导梯度，分别研究后再同时学习两个参数。'],
    ['问问邻居','从勾股定理推导距离，用K值、缩放与新数据证据做分类。'],
    ['没有标准答案也能分组吗？','为校园安排服务点，推导平均位置，比较K与初始布局。'],
    ['亲手调权重','看懂连接、权重、偏置与激活，识别15盏灯的0和1，推导梯度并检验新图案。'],
    ['图像侦探','逐格计算卷积，理解共享权重与池化，训练并检验新位置图案。'],
    ['AI创作校园小诗','提出要求，核查格式，评价与修改生成内容。'],
    ['奖励怎样教会机器人','从送书任务推导Q经验更新，比较探索与奖励怎样影响路线。'],
    ['校园AI作品发布','回到自己的图片分类项目，用新样本独立测试并介绍作品。']
  ];
  const stepNames=['领取任务','看图测试','语音测试','上岗建议'];
  const freshVoice=()=>({said:'',raw:'',text:'',source:'',model:'',intent:null,executed:null,judgement:'',note:''});
  const state={view:'overview',step:0,opening:'',guess:'',blur:'medium',ocr:{clean:null,blur:null},ocrCheck:'',ocrNote:'',voiceRound:0,voiceGuess:'',voice:[freshVoice(),freshVoice()],recommend:{image:'',voice:'',check:'',unknown:''},quiz:[null,null],name:''};
  let active=false,ocrEpoch=0,ocrController=null,ocrBusy='',ocrStatus='',voiceStatus='点击说话开始录音；也可以选择文字备用。',voicePhase='idle',timerClock=null,timerRound=null;
  const timer=new C.Timer();
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const b=(action,label,kind='secondary',extra='')=>`<button type="button" class="course-button ${kind}" data-action="${action}" ${extra}>${label}</button>`;
  const field=(label,key,value,placeholder,rows=2)=>`<label class="course-field">${label}<textarea rows="${rows}" maxlength="1000" data-field="${key}" placeholder="${placeholder}">${esc(value)}</textarea></label>`;
  const select=(key,value,options)=>`<select data-field="${key}" aria-label="${key==='ocrCheck'?'识别观察':'语音观察'}"><option value="">请选择你的实际观察</option>${options.map(o=>`<option ${value===o?'selected':''}>${o}</option>`).join('')}</select>`;
  function done(){return[!!state.opening,!!(state.ocr.clean&&state.ocr.blur&&state.ocrCheck&&state.ocrNote.trim()),state.voice.every(v=>v.executed&&v.judgement)&&!!state.voiceGuess, Object.values(state.recommend).every(v=>v.trim())&&state.quiz.every(v=>v!==null)];}
  function cancelOCR(){ocrEpoch++;ocrController?.abort();ocrController=null;if(ocrBusy)ocrStatus='识别已取消，请重新点击识别。';ocrBusy='';}
  function stopTransient(){cancelOCR();recorder.cancel('已停止录音或识别。回来后可重新点击说话。');if(timer.state==='running')timer.pause();clearInterval(timerClock);timerClock=null;}
  function setView(view, open){
    if(!active||window.CourseLessonTwo?.canLeave()===false||window.CourseLessonThree?.canLeave()===false||window.CourseLessonFour?.canLeave()===false||window.CourseLessonFive?.canLeave()===false||window.CourseLessonSix?.canLeave()===false||window.CourseLessonSeven?.canLeave()===false||window.CourseLessonEight?.canLeave()===false||window.CourseLessonNine?.canLeave()===false||window.CourseLessonTen?.canLeave()===false||window.CourseLessonTwelve?.canLeave()===false||window.CourseLessonEleven?.canLeave()===false)return false;
    deactivate();
    active=true;
    state.view=view;
    render(open);
    recordLocation();
    return true;
  }
  function setStep(step){stopTransient();state.step=step;state.view='lesson';render();$('courseLessonTitle')?.focus();}
  function heading(kicker,title,description){return`<header class="course-heading"><div><p class="course-kicker">${kicker}</p><h1>${title}</h1><p>${description}</p></div></header>`;}
  const series=[
    {view:'intro',name:'AI入门与应用',symbol:'sparkles',count:outline.length,number:1,title:outline[0][0],
      task:'读一张校园通知，试两条语音指令，找出需要人来核对的地方。'},
    {view:'machine',name:'机器学习入门',symbol:'database',count:window.MLLinearContent.outline.length,number:1,title:window.MLLinearContent.outline[0],
      task:'给校园植物设置浇水门槛，再用新记录检验你的选择。',
      list:root=>window.MLLinearCourse.showOutline(root),start:root=>window.MLLinearCourse.showIntro(root)},
    {view:'neural',name:'神经网络与生成',symbol:'aperture',count:window.NNNeuronContent.outline.flatMap(([,titles])=>titles).length,number:16,title:window.NNAttentionContent.title,
      task:'把“阅读”换成“整理”，观察“图书”的表示怎样随上下文变化。',
      list:root=>window.NNNeuronCourse.showOutline(root),start:root=>window.NNNeuronCourse.showAttention(root)},
    {view:'decision',name:'强化学习与智能决策',symbol:'refresh',count:window.RLIntroContent.outline.flatMap(([,titles])=>titles).length,number:1,title:window.RLIntroContent.title,
      task:'选一条送书路线，记录每步奖励，看看下一次选择会怎样改变。',
      list:root=>window.RLIntroCourse.showOutline(root),start:root=>window.RLIntroCourse.showFirst(root)}
  ];
  function learningPath(){
    const {routes, lessons, last, source}=window.LearningPath;
    const resume=last();
    const lesson=resume || routes[0];
    const url=id=>'/static/studio.html#'+id;
    const number=id=>String(routes.findIndex(item=>item.id===id)+1).padStart(2,'0');
    return `<section class="pathway" aria-label="动手学 AI">
      <div class="pathway-lead">
        <div><p>${resume?'上次打开':'从这里开始'}　/　第 ${number(lesson.id)} 课　·　${source(lesson.id)}</p>
          <h1>${esc(lesson.title)}</h1>
          <p>${esc(lesson.guide[0])}</p>
          <a class="pathway-go" href="${url(lesson.id)}">${resume?'再进这节课':'开始第一课'} <span aria-hidden="true">→</span></a>
          ${resume && lesson.id!==routes[0].id?`<a class="pathway-reset" href="${url(routes[0].id)}">从第一课开始</a>`:''}
        </div>
        <div class="pathway-first"><strong>进课后先做这件事</strong><p>${esc(lesson.guide[1])}</p></div>
      </div>
      <header><h2>课程路线 <small>${routes.length} 课</small></h2>
        <a class="studio-gate" href="/static/studio.html" target="_blank" rel="noopener">查找课程 ↗</a></header>
      <div class="pathway-units">${lessons.map(([topic,items],i)=>`
        <details ${items.some(([id])=>id===lesson.id)?'open':''}>
          <summary><span>单元 ${i+1}</span>${esc(topic)}<small>${items.length} 课</small></summary>
          ${items.map(([id,title])=>`<a href="${url(id)}"><span>${number(id)}</span>${esc(title)}<small>${source(id)}</small></a>`).join('')}
        </details>`).join('')}</div>
    </section>`;
  }
  function overview(){
    const total=series.reduce((sum,s)=>sum+s.count,0);
    return learningPath()+`<header class="course-catalog-title"><h2>拓展讲义</h2><p>${series.length} 个系列 · ${total} 个单元</p></header>
      <div class="course-series-grid">${series.map(s=>`
        <article class="course-series" data-series="${s.view}">
          <header><span data-icon="${s.symbol}"></span><h2>${s.name}</h2><span>${s.count} 节课</span></header>
          <p class="course-pick">推荐 · 第 ${s.number} 课</p>
          <h3>${esc(s.title)}</h3>
          <p>${s.task}</p>
          <div class="course-actions">
            ${b('series-start','开始学习','primary',`data-value="${s.view}" aria-label="开始学习${esc(s.title)}"`)}
            ${b('series-list','查看课表','secondary',`data-value="${s.view}" aria-label="查看${s.name}课表"`)}
          </div>
        </article>`).join('')}</div>`;
  }
  function introOutline(){
    return `<div class="course-lesson-top"><div><p class="course-kicker">12 节课 · 每课约 45 分钟</p><h1>AI入门与应用</h1></div>${b('overview','课程总览')}</div>
      <p>从体验出发，做出自己的 AI 作品。无需编程，建议两人一组，轮流操作和记录。</p>`+
      `<h2 class="course-section-title">12课的学习路线</h2><div class="course-outline">${outline.map(([title,desc],i)=>`<article class="course-outline-card ${i<12?'open':''}"><span class="course-number">${String(i+1).padStart(2,'0')}</span><div><h3>${title}</h3><p>${desc}</p></div>${i<12?b(['lesson','lesson-two','lesson-three','lesson-four','lesson-five','lesson-six','lesson-seven','lesson-eight','lesson-nine','lesson-ten','lesson-eleven','lesson-twelve'][i],'开始学习','primary'):'<span class="course-tag muted">待开放</span>'}</article>`).join('')}</div>`+
      `<details class="course-teacher"><summary>给老师：本系列如何使用？</summary><p>前4课建立“数据—训练—新样本检验”的主线，5～9课用小实验理解预测与网络，10～11课体验生成和智能决策，第12课回到第2～4课的图片分类项目。当前第1～12课已全部开放。</p><p>每组一台电脑，第1课语音环节需要麦克风。无法录音时可以用文字备用，但不能据此评价语音识别能力。第2课制作图片数据集，可上传、拍摄或逐张选择课堂素材。</p></details>`;
  }
  function intro(){return`<div class="course-mission"><span class="course-tag">校园AI小助手上岗测试 · 约5分钟</span><h2>今天，你是小助手的验收员。</h2><p>学校想让 AI 帮忙读通知、设置计时器。它真的能胜任吗？先亲手测试，再用证据给建议。</p><div class="course-two"><article class="course-assistant"><span class="course-symbol">文</span><h3>看图助手</h3><p>图片 → 识别出的文字</p><small>考察：通知变模糊后，还能读对吗？</small></article><article class="course-assistant"><span class="course-symbol mint">声</span><h3>语音助手</h3><p>声音 → 文字 → 准备执行的事情</p><small>考察：换一种说法，它还能理解吗？</small></article></div></div><section class="course-card"><h3>先选一个：你现在会怎么做？</h3><p>AI 报出了活动时间，你会直接采用，还是先对照通知检查？这只是你的初始想法。</p><div class="course-actions">${['直接采用','先检查再采用','还不确定'].map((o,i)=>b('opening',o,state.opening===o?'chosen':'secondary',`data-value="${i}" aria-pressed="${state.opening===o}"`)).join('')}</div><p class="course-status">${state.opening?'初始想法已记录。完成两项测试后，再看看你的想法有没有变化。':'还没有选择。这里暂不公布结论，先留下你的想法。'}</p>${b('next','领取测试单，开始看图 →','primary')}</section>`;}
  function ocrCard(key){const clean=key==='clean',result=state.ocr[key],asset=clean?'clean':state.blur;return`<article class="course-card course-ocr-card"><header><span class="course-tag">${clean?'A · 清晰图片':'B · 只改变清晰度'}</span><h3>${clean?'先测试清晰通知':state.blur==='strong'?'再测试更模糊通知':'再测试模糊通知'}</h3></header><img class="course-notice" src="/static/courses/lesson-01/notice-${asset}.png" alt="${clean?'清晰':'模糊'}的校园阅读活动模拟通知"><div class="course-actions">${b('ocr',ocrBusy===key?'正在本机识别…':'识别这张图片','primary',`data-key="${key}" ${ocrBusy||!clean&&!state.guess?'disabled':''}`)}${ocrBusy===key?b('cancel-ocr','取消识别'):''}</div><div class="course-output" aria-label="${clean?'清晰图':'模糊图'}识别结果"><strong>AI实际识别的文字</strong>${result?`<pre>${esc(result.text||'（没有识别到文字）')}</pre><small>${esc(result.message)} · ${result.count??0}行 · 本地 OCR</small>`:`<p>${!clean&&!state.guess?'请先在上方留下猜测，再识别这张图。':'尚未识别。点击按钮后，这里才会显示真实结果。'}</p>`}</div></article>`;}
  function imageTest(){return`<div class="course-instruction"><span class="course-tag">约17分钟</span><h2>同一张通知，变模糊会怎样？</h2><p>① 先识别清晰图　② 留下猜测，识别模糊图　③ 对照原通知，核对时间和地点。</p><small>本次只改变清晰度，内容和排版相同。OCR 识别结果可能全对，也可能有错，按实际观察记录。</small></div><section class="course-card course-compact"><label class="course-field">先猜测：图片变模糊后，识别会怎样？<select data-field="guess"><option value="">先选你的猜测</option>${['可能仍然全对','可能漏字或认错字','还不确定'].map(o=>`<option ${state.guess===o?'selected':''}>${o}</option>`).join('')}</select></label><label class="course-field">B图的清晰度<select data-field="blur" ${ocrBusy?'disabled':''}><option value="medium" ${state.blur==='medium'?'selected':''}>模糊</option><option value="strong" ${state.blur==='strong'?'selected':''}>更模糊</option></select><small>换档后会清除B图旧结果，需重新识别；A图保留。</small></label></section><p id="courseOCRStatus" class="course-status" role="status">${esc(ocrStatus||'两次结果会并排保留。首次识别可能需要等待模型加载。')}</p><div class="course-two">${ocrCard('clean')}${ocrCard('blur')}</div><section class="course-card"><h3>对照原通知，留下你的观察</h3><details><summary>展开核对原通知内容</summary><p>校园阅读活动<br>时间：星期五下午3点<br>地点：图书馆二楼<br>请携带阅读记录本</p></details><label class="course-field">两次识别实际表现怎样？${select('ocrCheck',state.ocrCheck,['两张都识别正确','模糊图有漏字或错字','两张都有需要核对的地方','结果与预想不同，见我的记录'])}</label>${field('你改变了什么？结果怎样？以后读通知要重点核对什么？','ocrNote',state.ocrNote,'例如记录某个字是否读对、时间和地点有没有变化。不需要为了实验而找出一个错误。')}<div class="course-actions">${b('next','记录好了，进行语音测试 →','primary')}</div></section>`;}
  function voicePrompt(round){return round===0?'请设置一个30秒的倒计时':'请设置一个半分钟的倒计时';}
  function intentText(intent){return intent?`启动 ${intent.seconds} 秒倒计时`:'还没有检查意图';}
  function voiceTest(){const r=state.voiceRound,v=state.voice[r],busy=voicePhase!=='idle';return`<div class="course-instruction"><span class="course-tag">约15分钟</span><h2>说对、听对，就一定做对了吗？</h2><p>① 说一句话　② 核对识别文字　③ 检查准备做的事　④ 你确认后才执行。</p><small>声音在本机临时识别，不保存录音。第二次只改变说法，尽量保持相同环境和音量。</small></div><div class="course-actions course-rounds">${[0,1].map(i=>b('round',`测试${i+1} · ${i===0?'30秒':'半分钟'}${state.voice[i].executed?' ✓':''}`,r===i?'chosen':'secondary',`data-value="${i}" aria-pressed="${r===i}"`)).join('')}</div>${r===1?`<section class="course-card"><label class="course-field">先猜一猜：“半分钟”和“30秒”，助手会准备做同一件事吗？<select data-field="voiceGuess"><option value="">先留下猜测，再开始测试2</option>${['会，都是30秒','可能理解成不同的事','还不确定'].map(o=>`<option ${state.voiceGuess===o?'selected':''}>${o}</option>`).join('')}</select></label></section>`:''}<div class="course-three"><section class="course-card"><span class="course-number">1</span><h3>我说的话</h3><p class="course-command">“${voicePrompt(r)}”</p><p>请照着说，也可用自己的说法，记下你实际说的内容。</p>${field('我实际说了什么（用于核对）','said',v.said,'可以写下原句；不要把识别结果当成原句。')}<div class="course-actions">${b('mic',voicePhase==='starting'?'正在打开麦克风…':voicePhase==='recording'?'说完了，识别文字':'点击说话','primary',`${['starting','recognizing'].includes(voicePhase)||r===1&&!state.voiceGuess?'disabled':''}`)}${busy?b('cancel-mic','取消'):''}</div><meter id="courseMicLevel" min="0" max="1" value="0" aria-label="麦克风音量"></meter><p class="course-status" id="courseVoiceStatus" role="status">${esc(voiceStatus)}</p>${b('text-mode','麦克风不可用，改用文字备用','text',`${busy||r===1&&!state.voiceGuess?'disabled':''}`)}<small>文字备用只体验理解与执行，不作为语音识别成绩。</small></section><section class="course-card"><span class="course-number">2</span><h3>它识别出的文字</h3><div class="course-output"><strong>${v.source==='text'?'文字备用 · 没有语音识别':v.source==='audio'?'原始转录 · 保留供核对':'等待一次真实识别'}</strong><pre>${esc(v.raw||'尚无结果')}</pre>${v.model?`<small>${esc(v.model)}</small>`:''}</div><label class="course-field">核对后用于理解的文字<textarea id="courseVoiceText" rows="3" maxlength="500" data-field="voiceText" ${!v.source||busy?'disabled':''} placeholder="录音后可在这里改正听错的字；或先选择文字备用。">${esc(v.text)}</textarea><small id="courseEditMark">${v.source==='audio'&&v.text!==v.raw?'已人工修改：接下来理解的是修改后的文字。':'原始识别文字会一直保留。'}</small></label>${b('parse','检查准备执行的事情 →','primary',`${!v.text.trim()||busy?'disabled':''}`)}</section><section class="course-card"><span class="course-number">3</span><h3>它准备做什么？</h3><div id="courseIntent" class="course-intent"><strong>${esc(intentText(v.intent))}</strong><p>${v.intent?(v.intent.seconds===30?'与本次目标“30秒”一致，仍请你核对后确认。':'注意：本次目标是30秒，当前理解与目标不同。可以返回修改文字再检查。'):'先点击左侧“检查准备执行的事情”，计时器不会自动启动。'}</p></div>${b('execute','我已核对，确认执行','primary',`${!v.intent||busy?'disabled':''}`)}<div class="course-timer"><output id="courseTimerValue">00:00</output><p id="courseTimerState"></p><div class="course-actions">${b('pause','暂停计时','secondary','id="coursePause"')}${b('stop-timer','停止计时','secondary','id="courseStopTimer"')}</div></div><small>切换步骤、测试或离开课程时，会暂停计时并停止录音。</small></section></div><section class="course-card"><h3>这次在哪一步需要人帮忙？</h3><label class="course-field">按本次实际情况记录${select('voiceJudgement',v.judgement,['文字和执行意图都正确','原始文字听错，人工修改后再执行','文字正确，但执行意图不对','文字和执行意图都需检查','文字备用：仅检查理解与执行'])}</label>${field('我的观察（选填）','voiceNote',v.note,'可以记录原句、错字、修改或执行时长。')}<div class="course-record-list">${state.voice.map((item,i)=>`<div><strong>测试${i+1} · ${i?'半分钟':'30秒'}</strong><p>${item.executed?`${item.executed.source==='audio'?'真实录音':'文字备用'} → ${esc(item.executed.text)} → 已确认启动 ${item.executed.seconds} 秒`:'还没有确认执行'}</p><small>${esc(item.judgement||'观察尚未填写')}</small></div>`).join('')}</div><div class="course-actions">${r===0?b('round','换说法，进行测试2 →','primary','data-value="1"'):b('next','带着证据，写上岗建议 →','primary')}</div></section>`;}
  const quiz=[
    {q:'新通知的大部分文字都识别对了，活动时间可以不核对吗？',answers:['可以，其他字都对了','仍要对照原通知核对时间'],correct:1,explain:'大部分正确不保证关键信息正确。时间、地点等信息即使只错一个字，也可能影响实际行动。'},
    {q:'助手把“半分钟”听成了正确的文字，是否说明它一定会设置正确的计时？',answers:['还要核对它准备执行的事情','听对文字就一定会做对'],correct:0,explain:'语音转成文字与理解执行意图是两个环节。文字正确以后，仍应确认是倒计时、具体多少秒，再执行。'}
  ];
  function evidence(){const a=state.ocr.clean,d=state.ocr.blur;return`<div class="course-two"><article class="course-evidence"><h3>看图测试证据</h3><p>清晰图：${a?'已识别':'未识别'}；${state.blur==='strong'?'更模糊':'模糊'}图：${d?'已识别':'未识别'}</p><p>${esc(state.ocrCheck||'还没有填写结果观察')}</p><p>${esc(state.ocrNote||'还没有留下观察记录')}</p></article><article class="course-evidence"><h3>语音测试证据</h3>${state.voice.map((v,i)=>`<p>测试${i+1}：${v.executed?`${v.executed.source==='text'?'文字备用':'真实录音'} · 已确认 ${v.executed.seconds} 秒`:'未确认执行'}<br>${esc(v.judgement||'还没有填写观察')}</p>`).join('')}</article></div>`;}
  function advice(){return`<div class="course-instruction"><span class="course-tag">约8分钟</span><h2>它适合上岗吗？让证据来说话。</h2><p>先回看记录，再写出适合做什么、需要检查什么，以及还不能确定什么。</p></div>${evidence()}<section class="course-card"><h3>我的上岗建议卡</h3><label class="course-field">小组名称或姓名（选填）<input type="text" maxlength="50" data-field="name" value="${esc(state.name)}" placeholder="只用于你导出的记录"></label><div class="course-two">${field('看图助手适合做什么？依据是什么？','recommend.image',state.recommend.image,'结合刚才的两张图，不把一次表现推广到所有图片。')}${field('语音助手适合做什么？依据是什么？','recommend.voice',state.recommend.voice,'如果使用文字备用，请说明尚未测试语音识别。')}${field('真正使用前，我会重点检查什么？','recommend.check',state.recommend.check,'根据观察写下你的检查办法。')}${field('这次测试还不能确定什么？','recommend.unknown',state.recommend.unknown,'例如换一张通知、换一个人说话，结果会怎样？')}</div></section><section class="course-card"><h3>换个情境，还会判断吗？</h3>${quiz.map((q,i)=>`<div class="course-quiz"><p><strong>${i+1}. ${q.q}</strong></p><div class="course-actions">${q.answers.map((a,j)=>b('quiz',a,state.quiz[i]===j?'chosen':'secondary',`data-q="${i}" data-value="${j}" aria-pressed="${state.quiz[i]===j}"`)).join('')}</div>${state.quiz[i]!==null?`<p class="course-feedback">${state.quiz[i]===q.correct?'这个判断考虑到了关键环节。':'再想一想这两个环节。'}${q.explain}</p>`:''}</div>`).join('')}</section><section class="course-card course-finish"><h3>带走你的学习记录</h3><p id="courseCompletion">${completionText()}</p><p>记录保留在本次打开的页面中；切换课内步骤或一级菜单不会清空，刷新或关闭网页会丢失。请及时导出。</p><div class="course-actions">${b('export','导出学习记录 .txt','primary')}${b('overview','返回课程纲要')}</div><details><summary>下一课预告：给AI准备好数据</summary><p>下一课将收集与整理图片样本，建立自己的数据集。第2课已开放，返回课程纲要即可开始准备数据。</p></details></section>`;}
  function completionText(){const d=done();return d.every(Boolean)?'四步记录已齐全。导出后，和同伴交流你的依据与建议。':`还有记录待补充：${d.map((yes,i)=>yes?'':stepNames[i]).filter(Boolean).join('、')}。也可以先导出当前记录。`;}
  function render(open){
    const root=$('coursesPage');if(!root)return;
    document.querySelectorAll('#coursesSecondaryNav button').forEach(n=>{n.classList.toggle('active',n.dataset.courseView===state.view||['lesson','lesson-two','lesson-three','lesson-four','lesson-five','lesson-six','lesson-seven','lesson-eight','lesson-nine','lesson-ten','lesson-eleven','lesson-twelve'].includes(state.view)&&n.dataset.courseView==='intro');n.setAttribute('aria-pressed',String(n.classList.contains('active')));});
    if(open){open(root);return;}
    if(state.view==='decision'){if(!window.RLIntroCourse?.active&&!window.RLTaskCourse?.active&&!window.RLReturnCourse?.active&&!window.RLExploreCourse?.active&&!window.RLValueCourse?.active&&!window.RLBellmanCourse?.active&&!window.RLPlanCourse?.active&&!window.RLMonteCourse?.active&&!window.RLTDCourse?.active&&!window.RLQLearningCourse?.active&&!window.RLSarsaCourse?.active&&!window.RLRewardCourse?.active&&!window.RLApproxCourse?.active&&!window.RLQNetworkCourse?.active&&!window.RLReplayCourse?.active&&!window.RLPolicyCourse?.active&&!window.RLActorCourse?.active&&!window.RLEvaluateCourse?.active&&!window.RLTrafficCourse?.active&&!window.RLProjectCourse?.active)window.RLIntroCourse.mount(root);return;}
    if(state.view==='neural'){if(!window.NNNeuronCourse?.active&&!window.NNActivationCourse?.active&&!window.NNHiddenCourse?.active&&!window.NNForwardCourse?.active&&!window.NNLossCourse?.active&&!window.NNBackpropCourse?.active&&!window.NNBatchesCourse?.active&&!window.NNTroubleshootCourse?.active&&!window.NNGeneralizeCourse?.active&&!window.NNConvolutionCourse?.active&&!window.NNCNNCourse?.active&&!window.NNCNNTrainCourse?.active&&!window.NNRNNCourse?.active&&!window.NNMemoryCourse?.active&&!window.NNEmbeddingCourse?.active&&!window.NNAttentionCourse?.active&&!window.NNLanguageCourse?.active&&!window.NNAutoencoderCourse?.active&&!window.NNGANCourse?.active&&!window.NNDiffusionCourse?.active)window.NNNeuronCourse.mount(root);return;}
    if(state.view==='machine'){if(!window.MLLinearCourse.active&&!window.MLIntroCourse?.active&&!window.MLTableCourse?.active&&!window.MLPrepareCourse?.active&&!window.MLGradientCourse?.active&&!window.MLMultiCourse?.active&&!window.MLFitCourse?.active&&!window.MLKnnCourse?.active&&!window.MLProbabilityCourse?.active&&!window.MLLogisticCourse?.active&&!window.MLMetricsCourse?.active&&!window.MLTreeCourse?.active&&!window.MLForestCourse?.active&&!window.MLBayesCourse?.active&&!window.MLSVMCourse?.active&&!window.MLClusterCourse?.active&&!window.MLPCACourse?.active&&!window.MLEngineeringCourse?.active&&!window.MLSelectionCourse?.active&&!window.MLResearchCourse?.active)window.MLLinearCourse.mount(root);return;}
    if(state.view==='overview'){root.innerHTML=overview();window.hydrateIcons?.(root);return;}
    if(state.view==='intro'){root.innerHTML=introOutline();return;}
    if(state.view==='lesson-two'){if(!window.CourseLessonTwo.active)window.CourseLessonTwo.mount(root);return;}
    if(state.view==='lesson-twelve'){if(!window.CourseLessonTwelve.active)window.CourseLessonTwelve.mount(root);return;}
    if(state.view==='lesson-eleven'){if(!window.CourseLessonEleven.active)window.CourseLessonEleven.mount(root);return;}
    if(state.view==='lesson-ten'){if(!window.CourseLessonTen.active)window.CourseLessonTen.mount(root);return;}
    if(state.view==='lesson-nine'){if(!window.CourseLessonNine.active)window.CourseLessonNine.mount(root);return;}
    if(state.view==='lesson-eight'){if(!window.CourseLessonEight.active)window.CourseLessonEight.mount(root);return;}
    if(state.view==='lesson-seven'){if(!window.CourseLessonSeven.active)window.CourseLessonSeven.mount(root);return;}
    if(state.view==='lesson-six'){if(!window.CourseLessonSix.active)window.CourseLessonSix.mount(root);return;}
    if(state.view==='lesson-five'){if(!window.CourseLessonFive.active)window.CourseLessonFive.mount(root);return;}
    if(state.view==='lesson-four'){if(!window.CourseLessonFour.active)window.CourseLessonFour.mount(root);return;}
    if(state.view==='lesson-three'){if(!window.CourseLessonThree.active)window.CourseLessonThree.mount(root);return;}
    if(state.view!=='lesson'){const names={machine:'机器学习入门',neural:'神经网络与生成',decision:'强化学习与智能决策'};root.innerHTML=heading('课程系列 · 待开放',names[state.view],'这个系列的课程将陆续设计。目前可以学习“AI入门与应用”的第1～12课。')+b('overview','查看已开放课程','primary');return;}
    const d=done();root.innerHTML=`<div class="course-lesson-top"><div><p class="course-kicker">AI入门与应用 / 第1课 · 45分钟</p><h1 id="courseLessonTitle" tabindex="-1">AI初体验——它真的看懂、听懂了吗？</h1></div>${b('overview','课程纲要')}</div><nav class="course-steps" aria-label="第1课学习步骤">${stepNames.map((name,i)=>b('step',`<span>${String(i+1).padStart(2,'0')}</span>${name}<small>${d[i]?'已记录':'待记录'}</small>`,i===state.step?'chosen':'secondary',`data-value="${i}" aria-current="${i===state.step?'step':'false'}"`)).join('')}</nav><div class="course-stage">${[intro,imageTest,voiceTest,advice][state.step]()}</div><details class="course-teacher"><summary>教师提示与遇到问题怎么办？</summary><p>本课认识输入、输出与核查，不讲模型内部公式。建议两人轮流操作与记录，课内四步可以自由切换，记录保留。看图17分钟、语音15分钟包含比较与讨论，不是持续等待识别。</p><p>OCR 调用本地文字识别模型；不能为了教学预设错字，两张图都正确同样是有效观察。可换“更模糊”档位后再试，旧B图结果会清除。失败时检查模型/服务状态，稍后重试；未完成的实验应写明未测试，不虚报结果。</p><p>语音调用本地 SenseVoice 模型；之后由本站有限的指令规则理解倒计时。它不是任意问题都能理解的通用助手。两次测试分别记录原始转录、人工修改、理解与确认执行。录音无权限或环境不合适时使用文字备用，并说明只能验证理解与执行。</p><p>只使用课堂模拟通知与简短计时指令，避免输入他人的私人信息。课内不保存录音，也不创建工作坊数据或账号。学习记录只保留在当前页面，请在关闭前导出。</p></details>`;
    if(state.step===2)renderTimer();
  }
  async function runOCR(key){
    if(!active||ocrBusy||key==='blur'&&!state.guess)return;
    const token=++ocrEpoch,asset=key==='clean'?'clean':state.blur,controller=new AbortController();ocrController=controller;ocrBusy=key;state.ocr[key]=null;state.ocrCheck='';ocrStatus='正在本机识别…首次调用可能稍慢。';render();
    const timeout=setTimeout(()=>controller.abort(),60000);
    try{
      const image=await fetch(`/static/courses/lesson-01/notice-${asset}.png`,{signal:controller.signal});if(!image.ok)throw Error('课堂图片未能加载，请重试。');
      const form=new FormData();form.append('lab_id','ocr');form.append('image',await image.blob(),`notice-${asset}.png`);
      const response=await fetch('/api/lab',{method:'POST',body:form,signal:controller.signal}),data=await response.json();
      if(token!==ocrEpoch||!active)return;if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'识别未完成，请重试。');
      state.ocr[key]={text:data.text||'',count:data.count,message:data.message||'识别完成',asset};ocrStatus='识别完成。请逐字对照，尤其留意时间与地点。';
    }catch(error){if(token===ocrEpoch&&active)ocrStatus=error.name==='AbortError'?'本次识别超时，可以重新点击识别。':error.message;}
    finally{clearTimeout(timeout);if(token===ocrEpoch){ocrController=null;ocrBusy='';render();}}
  }
  const recorder=new window.CourseRecorder(({phase,message,level})=>{
    voicePhase=phase;voiceStatus=message;
    if(state.view==='lesson'&&state.step===2&&active){
      const status=$('courseVoiceStatus');if(status)status.textContent=message;
      const meter=$('courseMicLevel');if(meter)meter.value=level;
      // Rebuild only on phase changes, never for every audio packet.
      if($('coursesPage').dataset.voicePhase!==phase){$('coursesPage').dataset.voicePhase=phase;render();}
    }
  },({text,model})=>{const v=state.voice[state.voiceRound];v.raw=text;v.text=text;v.source='audio';v.model=model;v.intent=null;v.executed=null;v.judgement='';render();});
  function renderTimer(){
    if(!$('courseTimerValue'))return;timer.tick();const sec=Math.ceil(timer.left()/1000);
    $('courseTimerValue').textContent=`${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;
    $('courseTimerState').textContent={idle:'等待你确认后开始',running:`测试${timerRound+1} · 正在倒计时`,paused:`测试${timerRound+1} · 已暂停`,done:`测试${timerRound+1} · 时间到！`}[timer.state];
    $('coursePause').textContent=timer.state==='paused'?'继续计时':'暂停计时';$('coursePause').disabled=!['running','paused'].includes(timer.state);$('courseStopTimer').disabled=timer.state==='idle';
  }
  function parseIntent(){const v=state.voice[state.voiceRound],result=C.parse(v.text);v.intent=result.type==='timer'&&result.action==='start'?result:null;render();if(!v.intent){$('courseIntent').replaceChildren();const p=document.createElement('p');p.textContent='这句话还没有被理解为启动倒计时。本课只测试倒计时，请把要做的事情与时长说完整，再检查。';$('courseIntent').append(p);}}
  function resetVoiceAttempt(){const v=state.voice[state.voiceRound];Object.assign(v,{raw:'',text:'',source:'',model:'',intent:null,executed:null,judgement:''});if(timerRound===state.voiceRound){timer.cancel();clearInterval(timerClock);timerClock=null;}}
  function recordText(){return[
    '省实 AI · 第1课学习记录','AI初体验——它真的看懂、听懂了吗？',`小组/姓名：${state.name||'未填写'}`,`初始想法：${state.opening||'未填写'}`,'',
    '【看图测试】',`先猜测：${state.guess||'未填写'}`,`模糊档位：${state.blur==='strong'?'更模糊':'模糊'}`,
    ...['clean','blur'].map((k,i)=>`${i?'模糊图':'清晰图'}实际结果：\n${state.ocr[k]?.text??'未测试'}`),`观察：${state.ocrCheck||'未填写'}`,state.ocrNote||'尚无观察记录','',
    '【语音测试】',`换说法前的猜测：${state.voiceGuess||'未填写'}`,
    ...state.voice.flatMap((v,i)=>[`测试${i+1}（${i?'半分钟':'30秒'}）`, `方式：${v.source==='text'?'文字备用，没有测试语音识别':v.source==='audio'?'真实录音':'未测试'}`,`我实际说了：${v.said||'未记录'}`,`原始转录/备用原文：${v.raw||'无'}`,`用于理解的文字：${v.text||'无'}${v.source==='audio'&&v.text!==v.raw?'（已人工修改）':''}`,`最近准备执行：${intentText(v.intent)}`,`已确认的执行记录：${v.executed?`${v.executed.seconds}秒；确认时的文字：${v.executed.text}`:'尚未确认执行'}`,`观察：${v.judgement||'未填写'}`,v.note]),'',
    '【我的上岗建议】',...Object.entries(state.recommend).map(([k,v])=>`${{image:'看图助手适合什么',voice:'语音助手适合什么',check:'要检查什么',unknown:'还不能确定什么'}[k]}：${v||'未填写'}`),'',
    ...quiz.map((q,i)=>`${q.q}\n我的选择：${state.quiz[i]===null?'尚未作答':q.answers[state.quiz[i]]}`),completionText(),'',
    '课堂模拟通知：校园阅读活动；时间：星期五下午3点；地点：图书馆二楼；请携带阅读记录本。','本记录为课堂观察，不代表模型在所有场景下的表现。'
  ].join('\n');}
  function exportRecord(){const url=URL.createObjectURL(new Blob([recordText()],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='省实AI-第1课-学习记录.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function handleField(target){const key=target.dataset.field,value=target.value;
    if(key.startsWith('recommend.'))state.recommend[key.split('.')[1]]=value;
    else if(key==='said')state.voice[state.voiceRound].said=value;
    else if(key==='voiceNote')state.voice[state.voiceRound].note=value;
    else if(key==='voiceJudgement')state.voice[state.voiceRound].judgement=value;
    else if(key==='voiceText'){
      const v=state.voice[state.voiceRound];v.text=value;v.intent=null;v.executed=null;v.judgement='';
      if(timerRound===state.voiceRound){timer.cancel();clearInterval(timerClock);timerClock=null;renderTimer();}
      const judgement=$('coursesPage').querySelector('[data-field="voiceJudgement"]');if(judgement)judgement.value='';
      const parse=$('coursesPage').querySelector('[data-action="parse"]');parse.disabled=!value.trim();
      $('coursesPage').querySelector('[data-action="execute"]').disabled=true;
      $('courseIntent').textContent='文字已改变，请重新检查准备执行的事情。';
      $('courseEditMark').textContent=v.source==='audio'&&v.text!==v.raw?'已人工修改：接下来理解的是修改后的文字。':'原始识别文字会一直保留。';
    }else if(key==='blur'){
      if(ocrBusy)return;state.blur=value;state.ocr.blur=null;state.ocrCheck='';ocrStatus='已更换模糊档位，请重新识别B图，并更新观察记录。';render();
    }else {state[key]=value;if(['guess','voiceGuess'].includes(key))render();}
    const completed=done();document.querySelectorAll('.course-steps button small').forEach((node,i)=>node.textContent=completed[i]?'已记录':'待记录');
    if($('courseCompletion'))$('courseCompletion').textContent=completionText();
  }
  $('coursesPage').addEventListener('input',event=>{if(event.target.matches('input[data-field],textarea[data-field]'))handleField(event.target);});
  $('coursesPage').addEventListener('change',event=>{if(event.target.matches('select[data-field]'))handleField(event.target);});
  $('coursesPage').addEventListener('click',event=>{
    const button=event.target.closest('button[data-action]');if(!button||button.disabled||!active)return;
    const {action,value}=button.dataset;
    if(action==='series-start'||action==='series-list'){
      const item=series.find(s=>s.view===value);
      if(!item)return;
      const start=action==='series-start';
      if(!setView(start&&value==='intro'?'lesson':value,start?item.start:item.list))return;
      window.scrollTo({top:0,behavior:'instant'});
      return;
    }
    if(action==='lesson'){setView('lesson');return;}if(action==='lesson-two'){setView('lesson-two');return;}if(action==='lesson-three'){setView('lesson-three');return;}if(action==='lesson-four'){setView('lesson-four');return;}if(action==='lesson-five'){setView('lesson-five');return;}if(action==='lesson-six'){setView('lesson-six');return;}if(action==='lesson-seven'){setView('lesson-seven');return;}if(action==='lesson-eight'){setView('lesson-eight');return;}if(action==='lesson-nine'){setView('lesson-nine');return;}if(action==='lesson-ten'){setView('lesson-ten');return;}if(action==='lesson-twelve'){setView('lesson-twelve');return;}if(action==='lesson-eleven'){setView('lesson-eleven');return;}if(action==='overview'){setView('overview');return;}
    if(action==='step'){setStep(Number(value));return;}if(action==='next'){setStep(Math.min(3,state.step+1));return;}
    if(action==='opening'){state.opening=['直接采用','先检查再采用','还不确定'][Number(value)];render();}
    if(action==='ocr')runOCR(button.dataset.key);if(action==='cancel-ocr'){cancelOCR();render();}
    if(action==='round'){stopTransient();state.voiceRound=Number(value);render();}
    if(action==='mic'){if(voicePhase==='recording')recorder.finish();else{resetVoiceAttempt();recorder.start();}}
    if(action==='cancel-mic')recorder.cancel();
    if(action==='text-mode'){resetVoiceAttempt();state.voice[state.voiceRound].source='text';voiceStatus='文字备用：请输入自己的指令。此方式没有测试语音识别。';render();$('courseVoiceText').focus();}
    if(action==='parse'){const v=state.voice[state.voiceRound];if(v.source==='text')v.raw=v.text;parseIntent();}
    if(action==='execute'){
      const v=state.voice[state.voiceRound];if(!v.intent)return;
      timer.start(v.intent.seconds);timerRound=state.voiceRound;v.executed={seconds:v.intent.seconds,text:v.text,source:v.source};
      clearInterval(timerClock);timerClock=setInterval(renderTimer,200);render();
    }
    if(action==='pause'){timer.state==='paused'?timer.resume():timer.pause();if(!timerClock)timerClock=setInterval(renderTimer,200);renderTimer();}
    if(action==='stop-timer'){timer.cancel();clearInterval(timerClock);timerClock=null;renderTimer();}
    if(action==='quiz'){state.quiz[Number(button.dataset.q)]=Number(value);render();}
    if(action==='export')exportRecord();
  });
  document.querySelectorAll('#coursesSecondaryNav button').forEach(button=>button.addEventListener('click',()=>{
    const view=button.dataset.courseView;
    if(view==='neural'&&(state.view==='overview'||window.NNAttentionCourse.active)){
      if(setView(view,root=>window.NNNeuronCourse.showOutline(root)))window.scrollTo({top:0,behavior:'instant'});
    }else setView(view);
  }));
  function deactivate(){active=false;window.RLProjectCourse?.deactivate();window.RLTrafficCourse?.deactivate();window.RLEvaluateCourse?.deactivate();window.RLActorCourse?.deactivate();window.RLPolicyCourse?.deactivate();window.RLReplayCourse?.deactivate();window.RLQNetworkCourse?.deactivate();window.RLApproxCourse?.deactivate();window.RLRewardCourse?.deactivate();window.RLSarsaCourse?.deactivate();window.RLQLearningCourse?.deactivate();window.RLTDCourse?.deactivate();window.RLMonteCourse?.deactivate();window.RLPlanCourse?.deactivate();window.RLBellmanCourse?.deactivate();window.RLValueCourse?.deactivate();window.RLExploreCourse?.deactivate();window.RLReturnCourse?.deactivate();window.RLTaskCourse?.deactivate();window.RLIntroCourse?.deactivate();window.NNDiffusionCourse?.deactivate();window.NNGANCourse?.deactivate();window.NNAutoencoderCourse?.deactivate();window.NNLanguageCourse?.deactivate();window.NNAttentionCourse?.deactivate();window.NNEmbeddingCourse?.deactivate();window.NNMemoryCourse?.deactivate();window.NNRNNCourse?.deactivate();window.NNCNNTrainCourse?.deactivate();window.NNCNNCourse?.deactivate();window.NNConvolutionCourse?.deactivate();window.NNGeneralizeCourse?.deactivate();window.NNTroubleshootCourse?.deactivate();window.NNBatchesCourse?.deactivate();window.NNBackpropCourse?.deactivate();window.NNLossCourse?.deactivate();window.NNForwardCourse?.deactivate();window.NNHiddenCourse?.deactivate();window.NNActivationCourse?.deactivate();window.NNNeuronCourse?.deactivate();window.MLResearchCourse?.deactivate();window.MLSelectionCourse?.deactivate();window.MLEngineeringCourse?.deactivate();window.MLPCACourse?.deactivate();window.MLClusterCourse?.deactivate();window.MLSVMCourse?.deactivate();window.MLBayesCourse?.deactivate();window.MLForestCourse?.deactivate();window.MLTreeCourse?.deactivate();window.MLMetricsCourse?.deactivate();window.MLLogisticCourse?.deactivate();window.MLProbabilityCourse?.deactivate();window.MLKnnCourse?.deactivate();window.MLFitCourse?.deactivate();window.MLMultiCourse?.deactivate();window.MLGradientCourse?.deactivate();window.MLPrepareCourse?.deactivate();window.MLTableCourse?.deactivate();window.MLIntroCourse?.deactivate();window.MLLinearCourse?.deactivate();window.CourseLessonTwo?.deactivate();window.CourseLessonThree?.deactivate();window.CourseLessonFour?.deactivate();window.CourseLessonFive?.deactivate();window.CourseLessonSix?.deactivate();window.CourseLessonSeven?.deactivate();window.CourseLessonEight?.deactivate();window.CourseLessonNine?.deactivate();window.CourseLessonTen?.deactivate();window.CourseLessonEleven?.deactivate();window.CourseLessonTwelve?.deactivate();stopTransient();}
  window.addEventListener('blur',()=>{if(voicePhase!=='idle')recorder.cancel('窗口已切换，录音/识别已停止。请回到本页重新点击说话。');});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){stopTransient();}else if(active)render();});
  window.addEventListener('pagehide',deactivate);
  // Only the course catalog, the neural outline and lesson 16 have links.
  // Other lessons keep their own chapter anchors.
  const titleHash='#nna16Title';
  const isAttention=hash=>hash===titleHash||hash.startsWith('#nna16Chapter-');
  const isCourseHash=hash=>isAttention(hash)||hash==='#neuralOutline'||hash==='#courseOverview';
  let followingLink=false;
  // Chapter links take precedence over the browser's saved pixel offset.
  function setScrollRestoration(){
    history.scrollRestoration=isAttention(location.hash)?'manual':'auto';
  }
  setScrollRestoration();

  function positionLesson(hash){
    const section=$(hash.slice(1));
    const chapter=section?.matches('.nna16-textbook .ml-chapter')?section:null;
    const target=chapter||$('nna16Title');
    if(!chapter&&hash!==titleHash)history.replaceState(null,'',titleHash);
    $('coursesPage').querySelectorAll('.ml-chapter-nav a').forEach(link=>{
      if(chapter&&link.hash===hash)link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    });
    if(chapter){
      chapter.tabIndex=-1;
      chapter.scrollIntoView({block:'start',behavior:'instant'});
    }else window.scrollTo({top:0,behavior:'instant'});
    target.focus({preventScroll:true});
  }
  function showNeuralOutline(){
    if(!setView('neural',root=>window.NNNeuronCourse.showOutline(root)))return false;
    const button=$('coursesPage').querySelector('[data-nnn1-action="open-attention"]');
    button.scrollIntoView({block:'center',behavior:'instant'});
    button.focus({preventScroll:true});
    return true;
  }
  function openAttention(){
    return setView('neural',root=>window.NNNeuronCourse.showAttention(root));
  }
  function recordLocation(page='courses'){
    if(followingLink)return;
    let hash='';
    if(page==='courses'){
      if(window.NNAttentionCourse.active)hash=titleHash;
      else if(state.view==='overview')hash='#courseOverview';
      else if(state.view==='neural'&&$('coursesPage').querySelector('[data-nnn1-action="open-attention"]'))hash='#neuralOutline';
    }
    if(hash){
      if(hash!==location.hash)history.pushState(null,'',hash);
      if(hash===titleHash)positionLesson(hash);
      if(hash==='#courseOverview')window.scrollTo({top:0,behavior:'instant'});
    }else if(isCourseHash(location.hash)){
      // Prevent a stale chapter URL after a normal menu change.
      const base=location.pathname+location.search;
      if(page==='courses')history.replaceState(null,'',base);
      else history.pushState({leftCourseFor:page},'',base);
    }
    setScrollRestoration();
  }
  function followLink(hash, previous){
    if(hash==='#surfWorkspace'){
      if($('experiencePage').hidden||$('surfWorkspace').hidden){
        if(!window.ExperienceNavigation.openTask('surf'))return false;
      }
      $('surfWorkspace').scrollIntoView({block:'start',behavior:'instant'});
      return true;
    }
    if(!isCourseHash(hash)){
      if(!hash&&isCourseHash(previous)){
        const next=history.state?.leftCourseFor;
        const page=['datasets','workshop'].includes(next)?next:'experience';
        window.navigate(page);
        return !$(page+'Page').hidden;
      }
      return true;
    }
    if($('coursesPage').hidden)window.navigate('courses');
    if(!active)return false;
    if(hash==='#courseOverview'){
      if(!setView('overview'))return false;
      window.scrollTo({top:0,behavior:'instant'});
      return true;
    }
    if(hash==='#neuralOutline')return showNeuralOutline();
    // Switching between chapters of the mounted lesson must not stop Python.
    if(!window.NNAttentionCourse.active&&!openAttention())return false;
    positionLesson(hash);
    return true;
  }
  function restoreLocation(event){
    followingLink=true;
    try{
      const previous=event.oldURL?new URL(event.oldURL).hash:'';
      if(!followLink(location.hash,previous)&&event.oldURL)history.replaceState(null,'',event.oldURL);
    }finally{followingLink=false;setScrollRestoration();}
  }
  document.addEventListener('DOMContentLoaded',restoreLocation);
  window.addEventListener('hashchange',restoreLocation);
  window.addEventListener('pageshow',event=>{
    if(event.persisted&&!$('coursesPage').hidden){active=true;render();restoreLocation(event);}
  });
  window.Courses={recordLocation,openAttention,showNeuralOutline,activate(){active=true;render();},deactivate,openOverview(){setView('overview');},get locked(){return window.CourseLessonTwo?.locked||window.CourseLessonThree?.locked||window.CourseLessonFour?.locked||window.CourseLessonFive?.locked||window.CourseLessonSix?.locked||window.CourseLessonSeven?.locked||window.CourseLessonEight?.locked||window.CourseLessonNine?.locked||window.CourseLessonTen?.locked||window.CourseLessonEleven?.locked||window.CourseLessonTwelve?.locked||false;}};
})();



