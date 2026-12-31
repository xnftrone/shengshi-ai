'use strict';
((r,f)=>{const c=f();if(typeof module==='object'&&module.exports)module.exports=c;else r.MLResearchContent=c;})(typeof window==='undefined'?globalThis:window,()=> ({
 "cells": [
  {
   "id": "data",
   "chapter": 3,
   "title": "① 固定数据来源与划分",
   "requires": [],
   "task": "直接运行，核对90条开发数据、30条独立测试。",
   "explain": "沿用第19课的两类模拟点。seed是固定随机编号，统一用于造数据、划分和分折；不是模型学出的参数。sys、sklearn用于最后记录实际运行版本。make_moons的noise=.35表示位置扰动。",
   "code": "from sklearn.datasets import make_moons\nfrom sklearn.model_selection import train_test_split, StratifiedKFold, GridSearchCV\nfrom sklearn.pipeline import make_pipeline\nfrom sklearn.preprocessing import StandardScaler\nfrom sklearn.neighbors import KNeighborsClassifier\nimport sys, sklearn\nseed = 19\nX, y = make_moons(n_samples=120, noise=.35, random_state=seed)\nX_dev, X_test, y_dev, y_test = train_test_split(\n    X, y, test_size=.25, random_state=seed, stratify=y)\nprint(\"开发 / 独立测试：\", len(X_dev), len(X_test))"
  },
  {
   "id": "method",
   "chapter": 3,
   "title": "② 记录要比较的方法",
   "requires": [
    "data"
   ],
   "task": "直接运行，核对候选K、处理流程和验证方法。",
   "explain": "K是邻居数；三个候选值在查看测试前确定。流程把缩放和KNN连起来，三折每轮重新学习缩放。这个格子只定义方法，还没有训练。",
   "code": "candidates = [1, 3, 5]\nmodel = make_pipeline(StandardScaler(), KNeighborsClassifier())\ncv = StratifiedKFold(n_splits=3, shuffle=True, random_state=seed)\nprint(\"候选K：\", candidates)\nprint(\"处理流程：\", model)\nprint(\"验证方法：\", cv)"
  },
  {
   "id": "evaluate",
   "chapter": 3,
   "title": "③ 选择方案，再独立验收",
   "requires": [
    "method"
   ],
   "task": "运行，查看选中的K和测试正确条数。首次保持默认方法，先复现示范。",
   "explain": "GridSearchCV只用开发数据按平均准确率挑K，并自动用全部90条重新训练选中的流程。predict随后检查独立测试；测试不参与选K。mean_test_score里的test指折内验证。不要按最终测试成绩回头修改候选值。",
   "code": "search = GridSearchCV(model, {\"kneighborsclassifier__n_neighbors\": candidates},\n                      cv=cv, scoring=\"accuracy\", n_jobs=1)\nsearch.fit(X_dev, y_dev)\nbest_k = search.best_params_[\"kneighborsclassifier__n_neighbors\"]\npredicted = search.predict(X_test)\ncorrect = int((predicted == y_test).sum())\nprint(\"选中K：\", best_k, \"；测试正确：\", correct, \"/\", len(y_test))"
  },
  {
   "id": "record",
   "chapter": 3,
   "title": "④ 打印可核对的研究记录",
   "requires": [
    "evaluate"
   ],
   "task": "运行，核对记录。可只修改打印文字，再重跑本格；这不会重新训练或查看另一份测试。",
   "explain": "记录中的成绩来自③的实际运行，版本也从当前Python环境读取。best_score_是选中K的平均验证成绩。报告还需说明数据来源、方法和局限，不能只贴一个高分。",
   "code": "print(\"随机编号：\", seed, \"；候选K：\", candidates)\nprint(\"开发 / 独立测试条数：\", len(X_dev), len(X_test))\nprint(\"选中的K：\", best_k)\nprint(\"平均验证准确率：\", f\"{search.best_score_:.1%}\")\nprint(\"独立测试：\", correct, \"/\", len(y_test), f\"{correct / len(y_test):.1%}\")\nprint(\"Python：\", sys.version.split()[0], \"；scikit-learn：\", sklearn.__version__)"
  }
 ],
 "chapters": [
  {
   "title": "先把研究问题说清楚",
   "short": "研究什么",
   "duration": "5分钟",
   "html": "<p class=\"ml-lead\">一份小研究，要让别人知道：你想解决什么问题，依据什么得出结论，怎样重新核对。</p><p>本课沿用第19课的KNN案例，把“选模型的过程”写成一份可复现的研究记录。研究问题可以这样写：</p><blockquote class=\"mlr20-quote\">在这份两类模拟点数据上，固定缩放和验证方法，比较K=1、3、5，选择平均验证准确率最高的方案。</blockquote><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>要交代的内容</th><th>本例怎么写</th></tr></thead><tbody><tr><td>数据来源</td><td>用make_moons生成120条带扰动的两类模拟点。</td></tr><tr><td>输入与目标</td><td>输入两个位置坐标，预测类别0或1。</td></tr><tr><td>比较对象</td><td>同一种KNN，比较三个邻居数K。</td></tr><tr><td>研究范围</td><td>只讨论这份模拟数据及本次划分，不能代表所有分类任务。</td></tr></tbody></table></div><p>“做一个效果好的AI”太宽泛。把数据、任务、候选方案和比较标准写清楚，才知道研究是否回答了原来的问题。</p>"
  },
  {
   "title": "把方法写到别人能照着做",
   "short": "过程怎样记录",
   "duration": "8分钟",
   "html": "<p class=\"ml-lead\">可复现，就是别人拿到相同的数据、代码和运行条件，能够重跑并检查你的过程与结果。</p><p>一张简短的方法表，往往比“我训练了一个模型”更有用：</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>需要记录</th><th>本例的具体做法</th></tr></thead><tbody><tr><td>数据与生成条件</td><td>120条make_moons模拟点，noise=0.35，随机编号19。</td></tr><tr><td>数据划分</td><td>先留30条独立测试，90条开发数据做3折；每折60训练、30验证。</td></tr><tr><td>处理与模型</td><td>StandardScaler缩放→KNN；每折只用本轮训练部分拟合缩放。</td></tr><tr><td>选参规则</td><td>候选K为1、3、5；使用相同分折，按平均验证准确率选择。</td></tr><tr><td>最终验收</td><td>选中后，用全部90条重新训练完整流程，再检查30条独立测试。</td></tr><tr><td>运行条件</td><td>保留完整代码、实际输出和Python、scikit-learn版本。</td></tr></tbody></table></div><p>随机编号固定造数据和划分时的随机过程，便于核对；它不是“更好的模型参数”。不要不断换编号，只挑成绩最高的一次来报告。</p><details class=\"ml-deeper\"><summary>为什么只记一个随机编号还不够？</summary><p>编号19必须配合相同数据来源、生成参数、代码顺序和工具版本才有意义。换数据、版本或方法，结果可能改变。真实CSV等数据还需保存所用文件的确切版本、列含义和划分记录；不能只写一个文件名。</p><p>本例的数据生成代码随Notebook保存，运行后打印实际环境版本。固定条件便于复现，但不保证不同计算环境的每一位小数都相同；应比较完整过程和有意义的结果精度。</p></details>"
  },
  {
   "title": "让结论跟着证据走",
   "short": "怎样解释结果",
   "duration": "10分钟",
   "html": "<p class=\"ml-lead\">结论要同时写清：为什么选它、选定后表现怎样、这个结论有什么限制。</p><p>下面是默认代码的<b>示范结果</b>，用于学习写法；你当前运行的成绩在下一节显示。</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>证据</th><th>默认示例</th><th>支持什么结论</th></tr></thead><tbody><tr><td>平均验证成绩</td><td>K1：88.9%；K3：88.9%；K5：91.1%。</td><td>在预先比较的三个K中，K5的平均验证成绩最高。</td></tr><tr><td>独立测试</td><td>选定后判对25/30条，准确率83.3%。</td><td>选定方案在本次独立测试上仍有5条错误。</td></tr><tr><td>适用范围</td><td>两类模拟点、固定划分，测试共30条。</td><td>成绩不能直接推广到真实部署或所有新数据。</td></tr></tbody></table></div><h3>两个成绩，分别回答两个问题</h3><p>验证回答“为什么选择K=5”；独立测试回答“选定后在未参与选择的数据上怎样”。它们检查的数据、模型拟合规模不同，数值不必相等。</p><div class=\"ml-math\" data-tex=\"\\text{平均验证准确率}=\\frac{29/30+26/30+27/30}{3}=\\frac{82}{90}\\approx91.1\\%\">\\text{平均验证准确率}=\\frac{29/30+26/30+27/30}{3}=\\frac{82}{90}\\approx91.1\\%</div><div class=\"ml-math\" data-tex=\"\\text{独立测试准确率}=\\frac{25}{30}\\approx83.3\\%,\\qquad \\text{错误条数}=30-25=5\">\\text{独立测试准确率}=\\frac{25}{30}\\approx83.3\\%,\\qquad \\text{错误条数}=30-25=5</div><h3>一段简短、完整的结论</h3><blockquote class=\"mlr20-quote\">在这份模拟数据和固定三折划分中，K=5的平均验证准确率为91.1%，高于本次比较的K=1和K=3，因此选用它。用全部90条开发数据重新训练后，独立测试判对25/30条，准确率83.3%。模型仍有5条错误，换数据或划分后表现可能变化，不能据此声称它适合所有任务。</blockquote><p>如果只写“模型准确率很高，效果很好”，别人不知道用了什么数据、哪个成绩、比较了谁，也无法判断结论适用到哪里。</p><details class=\"ml-deeper\"><summary>结果与预期不同，怎样处理？</summary><p>先按原条件从头运行，检查数据划分、候选参数、缩放流程和版本，并如实记录差异。不要把讲义的默认成绩抄成自己的运行结果；代码没有跑完或输出已过期，就先说明状态。</p><p>若根据独立测试成绩重新修改方法，测试已经参与选择。下一次正式验收应另留新的独立数据，而不是不断反复使用同一份试卷。</p></details>"
  },
  {
   "title": "四格短Python，留下一份研究记录",
   "short": "代码与小报告",
   "duration": "12分钟",
   "html": "<p class=\"ml-lead\">数据与划分 → 研究方法 → 选择与测试 → 打印记录。四格代码已写好，按顺序运行即可。</p><p>首次保持默认设置，复现上面的示范。前三格承接第19课，最后一格新增记录与实际版本；只改打印文字时只需重跑最后一格。</p><div id=\"mlr20PythonControls\"></div><div data-mlr20-code-slot=\"data\"></div><div data-mlr20-code-slot=\"method\"></div><div data-mlr20-code-slot=\"evaluate\"></div><div data-mlr20-code-slot=\"record\"></div><div id=\"mlr20Reflection\"></div><section class=\"ml-finish\"><h3>带走你的研究记录</h3><p>完成三题并点击“保存这份说明”后，再下载学习记录TXT交给老师。TXT包含题目、选填学生信息和已保存回答；Notebook保留完整讲义、代码与实际输出。</p><p>Notebook包含讲义、完整代码、当前实际输出和你的研究问题与结论。TXT仅包含学生信息、题目与已保存回答，方便交给老师；完整代码和运行记录请保留Notebook。保存只保留本页草稿，菜单往返保留，刷新重来。</p><div class=\"course-actions\"><button type=\"button\" class=\"course-button primary\" data-mlr20-action=\"download\">下载研究Notebook .ipynb</button><button type=\"button\" class=\"course-button secondary\" data-mlr20-action=\"notes-download\">下载学习记录 .txt</button></div><p>本地提供运行资源，无需安装Python。写完小报告、保留代码和结果，就完成了这套20课的学习记录。</p></section>"
  }
 ],
 "reference": {
  "source": "默认代码的示范结果，不是学生当前运行结果",
  "seed": 19,
  "noise": 0.35,
  "development": 90,
  "test": 30,
  "candidates": [
   1,
   3,
   5
  ],
  "bestK": 5,
  "validation": 0.9111111111111111,
  "testCorrect": 25
 },
 "reflection": {
  "question": "第1题 · 写清研究问题：结合本课KNN案例，用自己的话写明数据来源、要预测的目标、准备比较的候选方案和选择指标。哪些条件保持一致，哪些条件要比较？结论准备适用到什么范围？请把“做一个好AI”改成可以用结果回答的具体问题。",
  "method": "第2题 · 留下别人能重做的方法：请交代数据生成条件与随机编号、120条怎样划分、三折中怎样缩放和训练、按什么规则选K、选定后怎样重训与独立测试，以及还需保留哪些代码、数据或环境信息。为什么只记一个随机编号还不够？请按你的实际设置写，未运行时明确说明。",
  "conclusion": "第3题 · 用证据写结论与局限：根据你的当前实际输出，报告所选K、平均验证成绩、独立测试正确条数/总数与准确率，并解释两个成绩为何可以不同、结论有哪些限制。若尚未运行、运行失败或修改后未重跑，请如实说明，不能把讲义示范冒充自己的结果。若因测试成绩再改方案，下一次正式验收要怎样安排？"
 },
 "number": 20,
 "title": "完成一份可复现的机器学习研究"
}));
