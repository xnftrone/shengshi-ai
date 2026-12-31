'use strict';
((r,f)=>{const c=f();if(typeof module==='object'&&module.exports)module.exports=c;else r.NNGeneralizeContent=c;})(typeof window==='undefined'?globalThis:window,()=> ({
 "number": 9,
 "title": "训练得更久，就一定更好吗？",
 "series": "神经网络与生成",
 "chapters": [
  {
   "short": "三份数据",
   "title": "学参数、选模型、最后验收，分开做",
   "duration": "6分钟",
   "html": "<p class=\"ml-lead\">第8课排查“为什么学不动”，这节课研究另一件事：网络在训练记录上越来越好，面对新记录却可能变差。训练更久，不一定更好。</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th scope=\"col\">数据</th><th scope=\"col\">本课数量</th><th scope=\"col\">用途</th><th scope=\"col\">参与梯度更新？</th></tr></thead><tbody><tr><td>训练</td><td>12条</td><td>学习网络权重与偏置</td><td>是</td></tr><tr><td>验证</td><td>24条</td><td>选轮次、比较λ等方案</td><td>否</td></tr><tr><td>独立测试</td><td>24条</td><td>方案选定后的最后验收</td><td>否</td></tr></tbody></table></div><p>验证不更新权重，但它会影响“保留哪个模型”的决定，所以仍需要独立测试。测试结果不能再拿来反复挑方案，否则它也成了选择依据。</p><p><b>本课是固定的合成教学数据，不是真实浇水建议。</b>干燥、炎热评分均为0～10，基础标签规则是x₁＋0.35x₂&gt;6.75时需要浇水。训练的第3、8条人为翻转标签，用来模拟少量标注扰动；验证和测试沿用基础规则，各条记录互不重复。</p><p>为观察小数据上的过拟合，网络从前课2→3→1改成<b>2→12→1</b>：仍是ReLU隐藏层、Sigmoid输出，数学计算不变，参数数量为(2＋1)×12＋(12＋1)×1=49。两种λ都使用同一套固定初始参数、全批平均交叉熵、学习率0.2。</p><p>输入统一变成(x−5)/5，只使用课堂约定的0～10量表范围，不从验证或测试求统计量。独立三份数据、固定初值已写入课程资源，来源可复现；训练数据和验证数据可展开逐条参看。</p><details class=\"nng9-derivation\"><summary>展开12条训练记录和24条验证记录</summary><div id=\"nng9DataTables\"></div><p class=\"nng9-caption\">表中读数显示约4位小数，计算和Python保留原始完整精度。训练第3/8条标记为“扰动”；独立测试记录在最终验收后再展示。</p></details>"
  },
  {
   "short": "两条曲线",
   "title": "同一轮网络，为什么有两种损失？",
   "duration": "10分钟",
   "html": "<p class=\"ml-lead\">用同一轮的网络，分别对训练和验证记录做预测，再各自求平均损失。公式相同，代入的记录不同：</p><div class=\"ml-math\" data-tex=\"J_D(\\theta)=\\frac1{|D|}\\sum_{i\\in D}-[y_i\\ln p_i+(1-y_i)\\ln(1-p_i)]\"></div><p>D是某一份数据，|D|是它的记录数，pᵢ是该轮网络对记录i的预测概率。训练梯度只来自训练集。检查验证损失只是前向计算，不参与更新；准确率和损失仍是不同指标。</p><p>下面每轮用12条训练记录更新一次，共可训练1000轮；<b>每10轮检查一次</b>，并检查训练前第0轮。单步按钮前进到下一次检查，实际中间仍计算了10次更新，不是只训练10轮中的1轮。两条曲线来自课程在浏览器中的实际梯度计算，Python可独立复核。</p><div id=\"nng9TrainVisual\"></div><p>无L2时，本例训练损失在后期继续下降，验证损失却持续变大，是过拟合的证据：更贴合少量、含扰动的训练记录，不等于更适合新记录。不能仅凭某一次小波动下结论，也不能断言所有任务都会出现一样形状。</p><p>一张图看不清具体预测时，可展开下方的逐条明细，比较训练或验证的概率、标签和单条损失。两条主曲线始终是不含L2惩罚的数据损失；不同λ时也保持同一指标与坐标范围。</p>"
  },
  {
   "short": "早停与参数副本",
   "title": "保留较好的一轮，而不只保留最后一轮",
   "duration": "9分钟",
   "html": "<p class=\"ml-lead\">验证表现更好时，把当时整套参数保存成独立副本。后来没有改善，可以停止训练，恢复这套副本。这叫早停（early stopping）。</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th scope=\"col\">每次验证检查</th><th scope=\"col\">怎么做</th></tr></thead><tbody><tr><td>验证损失严格小于目前最佳值</td><td>保存当前全部49个参数副本，记录轮次，等待计数归0</td></tr><tr><td>没有严格改善（包括相同）</td><td>等待计数加1</td></tr><tr><td>连续3次检查没有改善</td><td>停止更新，恢复之前保存的最佳参数</td></tr></tbody></table></div><p>这里没有改善阈值，按严格&lt;比较；最佳值不是“上一轮值”。3次是可调整的等待规则，常叫patience。本课每10轮检查一次，连续3次检查约跨30轮；并非只训练3轮。</p><p>上面的“按早停规则”模式会在首次触发规则时停止：曲线只画到停止处，保留“停止时网络”与“恢复后网络”的区别，滑块可回看已检查轮次。“继续至1000轮”模式则用于观察后续过拟合，不假装已经早停后仍在训练。</p><p>没有改善的等待计数、最佳轮次、当前/恢复后的验证损失会同步显示。<b>复制的是权重矩阵和偏置数组的值</b>，不是保存一个随后还会被训练覆盖的引用，也不是只记住最小损失这个数字。</p><p>由验证选择的最佳检查点，只表示在这份验证集、这些已检查轮次中较好；未检查的轮次可能不同，未来新数据也不保证最好。</p>"
  },
  {
   "short": "L2正则化",
   "title": "限制过大的权重，为什么可能有帮助？",
   "duration": "12分钟",
   "html": "<p class=\"ml-lead\">除了选择停止时机，还可给过大的连接权重增加代价，让训练不要只顾贴合少量记录。本课比较λ=0与λ=0.01，其他条件保持相同。</p><div class=\"ml-math\" data-tex=\"J_{\\rm objective}=J_{\\rm train}+\\frac{\\lambda}{2}\\sum_k w_k^2\"></div><p>λ控制惩罚强度，k枚举所有连接权重（隐藏W和输出v）；本课不惩罚隐藏偏置b与输出偏置c。J<sub>train</sub>仍是平均交叉熵，惩罚项不再除以样本数，这是本课采用的定义。</p><div class=\"ml-math\" data-tex=\"\\begin{aligned}\\frac{\\partial J_{\\rm objective}}{\\partial w_k}&amp;=\\frac{\\partial J_{\\rm train}}{\\partial w_k}+\\frac{\\partial}{\\partial w_k}\\left(\\frac{\\lambda}{2}w_k^2\\right)\\\\&amp;=\\frac{\\partial J_{\\rm train}}{\\partial w_k}+\\lambda w_k\\end{aligned}\"></div><div class=\"ml-math\" data-tex=\"\\begin{aligned}w_{k,\\rm new}&amp;=w_{k,\\rm old}-\\alpha\\left(\\frac{\\partial J_{\\rm train}}{\\partial w_k}+\\lambda w_{k,\\rm old}\\right)\\\\&amp;=(1-\\alpha\\lambda)w_{k,\\rm old}-\\alpha\\frac{\\partial J_{\\rm train}}{\\partial w_k}\\end{aligned}\"></div><p>α=0.2、λ=0.01时，单看惩罚作用，旧权重乘0.998；随后还叠加数据梯度的影响。<b>实际权重不一定每次都变小</b>，因为数据梯度也参与。λ过大可能欠拟合，权重也不是越小越好；这里针对普通梯度下降，不把它直接套到所有优化器。</p><div id=\"nng9L2Visual\"></div><p>回到上面的训练图切换λ：初值、记录、学习率、训练预算相同，每次从头计算。图旁另外列出训练数据损失、惩罚项、总训练目标。验证和独立测试都只报告数据损失，避免把“训练含惩罚目标”与“验证不含惩罚损失”误认为同一指标。</p><p>本例λ=0.01会减轻后期验证损失上升，但不保证最佳验证检查点也胜过λ=0。是否采用某方案应看实际验证证据；这不是“加了就一定更好”的演示。</p>"
  },
  {
   "short": "代码与最后验收",
   "title": "保存最佳参数，再独立验收和解释",
   "duration": "8分钟",
   "html": "<p class=\"ml-lead\">主线三格共27行：配置初值与λ→训练并保存最佳参数→恢复副本、核对。完整数据和前向/梯度函数默认折叠提供，客户端无需安装Python，也无需先运行前课。</p><details class=\"nng9-derivation\" id=\"nng9Helper\"><summary>展开完整训练/验证数据、初值和辅助函数（主线前自动运行）</summary><div data-nng9-code-slot=\"functions\"></div></details><div id=\"nng9PythonControls\"></div><div data-nng9-code-slot=\"data\"></div><div data-nng9-code-slot=\"train\"></div><div data-nng9-code-slot=\"restore\"></div><p>best=[a.copy() for a in params]复制每个数组；恢复时再次copy，后续操作不会覆盖已保存副本。每次运行训练格都从同一初值重新开始。代码默认继续到1000轮保存各检查点最佳值，改early=True才按首次3次未改善停止。它与图独立，图上选定的方案不会自动改写Python。</p><div id=\"nng9TestVisual\"></div><p>最终验收采用你在图中选定并锁定的参数副本，<b>与Python编辑区独立</b>。测试只有主动点击才计算，不在一键运行中。验收后保留该方案身份和结果，不再换方案重复挑；重新开始一份练习会清空整页记录。页面源代码里的本地数据不是考试保密机制，这个流程用于练习正确的数据分工。</p><div id=\"nng9Reflection\"></div><section class=\"ml-finish\"><h3>带走讲义和你的回答</h3><p>完成三题后先点“保存这份说明”，再下载TXT交给老师。TXT只含身份、题目和已保存回答；Notebook保留讲义公式、完整训练/验证代码、真实输出和图示/早停/选定模型快照。测试明细只在主动验收后收录。菜单往返保留，刷新清空，请及时下载。</p><div class=\"course-actions\"><button type=\"button\" class=\"course-button primary\" data-nng9-action=\"download\">下载本课Notebook .ipynb</button><button type=\"button\" class=\"course-button secondary\" data-nng9-action=\"notes-download\">下载学习记录 .txt</button></div></section>"
  }
 ],
 "cells": [
  {
   "id": "functions",
   "chapter": 4,
   "title": "准备函数 · 数据、固定初值与显式梯度",
   "requires": [],
   "task": "主线自动先运行本格；可展开查看全部精确数据与2→12→1计算。",
   "explain": "训练12/验证24条，初值固定，全部由课程提供；不含独立测试数据。X按行放样本；ReLU零点斜率约定0；λ只加W和v的梯度，b/c不加；loss不含惩罚，np.logaddexp稳定计算交叉熵。",
   "code": "import numpy as np\nX_train = np.array([[4.203787957292608, 9.258693448167037], [2.738699878982821, 0.6004860412252666], [3.105434583131119, 7.18185257872077], [7.809655817681831, 5.386998360795929], [3.116654178238205, 9.163497293891496], [9.280755115196573, 4.365209757061609], [4.096926024154683, 6.132452258279074], [7.1361306540725575, 6.201178465663858], [4.329620697161363, 4.418980874452171], [6.459951134408812, 9.178637888673249], [0.4795682203087892, 0.8964367856813049], [7.615431082771559, 4.596973534599552]])\ny_train = np.array([1, 0, 1, 1, 0, 1, 0, 0, 0, 1, 0, 1], dtype=float)\nX_valid = np.array([[7.771532380897053, 5.393930323190728], [4.618620147355751, 9.541747712134857], [3.6837756117644647, 6.470145516480673], [5.434758492957458, 1.1101076432367118], [1.6760135709945012, 8.171894879999861], [5.227011932958371, 6.788949463840296], [4.539363759518395, 8.497972034852824], [8.52016090196079, 4.305199559917133], [1.2915928624898776, 8.309031123696219], [4.990311255160551, 5.566553089126894], [5.082719574194399, 0.36868664791387395], [5.128163322476982, 0.9589751184105655], [0.6275108222027415, 8.274522185732499], [1.424177169270029, 7.215133953064879], [4.393234581300128, 5.027149062321431], [5.081906606857664, 1.6721325373661844], [0.638078242913579, 6.3790125680185215], [1.0276626481417406, 0.6503573852924083], [0.45384451391630276, 6.034537067821503], [9.45583071818296, 5.406525671032739], [0.1542746996471922, 5.804807375713636], [4.780652307229881, 6.875812630585461], [1.1796974619291922, 6.739803797309069], [9.318896731029044, 2.18045201983358]])\ny_valid = np.array([1, 1, 0, 0, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1], dtype=float)\ndef initial():\n    return [np.array(a) for a in [[[-0.6445833556832767, -0.05927728543958704], [-0.5063011567828424, 0.39950063706338956], [-1.191424625520611, 0.313761709575187], [0.6209454196018844, -0.6522765512170479], [0.9559364619809548, 0.9959680705600575], [0.4482999488563783, -0.9699490834747514], [0.17569140914135373, -1.0465346627307248], [-0.2961883702477053, -0.8188338125294996], [0.1017983337849884, -0.48501180115413167], [0.21924085376573166, 0.5984870339754756], [-0.45829478588133277, 0.35130811281142255], [-0.2669326261210231, -0.1442287819011409]], [0.07383268151248089, -0.037627168831415564, 0.007567069973396234, 0.377358065396662, 0.41032374520915293, 0.1406206965052988, 0.3581530955223308, 0.3971429505715915, 0.3124239806247887, -0.3770063105130237, 0.12905504718862756, 0.46533181921181666], [0.12256278512863908, -0.040808466780786465, -0.14223204998698333, 0.11089027790702517, -0.14782535186927417, 0.3372386092936209, -0.03806327418354519, -0.0035430888680611223, 0.19172645261106952, 0.48764497225969894, -0.061809453671003246, 0.17849643801221104], 0.0]]\ndef forward(params, x):\n    W, b, v, c = params\n    z = ((x - 5) / 5) @ W.T + b\n    h = np.maximum(0, z)\n    s = h @ v + c\n    p = np.exp(-np.logaddexp(0, -s))\n    return z, h, s, p\ndef loss(params, x, y):\n    s = forward(params, x)[2]\n    return (np.logaddexp(0, s) - y*s).mean().item()\ndef gradients(params, lam):\n    W, b, v, c = params\n    z, h, s, p = forward(params, X_train)\n    ds = (p - y_train) / len(y_train)\n    dz = ds[:, None] * v * (z > 0)\n    return [dz.T @ ((X_train-5)/5) + lam*W, dz.sum(0),\n            h.T @ ds + lam*v, ds.sum()]"
  },
  {
   "id": "data",
   "chapter": 4,
   "title": "① 配置学习率、λ和是否早停",
   "requires": [
    "functions"
   ],
   "task": "先保持λ=0、early=False，运行看完整训练；再可改λ=.01或early=True比较。",
   "explain": "1000轮、每10轮检查、patience=3；早停等待是检查次数。验证用来选模型，没有用于gradients。",
   "code": "alpha, lam, epochs = .2, 0., 1000\ncheck_every, patience, early = 10, 3, False\nprint(\"训练/验证条数：\", len(y_train), len(y_valid))"
  },
  {
   "id": "train",
   "chapter": 4,
   "title": "② 用训练集更新，用验证集保存最佳副本",
   "requires": [
    "data"
   ],
   "task": "先核对完整轨迹的最佳检查轮次与最后一轮不同；再改early比较停止与恢复。",
   "explain": "history含第0轮；验证每10轮一次，严格小于历史最佳才保存并重置等待。bad到3时仅early=True会break。best复制全部数组，继续训练不覆盖。",
   "code": "params = initial()\nbest = [a.copy() for a in params]\nbest_value, best_epoch, bad = loss(params, X_valid, y_valid), 0, 0\nhistory = [(0, loss(params, X_train, y_train), best_value)]\nfor epoch in range(1, epochs + 1):\n    grads = gradients(params, lam)\n    params = [a - alpha*g for a, g in zip(params, grads)]\n    if epoch % check_every == 0:\n        value = loss(params, X_valid, y_valid)\n        history.append((epoch, loss(params, X_train, y_train), value))\n        if value < best_value:\n            best = [a.copy() for a in params]\n            best_value, best_epoch, bad = value, epoch, 0\n        else:\n            bad += 1\n        if early and bad >= patience:\n            break\nprint(\"实际训练到 / 最佳检查轮次：\", epoch, best_epoch)"
  },
  {
   "id": "restore",
   "chapter": 4,
   "title": "③ 恢复最佳参数，重新计算验证损失",
   "requires": [
    "train"
   ],
   "task": "比较最后/停止时模型与恢复后模型；这里没有运行测试集。",
   "explain": "不改写最后模型params。restored是best的独立副本，打印损失为实际重新前向计算；学习记录写清选的是哪一轮。",
   "code": "restored = [a.copy() for a in best]\nprint(\"最后/停止时验证损失：\", round(loss(params, X_valid, y_valid), 6))\nprint(\"恢复轮次与验证损失：\", best_epoch, round(loss(restored, X_valid, y_valid), 6))\nprint(\"恢复后训练损失：\", round(loss(restored, X_train, y_train), 6))\nprint(\"前后检查点：\", history[0], history[-1])\nprint(\"测试未运行；请在图示最终验收区主动选定方案。\")"
  }
 ],
 "reflection": {
  "question": "第1题 · 从曲线到数据分工：若训练损失持续下降，而验证损失连续多次上升，你能据此提出什么解释，为什么不能只凭一次波动下结论？本课训练/验证/测试各负责什么？验证虽然不更新权重，为什么仍会影响模型选择，不能替代独立测试？",
  "application": "第2题 · 早停手算：每10轮验证一次，从第0轮起验证损失依次为0.70、0.50、0.40、0.42、0.41、0.43；规则是严格低于历史最佳才改善，连续3次未改善停止。逐次写最佳轮次与等待次数，最后在哪轮停止、恢复哪轮？需要保存什么，为什么不能只记最小值？",
  "reason": "第3题 · L2与验收：某权重旧值0.5，训练数据梯度−0.2，α=0.2、λ=0.01，按本课L2定义算总梯度与新权重；解释为什么惩罚有收缩作用但实际权重未必变小。比较不同λ时曲线应使用什么损失？锁定方案后独立测试结果若不理想，为什么不应把同一测试集用来反复挑方案？"
 },
 "reference": {
  "source": "固定合成温室评分/标签；训练第3和8条翻转；全批GD实际计算",
  "train_count": 12,
  "validation_count": 24,
  "test_count": 24,
  "structure": [
   2,
   12,
   1
  ],
  "parameter_count": 49,
  "alpha": 0.2,
  "lambdas": [
   0,
   0.01
  ],
  "epochs": 1000,
  "check_every": 10,
  "patience": 3,
  "main_lines": 27,
  "helper_lines": 24,
  "preprocessing": "(x−5)/5，课堂量表范围固定，不拟合验证/测试"
 }
}));
