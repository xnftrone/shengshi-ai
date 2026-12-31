'use strict';
((r,f)=>{const c=f();if(typeof module==='object'&&module.exports)module.exports=c;else r.NNBackpropContent=c;})(typeof window==='undefined'?globalThis:window,()=> ({
 "number": 6,
 "title": "误差怎样传回每条连接？",
 "series": "神经网络与生成",
 "chapters": [
  {
   "short": "梯度指什么",
   "title": "只改一个参数，损失会怎样？",
   "duration": "7分钟",
   "html": "<p class=\"ml-lead\">第5课知道了损失多大，这一课追问：哪一个权重该增、哪一个该减？先继续用输入(6,4)、答案y=1，以及第4课的全部13个初始参数。</p><p>旧隐藏分数为(1,1,−0.5)，ReLU输出为(1,1,0)，输出分数s=1、概率约73.11%、损失L≈0.3133。这些是计算一次更新的共同起点。</p><p>先只看w₁₁=0.5：它是“输入x₁→隐藏神经元1”这条连接的权重，第一个下标表示隐藏神经元，第二个表示输入。固定其余12个参数，稍微改变它，观察损失。</p><div id=\"nnb6ProbeVisual\"></div><h3>用变化率描述“对损失有多敏感”</h3><div class=\"ml-math\" data-tex=\"\\frac{\\partial L}{\\partial w_{11}}=\\lim_{\\varepsilon\\to0}\\frac{L(w_{11}+\\varepsilon)-L(w_{11})}{\\varepsilon}\"></div><p>符号∂读作“偏”，表示其余参数固定，只研究这一项的变化率。一个参数对应一个偏导数；把全部参数的偏导数组在一起，就叫<b>梯度</b>。本课也把某参数的这一项简称“该参数的梯度”。</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th scope=\"col\">梯度的符号</th><th scope=\"col\">当前位置附近意味着什么</th><th scope=\"col\">减小损失时尝试</th></tr></thead><tbody><tr><td>正</td><td>参数稍微增大，损失倾向于增大</td><td>沿减小参数的方向走一小步</td></tr><tr><td>负</td><td>参数稍微增大，损失倾向于减小</td><td>沿增大参数的方向走一小步</td></tr><tr><td>0</td><td>一阶变化率为0</td><td>本次按梯度更新不动；不一定已到最佳</td></tr></tbody></table></div><p>绝对值表示<b>局部变化率</b>，不是“重要性排名”。有限的两次试探只是观察，真正的偏导数在下面用链式法则计算。局部方向不保证任意大步都能降低损失。</p>"
  },
  {
   "short": "输出梯度",
   "title": "从损失，先追到输出分数",
   "duration": "10分钟",
   "html": "<p class=\"ml-lead\">前向计算的顺序是s→p→L。反向传播从损失出发，追问前面每个量的微小变化，会让损失怎样变。</p><div class=\"ml-math\" data-tex=\"p=\\sigma(s)=\\frac1{1+e^{-s}},\\qquad L=-[y\\ln p+(1-y)\\ln(1-p)]\"></div><p><b>链式法则：</b>s先影响p，p再影响L，所以沿途两个变化率相乘：</p><div class=\"ml-math\" data-tex=\"\\frac{\\partial L}{\\partial s}=\\frac{\\partial L}{\\partial p}\\frac{\\partial p}{\\partial s}\"></div><h3>先分别求两段，再代入相乘</h3><div class=\"ml-math\" data-tex=\"\\frac{\\partial L}{\\partial p}=-\\frac{y}{p}+\\frac{1-y}{1-p},\\qquad\\frac{\\partial p}{\\partial s}=p(1-p)\"></div><div class=\"ml-math\" data-tex=\"\\begin{aligned}\\frac{\\partial L}{\\partial s}&amp;=\\left(-\\frac{y}{p}+\\frac{1-y}{1-p}\\right)p(1-p)\\\\&amp;=-y(1-p)+(1-y)p\\\\&amp;=-y+yp+p-yp\\\\&amp;=p-y\\end{aligned}\"></div><p>把这项输出分数梯度记作δₛ。这个简式来自<b>Sigmoid与二元交叉熵的配合</b>，不能用于任意激活函数、任意损失。</p><div class=\"ml-math\" data-tex=\"\\delta_s=\\frac{\\partial L}{\\partial s}=p-y\\approx0.731059-1=-0.268941\"></div><p>负号表示：在当前位置稍微提高s，损失倾向于降低。真实答案是1，当前概率还没到1，这与直觉一致。这里求导不经过50%门槛，类别是否判对不影响这项计算。</p><details class=\"nnb6-derivation\"><summary>上面两个导数从哪里来？展开基础求导（选学）</summary><p>先把y看成固定答案。用d ln(t)/dt=1/t和链式法则：第一项−y ln(p)的导数是−y/p；第二项的外层负号与内部1−p的−1相乘：</p><div class=\"ml-math\" data-tex=\"\\frac{d[-(1-y)\\ln(1-p)]}{dp}=-(1-y)\\frac1{1-p}(-1)=\\frac{1-y}{1-p}\"></div><p>Sigmoid写成(1+e⁻ˢ)⁻¹，用幂函数、指数函数与链式法则：</p><div class=\"ml-math\" data-tex=\"\\begin{aligned}\\frac{dp}{ds}&amp;=-(1+e^{-s})^{-2}(-e^{-s})\\\\&amp;=\\frac{e^{-s}}{(1+e^{-s})^2}\\\\&amp;=\\frac1{1+e^{-s}}\\left(1-\\frac1{1+e^{-s}}\\right)=p(1-p)\\end{aligned}\"></div><p>各段的“变化率相乘”，计算的是复合函数的导数；并不是把损失数值复制到上一层。</p></details>"
  },
  {
   "short": "追到每条连接",
   "title": "沿一条路径，把梯度传回隐藏层",
   "duration": "12分钟",
   "html": "<p class=\"ml-lead\">输出分数s=v₁h₁+v₂h₂+v₃h₃+c。v是隐藏层到输出层的权重，c是输出偏置；初值为v=(1,1,−1)、c=−1，与第4课一致。</p><h3>先求输出层自己的参数梯度</h3><div class=\"ml-math\" data-tex=\"\\frac{\\partial L}{\\partial v_i}=\\delta_s h_i,\\qquad\\frac{\\partial L}{\\partial c}=\\delta_s\"></div><p>因为s对vᵢ的变化率是hᵢ，对c是1。例如v₁的梯度≈−0.268941×1；v₃本次乘h₃=0，所以该权重本次梯度为0。</p><h3>再沿w₁₁→z₁→h₁→s→L往回追</h3><p>z₁=w₁₁x₁+w₁₂x₂+b₁；h₁=ReLU(z₁)。δₛ已经把s→p→L两段合在一起。链式法则给出：</p><div class=\"ml-math\" data-tex=\"\\frac{\\partial L}{\\partial w_{11}}=\\underbrace{\\frac{\\partial L}{\\partial s}}_{\\delta_s}\\underbrace{\\frac{\\partial s}{\\partial h_1}}_{v_1}\\underbrace{\\frac{\\partial h_1}{\\partial z_1}}_{\\operatorname{ReLU}^{\\prime}(z_1)}\\underbrace{\\frac{\\partial z_1}{\\partial w_{11}}}_{x_1}\"></div><div class=\"ml-math\" data-tex=\"\\frac{\\partial L}{\\partial w_{11}}\\approx(-0.268941)\\times1\\times1\\times6=-1.613649\"></div><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th scope=\"col\">因子</th><th scope=\"col\">数值</th><th scope=\"col\">为什么</th></tr></thead><tbody><tr><td>输出梯度δₛ</td><td>−0.268941</td><td>刚才由Sigmoid＋交叉熵求出</td></tr><tr><td>输出权重v₁</td><td>1</td><td>h₁先乘v₁，再进入s</td></tr><tr><td>ReLU变化率</td><td>1</td><td>z₁=1&gt;0，这一段斜率为1</td></tr><tr><td>输入x₁</td><td>6</td><td>z₁中w₁₁乘的就是x₁</td></tr></tbody></table></div><p>三个隐藏神经元都用相同方法。记δᵢ=∂L/∂zᵢ，则：</p><div class=\"ml-math\" data-tex=\"\\delta_i=\\delta_s v_i\\operatorname{ReLU}^{\\prime}(z_i),\\qquad\\frac{\\partial L}{\\partial w_{ij}}=\\delta_i x_j,\\qquad\\frac{\\partial L}{\\partial b_i}=\\delta_i\"></div><p>ReLU在z&gt;0时斜率为1，在z&lt;0时为0；z=0处没有通常意义的导数，本课与代码约定取0。隐藏3的z₃=−0.5，本条记录的梯度因而为0；其他记录可能使它处在正区间，不能说它永远不能学习。</p><div id=\"nnb6BackVisual\"></div><details class=\"nnb6-derivation\"><summary>有多条后续路径时，为什么还要相加？（选学）</summary><p>本网络每个隐藏输出只连一个最终输出，因此只有一个后续分支。更宽的下一层可能有多个分支：hᵢ同时影响多个分数sₖ，每一条路径都贡献一项。</p><div class=\"ml-math\" data-tex=\"\\frac{\\partial L}{\\partial h_i}=\\sum_k\\frac{\\partial L}{\\partial s_k}\\frac{\\partial s_k}{\\partial h_i}=\\sum_k\\delta_k v_{ki}\"></div><p>同一路径各段导数相乘，不同后续路径的贡献相加。先汇总hᵢ的全部贡献，再乘本节点激活函数的变化率，继续向前追。这是对损失求导，不是均分“过错”。</p></details>"
  },
  {
   "short": "同时更新",
   "title": "算完全部梯度，再同时更新一次",
   "duration": "8分钟",
   "html": "<p class=\"ml-lead\">反向传播负责求梯度；梯度下降才负责改参数。这是两个动作。先保留旧参数计算前向值和全部梯度，再统一更新。</p><div class=\"ml-math\" data-tex=\"\\theta_{\\rm new}=\\theta_{\\rm old}-\\alpha\\left.\\frac{\\partial L}{\\partial\\theta}\\right|_{\\rm old}\"></div><p>θ表示任意一个权重或偏置，α是学习率，控制步幅。梯度是负数时，“减去负数”会增大参数。默认α=0.01，以w₁₁为例：</p><div class=\"ml-math\" data-tex=\"w_{11,\\rm new}=0.5-0.01\\times(-1.613649)\\approx0.516136\"></div><p><b>全部13项都使用同一套旧参数的梯度。</b>如果先改输出权重v，再用这个新v计算隐藏层梯度，就混合了两套状态，已不是本课这一步梯度下降。各梯度算完后，写回参数的先后顺序不影响结果。</p><div id=\"nnb6UpdateVisual\"></div><p>新的概率和损失必须用新参数重新前向计算，不能把旧损失直接减去梯度。本例默认一次更新后概率约78.48%，损失约0.2423；只是更贴合这一条答案，不能证明已学会浇水或对新记录有效。学习率更大也不保证一般任务中更好。</p><details class=\"nnb6-derivation\"><summary>对应到矩阵与Python，尺寸怎样核对？（选学）</summary><p>仍采用单样本列向量。x为2×1，W为3×2，b、z、h为3×1，v为1×3，输出s为一个数。W/b/v/c是本课代码名，分别对应第4课的W⁽¹⁾/b⁽¹⁾/W⁽²⁾/b⁽²⁾。</p><div class=\"ml-math\" data-tex=\"\\begin{aligned}\\delta_s&amp;=p-y\\quad(\\text{标量})\\\\\\nabla_v L&amp;=\\delta_s h^T\\quad(1\\times3)\\\\\\delta_z&amp;=(v^T\\delta_s)\\odot\\mathbf{1}_{z&gt;0}\\quad(3\\times1)\\\\\\nabla_W L&amp;=\\delta_z x^T\\quad(3\\times2)\\\\\\nabla_b L&amp;=\\delta_z\\quad(3\\times1)\\end{aligned}\"></div><p>上标T是转置，交换行列；⊙是逐项相乘，1<sub>z&gt;0</sub>逐项为1或0。代码的*做逐项乘法，@做矩阵乘法；(z&gt;0)正好得到ReLU的这组变化率。c的梯度是δₛ。每组梯度的尺寸与相应参数相同。</p></details>"
  },
  {
   "short": "代码与作答",
   "title": "用四格短Python核对，再独立解释",
   "duration": "8分钟",
   "html": "<p class=\"ml-lead\">四格共28行NumPy：输入参数→旧前向值→全部梯度→新参数与复算。没有使用自动求导，代码逐项对应正文公式。</p><p>客户端无需安装Python。动画与代码独立；这里只对同一条教学记录更新一次，下一课再比较一条、一批记录怎样更新。代码的_new是另外存放的新参数，重复运行第④格仍从同一旧状态更新一次，不会悄悄多训练一轮。</p><p>np.logaddexp(0,s)计算ln(1+eˢ)并避免直接求大指数；二元交叉熵等价于ln(1+eˢ)−ys，代码用它计算损失。默认数值下与第5课按概率求负对数完全一致。</p><details class=\"nnb6-derivation\"><summary>代码里的损失为什么可以这样写？（选学）</summary><div class=\"ml-math\" data-tex=\"\\begin{aligned}-\\ln p&amp;=\\ln(1+e^s)-s\\\\-\\ln(1-p)&amp;=\\ln(1+e^s)\\\\L&amp;=y[\\ln(1+e^s)-s]+(1-y)\\ln(1+e^s)\\\\&amp;=\\ln(1+e^s)-ys\\end{aligned}\"></div><p>这里先将p=eˢ/(1+eˢ)、1−p=1/(1+eˢ)代入，展开对数，再合并同类项；改变的是等价计算形式，不是损失定义。</p></details><div id=\"nnb6PythonControls\"></div><div data-nnb6-code-slot=\"data\"></div><div data-nnb6-code-slot=\"forward\"></div><div data-nnb6-code-slot=\"gradient\"></div><div data-nnb6-code-slot=\"update\"></div><div id=\"nnb6Reflection\"></div><section class=\"ml-finish\"><h3>带走讲义和你的回答</h3><p>完成三题后点击“保存这份说明”，再下载TXT交给老师。TXT只含学生信息、题目和已保存回答；Notebook保留完整讲义、公式、配图状态、代码与实际输出。菜单往返保留，刷新清空，请及时下载。</p><div class=\"course-actions\"><button type=\"button\" class=\"course-button primary\" data-nnb6-action=\"download\">下载本课Notebook .ipynb</button><button type=\"button\" class=\"course-button secondary\" data-nnb6-action=\"notes-download\">下载学习记录 .txt</button></div></section>"
  }
 ],
 "cells": [
  {
   "id": "data",
   "chapter": 4,
   "title": "① 放入输入、答案与旧参数",
   "requires": [],
   "task": "沿用第4课的2→3→1网络，答案y=1，学习率默认0.01。",
   "explain": "x/b保持列向量、v保持行向量。W、b、v、c分别是隐藏权重、隐藏偏置、输出权重、输出偏置，与前课数值一致。",
   "code": "import numpy as np\nx = np.array([[6.], [4.]])\ny, alpha = 1., .01\nW = np.array([[.5, .25], [-.5, .5], [.25, -.5]])\nb = np.array([[-3.], [2.], [0.]])\nv = np.array([[1., 1., -1.]])\nc = np.array([[-1.]])"
  },
  {
   "id": "forward",
   "chapter": 4,
   "title": "② 先用旧参数前向计算",
   "requires": [
    "data"
   ],
   "task": "核对旧隐藏值、分数1、概率约0.731059与损失约0.313262。",
   "explain": "@是矩阵乘法，maximum执行ReLU，item取出1×1矩阵中的数。logaddexp的等价损失公式已在正文推导。",
   "code": "z = W @ x + b\nh = np.maximum(0, z)\ns = (v @ h + c).item()\np = 1 / (1 + np.exp(-s))\nloss = np.logaddexp(0, s) - y * s\nprint(\"更新前隐藏输出与分数：\", h.ravel(), s, \"\\n更新前概率与损失：\", round(p, 6), round(loss, 6))"
  },
  {
   "id": "gradient",
   "chapter": 4,
   "title": "③ 反向计算全部梯度，暂不改参数",
   "requires": [
    "forward"
   ],
   "task": "核对ds约−0.268941、dW第1行约[−1.613649,−1.075766]、隐藏3梯度为0。",
   "explain": "ds是输出分数梯度；dv/dc是输出参数梯度；dz是三个隐藏分数梯度；dW/db是隐藏参数梯度。T转置，(z>0)给ReLU的斜率。此格全部读取旧参数。",
   "code": "ds = p - y\ndv, dc = ds * h.T, ds\ndz = (ds * v.T) * (z > 0)\ndW, db = dz @ x.T, dz\nprint(\"输出分数梯度：\", ds)\nprint(\"隐藏权重与偏置梯度：\", dW, db)\nprint(\"输出权重与偏置梯度：\", dv, dc)"
  },
  {
   "id": "update",
   "chapter": 4,
   "title": "④ 同时更新，再完整前向计算",
   "requires": [
    "gradient"
   ],
   "task": "核对默认新概率约0.784809、新损失约0.242315；只改α后，从①按顺序重跑。",
   "explain": "每个_new参数都由同一旧参数和已算好的旧梯度得到，未覆盖W/b/v/c。重新计算隐藏输出、分数、概率与损失；重复运行本格仍是同一个起点的一次更新。",
   "code": "W_new, b_new = W - alpha * dW, b - alpha * db\nv_new, c_new = v - alpha * dv, c - alpha * dc\nh_new = np.maximum(0, W_new @ x + b_new)\ns_new = (v_new @ h_new + c_new).item()\np_new = 1 / (1 + np.exp(-s_new))\nloss_new = np.logaddexp(0, s_new) - y * s_new\nprint(\"新概率与损失：\", round(p_new, 6), round(loss_new, 6))\nprint(\"w11更新前后：\", W[0, 0], W_new[0, 0])"
  }
 ],
 "reflection": {
  "question": "第1题 · 符号怎样指方向：沿用本课旧输出分数s=1，p≈0.731059。若真实答案改成y=0，δₛ是多少？输出偏置c的梯度是多少？用α=0.01算c的新值（旧值−1），说明参数为何增大或减小。这里是否需要先判断类别对错再求梯度？",
  "application": "第2题 · 沿一条连接求导：回到本课y=1，求w12（输入x₂→隐藏1）的梯度。请按δₛ、v₁、ReLU斜率、x₂逐项写数值与来源，再用α=0.01求新w12（旧值0.25）。为什么隐藏3在本条记录上的相关梯度为0，又不能据此说它以后永远不能学习？",
  "reason": "第3题 · 怎样才算同一次更新：有人先改输出权重v，再用新v计算隐藏层梯度，并把旧损失直接减去梯度当作新损失。请指出这两处做法与本课方法的区别，说明应如何正确计算与检查一次更新。即使本条损失下降，能否证明整批记录和未参与训练的新记录都会更好？"
 },
 "reference": {
  "source": "第4课固定初值、模拟输入与答案，单条记录的一次梯度下降",
  "input": [
   6,
   4
  ],
  "target": 1,
  "W": [
   [
    0.5,
    0.25
   ],
   [
    -0.5,
    0.5
   ],
   [
    0.25,
    -0.5
   ]
  ],
  "b": [
   -3,
   2,
   0
  ],
  "v": [
   1,
   1,
   -1
  ],
  "c": -1,
  "alpha": 0.01,
  "relu_zero_derivative": 0
 }
}));
