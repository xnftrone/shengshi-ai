'use strict';
((r,f)=>{const c=f();if(typeof module==='object'&&module.exports)module.exports=c;else r.MLPrepareContent=c;})(typeof window==='undefined'?globalThis:window,()=> ({
 "title": "数据进入模型之前",
 "number": 3,
 "question": "每次数据处理依据什么？新记录为什么要沿用训练规则？",
 "reflection": {
  "question": "第1题 · 相同读数都要删吗：本课末尾A01是同一次观察误导入两次，A07虽与A01读数相同，却是另一盆植物。请说明两者分别怎样处理、依据是什么。如果A11缺的是“需要浇水”的标签，能否像缺湿度一样直接填一个值参加本次监督学习？为什么？",
  "application": "第2题 · 填补值从哪里来：训练8条中只有5个有效湿度：20、60、40、20、60。请算出均值填补值，解释分母为什么是5而不是8；预先留出的记录中还有湿度80，为什么不把它加入这次均值计算？填补后的数是否就是丢失的真实读数？",
  "reason": "第3题 · 新记录沿用什么规则：训练湿度范围20～60、温度范围21～26，位置编码依次为“是教室、是走廊、是露台”。新植物湿度70、温度26、位置走廊。请按本课规则写出5个模型输入及计算过程，并解释缩放结果能否超过1、为什么不为这条新记录重新拟合范围。"
 },
 "cells": [
  {
   "id": "data",
   "title": "① 建表，按核实事实清理",
   "code": "import pandas as pd\nimport numpy as np\nraw = pd.DataFrame([[\"A01\",20,22,\"教室\",1],[\"A02\",None,25,\"走廊\",1],[\"A03\",60,24,\"露台\",0],[\"A04\",\"40\",23,\"教室\",1],[\"A05\",\"故障\",26,\"走廊\",0],[\"A06\",140,21,\"露台\",0],[\"A07\",20,22,\"教室\",1],[\"A08\",60,24,\"走廊\",0],[\"A09\",80,28,\"温室\",0],[\"A10\",None,27,\"教室\",1],[\"A11\",35,24,\"走廊\",None],[\"A01\",20,22,\"教室\",1]], columns=[\"记录编号\",\"土壤湿度\",\"温度\",\"摆放位置\",\"需要浇水\"])\nclean = raw.drop_duplicates().copy()\nclean[\"土壤湿度\"] = pd.to_numeric(clean[\"土壤湿度\"], errors=\"coerce\")\nclean.loc[~clean[\"土壤湿度\"].between(0, 100), \"土壤湿度\"] = np.nan\npending = clean[clean[\"需要浇水\"].isna()]\nlabelled = clean.dropna(subset=[\"需要浇水\"])\nprint(\"原表 / 清理 / 待补标签：\", len(raw), len(clean), len(pending))",
   "requires": [],
   "explain": "只去掉已核实的误重复副本；A07是另一盆植物仍保留。to_numeric把数字文字40解析，故障转缺失；between检查已知量程。标签缺失放pending，不能补成0。",
   "task": "先运行默认代码，核对本格输出与正文计算，再阅读下方解释。",
   "chapter": 4
  },
  {
   "id": "fill",
   "title": "② 固定用途，只从训练求填补值",
   "code": "train = labelled[labelled[\"记录编号\"].isin([\"A01\",\"A02\",\"A03\",\"A04\",\"A05\",\"A06\",\"A07\",\"A08\"])].copy()\ncheck = labelled[labelled[\"记录编号\"].isin([\"A09\", \"A10\"])].copy()\nmean_moisture = train[\"土壤湿度\"].mean()\ntrain[\"土壤湿度\"] = train[\"土壤湿度\"].fillna(mean_moisture)\ncheck[\"土壤湿度\"] = check[\"土壤湿度\"].fillna(mean_moisture)\nprint(\"训练均值 / 训练条数 / 留出条数：\", mean_moisture, len(train), len(check))",
   "requires": [
    "data"
   ],
   "explain": "isin按事先固定编号划分，不按成绩挑数据。mean忽略缺失，只平均5个有效湿度；两边fillna都用同一个训练均值40，没有从留出重新求规则。",
   "task": "先运行默认代码，核对本格输出与正文计算，再阅读下方解释。",
   "chapter": 4
  },
  {
   "id": "transform",
   "title": "③ 编码、缩放，核对最终输入",
   "code": "from sklearn.compose import ColumnTransformer\nfrom sklearn.preprocessing import OneHotEncoder, MinMaxScaler\nfeatures = [\"土壤湿度\", \"温度\", \"摆放位置\"]\npreprocessor = ColumnTransformer([\n    (\"numbers\", MinMaxScaler(), features[:2]),\n    (\"place\", OneHotEncoder(handle_unknown=\"ignore\", sparse_output=False), [\"摆放位置\"])])\nX_train = preprocessor.fit_transform(train[features])\nX_check = preprocessor.transform(check[features])\ny_train = train[\"需要浇水\"].to_numpy()\nprint(\"输出列：\", preprocessor.get_feature_names_out())\nprint(\"训练形状 / 留出输入：\", X_train.shape, X_check)",
   "requires": [
    "fill"
   ],
   "explain": "ColumnTransformer让数值列缩放、位置列独热编码。fit_transform只在训练确定范围和类别；transform沿用同样规则。handle_unknown=ignore令新位置三列全0，非归为某个旧类别。",
   "task": "先运行默认代码，核对本格输出与正文计算，再阅读下方解释。",
   "chapter": 4
  },
  {
   "id": "new",
   "title": "④ 新记录，继续沿用旧规则",
   "code": "new = pd.DataFrame([[30, 24, \"教室\"], [np.nan, 25, \"露台\"], [80, 28, \"温室\"]], columns=features)\nnew_filled = new.fillna({\"土壤湿度\": mean_moisture})\nprint(preprocessor.transform(new_filled))\nprint(\"没有标签，这里只准备输入，不训练分类模型或计算准确率。\")",
   "requires": [
    "transform"
   ],
   "explain": "本格只有fillna和transform。Q02用旧均值40，Q03超过训练范围可大于1；温室没有新建类别列。更改新值不重新计算训练规则。",
   "task": "先运行默认代码，核对本格输出与正文计算，再阅读下方解释。",
   "chapter": 4
  },
  {
   "id": "pipeline-extra",
   "title": "选学：把填补、缩放和编码合成流水线",
   "code": "from sklearn.pipeline import make_pipeline\nfrom sklearn.impute import SimpleImputer\nfrom sklearn.preprocessing import OneHotEncoder, MinMaxScaler\nfrom sklearn.compose import ColumnTransformer\nnumeric = make_pipeline(SimpleImputer(strategy=\"mean\"), MinMaxScaler())\nfull = ColumnTransformer([(\"numbers\", numeric, features[:2]),\n    (\"place\", OneHotEncoder(handle_unknown=\"ignore\", sparse_output=False), [\"摆放位置\"])])\noriginal_train = labelled[labelled[\"记录编号\"].isin(train[\"记录编号\"])]\nfull.fit(original_train[features])\nprint(full.transform(new))",
   "requires": [
    "new"
   ],
   "explain": "SimpleImputer记住训练均值，后接缩放。这里从labelled取出未填补的训练记录，再把保留缺失值的new交给流水线。把结果与④的手动填补结果对照。选学格不参与“运行主线四格”。",
   "task": "先运行默认代码，核对本格输出与正文计算，再阅读下方解释。",
   "chapter": 4,
   "optional": true
  }
 ],
 "chapters": [
  {
   "title": "先看问题，再决定怎样改",
   "short": "核实数据问题",
   "html": "<p class=\"ml-lead\">预处理不是把表格变漂亮，而是让输入的每个值有清楚、可靠、一致的含义。</p><p>本课沿用12行模拟植物观察。湿度仪量程0～100，位置为教室/走廊/露台。先核对来源事实，再决定处理；不训练分类器。</p><details class=\"ml-deeper\" id=\"mlpDataRecords\"><summary>查看完整原始12行</summary><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>记录编号</th><th>土壤湿度</th><th>温度</th><th>摆放位置</th><th>需要浇水</th></tr></thead><tbody><tr><td>A01</td><td>20</td><td>22</td><td>教室</td><td>1</td></tr><tr><td>A02</td><td>null</td><td>25</td><td>走廊</td><td>1</td></tr><tr><td>A03</td><td>60</td><td>24</td><td>露台</td><td>0</td></tr><tr><td>A04</td><td>40</td><td>23</td><td>教室</td><td>1</td></tr><tr><td>A05</td><td>故障</td><td>26</td><td>走廊</td><td>0</td></tr><tr><td>A06</td><td>140</td><td>21</td><td>露台</td><td>0</td></tr><tr><td>A07</td><td>20</td><td>22</td><td>教室</td><td>1</td></tr><tr><td>A08</td><td>60</td><td>24</td><td>走廊</td><td>0</td></tr><tr><td>A09</td><td>80</td><td>28</td><td>温室</td><td>0</td></tr><tr><td>A10</td><td>null</td><td>27</td><td>教室</td><td>1</td></tr><tr><td>A11</td><td>35</td><td>24</td><td>走廊</td><td>null</td></tr><tr><td>A01</td><td>20</td><td>22</td><td>教室</td><td>1</td></tr></tbody></table></div></details><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>记录</th><th>问题</th><th>核实后的做法</th></tr></thead><tbody><tr><td>A02、A10</td><td>缺少湿度</td><td>记为未知，不能填0</td></tr><tr><td>A04</td><td>数字文字“40”</td><td>可安全解析为40</td></tr><tr><td>A05、A06</td><td>故障、140超量程</td><td>已核实无效，记为缺失</td></tr><tr><td>末尾A01</td><td>同一次观察误导入两次</td><td>去掉额外副本</td></tr><tr><td>A07</td><td>与A01读数相同</td><td>是另一盆植物，保留</td></tr><tr><td>A11</td><td>没有真实标签</td><td>另外等待核查，不凭空补类别</td></tr></tbody></table></div><p>不能见到数值大就删，也不能把合法极端值一概当错误。本课清理基于已知采集事实；如果异常阈值需要从数据统计，就只能用训练部分确定。</p>",
   "duration": "8分钟"
  },
  {
   "title": "先分用途，再求填补值",
   "short": "训练学规则",
   "html": "<p class=\"ml-lead\">均值、范围、类别表都是从数据学来的规则。先确定哪些记录可以教规则，再计算它们。</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>用途</th><th>本课记录</th><th>作用</th></tr></thead><tbody><tr><td>训练</td><td>A01～A08，共8条</td><td>求填补值、范围和类别</td></tr><tr><td>留出</td><td>A09、A10，共2条</td><td>只执行旧规则，观察转换</td></tr><tr><td>待核实</td><td>A11</td><td>缺标签，不用于本次监督材料</td></tr></tbody></table></div><p>此划分事先固定，只为方便手算。实际项目还要考虑随机分层、时间或同一主体，防止同源记录跨组。</p><h3>为什么填40，而不是把8条一起平均？</h3><p>训练8条中只有5个有效湿度：20、60、40、20、60。只平均已知值：</p><div class=\"ml-math\" data-tex=\"\\bar x_{\\rm train}=\\frac{20+60+40+20+60}{5}=40\">\\bar x_{\\rm train}=\\frac{20+60+40+20+60}{5}=40</div><p>分母是5，不是8。A02/A05/A06缺湿度，填40；留出的A10也沿用40。填补是估计，没有找回真实测量。若把留出80也纳入均值，规则就被检查材料影响，造成数据泄漏。</p><details class=\"ml-deeper\" ><summary>为什么均值能使已知值的平方偏差最小？</summary><p>用c代表一个统一填充值，已知数据均值为x̄，先加减x̄再展开：</p><div class=\"ml-math\" data-tex=\"\\begin{aligned}\\sum_i(x_i-c)^2&amp;=\\sum_i[(x_i-\\bar x)+(\\bar x-c)]^2\\\\&amp;=\\sum_i(x_i-\\bar x)^2+n(\\bar x-c)^2\\end{aligned}\">\\begin{aligned}\\sum_i(x_i-c)^2&amp;=\\sum_i[(x_i-\\bar x)+(\\bar x-c)]^2\\\\&amp;=\\sum_i(x_i-\\bar x)^2+n(\\bar x-c)^2\\end{aligned}</div><p>交叉项为0，因为Σ(xᵢ−x̄)=0。后一项在c=x̄时最小。这解释平方误差意义下的中心代表值，不能证明缺失值真实等于均值；缺失原因仍需考虑。</p></details><p>删除缺湿度的行会让训练从8条减少到5条，类别比例也会变化。均值填补和删除都不是永远正确的办法。</p>",
   "duration": "8分钟"
  },
  {
   "title": "文字和不同单位，怎样变成输入？",
   "short": "编码与缩放",
   "html": "<p class=\"ml-lead\">先说明每列代表什么，再说明计算方法。位置没有大小关系，湿度和温度的数值范围也不同。</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>位置</th><th>是教室</th><th>是走廊</th><th>是露台</th></tr></thead><tbody><tr><td>教室</td><td>1</td><td>0</td><td>0</td></tr><tr><td>走廊</td><td>0</td><td>1</td><td>0</td></tr><tr><td>露台</td><td>0</td><td>0</td><td>1</td></tr><tr><td>温室</td><td>0</td><td>0</td><td>0</td></tr></tbody></table></div><p>每个位置展开为三列“是/否”，叫独热编码。训练类别表固定后，温室没有见过，本课约定三列全0；这不表示它是教室，也没有自动新增一列。</p><h3>训练范围怎样变成0～1？</h3><p>训练湿度最小20、最大60。先减20，再除以跨度40：</p><div class=\"ml-math\" data-tex=\"x&#39;=\\frac{x-x_{\\min}}{x_{\\max}-x_{\\min}}=\\frac{x-20}{40}\">x&#39;=\\frac{x-x_{\\min}}{x_{\\max}-x_{\\min}}=\\frac{x-20}{40}</div><p>20→0，40→0.5，60→1；新值80→1.5。温度沿用训练范围21～26，t′=(t−21)/5。超出训练范围仍用旧规则，不裁剪成1；缩放值不是概率。湿度80仍在仪器量程内，和无效的140不同。</p><h3>为什么单位会改变距离？</h3><p>待查湿度30、温度24℃，比较A01(20,22℃)与A03(60,24℃)：</p><div class=\"ml-math\" data-tex=\"d_1^2=10^2+2^2=104,\\qquad d_3^2=30^2+0^2=900\">d_1^2=10^2+2^2=104,\\qquad d_3^2=30^2+0^2=900</div><p>原单位下A01更近。若温度全部改成毫摄氏度（乘1000），d₁²=100+2000²=4000100，A03反而更近。物理状态没变，数值距离的权重却变了；按训练范围缩放后两种单位得到相同距离。</p><details class=\"ml-deeper\" ><summary>标准化也是一种选择</summary><p>标准化用训练均值μ和训练标准差s：z=(x−μ)/s。本例范围缩放便于手算；二者不能混成同一公式。常数列跨度或标准差为0时，工具需要专门处理，不能直接除0。</p></details>",
   "duration": "8分钟"
  },
  {
   "title": "一张表，怎样走到最终输入？",
   "short": "串起整个流程",
   "html": "<p class=\"ml-lead\">核实清理 → 固定用途 → 训练求规则 → 所有新记录沿用。每一步都能说出依据。</p><div id=\"mlpReadingVisual\" data-mlp-visual-slot></div><p>最终每行有5个输入：湿度缩放、温度缩放、三个位置列。编号只用于查找，标签另存为y，均不放进X。8行仍对应原来8次训练观察。</p><div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>新记录</th><th>处理前</th><th>实际输入</th></tr></thead><tbody><tr><td>Q01</td><td>30、24、教室</td><td>0.25、0.6、1、0、0</td></tr><tr><td>Q02</td><td>缺失、25、露台</td><td>0.5、0.8、0、0、1</td></tr><tr><td>Q03</td><td>80、28、温室</td><td>1.5、1.4、0、0、0</td></tr></tbody></table></div><p>fit是求规则，transform是执行规则；fit_transform是在训练上先求再执行。留出和新记录都只transform。下面代码先分开写清处理过程，完整流水线作为选学。</p>",
   "duration": "8分钟"
  },
  {
   "title": "四格短Python，核对每步转换",
   "short": "用代码核对",
   "html": "<p class=\"ml-lead\">代码已写好，按顺序运行。先核对默认结果，再只改一个数；每格下方解释语句含义。</p><div id=\"mlpPythonControls\"></div><div data-mlp-code-slot=\"data\"></div><div data-mlp-code-slot=\"fill\"></div><div data-mlp-code-slot=\"transform\"></div><div data-mlp-code-slot=\"new\"></div><details class=\"ml-deeper\" ><summary>选学：把填补、缩放和编码合成流水线（选学）</summary><div data-mlp-code-slot=\"pipeline-extra\"></div></details><div id=\"mlpReflection\"></div><section class=\"ml-finish\"><h3>学完带走讲义与记录</h3><p>客户端无需安装Python，运行资源随网站和便携版提供。Notebook含讲义、公式、代码与实际输出；TXT按题目和已保存的回答排版，方便交给老师。下载TXT前请先保存说明；菜单往返留草稿，刷新会清空。</p><div class=\"course-actions\"><button type=\"button\" class=\"course-button primary\" data-mlp-action=\"download\">下载本课Notebook .ipynb</button><button type=\"button\" class=\"course-button secondary\" data-mlp-action=\"notes-download\">下载学习记录 .txt</button></div></section>",
   "duration": "12分钟"
  }
 ],
 "reference": {
  "ready": [
   [
    0,
    0.2,
    1,
    0,
    0
   ],
   [
    0.5,
    0.8,
    0,
    1,
    0
   ],
   [
    1,
    0.6,
    0,
    0,
    1
   ],
   [
    0.5,
    0.4,
    1,
    0,
    0
   ],
   [
    0.5,
    1,
    0,
    1,
    0
   ],
   [
    0.5,
    0,
    0,
    0,
    1
   ],
   [
    0,
    0.2,
    1,
    0,
    0
   ],
   [
    1,
    0.6,
    0,
    1,
    0
   ]
  ],
  "checked": [
   [
    1.5,
    1.4,
    0,
    0,
    0
   ],
   [
    0.5,
    1.2,
    1,
    0,
    0
   ]
  ]
 },
 "visual": {
  "title": "分步配表：同一份数据怎样变成输入",
  "note": "按顺序查看固定处理结果。规则来自训练，不读取代码变量。",
  "frames": [
   {
    "title": "原始12行：先找问题",
    "svg": "",
    "body": "<div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>记录编号</th><th>土壤湿度</th><th>温度</th><th>摆放位置</th><th>需要浇水</th></tr></thead><tbody><tr><td>A01</td><td>20</td><td>22</td><td>教室</td><td>1</td></tr><tr><td>A02</td><td>null</td><td>25</td><td>走廊</td><td>1</td></tr><tr><td>A03</td><td>60</td><td>24</td><td>露台</td><td>0</td></tr><tr><td>A04</td><td>40</td><td>23</td><td>教室</td><td>1</td></tr><tr><td>A05</td><td>故障</td><td>26</td><td>走廊</td><td>0</td></tr><tr><td>A06</td><td>140</td><td>21</td><td>露台</td><td>0</td></tr><tr><td>A07</td><td>20</td><td>22</td><td>教室</td><td>1</td></tr><tr><td>A08</td><td>60</td><td>24</td><td>走廊</td><td>0</td></tr><tr><td>A09</td><td>80</td><td>28</td><td>温室</td><td>0</td></tr><tr><td>A10</td><td>null</td><td>27</td><td>教室</td><td>1</td></tr><tr><td>A11</td><td>35</td><td>24</td><td>走廊</td><td>null</td></tr><tr><td>A01</td><td>20</td><td>22</td><td>教室</td><td>1</td></tr></tbody></table></div>"
   },
   {
    "title": "核实清理：11条观察，待补标签另外保留",
    "svg": "",
    "body": "<div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>记录编号</th><th>土壤湿度</th><th>温度</th><th>摆放位置</th><th>需要浇水</th></tr></thead><tbody><tr><td>A01</td><td>20</td><td>22</td><td>教室</td><td>1</td></tr><tr><td>A02</td><td>null</td><td>25</td><td>走廊</td><td>1</td></tr><tr><td>A03</td><td>60</td><td>24</td><td>露台</td><td>0</td></tr><tr><td>A04</td><td>40</td><td>23</td><td>教室</td><td>1</td></tr><tr><td>A05</td><td>null</td><td>26</td><td>走廊</td><td>0</td></tr><tr><td>A06</td><td>null</td><td>21</td><td>露台</td><td>0</td></tr><tr><td>A07</td><td>20</td><td>22</td><td>教室</td><td>1</td></tr><tr><td>A08</td><td>60</td><td>24</td><td>走廊</td><td>0</td></tr><tr><td>A09</td><td>80</td><td>28</td><td>温室</td><td>0</td></tr><tr><td>A10</td><td>null</td><td>27</td><td>教室</td><td>1</td></tr><tr><td>A11</td><td>35</td><td>24</td><td>走廊</td><td>null</td></tr></tbody></table></div>"
   },
   {
    "title": "训练8条：缺失湿度用训练均值40",
    "svg": "",
    "body": "<div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>记录编号</th><th>土壤湿度</th><th>温度</th><th>摆放位置</th><th>需要浇水</th></tr></thead><tbody><tr><td>A01</td><td>20</td><td>22</td><td>教室</td><td>1</td></tr><tr><td>A02</td><td>40</td><td>25</td><td>走廊</td><td>1</td></tr><tr><td>A03</td><td>60</td><td>24</td><td>露台</td><td>0</td></tr><tr><td>A04</td><td>40</td><td>23</td><td>教室</td><td>1</td></tr><tr><td>A05</td><td>40</td><td>26</td><td>走廊</td><td>0</td></tr><tr><td>A06</td><td>40</td><td>21</td><td>露台</td><td>0</td></tr><tr><td>A07</td><td>20</td><td>22</td><td>教室</td><td>1</td></tr><tr><td>A08</td><td>60</td><td>24</td><td>走廊</td><td>0</td></tr></tbody></table></div>"
   },
   {
    "title": "最终输入：先两列缩放，再三列位置编码",
    "svg": "",
    "body": "<div class=\"ml-table-scroll\"><table class=\"ml-table\"><thead><tr><th>编号</th><th>湿度缩放</th><th>温度缩放</th><th>是教室</th><th>是走廊</th><th>是露台</th></tr></thead><tbody><tr><td>A01</td><td>0</td><td>0.2</td><td>1</td><td>0</td><td>0</td></tr><tr><td>A02</td><td>0.5</td><td>0.8</td><td>0</td><td>1</td><td>0</td></tr><tr><td>A03</td><td>1</td><td>0.6</td><td>0</td><td>0</td><td>1</td></tr><tr><td>A04</td><td>0.5</td><td>0.4</td><td>1</td><td>0</td><td>0</td></tr><tr><td>A05</td><td>0.5</td><td>1</td><td>0</td><td>1</td><td>0</td></tr><tr><td>A06</td><td>0.5</td><td>0</td><td>0</td><td>0</td><td>1</td></tr><tr><td>A07</td><td>0</td><td>0.2</td><td>1</td><td>0</td><td>0</td></tr><tr><td>A08</td><td>1</td><td>0.6</td><td>0</td><td>1</td><td>0</td></tr></tbody></table></div>"
   }
  ]
 }
}));
