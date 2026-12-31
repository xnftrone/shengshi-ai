'use strict';
((r,f)=>{const c=f();if(typeof module==='object'&&module.exports)module.exports=c;else r.NNDiffusionContent=c;})(typeof window==='undefined'?globalThis:window,()=> {
 const cells=[
 {id:'data',chapter:4,title:'① 准备数据、步数和去噪网络',requires:['helper'],task:'先展开并运行上方完整辅助代码，再准备本次训练。',explain:'make_experiment公开生成两团点、512条加噪记录与固定初值；所有实现都在上方，可随Notebook下载。',code:'real, rows, model = make_experiment()\nprint("真实点数 / 加噪记录数：", len(real), len(rows))\nprint("训练前噪声预测MSE：", noise_loss(model, rows))'},
 {id:'learn',chapter:4,title:'② 用加噪输入和步数，学习预测噪声',requires:['data'],task:'默认更新1600次，每次看64条加噪记录；可改次数后从①重做。',explain:'train_model实际计算MSE梯度，先计算全部旧梯度再用Adam更新，无预训练参数。',code:'updates = 1600\ntrain_model(model, rows, updates)\nprint("累计更新次数：", model["step"])\nprint("训练后噪声预测MSE：", noise_loss(model, rows))\nprint("训练只更新网络，不执行生成。")'},
 {id:'generate',chapter:4,title:'③ 只用模型预测，从随机点逐步生成',requires:['data','learn'],task:'模型、随机起点与步数是反向生成的输入，不传原始图案或实际噪声答案。',explain:'reverse_step使用本课确定性DDIM式。只改本格的seed再运行③，比较不同随机起点下的生成结果。无需重跑①②，模型保持不变。',code:'seed, count = 17, 64\npoints = gaussian_points(seed, count)\nprint("模型累计更新次数：", model["step"])\nprint("生成起点前3个：", points[:3])\nfor t in range(T, 0, -1):\n    points = reverse_step(model, points, t)\nprint("生成点前5个：", points[:5].round(4))\nprint("生成点均值：", points.mean(axis=0).round(4))\nprint("左侧点数：", np.sum(points[:, 0] < 0), "/", count)\nprint("这只是小样本生成观察，不是准确率。")'}];
 const helper=String.raw`import numpy as np
T, WIDTH = 24, 24
abar = np.cos(np.arange(T+1)/T*np.arccos(0.1))**2
class LocalRandom:
    def __init__(self, seed):
        self.state = seed
    def uniform(self):
        self.state = (1664525*self.state+1013904223) % (2**32)
        return (self.state+0.5)/(2**32)
    def normal(self):
        return np.sqrt(-2*np.log(self.uniform()))*np.cos(2*np.pi*self.uniform())
def gaussian_points(seed, count):
    r = LocalRandom(seed)
    return np.array([[r.normal(), r.normal()] for _ in range(count)])
def make_experiment():
    r = LocalRandom(101)
    real = np.array([[(1.5 if i%2 else -1.5)+0.2*r.normal(), 0.35*r.normal()] for i in range(128)])
    r = LocalRandom(2026)
    rows = []
    for i in range(512):
        t = i%T+1
        source = int(r.uniform()*len(real))
        eps = np.array([r.normal(), r.normal()])
        xt = np.sqrt(abar[t])*real[source]+np.sqrt(1-abar[t])*eps
        rows.append((xt, t, eps))
    r = LocalRandom(42)
    model = {"W": np.array([[0.4*r.normal() for _ in range(WIDTH)] for _ in range(3)]),
             "b": np.zeros(WIDTH), "V": np.array([[0.2*r.normal() for _ in range(2)] for _ in range(WIDTH)]), "c": np.zeros(2), "step": 0}
    model["m"] = {k: np.zeros_like(model[k]) for k in ["W", "b", "V", "c"]}
    model["v"] = {k: np.zeros_like(model[k]) for k in ["W", "b", "V", "c"]}
    return real, rows, model
def predict(model, points, t):
    times = np.broadcast_to(np.asarray(t)/T, len(points))
    U = np.column_stack([points, times])
    H = np.tanh(U@model["W"]+model["b"])
    return U, H, H@model["V"]+model["c"]
def noise_loss(model, rows):
    points = np.array([row[0] for row in rows])
    times = np.array([row[1] for row in rows])
    target = np.array([row[2] for row in rows])
    return np.mean((predict(model, points, times)[2]-target)**2)
def train_model(model, rows, updates):
    for _ in range(updates):
        offset = (model["step"]*64)%len(rows)
        batch = rows[offset:offset+64]
        points = np.array([row[0] for row in batch])
        times = np.array([row[1] for row in batch])
        target = np.array([row[2] for row in batch])
        U, H, prediction = predict(model, points, times)
        d = 2*(prediction-target)/prediction.size
        dh = (d@model["V"].T)*(1-H*H)
        grads = {"W": U.T@dh, "b": dh.sum(0), "V": H.T@d, "c": d.sum(0)}
        model["step"] += 1
        for key, g in grads.items():
            model["m"][key] = 0.9*model["m"][key]+0.1*g
            model["v"][key] = 0.999*model["v"][key]+0.001*g*g
            m = model["m"][key]/(1-0.9**model["step"])
            v = model["v"][key]/(1-0.999**model["step"])
            model[key] -= 0.003*m/(np.sqrt(v)+1e-8)
def reverse_step(model, points, t):
    predicted = predict(model, points, t)[2]
    estimate = (points-np.sqrt(1-abar[t])*predicted)/np.sqrt(abar[t])
    return np.sqrt(abar[t-1])*estimate+np.sqrt(1-abar[t-1])*predicted
`;
 cells.unshift({id:'helper',chapter:4,title:'展开的完整辅助实现 · 只需先运行一次',requires:[],task:'先运行本格，定义主线使用的公开函数。',explain:'这些是完整可执行的NumPy源码，不是下载模型。可直接阅读、修改或随Notebook带走。',code:helper.trimEnd()});
 return {number:20,title:'扩散模型怎样从噪声生成？',series:'神经网络与生成',cells,chapters:[
 {short:'先看逐步加噪',title:'一张图，怎样逐渐变成噪声？',duration:'6分钟',html:String.raw`<p class="ml-lead">第18课通过重建学习，第19课通过判别信号学习。这一课让网络学习去噪，再从随机数字开始一步步生成。先分清“加噪”“学习预测噪声”和“反向生成”三件事。</p><div class="nnd20-flow"><span>训练时自己加噪<br><b>知道实际噪声答案</b></span><span>网络预测噪声<br><b>用误差修改参数</b></span><span>生成时从随机数开始<br><b>只用网络预测往回走</b></span></div><p>下面0是黑色，1是白色；图中颜色只显示黑白范围，格内数字和计算保留原值。这里不是把原图藏在噪声中等着找回：生成时没有一张指定原图。</p><div id="nnd20ImageVisual"></div>`},
 {short:'一个像素手算',title:'原信号和噪声，怎样混合？',duration:'9分钟',html:String.raw`<p class="ml-lead">原数据记作x₀，加噪结果记作xₜ，ε是标准正态噪声，ᾱₜ控制信号保留程度：</p><div class="ml-math" data-tex="x_t=\sqrt{\bar\alpha_t}x_0+\sqrt{1-\bar\alpha_t}\,\varepsilon"></div><p>上面的点和下面的图都是这个公式。t是加噪步数，不是训练更新次数；ᾱ上面的横线表示累计系数。本课0～24步，t=0时ᾱ=1，原图不变。</p><div id="nnd20PixelVisual"></div><p>固定手算例：x₀=0.75、ᾱ=0.64、ε=−0.5。√0.64=0.8，√0.36=0.6，所以xₜ=0.8×0.75+0.6×(−0.5)=0.3。它用来核对公式，不冒充图中任意t都恰好ᾱ=0.64。</p><details class="nnd20-derivation"><summary>展开推导：逐步加噪，怎样得到这个公式？</summary><div class="ml-math" data-tex="x_t=\sqrt{\alpha_t}x_{t-1}+\sqrt{1-\alpha_t}\,\eta_t,\qquad \bar\alpha_t=\prod_{s=1}^t\alpha_s"></div><p>每步η是相互独立的标准正态噪声。将前一步代回，原数据系数不断相乘，成为√ᾱ；独立高斯噪声的方差相加，可合并成一个标准正态ε乘√(1−ᾱ)。</p><div class="ml-math" data-tex="v_t=\alpha_t v_{t-1}+(1-\alpha_t),\quad v_0=0\quad\Longrightarrow\quad v_t=1-\bar\alpha_t"></div><p>若vₜ₋₁=1−ᾱₜ₋₁，代入得vₜ=1−αₜᾱₜ₋₁=1−ᾱₜ。因此权重用标准差的平方根；两系数的平方和为1，不是普通平均。图的滑块固定同一ε便于对照各t的边缘加噪公式；滑动轨迹并不是逐步重新抽独立η的马尔可夫路径。</p></details>`},
 {short:'网络学什么',title:'正确噪声答案从哪里来？',duration:'12分钟',html:String.raw`<p class="ml-lead">训练程序自己抽取ε并加到数据上，因此知道答案。网络只输入加噪坐标(xₜ,yₜ)和步数t，输出两个噪声预测；损失计算时才用实际ε比较。</p><div class="ml-math" data-tex="\hat\varepsilon=\varepsilon_\theta(x_t,t),\qquad L=\frac{1}{2n}\sum_{i=1}^n\sum_{j=1}^{2}(\hat\varepsilon_{ij}-\varepsilon_{ij})^2"></div><p>网络要学的是参数θ，不是把本次ε直接存成生成答案。步数告诉它噪声有多重：相似的加噪数值，在不同t可能需要不同判断。训练MSE是噪声预测误差，不是图片分类准确率。</p><div id="nnd20TrainVisual"></div><details class="nnd20-derivation"><summary>展开：小网络结构、全部数据和梯度</summary><p>128个真实二维点在(−1.5,0)、(1.5,0)附近，各64点，加独立高斯扰动(横向标准差0.2、纵向0.35)。抽其中样本，配步数1～24与独立ε，固定生成512条训练记录，循环每批64条；它们不是512个参数。可展开下面的记录表核对。</p><div class="ml-math" data-tex="u=(x_t,y_t,t/24),\quad h=\tanh(uW+b),\quad \hat\varepsilon=hV+c"></div><p>W是3×24、b有24项、V是24×2、c有2项，共146个参数，全部从固定小初值开始。本课直接预测ε，无目标点吸引规则；1600次更新每次看64条，用学习率0.003的Adam。Adam按梯度的一阶、二阶滑动平均调整步幅，完整实现见最后辅助代码。</p><div class="ml-math" data-tex="g=\frac{\partial L}{\partial\hat\varepsilon}=\frac{2(\hat\varepsilon-\varepsilon)}{2n},\quad dV=h^{\mathsf T}g,\quad dc=\sum_i g_i,\quad dh=(gV^{\mathsf T})\odot(1-h^2),\quad dW=u^{\mathsf T}dh,\quad db=\sum_i dh_i"></div><p>⊙是逐项相乘。均值系数包含每条记录的两个分量；所有梯度由同一份旧参数计算，再更新。训练表的原噪声仅用于监督和解释，下面反向生成函数不接收它。</p></details>`},
 {short:'从随机数往回走',title:'没有原图，怎样逐步生成？',duration:'12分钟',html:String.raw`<p class="ml-lead">先把加噪公式移项，用网络预测替代未知ε，得到对原数据的估计：</p><div class="ml-math" data-tex="\hat{x}_0=\frac{x_t-\sqrt{1-\bar\alpha_t}\,\hat\varepsilon_\theta(x_t,t)}{\sqrt{\bar\alpha_t}}"></div><p>这只是原数据估计，还不是完整的反向一步。本课采用一种确定性DDIM更新：</p><div class="ml-math" data-tex="x_{t-1}=\sqrt{\bar\alpha_{t-1}}\,\hat{x}_0+\sqrt{1-\bar\alpha_{t-1}}\,\hat\varepsilon_\theta(x_t,t)"></div><p>同一模型、同一起始噪声得到相同轨迹；不同于每一步再加随机噪声的DDPM采样。t=1走到0时ᾱ₀=1，得到最后结果。最终训练完成后再启用生成，避免学生分不清使用哪套模型。</p><div id="nnd20GenerateVisual"></div><p>本课最后一步ᾱ₂₄=0.01，信号系数还有0.1，真实加噪分布只是近似标准高斯；采样从标准高斯开始也属于近似。小数据、小网络和有限训练都可能留下偏差或离群点，不能把画面成两团当作完整能力证明。</p><details class="nnd20-derivation"><summary>对照最后三课：不同生成方法怎样得到学习信号？</summary><table class="ml-table"><thead><tr><th>方法</th><th>训练信号</th><th>本系列例子</th></tr></thead><tbody><tr><th>自编码器</th><td>重建值与原输入的差</td><td>压缩后还原亮度</td></tr><tr><th>GAN</th><td>判别器传回的梯度</td><td>两个网络交替更新</td></tr><tr><th>扩散模型</th><td>预测噪声与所加噪声的差</td><td>去噪网络再用于反向生成</td></tr></tbody></table><p>普通自编码器能重建，不代表任取潜在随机数就能生成合理新图；不同模型有各自的约束。本系列20课到这里完成，后续可把同一思路迁移到更大的模型和真实任务。</p></details>`},
 {short:'短代码与解释',title:'用短代码核对，再自己解释',duration:'6分钟',html:String.raw`<p class="ml-lead">主线18行分三格。辅助实现较长，放在可展开区域供查阅；必须先运行，Notebook也完整保留，函数没有隐藏。</p><details class="nnd20-derivation"><summary>展开完整辅助代码 · 先运行一次</summary><div data-nnd20-code-slot="helper"></div></details><div id="nnd20PythonControls"></div><div data-nnd20-code-slot="data"></div><div data-nnd20-code-slot="learn"></div><div data-nnd20-code-slot="generate"></div><p>“按顺序运行”会先执行辅助代码。代码与配图使用相同伪随机数、数据、模型和更新方法；修改代码不改配图。单独重跑学习格会继续更新；完整重做从准备格开始。资源本地随网站与便携版提供，客户端无需安装Python。</p><div id="nnd20Reflection"></div><section class="ml-finish"><h3>带走讲义和你的回答</h3><p>三题独立回答，主动保存后下载TXT交给老师；TXT仅含身份、题目和已保存回答。Notebook保留完整讲义公式、辅助与主线代码、实际输出、模型及动画条件。菜单保留，刷新清空，请及时下载。</p><div class="course-actions"><button type="button" class="course-button primary" data-nnd20-action="download">下载本课Notebook .ipynb</button><button type="button" class="course-button secondary" data-nnd20-action="notes-download">下载学习记录 .txt</button></div></section>`}
 ],reflection:{question:'第1题 · 训练答案：正确噪声ε从哪里来？网络输入哪些信息、输出什么？生成时是否还会拿到训练样本的正确ε或某张指定原图？',application:'第2题 · 加噪与估计：x₀=0.75、ᾱ=0.64、ε=−0.5，请算xₜ。如果网络预测ε为−0.4，再算原数据估计x̂₀，并说明为什么它不一定等于原值。步数t起什么作用？',reason:'第3题 · 反向生成：为什么仅有x̂₀估计还不等于反向走一步？本课相同模型和相同随机起点，为什么轨迹可复现？生成点出现两团能否证明模型完全学好了？请说明你的观察依据和局限。'},reference:{real:128,training:512,batch:64,updates:1600,T:24,hidden:24,parameters:146,alpha:.003,main_lines:18,sampler:'确定性DDIM eta=0，终点abar=.01近似高斯；采样仅接收模型/当前点/t',note:'网络直接预测噪声，无真实目标点或噪声答案进入反向生成'}};
});
