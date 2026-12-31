'use strict';
((r,f)=>{const c=f();if(typeof module==='object'&&module.exports)module.exports=c;else r.NNTroubleshootContent=c;})(typeof window==='undefined'?globalThis:window,()=> ({
 "number": 8,
 "title": "网络为什么有时学不动？",
 "series": "神经网络与生成",
 "chapters": [
  {
   "short": "先看证据",
   "title": "损失不下降，先检查什么？",
   "duration": "6分钟",
   "html": "<p class=\"ml-lead\">第7课学会了取一批、求平均梯度、更新参数。如果损失下降很慢、上下跳动、甚至一直不变，能不能直接说“再多训练几轮”？先找证据。</p><div class=\"ml-math\" data-tex=\"\\theta_{\\rm new}=\\theta_{\\rm old}-\\alpha g,\\qquad \\Delta\\theta=-\\alpha g\"></div><p>θ是某一个参数，g是它在当前状态的梯度，α是学习率，Δθ是本次真正移动的量。方向与步幅要一起看：</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th scope=\"col\">观察到的证据</th><th scope=\"col\">可能的解释</th><th scope=\"col\">下一步检查</th></tr></thead><tbody><tr><td>g不小，但Δθ极小</td><td>学习率可能太小</td><td>核对α与更新公式，控制其他条件后比较</td></tr><tr><td>参数大幅来回变化，损失跳动</td><td>步幅可能太大，也可能有其他原因</td><td>看α、输入尺度和梯度是否异常</td></tr><tr><td>某节点的g一直为0</td><td>可能处在ReLU负区间，或有其他零因子</td><td>查看各记录的z、激活斜率与后续权重</td></tr></tbody></table></div><p><b>单凭平坦曲线不能确定原因。</b>先检查输入与标签是否配对、损失公式是否正确、更新代码是否真的执行，再看梯度和参数移动量。梯度接近0也不保证已找到好模型。</p><p>这一课分开用三个小算例排查具体原因；各例都标明哪些数由人设定，不把示意曲线冒充真实网络训练结果。</p>"
  },
  {
   "short": "学习率与步幅",
   "title": "方向对了，步幅也要合适",
   "duration": "10分钟",
   "html": "<p class=\"ml-lead\">先暂时离开多层网络，研究一个能完整手算的损失函数J(w)=(w−3)²。最低点在w=3，起点统一w₀=1。这个小例子只用于看懂学习率。</p><div class=\"ml-math\" data-tex=\"\\begin{aligned}J(w)&amp;=(w-3)^2\\\\g=J^\\prime(w)&amp;=2(w-3)\\\\w_{\\rm new}&amp;=w-\\alpha\\,2(w-3)\\end{aligned}\"></div><p>第一步：w=1，梯度g=−4。若α=0.05，移动量Δw=−0.05×(−4)=0.2，新w=1.2，新损失(1.2−3)²=3.24。梯度和移动量是不同的数。</p><p>把新参数到最低点的距离整理出来：</p><div class=\"ml-math\" data-tex=\"\\begin{aligned}w_{\\rm new}-3&amp;=(w-3)-2\\alpha(w-3)\\\\&amp;=(1-2\\alpha)(w-3)\\end{aligned}\"></div><p>每次“带正负号的距离”都乘同一个数1−2α：正数表示还在同一侧，负数表示跨到另一侧；绝对值小于1，距离才会缩短。</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th scope=\"col\">本例α</th><th scope=\"col\">1−2α</th><th scope=\"col\">从w₀=1出发</th></tr></thead><tbody><tr><td>0.05</td><td>0.9</td><td>小步靠近</td></tr><tr><td>0.5</td><td>0</td><td>一步到最低点</td></tr><tr><td>0.75</td><td>−0.5</td><td>跨过最低点、来回靠近</td></tr><tr><td>1</td><td>−1</td><td>在1和5之间来回，损失不降</td></tr><tr><td>1.1</td><td>−1.2</td><td>跨过且越来越远，损失增大</td></tr></tbody></table></div><div id=\"nnt8RateVisual\"></div><details class=\"nnt8-derivation\"><summary>本例什么时候能收敛？展开推导（选学）</summary><div class=\"ml-math\" data-tex=\"\\begin{aligned}w_t-3&amp;=(1-2\\alpha)^t(w_0-3)\\\\|1-2\\alpha|&lt;1&amp;\\Longleftrightarrow -1&lt;1-2\\alpha&lt;1\\\\&amp;\\Longleftrightarrow0&lt;\\alpha&lt;1\\end{aligned}\"></div><p>这里从非最优起点出发，0&lt;α&lt;1时距离趋于0；α=0不动，α=1持续振荡，α&gt;1发散。若起点已经w=3，梯度为0自然不动。</p><p>这个范围只属于J(w)=(w−3)²与普通梯度下降，不能直接照搬到真实网络；真实网络的合适步幅还取决于数据、参数与当前位置。学习率不是越小越好。</p></details>"
  },
  {
   "short": "输入尺度",
   "title": "同一条线索，换个单位为什么影响更新？",
   "duration": "9分钟",
   "html": "<p class=\"ml-lead\">用一个Sigmoid神经元隔离输入尺度的影响：s=wx+b，p=σ(s)，答案y=1。由第6课：</p><div class=\"ml-math\" data-tex=\"\\frac{\\partial L}{\\partial w}=\\underbrace{(p-y)}_{\\text{输出分数梯度}}\\underbrace{x}_{\\text{输入}},\\qquad \\Delta w=-\\alpha(p-y)x\"></div><p>把同一读数x扩大100倍，同时把旧w除以100，旧分数s和旧概率p保持相同。这样对比不会把“原预测已经变了”混进来。</p><div id=\"nnt8ScaleVisual\"></div><p>保持旧预测一致时，输入扩大100倍，对应权重的梯度扩大100倍；同一α下，这个权重更新带来的分数变化扩大10000倍。信息没有增加，参数的数值坐标与步幅却变了。这不代表每次都变坏，但不能再把相同α当作相同有效步幅。</p><p>下面一行把原因合起来：输入既乘进梯度，也乘进新旧分数的差。</p><div class=\"ml-math\" data-tex=\"\\Delta s=x\\Delta w=-\\alpha(p-y)x^2\"></div><p>所以保持旧p不变时，x乘100，这一项分数变化乘100²=10000。</p><h3>把数值尺度整理好，再训练</h3><div class=\"ml-math\" data-tex=\"x^\\prime=\\frac{x-\\mu}{\\sigma}\"></div><p>μ是训练读数平均值，σ是训练读数标准差。先减μ，把整体位置移到0附近；再除σ，让变化范围不因原始单位悬殊。标准化不是删除信息，也不是保证模型变好。</p><details class=\"nnt8-derivation\"><summary>训练读数2、4、6：均值、标准差和新值怎样算？</summary><div class=\"ml-math\" data-tex=\"\\begin{aligned}\\mu&amp;=(2+4+6)/3=4\\\\\\sigma^2&amp;=[(2-4)^2+(4-4)^2+(6-4)^2]/3=8/3\\\\\\sigma&amp;=\\sqrt{8/3}\\approx1.632993\\end{aligned}\"></div><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th scope=\"col\">原读数x</th><th scope=\"col\">x−μ</th><th scope=\"col\">标准化(x−μ)/σ</th></tr></thead><tbody><tr><td>2</td><td>−2</td><td>约−1.224745</td></tr><tr><td>4</td><td>0</td><td>0</td></tr><tr><td>6</td><td>2</td><td>约1.224745</td></tr><tr><td>新读数8</td><td>4</td><td>约2.449490，仍用训练μ和σ</td></tr></tbody></table></div><p>这里使用总体标准差（除以3），与NumPy.std默认ddof=0一致。<b>只从训练数据求μ、σ，新数据沿用训练规则</b>；不能每来一条新记录就重新求，也不能先混入验证或测试数据求规则。某列σ=0时不可直接除以0，可把该常数列变换为0或移除，处理规则仍由训练数据决定。</p></details>"
  },
  {
   "short": "零梯度与初始化",
   "title": "梯度为0，是否已经学好了？",
   "duration": "11分钟",
   "html": "<p class=\"ml-lead\">考虑一个隐藏节点：z=wx+b，h=ReLU(z)，输出分数s=vh+c。本例固定w=1、v=1、c=0、y=1；先用b=−3、x=1，得到z=−2、h=0。</p><div class=\"ml-math\" data-tex=\"\\begin{aligned}\\frac{\\partial L}{\\partial w}&amp;=(p-y)\\,v\\,\\operatorname{ReLU}^\\prime(z)\\,x\\\\\\frac{\\partial L}{\\partial b}&amp;=(p-y)\\,v\\,\\operatorname{ReLU}^\\prime(z)\\end{aligned}\"></div><p>z&lt;0时ReLU斜率为0，沿这条路径传到w、b的梯度为0。但输出偏置c的梯度仍可能不为0，所以不能说整个网络完全不更新。</p><div id=\"nnt8ReluVisual\"></div><p>只是一条记录使节点为0，换记录后可能激活；如果所有训练记录都让它落在负区间，在当前结构与普通梯度下降下，该节点的输入权重、偏置可能持续得不到梯度。应检查全部训练记录的z和路径，而不是仅看一次0就下结论。</p><h3>为什么初始化要让隐藏节点有差异？</h3><p>若两个隐藏节点的输入权重、偏置相同，对后层的连接也相同，就可能得到相同输出与相同梯度，一直学习重复的东西。<b>相同的隐藏权重本身还不够判定完全对称，后续连接也要检查。</b></p><div id=\"nnt8InitVisual\"></div><p>合适尺度的随机权重初始化可以打破对称，随机数不是越大越好；偏置并非都必须随机，常可从0开始。上图两组数是人为示例，不是“重新训练了两个模型”，也不能证明不同就一定更好。</p><details class=\"nnt8-derivation\"><summary>多层连乘，为什么可能越传越小或越大？（选学）</summary><div class=\"ml-math\" data-tex=\"\\frac{\\partial L}{\\partial \\theta}=\\frac{\\partial L}{\\partial a_k}\\frac{\\partial a_k}{\\partial a_{k-1}}\\cdots\\frac{\\partial a_1}{\\partial\\theta}\"></div><p>一条路径上的局部变化率连续相乘，例如0.1连乘5次是0.00001，2连乘5次是32。这只是解释数值可能变小或变大的算例；真实网络有权重、激活与多路径求和，不能仅凭层数判断。</p><p>也不能简单说“Sigmoid概率很接近0或1就一定学不动”：本课的Sigmoid＋二元交叉熵对输出分数的梯度是p−y，非常自信地判错时仍可能很大。隐藏层连续连乘造成的衰减是另一处需要检查的问题。</p></details>"
  },
  {
   "short": "诊断与短代码",
   "title": "每次只改一个条件，用证据核对",
   "duration": "9分钟",
   "html": "<p class=\"ml-lead\">排查先后有依据：先核对数据标签与更新代码，再看梯度、实际移动量、隐藏节点的分数和输入尺度。保持其他条件一致，每次只改一个条件，再看结果。</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th scope=\"col\">想检查什么</th><th scope=\"col\">固定什么</th><th scope=\"col\">应该记录什么</th></tr></thead><tbody><tr><td>学习率</td><td>同一数据、同一初值、同样更新次数</td><td>梯度、移动量、损失</td></tr><tr><td>单位尺度</td><td>先按比例调整旧w以保持旧预测一致</td><td>旧分数/概率、梯度、更新后的分数变化</td></tr><tr><td>零梯度</td><td>固定其余权重及答案，只换记录或示例偏置</td><td>z、h、ReLU斜率、w/b/c梯度</td></tr></tbody></table></div><p>下面主线三格共22行NumPy：核对不同α的参数移动和损失；核对单位/标准化；核对ReLU梯度。完整小函数默认折叠、运行时自动提供，无需先运行前课。</p><details class=\"nnt8-derivation\" id=\"nnt8Helper\"><summary>展开完整辅助函数（运行主线前自动提供）</summary><div data-nnt8-code-slot=\"functions\"></div></details><div id=\"nnt8PythonControls\"></div><div data-nnt8-code-slot=\"data\"></div><div data-nnt8-code-slot=\"scale\"></div><div data-nnt8-code-slot=\"relu\"></div><p>客户端无需安装Python，运行资源随网站与便携版提供。代码输出来自真实执行，配图和Python互相独立。代码的每组学习率演示4次更新，图可看8次，起点和计算规则相同。排查后训练改善，仍需用未参与训练的数据检查效果；“训练更久是否更好”留到第9课。</p><div id=\"nnt8Reflection\"></div><section class=\"ml-finish\"><h3>带走讲义和你的回答</h3><p>完成三题后先点“保存这份说明”，再下载TXT交给老师。TXT仅含题目、学生信息与已保存回答；Notebook保留全文公式、配图状态、完整函数、代码与实际输出。菜单往返保留，刷新清空，请及时下载。</p><div class=\"course-actions\"><button type=\"button\" class=\"course-button primary\" data-nnt8-action=\"download\">下载本课Notebook .ipynb</button><button type=\"button\" class=\"course-button secondary\" data-nnt8-action=\"notes-download\">下载学习记录 .txt</button></div></section>"
  }
 ],
 "cells": [
  {
   "id": "functions",
   "chapter": 4,
   "title": "准备函数 · 步幅与ReLU求导",
   "requires": [],
   "task": "完整函数已提供，主线会自动先运行；可展开核对。",
   "explain": "walk从相同w=1开始，每步重新求梯度；每行依次记录梯度、移动量、新w、新损失。sigmoid使用稳定指数写法；relu_record固定w/v=1、c=0、y=1，返回z/h/斜率/w梯度/b梯度/c梯度。ReLU零点约定取0。",
   "code": "import numpy as np\ndef sigmoid(s):\n    return np.exp(-np.logaddexp(0, -s))\ndef walk(alpha, steps=4):\n    w = 1.\n    rows = []\n    for step in range(steps):\n        g = 2 * (w - 3)\n        move = -alpha * g\n        w = w + move\n        rows.append([g, move, w, (w - 3)**2])\n    return np.array(rows)\ndef relu_record(x, b=-3.):\n    z = x + b\n    h = max(0., z)\n    ds = sigmoid(h) - 1.\n    gate = float(z > 0)\n    return z, h, gate, ds * gate * x, ds * gate, ds"
  },
  {
   "id": "data",
   "chapter": 4,
   "title": "① 同一起点，比较梯度、步幅与损失",
   "requires": [
    "functions"
   ],
   "task": "核对α=.05首步g=−4、移动.2、新w=1.2、损失3.24；再看其他α。",
   "explain": "每个walk都从同一w=1开始，更新4次。改变学习率不改变同一起点的首步梯度，却改变移动量。显示结果只是这个二次函数，不代表真实网络的推荐α。",
   "code": "for alpha in [.05, .5, .75, 1., 1.1]:\n    rows = walk(alpha)\n    print(\"α =\", alpha, \"；各列：梯度 / 移动量 / 新w / 新损失\")\n    print(np.round(rows, 6))"
  },
  {
   "id": "scale",
   "chapter": 4,
   "title": "② 单位改变，先保持旧预测一致",
   "requires": [
    "data"
   ],
   "task": "核对两种单位的旧分数都为1，梯度相差100倍，分数变化相差10000倍；再核对训练标准化。",
   "explain": "x乘100时旧w除100，排除旧预测变化的干扰。std默认总体标准差；新8沿用训练μ/σ，而不是重新计算统计量。",
   "code": "for factor in [1., 100.]:\n    x, w = 2 * factor, .5 / factor\n    s = w * x\n    g = (sigmoid(s) - 1) * x\n    print(\"尺度/旧分数/梯度/移动量/分数变化：\", factor, s, g, -.01*g, -.01*g*x)\ntrain = np.array([2., 4., 6.])\nmu, sigma = train.mean(), train.std()\nprint(\"训练均值/标准差：\", mu, sigma)\nprint(\"标准化：\", (train-mu)/sigma)\nprint(\"新8沿用训练规则：\", (8-mu)/sigma)"
  },
  {
   "id": "relu",
   "chapter": 4,
   "title": "③ 梯度为0时，核对是哪一段变成0",
   "requires": [
    "data"
   ],
   "task": "比较x=1/b=−3、x=4/b=−3和x=1/b=1：不要把w梯度0说成整个网络不更新。",
   "explain": "三种情况只换输入或示例偏置，其余参数固定；打印c梯度便于看清输出层仍有变化。if不是训练，只是给观察结果加说明。",
   "code": "for x, b in [(1., -3.), (4., -3.), (1., 1.)]:\n    z, h, gate, gw, gb, gc = relu_record(x, b)\n    print(\"输入/偏置：\", x, b)\n    print(\"z/h/ReLU斜率：\", z, h, gate)\n    print(\"w/b/c的梯度：\", gw, gb, gc)\n    if gate == 0:\n        print(\"本条隐藏路径梯度为0；仍要看其他记录与输出偏置。\")\nprint(\"这些证据用于定位原因，没有检查新数据表现。\")"
  }
 ],
 "reflection": {
  "question": "第1题 · 方向与步幅：对J(w)=(w−3)²，从w=1出发，分别用α=0.05和α=1计算首步梯度、移动量、新w和新损失。第二种为什么方向正确，损失却没下降？能否把本例0<α<1的范围直接用于所有神经网络？请说明。",
  "application": "第2题 · 同信息，不同尺度：在s=wx、y=1中，旧x=2、w=0.5。若x乘100，为保持旧分数不变，旧w应改为多少？在同一旧概率p下，两种单位的权重梯度相差几倍？α相同是否代表相同分数移动？若用训练读数2/4/6标准化新读数8，μ/σ应从哪里求，为什么？",
  "reason": "第3题 · 零梯度不是结论：本课w=v=1、c=0、y=1、b=−3、x=1时，求z、ReLU输出、ReLU斜率及w/b/c的梯度。为什么不能据此说整个网络已学好或永远不更新？请提出一个只改变一个条件的检查，并解释若多个隐藏节点的输入及后续连接都完全相同，初始化可能有什么问题。"
 },
 "reference": {
  "source": "独立数学诊断算例，非前课训练轨迹；图与代码独立",
  "quadratic": {
   "start": 1,
   "minimum": 3,
   "rates": [
    0.05,
    0.5,
    0.75,
    1,
    1.1
   ],
   "steps": 8
  },
  "units": {
   "x": 2,
   "w": 0.5,
   "b": 0,
   "y": 1,
   "alpha": 0.01,
   "factors": [
    1,
    100
   ]
  },
  "standardize": [
   2,
   4,
   6
  ],
  "relu": {
   "w": 1,
   "v": 1,
   "c": 0,
   "y": 1,
   "b": -3,
   "x": 1,
   "zero_slope": 0
  },
  "main_lines": 22,
  "helper_lines": 18
 }
}));
