'use strict';
((r,f)=>{const c=f();if(typeof module==='object'&&module.exports)module.exports=c;else r.MLLinearContent=c;})(typeof window==='undefined'?globalThis:window,()=> ({
 "cells": [
  {
   "id": "data",
   "requires": [],
   "title": "把5条记录放进Python",
   "chapter": 0,
   "task": "先直接运行。然后核对输出的页数与耗时是否和表格相同。",
   "explain": "np是NumPy工具的简称；array把一列数变成数组；float表示这些数可按小数计算。x与y相同位置的两个数属于同一条记录。 正文已有配图，主线代码只核对数字，免写重复绘图。",
   "code": "import numpy as np\n\n# 课堂模拟数据：每个位置对应同一条打印记录\nx = np.array([1, 2, 3, 4, 5], dtype=float)\ny = np.array([5, 7, 8, 11, 14], dtype=float)\n\nprint(\"页数 x：\", x)\nprint(\"耗时 y：\", y)\nprint(\"记录数：\", len(x))"
  },
  {
   "id": "model",
   "requires": ["data"],
   "title": "先写出自己的一条直线",
   "chapter": 1,
   "task": "先运行w=2、b=1。再把b改成3，重新运行本格，比较五个预测值；直线的移动可对照正文配图。",
   "explain": "w*x对每个页数乘w，再加b，得到五个预测。正文配图用于看直线，代码只核对数字；先运行数据格。",
   "code": "# 依赖上面数据格中的页数 x\nw = 2.0\nb = 1.0\nprediction = w * x + b\nprint(\"预测耗时：\", prediction)"
  },
  {
   "id": "loss",
   "requires": ["model"],
   "title": "把误差一步步变成MSE",
   "chapter": 2,
   "task": "运行本格，与上面的手算表核对。若刚才改过w或b，先重跑模型格，再跑本格。",
   "explain": "** 2表示平方；np.mean表示平均。这里故意把预测、误差、平方误差写成不同变量，便于逐项核对。",
   "code": "# 依赖数据格和模型格；使用当前w、b\nprediction = w * x + b\nerrors = prediction - y\nsquared_errors = errors ** 2\nmse = np.mean(squared_errors)\nfor i in range(len(x)):\n    print(f\"记录{i+1}：实际{y[i]:.1f}，预测{prediction[i]:.1f}，\"\n          f\"误差{errors[i]:.1f}，平方误差{squared_errors[i]:.2f}\")\nprint(\"平方误差之和：\", np.sum(squared_errors))\nprint(\"MSE：\", mse)"
  },
  {
   "id": "slice",
   "requires": [],
   "title": "用程序检查配方得到的损失函数",
   "chapter": 3,
   "task": "运行后看3条候选截距的损失，再对照曲线最低点。改数据以后，原来的配方只适用于原始5条记录。",
   "explain": "本格单独写出原始五条数据，避免前面的修改改变本次公式核对。对b=1、3、5分别计算逐条损失与配方公式，不写重复绘图。",
   "code": "# 本格可独立运行；只验证讲义原始数据与固定w=2的情况\nimport numpy as np\nsx = np.array([1, 2, 3, 4, 5], dtype=float)\nsy = np.array([5, 7, 8, 11, 14], dtype=float)\nfor intercept in [1, 3, 5]:\n    direct = np.mean((2 * sx + intercept - sy) ** 2)\n    formula = (intercept - 3) ** 2 + 0.4\n    print(f\"b={intercept}：逐条算{direct:.4f}，配方算{formula:.4f}\")"
  },
  {
   "id": "fit",
   "requires": ["data"],
   "title": "把最小二乘公式翻译成代码",
   "chapter": 5,
   "task": "按公式求解w、b，核对2.2、2.4和训练MSE=0.32；正文已解释推导与直线图。",
   "explain": "mean对应平均数；sum对应公式中的求和。分母是页数偏离平均页数的平方和。相同x无法唯一确定斜率，所以先检查分母。",
   "code": "# 依赖数据格；根据当前x、y计算最优参数\nx_mean = np.mean(x)\ny_mean = np.mean(y)\nnumerator = np.sum((x - x_mean) * (y - y_mean))\ndenominator = np.sum((x - x_mean) ** 2)\nif denominator == 0:\n    raise ValueError(\"所有页数相同，不能确定唯一斜率；请修改数据。\")\nw_fit = numerator / denominator\nb_fit = y_mean - w_fit * x_mean\nfit_prediction = w_fit * x + b_fit\ntraining_mse = np.mean((fit_prediction - y) ** 2)\nprint(f\"斜率w = {w_fit:.6f}\")\nprint(f\"截距b = {b_fit:.6f}\")\nprint(f\"训练MSE = {training_mse:.6f}\")"
  },
  {
   "id": "library",
   "requires": ["fit"],
   "title": "用scikit-learn核对自己的计算",
   "chapter": 5,
   "task": "先运行上面的公式实现，再运行本格，比较两组参数。这里没有替换你的手算，而是用另一种实现核对。",
   "explain": "reshape(-1, 1)把5个页数排成5行1列；每一行是一个样本，每一列是一个特征。fit学习参数；coef_是斜率，intercept_是截距。",
   "code": "# 依赖数据格和公式实现格\nfrom sklearn.linear_model import LinearRegression\nfrom sklearn.metrics import mean_squared_error\n\nmodel = LinearRegression()\nfeatures = x.reshape(-1, 1)\nprint(\"输入形状（样本数，特征数）：\", features.shape)\nmodel.fit(features, y)\nprint(\"工具库斜率：\", model.coef_[0])\nprint(\"工具库截距：\", model.intercept_)\nprint(\"工具库训练MSE：\", mean_squared_error(y, model.predict(features)))\nprint(\"与自己实现是否一致：\",\n      np.allclose([w_fit, b_fit], [model.coef_[0], model.intercept_]))"
  },
  {
   "id": "test",
   "requires": ["fit"],
   "title": "先预测，再揭开预先留出的新记录",
   "chapter": 6,
   "task": "先在正文写下打印6页的预测与依据。再运行本格，区分训练MSE和本批新记录MSE。",
   "explain": "下面3条新记录没有用于计算w_fit、b_fit。本格使用上面已训练参数，不在新记录上重新拟合。新记录是课堂模拟数据，数量很少。",
   "code": "# 依赖公式实现格；只预测，不在这3条记录上训练\ntest_x = np.array([2, 4, 6], dtype=float)\ntest_y = np.array([7, 12, 16], dtype=float)\ntest_prediction = w_fit * test_x + b_fit\nfor pages, actual, predicted in zip(test_x, test_y, test_prediction):\n    print(f\"新记录：{pages:.0f}页，实际{actual:.1f}秒，预测{predicted:.2f}秒\")\ntest_mse = np.mean((test_prediction - test_y) ** 2)\nprint(f\"原模型训练MSE：{training_mse:.6f}\")\nprint(f\"本批新记录MSE：{test_mse:.6f}\")\nprint(\"看过并用于改进后，这批记录就不能再称为全新的独立检验。\")"
  },
  {
   "id": "outlier",
   "requires": [],
   "title": "实验一：增加一条偏离很远的记录",
   "chapter": 6,
   "task": "先猜直线会不会被拉动。把extra_y由28改成18，分别运行，比较参数和原有5点的误差。",
   "explain": "使用独立的实验变量，不覆盖主案例模型。先算原模型，再加入额外记录重新拟合。记录是否有误要核查，不能为获得好看的成绩随意删点。",
   "code": "import numpy as np\nimport matplotlib.pyplot as plt\nfrom sklearn.linear_model import LinearRegression\n\nbase_x = np.array([1, 2, 3, 4, 5], dtype=float)\nbase_y = np.array([5, 7, 8, 11, 14], dtype=float)\nextra_x = 4.0\nextra_y = 28.0  # 修改这里，先猜再运行\nchanged_x = np.append(base_x, extra_x)\nchanged_y = np.append(base_y, extra_y)\nbefore = LinearRegression().fit(base_x.reshape(-1, 1), base_y)\nafter = LinearRegression().fit(changed_x.reshape(-1, 1), changed_y)\nline = np.linspace(1, 5, 80).reshape(-1, 1)\nprint(\"原模型w、b：\", before.coef_[0], before.intercept_)\nprint(\"加入记录后w、b：\", after.coef_[0], after.intercept_)\nprint(\"改后模型在原5点上的MSE：\", np.mean((after.predict(base_x.reshape(-1, 1)) - base_y)**2))\nplt.scatter(base_x, base_y, label=\"Original records\")\nplt.scatter([extra_x], [extra_y], color=\"#cf776c\", label=\"Extra record\")\nplt.plot(line[:, 0], before.predict(line), label=\"Before\")\nplt.plot(line[:, 0], after.predict(line), label=\"After\")\nplt.legend()\nplt.xlabel(\"Pages\")\nplt.ylabel(\"Time (seconds)\")\nplt.show()",
   "optional": true
  },
  {
   "id": "curve",
   "requires": [],
   "title": "实验二：最佳直线也可能描述不好规律",
   "chapter": 6,
   "task": "观察弯曲数据与最佳直线的距离。思考：公式算错了，还是直线这种模型表达能力不够？",
   "explain": "这是另一份明确标注的模拟实验数据。求得最优直线，只表示它在直线模型中训练平方损失最小，并不保证真实关系是一条直线。",
   "code": "import numpy as np\nimport matplotlib.pyplot as plt\nfrom sklearn.linear_model import LinearRegression\n\ncurve_x = np.arange(1, 8, dtype=float)\ncurve_y = curve_x ** 2 + 2\nlinear = LinearRegression().fit(curve_x.reshape(-1, 1), curve_y)\ncurve_prediction = linear.predict(curve_x.reshape(-1, 1))\nprint(\"最佳直线训练MSE：\", np.mean((curve_prediction - curve_y)**2))\nprint(\"逐点误差：\", curve_prediction - curve_y)\nplt.scatter(curve_x, curve_y, label=\"Curved records\")\nplt.plot(curve_x, curve_prediction, label=\"Best straight line\")\nplt.xlabel(\"Input x\")\nplt.ylabel(\"Output y\")\nplt.legend()\nplt.show()",
   "optional": true
  }
 ],
 "chapters": [
  {
   "title": "先看记录：我们准备预测什么？",
   "duration": "10分钟",
   "markdown": "# 01 先看记录\n课堂模拟数据：x=[1,2,3,4,5]页，y=[5,7,8,11,14]秒。样本是一次打印记录，特征是页数，标签是实际耗时。训练确定参数，预测使用已经确定的参数。",
   "html": "<p class=\"ml-lead\">学校打印室想估计：打印几页，大概需要多少秒？我们有5条记录，先看看它们，再建立模型。</p><p class=\"ml-note\">本课全部为课堂模拟记录，不对应某台真实打印机。建议两课时学习：第一课读到05，第二课编程与检验；数学进阶可按基础选学。</p><div class=\"ml-two\"><div><table class=\"ml-table\"><thead><tr><th>记录</th><th>页数 x</th><th>耗时 y / 秒</th></tr></thead><tbody><tr><td>1</td><td>1</td><td>5</td></tr><tr><td>2</td><td>2</td><td>7</td></tr><tr><td>3</td><td>3</td><td>8</td></tr><tr><td>4</td><td>4</td><td>11</td></tr><tr><td>5</td><td>5</td><td>14</td></tr></tbody></table></div><div id=\"mlOpeningPlot\"></div></div><p>点没有完全排成直线。真实记录常有变化：传送、启动、测量等因素都可能影响耗时。我们要找的是一个有用的近似规律。</p><div class=\"ml-terms\"><p><b>样本：</b>一条打印记录。<b>特征：</b>打印页数x。<b>标签：</b>已经测得的实际耗时y。</p><p><b>模型：</b>从页数计算预测耗时的规则。<b>参数：</b>规则中待确定的数。<b>训练：</b>根据已有记录确定参数。<b>预测：</b>用定好的规则算一个新输入。</p></div><div data-note-slot=\"opening\"></div><div data-code-slot=\"data\"></div>"
  },
  {
   "title": "写一个模型：两个参数分别管什么？",
   "duration": "10分钟",
   "markdown": "# 02 写一个模型\n预测耗时 $\\hat y=wx+b$。w是每增加1页时预测增加的秒数，b是x=0时模型预测值。数据没有0页记录，b不能直接认定为真实启动时间。",
   "html": "<p>先假设：页数每增加1页，耗时大约增加一个固定数。我们用直线表达这个假设：</p><div class=\"ml-math\" data-tex=\"\\hat y=wx+b\" data-display=\"true\">\\hat y=wx+b</div><div class=\"ml-two\"><div><p><b>x：</b>输入的打印页数。</p><p><b>ŷ（读作“y帽”）：</b>模型预测的耗时。没有帽子的y是实际测得的耗时。</p></div><div><p><b>w：</b>斜率，每多1页，预测耗时增加w秒，单位“秒/页”。</p><p><b>b：</b>截距，x=0时模型给出的预测值，单位“秒”。本例没有0页记录，不能直接当成真实启动时间。</p></div></div><p>比如w=2、b=1，打印3页的预测是2×3+1=7秒。实际是8秒，所以这个预测偏低了。</p><p>下面的示意区与Python代码各自独立：示意区帮助手算；Python输出只在你运行代码后产生。</p><div id=\"mlParameterLab\"></div><div data-code-slot=\"model\"></div>"
  },
  {
   "title": "怎样比较直线：从误差走到损失",
   "duration": "12分钟",
   "markdown": "# 03 误差与损失\n规定误差 $e_i=\\hat y_i-y_i$。正负误差会抵消，因此可选平方误差。MSE $J(w,b)=\\frac1n\\sum_i(wx_i+b-y_i)^2$。平方误差是建模选择，不是唯一标准。",
   "html": "<h3>一条记录的误差，有大小，也有方向</h3><div class=\"ml-math\" data-tex=\"e_i=\\hat y_i-y_i\" data-display=\"true\">e_i=\\hat y_i-y_i</div><p>本课统一“预测减实际”。打印3页，预测7秒、实际8秒：e=7−8=−1秒，表示预测偏低1秒。误差为负不代表更好；我们关心离0有多远。</p><h3>为什么不直接把误差相加？</h3><p>一条高估2秒、另一条低估2秒，误差之和是0，但它们都没有预测准。正负抵消会掩盖偏差。</p><div class=\"ml-math\" data-tex=\"(+2)+(-2)=0,\\qquad (+2)^2+(-2)^2=8\" data-display=\"true\">(+2)+(-2)=0,\\qquad (+2)^2+(-2)^2=8</div><p>平方让正负都变成非负数，也会更重地惩罚大偏差。也可以用绝对误差等标准；平方误差是一种选择，并非唯一正确答案。平方误差单位是秒²。</p><h3>把全部记录放在一起：均方误差MSE</h3><div class=\"ml-math\" data-tex=\"J(w,b)=\\frac{1}{n}\\sum_{i=1}^{n}(wx_i+b-y_i)^2\" data-display=\"true\">J(w,b)=\\frac{1}{n}\\sum_{i=1}^{n}(wx_i+b-y_i)^2</div><p><b>n</b>是记录数，这里为5；<b>i</b>表示第几条；<b>Σ</b>是把每条结果加起来；<b>J</b>是整批数据的损失。MSE就是“先算误差 → 平方 → 加起来 → 除以记录数”。</p><div id=\"mlErrorTable\"></div><div data-code-slot=\"loss\"></div><p class=\"ml-note\">一条记录有误差，整批记录有损失。这里的训练目标，是在这5条数据上让MSE尽量小。</p>"
  },
  {
   "title": "损失函数从哪里来：真的把它推出来",
   "duration": "10分钟",
   "markdown": "# 04 固定斜率的损失函数\n固定w=2：$J(b)=((b-3)^2+(b-3)^2+(b-2)^2+(b-3)^2+(b-4)^2)/5=b^2-6b+9.4=(b-3)^2+0.4$。平方非负，所以b=3时取最小0.4。只在斜率固定为2时成立。",
   "html": "<p>先固定w=2，只让b变化。预测值ŷ=2x+b；此时b还在变化，所以预测值中保留b。将预测值减去真实值y，就得到每条记录的误差：</p><div class=\"ml-table-scroll\" role=\"region\" aria-label=\"逐条记录的输入、真实值、预测值与误差\" tabindex=\"0\"><table class=\"ml-table ml-derivation-table\"><thead><tr><th>记录</th><th>x的值</th><th>真实值 y</th><th>预测值 ŷ</th><th>代入误差</th><th>整理</th></tr></thead><tbody><tr><td>1</td><td>1</td><td>5</td><td>2×1+b</td><td>2×1+b−5</td><td>b−3</td></tr><tr><td>2</td><td>2</td><td>7</td><td>2×2+b</td><td>2×2+b−7</td><td>b−3</td></tr><tr><td>3</td><td>3</td><td>8</td><td>2×3+b</td><td>2×3+b−8</td><td>b−2</td></tr><tr><td>4</td><td>4</td><td>11</td><td>2×4+b</td><td>2×4+b−11</td><td>b−3</td></tr><tr><td>5</td><td>5</td><td>14</td><td>2×5+b</td><td>2×5+b−14</td><td>b−4</td></tr></tbody></table></div><h3>① 按MSE定义写出来</h3><div class=\"ml-math\" data-tex=\"J(b)=\\frac{(b-3)^2+(b-3)^2+(b-2)^2+(b-3)^2+(b-4)^2}{5}\" data-display=\"true\">J(b)=\\frac{(b-3)^2+(b-3)^2+(b-2)^2+(b-3)^2+(b-4)^2}{5}</div><h3>② 展开括号，再合并同类项</h3><p>用(a−c)²=a²−2ac+c²。5个b²相加得5b²；一次项为−(6+6+4+6+8)b=−30b；常数为9+9+4+9+16=47。</p><div class=\"ml-math\" data-tex=\"J(b)=\\frac{5b^2-30b+47}{5}=b^2-6b+9.4\" data-display=\"true\">J(b)=\\frac{5b^2-30b+47}{5}=b^2-6b+9.4</div><h3>③ 配成平方，找最低点</h3><div class=\"ml-math\" data-tex=\"J(b)=(b-3)^2+0.4\\geq0.4\" data-display=\"true\">J(b)=(b-3)^2+0.4\\geq0.4</div><p>因为任何实数的平方都≥0，所以b=3时平方项恰好为0，损失最小为0.4。这就是证明，不需要猜曲线最低点。</p><div id=\"mlLossSlice\"></div><p class=\"ml-note\">这里不是随意画了y=x²，而是从5条记录推出来一条抛物线。只证明了<b>固定w=2</b>时的最佳b，还没有同时优化w与b。更改数据以后需要重新推导。</p><div data-code-slot=\"slice\"></div>"
  },
  {
   "title": "两个参数一起考虑：最佳直线怎样求？",
   "duration": "15分钟",
   "markdown": "# 05 同时求w和b\n平均值x̄=3，ȳ=9。利用中心化令残差 $r_i=w(x_i-\\bar x)-(y_i-\\bar y)$，它们的和为0，所以 $J=\\frac1n\\sum r_i^2+(w\\bar x+b-\\bar y)^2$。固定w时b=ȳ−wx̄最小。令Sxx=Σ(x−x̄)²，Sxy=Σ(x−x̄)(y−ȳ)，配方得到w*=Sxy/Sxx，b*=ȳ−w*x̄。本例Sxx=10,Sxy=22，w*=2.2,b*=2.4，MSE=0.32。",
   "html": "<p>如果w也可以改变，还能不能比0.4更小？先把数据的“中间位置”找出来：</p><div class=\"ml-math\" data-tex=\"\\bar x=\\frac{1+2+3+4+5}{5}=3,\\quad\\bar y=\\frac{5+7+8+11+14}{5}=9\" data-display=\"true\">\\bar x=\\frac{1+2+3+4+5}{5}=3,\\quad\\bar y=\\frac{5+7+8+11+14}{5}=9</div><p>上横线表示平均值；w*、b*中的星号表示“最优参数”，不是乘号。下面用中心化（每个数减去它的平均值）把两个参数分开研究。</p><h3>① 把每个误差拆成两部分</h3><div class=\"ml-math\" data-tex=\"wx_i+b-y_i=\\underbrace{w(x_i-\\bar x)-(y_i-\\bar y)}_{r_i}+\\underbrace{(w\\bar x+b-\\bar y)}_{c}\" data-display=\"true\">wx_i+b-y_i=\\underbrace{w(x_i-\\bar x)-(y_i-\\bar y)}_{r_i}+\\underbrace{(w\\bar x+b-\\bar y)}_{c}</div><p>rᵢ描述每条记录偏离平均位置后的误差，c是整条直线相对平均位置的偏移。由于Σ(xᵢ−x̄)=0且Σ(yᵢ−ȳ)=0，所以Σrᵢ=0。</p><p>平方求平均时，交叉项2cΣrᵢ/n变为0，于是：</p><div class=\"ml-math\" data-tex=\"J(w,b)=\\frac1n\\sum_i r_i^2+(w\\bar x+b-\\bar y)^2\" data-display=\"true\">J(w,b)=\\frac1n\\sum_i r_i^2+(w\\bar x+b-\\bar y)^2</div><p>固定w时，第一项不受b影响。让第二个平方变成0最小，所以：</p><div class=\"ml-math\" data-tex=\"b=\\bar y-w\\bar x\" data-display=\"true\">b=\\bar y-w\\bar x</div><h3>② 把截距代回，接着对w配方</h3><p>为少写长式子，给三组和取个简称。它们都是从数据算出来的数：</p><div class=\"ml-math\" data-tex=\"S_{xx}=\\sum_i(x_i-\\bar x)^2,\\quad S_{xy}=\\sum_i(x_i-\\bar x)(y_i-\\bar y),\\quad S_{yy}=\\sum_i(y_i-\\bar y)^2\" data-display=\"true\">S_{xx}=\\sum_i(x_i-\\bar x)^2,\\quad S_{xy}=\\sum_i(x_i-\\bar x)(y_i-\\bar y),\\quad S_{yy}=\\sum_i(y_i-\\bar y)^2</div><p>展开rᵢ²，再合并：</p><div class=\"ml-math\" data-tex=\"J(w,\\bar y-w\\bar x)=\\frac{S_{xx}w^2-2S_{xy}w+S_{yy}}{n}\" data-display=\"true\">J(w,\\bar y-w\\bar x)=\\frac{S_{xx}w^2-2S_{xy}w+S_{yy}}{n}</div><p>只要页数并非全部相同，Sxx&gt;0，就可以配方：</p><div class=\"ml-math\" data-tex=\"J=\\frac{S_{xx}}n\\left(w-\\frac{S_{xy}}{S_{xx}}\\right)^2+\\frac1n\\left(S_{yy}-\\frac{S_{xy}^2}{S_{xx}}\\right)\" data-display=\"true\">J=\\frac{S_{xx}}n\\left(w-\\frac{S_{xy}}{S_{xx}}\\right)^2+\\frac1n\\left(S_{yy}-\\frac{S_{xy}^2}{S_{xx}}\\right)</div><p>后一项不随w变，前一项是非负平方。因此最优参数为：</p><div class=\"ml-math\" data-tex=\"\\boxed{w^*=\\frac{S_{xy}}{S_{xx}},\\qquad b^*=\\bar y-w^*\\bar x}\" data-display=\"true\">\\boxed{w^*=\\frac{S_{xy}}{S_{xx}},\\qquad b^*=\\bar y-w^*\\bar x}</div><h3>③ 用本课数据代入，不只记公式</h3><table class=\"ml-table\"><thead><tr><th>x−3</th><th>y−9</th><th>(x−3)²</th><th>(x−3)(y−9)</th></tr></thead><tbody><tr><td>-2</td><td>-4</td><td>4</td><td>8</td></tr><tr><td>-1</td><td>-2</td><td>1</td><td>2</td></tr><tr><td>0</td><td>-1</td><td>0</td><td>0</td></tr><tr><td>1</td><td>2</td><td>1</td><td>2</td></tr><tr><td>2</td><td>5</td><td>4</td><td>10</td></tr><tr><th>和：0</th><th>和：0</th><th>Sxx=10</th><th>Sxy=22</th></tr></tbody></table><div class=\"ml-math\" data-tex=\"w^*=22/10=2.2,\\quad b^*=9-2.2\\times3=2.4\" data-display=\"true\">w^*=22/10=2.2,\\quad b^*=9-2.2\\times3=2.4</div><p>得到直线ŷ=2.2x+2.4。5个误差依次为−0.4、−0.2、1、0.2、−0.6；平方之和为1.6，训练MSE=1.6/5=0.32。</p><details class=\"ml-deeper\"><summary>再核对：为什么一定是两个参数共同的最小值？</summary><p>本例Syy=50。把上面的两项重新组合，可得：</p><div class=\"ml-math\" data-tex=\"J(w,b)=2(w-2.2)^2+(3w+b-9)^2+0.32\" data-display=\"true\">J(w,b)=2(w-2.2)^2+(3w+b-9)^2+0.32</div><p>两个平方都不能小于0。w=2.2、b=2.4让它们同时为0，所以J的全局最小值就是0.32。固定w=2、取b=3时，上式也得到0.4。</p><p>若全部x一样，Sxx=0，多组w、b可以给出相同预测，不能用上式确定唯一斜率。</p></details><details class=\"ml-deeper\"><summary>数学进阶：也可以用导数求解</summary><p>某个参数增加一点，损失变化多快，叫对该参数的偏导数。平方函数的导数是2倍原量，再乘里面对参数的变化率：</p><div class=\"ml-math\" data-tex=\"\\frac{\\partial J}{\\partial b}=\\frac2n\\sum_i(wx_i+b-y_i),\\quad\\frac{\\partial J}{\\partial w}=\\frac2n\\sum_i x_i(wx_i+b-y_i)\" data-display=\"true\">\\frac{\\partial J}{\\partial b}=\\frac2n\\sum_i(wx_i+b-y_i),\\quad\\frac{\\partial J}{\\partial w}=\\frac2n\\sum_i x_i(wx_i+b-y_i)</div><p>令两者为0，得到Σ(wx+b−y)=0、Σx(wx+b−y)=0。第一式给b=ȳ−wx̄，代回第二式给w=Sxy/Sxx。这与配方一致；前面的平方分解进一步证明它是最小值，而不只是“斜率为0的某个点”。下一单元再学习怎样用梯度逐步寻找参数。</p></details><details class=\"ml-deeper\"><summary>可选观察：两个参数构成的三维损失曲面</summary><p>地面两条轴分别是w、b，竖直方向是这5条数据的MSE。转动的是观察视角，不改变模型；最低点对应(2.2,2.4)。</p><div id=\"mlLossSurface\"></div></details>"
  },
  {
   "title": "用Python验证：自己实现，再核对工具库",
   "duration": "15分钟",
   "markdown": "# 06 从公式到程序\n先运行公式实现，再用sklearn.linear_model.LinearRegression核对。reshape(-1,1)将一列输入排成“样本数×特征数”。浮点计算可有微小舍入差异，用allclose比较。",
   "html": "<p>前面逐格核对数据、预测、误差与损失；这里用短代码算最优参数，再用工具核对。正文推导和配图保持不变，长绘图放到末节选学实验。</p><p>现在每行代码都能找到对应公式。建议先恢复数据格的原始数据，再按顺序运行。</p><div data-code-slot=\"fit\"></div><h3>再请另一种实现核对</h3><p>工具库把拟合过程包装成fit。你已经知道它在优化什么，再使用它就不只是“按一下得到答案”。</p><div data-code-slot=\"library\"></div><p class=\"ml-note\">计算机使用有限精度的小数，2.2可能显示为2.2000000000000006。这不表示公式不一致。np.allclose在很小的容差内比较数值；不要用肉眼要求小数每一位完全相同。</p>"
  },
  {
   "title": "看新记录：拟合完成不等于什么都知道",
   "duration": "18分钟",
   "markdown": "# 07 新记录与实验\n训练数据参与确定参数，新记录只用于预测与核对。预先留出的模拟记录x=[2,4,6],y=[7,12,16]；本例训练MSE=0.32，新记录MSE=0.28。看过并用于改进后不能再当全新试卷。内插与外推风险不同。实验：增加偏离记录、用直线拟合曲线。",
   "html": "<p>直线在训练数据上最优，遇到新记录仍可能有偏差。先不要运行下面的核对代码，写下你对打印6页耗时的预测与依据。</p><div data-note-slot=\"prediction\"></div><details><summary>核对概念：在范围内预测与超出范围预测</summary><p>原记录页数为1～5。预测2页或4页的新记录，输入仍在这个范围内；预测6页已超出范围，叫外推。输入相同也可以是另一次新记录，并不等于拿原记录重考。越远离观察范围，越需要谨慎，真实打印机可能出现不同工作状态。</p></details><div data-code-slot=\"test\"></div><p>上面的新记录在课程制作时就预先留出，没有参与原模型参数计算。它们是小样本模拟检验，不代表现实中的普遍成绩。反复看过并据此改进后，不能继续称为全新的独立测试。</p><details class=\"ml-deeper\"><summary>选学实验：偏离记录与直线模型的局限（含绘图）</summary><h3>先猜，再改代码：大偏差会把直线拉动吗？</h3><div data-code-slot=\"outlier\"></div><h3>程序求对了，模型仍可能不合适</h3><div data-code-slot=\"curve\"></div></details><div id=\"mlReflection\"></div><section class=\"ml-finish\"><h3>带走可复现的学习记录</h3><p>先点击“清空变量并从头运行全部”，确认没有依赖混乱的执行顺序。再下载标准Notebook，保留讲义摘要、代码、实际输出、图形和自己的解释。当前未运行或失败的格子会按实际状态导出。填写并保存本课末尾的说明后，可以下载按题目和学生回答排版的TXT交给老师。</p><div class=\"course-actions\"><button type=\"button\" class=\"course-button primary\" data-ml-action=\"download\">下载本课Notebook .ipynb</button><button type=\"button\" class=\"course-button secondary\" data-ml-action=\"notes-download\">下载学习记录 .txt</button></div><p>所有修改只在本页内存；切换菜单可以继续，刷新或关闭重来。需要留存请先下载。下载到电脑的.ipynb可在Jupyter中打开；本网页只运行本课代码格，暂不导入外部Notebook。</p></section>"
  }
 ],
 "outline": [
  "机器究竟在学习什么？",
  "用Python读懂一张数据表",
  "数据进入模型之前",
  "线性回归：找到一条合适的直线",
  "梯度下降：参数怎样一步步变好？",
  "多元与多项式回归",
  "训练得好，为什么还会预测错？",
  "KNN：向邻居请教",
  "概率：怎样根据线索更新判断？",
  "逻辑回归：从分数到概率",
  "分类模型怎样才算好？",
  "决策树：怎样提出一个好问题？",
  "随机森林：为什么要让多棵树投票？",
  "朴素贝叶斯：把多条线索合起来",
  "支持向量机：找到更宽的间隔",
  "K-Means：没有答案怎样分组？",
  "PCA：保留变化，压缩信息",
  "特征工程：换一种描述，模型会怎样？",
  "怎样公平地选择模型？",
  "完成一份可复现的机器学习研究"
 ],
 "reflection": {
  "question": "第1题 · 从一个预测到整批损失：模型为ŷ=2x+1。一条打印记录是x=4页、实际y=11秒。请算出预测、按“预测减实际”定义的误差和平方误差，解释误差符号的意思。这条平方误差能否直接叫本课5条记录的MSE？为什么？",
  "application": "第2题 · 两个“最低损失”矛盾吗：固定w=2时，J(b)=(b−3)²+0.4。请不用猜图，说明最佳b和最低损失是多少、为什么。允许w、b一起改变后，本课得到w=2.2、b=2.4、MSE=0.32；它与前面的最低值是否矛盾？请说清两次允许调整的参数有何不同。",
  "reason": "第3题 · 最优直线遇到新记录：沿用训练所得ŷ=2.2x+2.4，对未参与训练的6页记录作预测；后来测得实际耗时为16秒。请算出预测、误差和平方误差，说明这是范围内预测还是外推，以及为什么训练MSE最小仍不能保证新记录完全准确。"
 },
 "number": 4,
 "title": "线性回归：找到一条合适的直线"
}));
