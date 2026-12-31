'use strict';
((r,f)=>{const c=f();if(typeof module==='object'&&module.exports)module.exports=c;else r.NNLanguageContent=c;})(typeof window==='undefined'?globalThis:window,()=> ({
 number:17,title:'语言模型怎样接着写？',series:'神经网络与生成',
 chapters:[
 {short:'一句话怎样长出来',title:'一句话，是怎样逐步写出来的？',duration:'6分钟',html:String.raw`
 <p class="ml-lead">第15课把文字变成向量，第16课用注意力联系上下文。这一课接着问：得到上下文向量后，怎样选出下一个词，又怎样连续写下去？</p>
 <div class="nnl17-flow"><span>已有文字<br><b>今天</b></span><span>算下一词概率<br><b>学校？举行？</b></span><span>选出一个词<br><b>学校</b></span><span>接回前文<br><b>今天 学校</b></span></div>
 <p>再把“今天 学校”作为输入，预测下一词。这样反复执行，就可能写出“今天 学校 举行 运动会”。这叫<b>自回归生成</b>：每一步都使用此前已有的文字，包括自己刚写出的词。</p>
 <p>模型处理的单位叫<b>词元（token）</b>，可能是一个字、一个词或词的一部分。本课把完整词当词元，方便手算。另设〈结束〉标记；选中它就停止，也可以在达到长度上限时停止。</p>
 <details class="nnl17-derivation"><summary>本课小模型用了什么？展开看清范围</summary><p>词表只有学校、举行、运动会、读书会、〈结束〉五项。“今天”是给定开头，不需要由本模型生成。提供两句已分好词的课堂语料：今天 学校 举行 运动会；今天 学校 举行 读书会。</p><p>为把重点放在输出层，使用一张<b>人为给定的前文→二维向量表</b>代替完整Transformer。权重与偏置也人为指定；第03节只对固定向量上的输出层实际更新一次。生成演示使用原始参数，不自动采用第03节的一步更新。它能解释计算过程，不能当作已训练的大语言模型。</p></details>`},
 {short:'分数变成概率',title:'上下文，怎样变成下一词的概率？',duration:'10分钟',html:String.raw`
 <p class="ml-lead">假设前文是“今天 学校 举行”，得到二维向量h=(1,0.5)。真实模型由网络计算h；本课直接给出它，先算清输出层。</p>
 <p>五个候选词各有两个权重和一个偏置。把h与某个词的权重逐项相乘、相加，再加偏置，得到该词的<b>分数z</b>。分数允许为负，还不是概率。</p>
 <div class="ml-math" data-tex="z_j=h_1W_{1j}+h_2W_{2j}+b_j,\qquad p_j=\frac{e^{z_j}}{\sum_{k=1}^{5}e^{z_k}}"></div>
 <p>j表示正在算的候选词，k遍历全部五个候选词。e约等于2.718；先求各分数的指数，再除以所有指数的总和，便得到非负、总和为1的概率。</p>
 <div id="nnl17ProbabilityVisual"></div>
 <p>以运动会为例：z=1×1+0.5×2+0=2。五词分数依次为−2、−3、2、1、0。因此p(运动会)=e²÷(e⁻²+e⁻³+e²+e¹+e⁰)≈65.43%。这表示模型在这个前文下预测它作为下一词的概率，<b>不表示“学校真的举行运动会”的概率</b>。</p>
 <details class="nnl17-derivation"><summary>展开推导：为什么Softmax的概率加起来是1？</summary><div class="ml-math" data-tex="\sum_jp_j=\frac{\sum_je^{z_j}}{\sum_ke^{z_k}}=1,\qquad \frac{e^{z_j-m}}{\sum_ke^{z_k-m}}=\frac{e^{-m}e^{z_j}}{e^{-m}\sum_ke^{z_k}}=p_j"></div><p>第二式说明：所有分数减去同一个m，不改变概率。代码取m为最大分数，让指数不超过1，计算更稳定。图中展示原指数便于手算，程序内部用减最大值的方式计算。两者概率相同。</p><p>本课h是1×2，W是2×5，b有5项，所以hW+b得到5个分数。W有10个权重，b有5个偏置，输出层共15个参数；不包括本课省略的上游网络。</p></details>`},
 {short:'从原文学习',title:'下一词的答案从哪里来，参数怎样改？',duration:'13分钟',html:String.raw`
 <p class="ml-lead">一条已有句子本身就能出题。例如“今天 学校 举行 运动会”：给模型前面的词，用原文中紧接着的词作答案。不必再给每句另写一个人工类别标签。</p>
 <div id="nnl17TrainingVisual"></div>
 <p>训练时使用<b>原文中的前文</b>。即使模型这一轮猜错，下一道训练题仍可以用原文前缀。生成时则把<b>自己选出的词</b>接回去，这两种过程要分清。</p>
 <h3>正确词的概率，怎样变成损失？</h3><p>设模型给正确词的概率是q。用负对数作为损失：</p>
 <div class="ml-math" data-tex="L=-\ln q=-\sum_jy_j\ln p_j,\qquad L_{\text{句子}}=\frac{1}{N}\sum_{t=1}^{N}[-\ln p(x_{t+1}\mid x_{\leq t})]"></div>
 <p>ln是自然对数，y是答案的独热表示：正确词那项为1，其余为0，所以求和后只剩正确词那一项。q=0.4时L≈0.916，q=0.8时L≈0.223：给原文正确词更高的概率，损失更小。本例一句形成4道题，句子损失取这4题的平均值。</p>
 <details class="nnl17-derivation"><summary>展开推导：负对数损失与梯度为什么这样写？</summary><p>按顺序生成后续词的联合概率，是各步条件概率的乘积。训练希望原文后续词的概率更大；取负对数，就把“乘积越大越好”改写为“损失之和越小越好”。</p><div class="ml-math" data-tex="-\ln\prod_{t=1}^{N}p(x_{t+1}\mid x_{\leq t})=\sum_{t=1}^{N}[-\ln p(x_{t+1}\mid x_{\leq t})]"></div><p>对一道题，正确词索引为c，代入Softmax：</p><div class="ml-math" data-tex="L=-\ln\frac{e^{z_c}}{\sum_ke^{z_k}}=-z_c+\ln\sum_ke^{z_k},\qquad \frac{\partial L}{\partial z_j}=-y_j+\frac{e^{z_j}}{\sum_ke^{z_k}}=p_j-y_j"></div><p>−z_c对正确词分数的导数为−1，对其他词为0；对数项求导得到p_j。这就是“预测概率减答案”的来源。</p><div class="ml-math" data-tex="g_j=p_j-y_j,\quad\frac{\partial L}{\partial W_{ij}}=h_i g_j,\quad\frac{\partial L}{\partial b_j}=g_j,\quad W'_{ij}=W_{ij}-\alpha h_i g_j,\quad b'_j=b_j-\alpha g_j"></div><p>因为z_j=Σh_iW_ij+b_j，固定h时，z_j对W_ij的导数为h_i，对b_j的导数为1。用链式法则得到上式。动画按同一份旧参数算出全部梯度，再同时更新W和b，最后复算概率与损失；不是把g直接当成W的梯度。真实语言模型还会把梯度继续传回上游网络。</p></details>
 <h3>原文都在那里，怎样避免偷看答案？</h3><p>构造“今天 学校 → 举行”这道题时，只能看“今天 学校”。完整句子可以在一次训练计算中处理多个位置，但要用第16课的<b>因果遮挡</b>，让各位置看不到后面的词。本课表格直接列出可见前文，未执行完整Transformer。</p>`},
 {short:'选一个，再接着写',title:'为什么同一句开头，会写出不同结果？',duration:'10分钟',html:String.raw`
 <p class="ml-lead">算出概率后，还要决定选哪个词。每次取最大概率叫<b>贪心选择</b>；按概率抽取叫<b>采样</b>，概率高的词更容易被选中，但不保证每次都选它。</p>
 <p>温度T控制概率的集中程度：</p><div class="ml-math" data-tex="p_j(T)=\frac{e^{z_j/T}}{\sum_ke^{z_k/T}},\qquad T>0"></div>
 <p>T低于1时分布更集中，高于1时更分散；T=1是原概率。改变正温度不改变分数的大小顺序，因此通常不会改变贪心选择的结果。要观察温度怎样影响生成，切换到“按概率抽取”。</p>
 <div id="nnl17GenerationVisual"></div>
 <p>观察每步的前文、概率和选中词。选出的词会成为下一步输入，所以一次不同选择就可能改变后续。〈结束〉会停止；本演示最多生成8个新词，防止无限继续。</p>
 <p><b>温度高不代表质量高，生成顺畅也不等于事实正确。</b>这张人为小表可能生成短句、重复或不通顺的组合。它展示选择过程；实际语言模型依靠大量数据训练更多参数，仍需要核查事实。</p>`},
 {short:'短代码与解释',title:'用短代码核对，再自己解释',duration:'6分钟',html:String.raw`
 <p class="ml-lead">三格短Python：准备五词输出层→计算概率、损失并实际更新一次→改变温度并采样一个词。只用NumPy，所有数据都在本课给出。</p>
 <div id="nnl17PythonControls"></div><div data-nnl17-code-slot="data"></div><div data-nnl17-code-slot="learn"></div><div data-nnl17-code-slot="sample"></div>
 <p>@表示矩阵乘法；np.outer(h,g)把每个h分量分别乘上五个g，得到2×5的权重梯度。第二格每次从第一格给定的原参数更新一次；第三格明确使用原始分数z，方便单独观察温度。默认随机种子17便于复现，改种子再运行可换一次抽取。</p><p>配图与Python各自独立，切配图不会改代码。本地资源随网站与便携版提供，学生电脑无需安装Python。</p>
 <div id="nnl17Reflection"></div><section class="ml-finish"><h3>带走讲义和你的回答</h3><p>三题独立作答，先保存，再下载TXT交给老师。TXT只含身份、题目和已保存回答。Notebook保留完整讲义、公式推导、代码实际输出和配图条件。菜单往返保留，刷新清空，请及时下载。</p><div class="course-actions"><button type="button" class="course-button primary" data-nnl17-action="download">下载本课Notebook .ipynb</button><button type="button" class="course-button secondary" data-nnl17-action="notes-download">下载学习记录 .txt</button></div></section>`}
 ],
 cells:[
 {id:'data',chapter:4,title:'① 给定上下文向量与五词输出层',requires:[],task:'先用默认h，核对“运动会”的分数是否为2。',explain:'W每列对应一个候选词，h@W+b得到五个分数。这些参数人为给定，没有执行上游Transformer。',code:'import numpy as np\nwords = ["学校", "举行", "运动会", "读书会", "〈结束〉"]\nh = np.array([1., 0.5])\nW = np.array([[2., 0., 1., 0., -2.], [0., 2., 2., 1., -2.]])\nb = np.array([-4., -4., 0., 0.5, 3.])\nz = h @ W + b\nprint("前文：今天 学校 举行；各词分数：", dict(zip(words, z.tolist())))'},
 {id:'learn',chapter:4,title:'② 算概率、损失，再实际更新一次',requires:['data'],task:'比较更新前后，正确词“运动会”的概率和损失。',explain:'target=2是运动会在Python列表中的索引。g由旧概率计算，W_new和b_new同时更新，原W和b保留不变。',code:'p = np.exp(z - z.max()); p /= p.sum()\ntarget, alpha = 2, 0.5\ng = p.copy(); g[target] -= 1\nW_new = W - alpha * np.outer(h, g)\nb_new = b - alpha * g\nz_new = h @ W_new + b_new\np_new = np.exp(z_new - z_new.max()); p_new /= p_new.sum()\nprint("旧概率：", dict(zip(words, p.round(4).tolist())))\nprint("分数梯度p-y：", g.round(4))\nprint("正确词概率：", p[target], "→", p_new[target])\nprint("损失：", -np.log(p[target]), "→", -np.log(p_new[target]))'},
 {id:'sample',chapter:4,title:'③ 改温度，比较最大值选择与概率抽取',requires:['data'],task:'把temperature改成0.5或2，再改seed重复运行。',explain:'使用原始z，与第二格的训练更新隔开。NumPy使用自己的随机数生成器，与配图抽取序列不同；相同种子和条件在各自环境内可复现。',code:'temperature, seed = 1.0, 17\nif temperature <= 0:\n    raise ValueError("温度必须大于0")\nscaled = (z - z.max()) / temperature\nprobs = np.exp(scaled); probs /= probs.sum()\nrng = np.random.default_rng(seed)\nprint("温度后的概率：", dict(zip(words, probs.round(4).tolist())))\nprint("选最大值：", words[np.argmax(probs)])\nprint("按概率抽取：", rng.choice(words, p=probs))'}
 ],
 reflection:{
 question:'第1题 · 连续生成：给定“今天 学校”，模型选出“举行”后，下一步应输入什么？训练时原文的正确下一词怎样得到？解释训练用原文前缀与生成用自己所选词的区别，以及为什么不能看后面的答案。',
 application:'第2题 · 概率与学习：正确词的概率从0.4升到0.8，请计算两次损失−ln(q)。若某个错误候选词的概率为0.2，它的分数梯度p−y是多少？为什么不能把这个值直接当成每条输出权重的梯度？',
 reason:'第3题 · 温度与可靠性：温度升高，概率分布怎样变化？为什么贪心选择可能不变，而按概率抽取的结果更有变化？模型写出一句通顺的话，能否据此确认其中事实正确？说明理由。'
 },
 reference:{words:['学校','举行','运动会','读书会','〈结束〉'],h:[1,.5],W:[[2,0,1,0,-2],[0,2,2,1,-2]],b:[-4,-4,0,.5,3],target:2,alpha:.5,parameters:15,main_lines:27,training:'固定人为h、输出层单样本真实更新；生成始终原始参数；没有训练Transformer'}
}));
