# 省实 AI 教学实验室

面向高中生的 AI 教学网站。当前「课程路线」包含 5 个单元、24 节动手实验。Windows 便携版 v1.86.43 的 4 个系列、72 个单元保留在「拓展讲义」中。网站还提供 48 个体验入口、数据集和 AI 训练工作坊。

## 两条教学原则

1. **让学生沉浸在问题里。** 页面要容易上手，操作要有清楚的反馈。让学生动手探索，别用成排的功能卡片和模板化讲解代替体验。
2. **尊重高中生的判断力。** 降低操作门槛，不降低思考要求。该讲的原理要讲清楚，给学生留下自己判断、验证和解释的空间。

[用注意力课看这两条原则](docs/项目需求.md#两条教学原则)

## 课堂试用

从本仓库 main 分支启动[静态预览](#只看页面改样式或讲义)，只需浏览器和 Python 3.10+。首页点「去上课」进入「课程路线」。

- **按顺序学**　首次点「开始第一课」进入第 01 课「手写数字会认错吗？」。点「载入示例 7」，再点「预测并记录」。
- **找指定实验**　点「查找课程」打开实验目录。按[试用说明](docs/课堂试用与复测.md)换一个动词，进入第 17 课「词语怎样借用上下文」。地址末尾的 `#23` 是固定链接标识。完整对应关系见[动手实验课表](docs/动手实验课表.md)。
- **找原版讲义**　在「课程路线」下方的「拓展讲义」按系列点「查看课表」。各系列独立编号，例如「神经网络与生成」第 16 课包含注意力和 Transformer 的 Python 练习。

## 参与项目

**[可独立开始的任务](https://github.com/xnftrone/shengshi-ai/issues?q=is%3Aissue%20is%3Aopen%20label%3A%E5%8F%AF%E7%8B%AC%E7%AB%8B%E5%BC%80%E5%A7%8B) · [按方向找任务](docs/任务看板.md) · [项目需求](docs/项目需求.md) · [提交改动](CONTRIBUTING.md)**

打开 Issue，先看有没有人留言认领，再说明你准备做什么。可自选实现、提新课题或建议调整范围。任务看目标和实际结果，不统一指定模型、框架、课表或人员。

**[下载无模型便携包 · Windows x64（467 MiB，推荐）](https://github.com/xnftrone/shengshi-ai/releases/download/portable-v1.86.43/shengshi-ai-portable-v1.86.43-windows-x64-no-models.zip)** · [独立模型包（1.51 GiB）](https://github.com/xnftrone/shengshi-ai/releases/download/portable-v1.86.43/shengshi-ai-models-v1.86.43.zip) · [原版完整包（1.97 GiB）](https://github.com/xnftrone/shengshi-ai/releases/download/portable-v1.86.43/shengshi-ai-portable-v1.86.43-windows-x64.zip) · [版本说明与校验值](https://github.com/xnftrone/shengshi-ai/releases/tag/portable-v1.86.43)

只想运行原版？将**无模型便携包**解压后打开 `知觉AI便携版\启动网站.cmd`，可浏览原版四个课程系列，使用浏览器实验、Pyodide、OCR 与工作坊基础功能。需要本地大模型与视觉或语音推理时，再把**独立模型包**解压到同一目录，或直接下载原版完整包。上述便携包不含新增的 24 节实验。要在当前版本使用原版资源，请先克隆仓库，再按[本地开发](#本地开发)导入。

## 从哪里开始

- **模型选型**：[文本 #39](https://github.com/xnftrone/shengshi-ai/issues/39) · [图像理解 #40](https://github.com/xnftrone/shengshi-ai/issues/40) · [文生图 #41](https://github.com/xnftrone/shengshi-ai/issues/41)。原版配置只用于对照，选型看真实课程效果。
- **网站**：[首页与体验 #42](https://github.com/xnftrone/shengshi-ai/issues/42) · [找课 #1](https://github.com/xnftrone/shengshi-ai/issues/1) · [章节定位 #2](https://github.com/xnftrone/shengshi-ai/issues/2)。
- **课程**：[课程体系 #7](https://github.com/xnftrone/shengshi-ai/issues/7) · [Transformer #24](https://github.com/xnftrone/shengshi-ai/issues/24) · [扩散模型 #29](https://github.com/xnftrone/shengshi-ai/issues/29) · [更多课题](https://github.com/xnftrone/shengshi-ai/issues?q=is%3Aissue%20is%3Aopen%20label%3A%E8%AF%BE%E7%A8%8B)。
- **集成与交付**：[模型接入](https://github.com/xnftrone/shengshi-ai/issues?q=is%3Aissue%20is%3Aopen%20label%3A%E6%A8%A1%E5%9E%8B%E6%8E%A5%E5%85%A5) · [构建与复测](https://github.com/xnftrone/shengshi-ai/issues?q=is%3Aissue%20is%3Aopen%20label%3A%E4%BA%A4%E4%BB%98)。

## 本地开发

准备贡献代码的同学请先 [Fork](https://github.com/xnftrone/shengshi-ai/fork)，克隆时替换成自己的仓库地址。只想试跑，直接执行：

```powershell
git clone https://github.com/xnftrone/shengshi-ai.git
cd shengshi-ai
```

### 在 Mac 上运行本地模型与工作坊

在 Apple Silicon Mac 上用 CPython 3.13 和 [本机依赖清单](requirements-local.txt)，可直接启动网站、RapidOCR 和工作坊的文本训练。另备本机 GGUF 可验证真实聊天。仓库和源码补丁都适用，详见[从空目录试跑与离线安装](docs/local-install.md)。

### 只看页面、改样式或讲义

安装 Python 3.10+ 后，在仓库根目录运行：

```powershell
python scripts/preview.py
```

打开[静态预览](http://127.0.0.1:8010/)。无需下载原包、模型或安装 Python 依赖。页面显示「静态预览 · 未连接推理与数据服务」时，仍可用浏览器模板预测手写数字、训练条纹分类器、计算注意力和下载观察记录。OCR、语音转写、文本和图像生成、工作坊训练等需要后端服务。原包中的样图、公式排版和课内 Python 依赖也需另备。

### 在浏览器里运行讲义的 Python 代码

已有便携包中的 `static/vendor/pyodide-0.27.7/` 时，可以直接使用静态预览。只有源码时，在仓库根目录联网运行一次下面的命令，下载约 60 MB 的运行环境和依赖。已有文件会先校验，只补齐缺失或损坏的文件。

```powershell
python tools/download_course_python.py --python-only
```

打开「拓展讲义」，在机器学习、神经网络或强化学习中任选一课，按顺序点击「运行本格」。首次运行需要加载本站资源。代码在浏览器中执行，停止后要从头运行以重建变量。最后三节强化学习课需要先完成页面上的训练或验证。

开发者可安装 Chrome 和 Node.js 后执行以下回归测试。测试会启动临时预览站点，检查加载失败后重试、输出隔离、停止和重启，并逐格运行 60 课的 214 格代码。

```powershell
npm install --prefix .local --ignore-scripts --no-audit --no-fund playwright@1.66.1
python -B tests/notes_python.py
```

只检查一个系列时，在最后一条命令后加 `ml`、`nn` 或 `rl`。加 `runtime` 可单独检查运行环境。

### 需要完整后端、样图、课内 Python、训练或本地推理（Windows x64）

从 [Release 页面](https://github.com/xnftrone/shengshi-ai/releases/tag/portable-v1.86.43) 按需下载到仓库以外（不要选 GitHub 自动生成的 Source code；已经导入过 v1.86.43 的同学无需重下）：

| 附件 | 大小 | 适用场景 |
|---|---:|---|
| [shengshi-ai-portable-v1.86.43-windows-x64-no-models.zip](https://github.com/xnftrone/shengshi-ai/releases/download/portable-v1.86.43/shengshi-ai-portable-v1.86.43-windows-x64-no-models.zip) | 467 MiB | **推荐轻量导入**：含独立 Python 运行库、Pyodide/KaTeX、样图与课程资源（约占 1.9 GB 解压空间），不含 `checkpoints/` 模型；31/48 项体验及后端 API 立即可用 |
| [shengshi-ai-models-v1.86.43.zip](https://github.com/xnftrone/shengshi-ai/releases/download/portable-v1.86.43/shengshi-ai-models-v1.86.43.zip) | 1.51 GiB | **独立模型扩展包**：含原版 53 个 `checkpoints/` 本地模型（Qwen2.5-1.5B、视觉/语音/语义模型等），可按需叠加导入 |
| [shengshi-ai-portable-v1.86.43-windows-x64.zip](https://github.com/xnftrone/shengshi-ai/releases/download/portable-v1.86.43/shengshi-ai-portable-v1.86.43-windows-x64.zip) | 1.97 GiB | **原版完整包**：一次包含运行库、素材与全部模型（另留约 4 GB 解压空间） |

**已装 Python 3.10+**：在仓库根目录运行以下命令，直接读 ZIP，无需解压。下面假设文件在默认下载目录，保存在其他地方时请替换路径。

```powershell
# 1. 先导入无模型包（467 MiB，足够启动开发服务和运行 31/48 项无模型功能）
.\setup.cmd "$env:USERPROFILE\Downloads\shengshi-ai-portable-v1.86.43-windows-x64-no-models.zip"

# 2. 需要本地模型推理时，再叠加导入独立模型包（可选）
.\setup.cmd "$env:USERPROFILE\Downloads\shengshi-ai-models-v1.86.43.zip"

# 若已下载 1.97 GiB 原版完整包，也可以一次导入全部资源：
# .\setup.cmd "$env:USERPROFILE\Downloads\shengshi-ai-portable-v1.86.43-windows-x64.zip"
```

**没有系统 Python**：先把无模型包（或原版完整包）解压到仓库外（如 `D:\portable`），从包含 `manifest.json` 的目录导入；若也解压了独立模型包到同一目录 `D:\portable`，会一并校验并导入全部模型：

```powershell
.\setup.cmd "D:\portable\知觉AI便携版"
```

导入无模型包后仓库内已有 `runtime\python.exe`，后续再叠加 `shengshi-ai-models-v1.86.43.zip` 时同样无需系统 Python，直接传 ZIP 路径即可。

<details>
<summary>可选：下载后校验 ZIP 的 SHA-256</summary>

```powershell
Get-FileHash "$env:USERPROFILE\Downloads\shengshi-ai-portable-v1.86.43-windows-x64-no-models.zip" -Algorithm SHA256
```

- `shengshi-ai-portable-v1.86.43-windows-x64-no-models.zip`：`94204f5af6792e65846890407f0c53b7ecf85c98a8c88a733c1b7ffb5c6e0e13`
- `shengshi-ai-models-v1.86.43.zip`：`a3adfd746d0265ea12371c12c84dd87fd5dbef825a48dda44d2f93cb55f3de99`
- `shengshi-ai-portable-v1.86.43-windows-x64.zip`：`b4af08b5529967674420ea4f36d772043a1ba5bcb8e2c65a8b183f4641fe6048`（与本地原包 `省实AI便携版-Windows64.zip` 内容相同）

大小写不影响比对。

</details>

看到 `OK` 后运行 `.\dev.cmd`，访问 [开发版](http://127.0.0.1:8001/) 和 [健康检查](http://127.0.0.1:8001/api/health)。端口冲突用 `.\dev.cmd --port 8011`；Ctrl+C 停止。开发数据写入 `.local/data/`，不覆盖原版。

导入过程按 v1.86.43 固定清单校验文件（无模型包 19,494 个、模型包 53 个、完整包合计 19,547 个），只读运行库、素材、浏览器依赖与可选模型，不导入原应用源码或个人数据。重复运行会跳过一致文件，遇到差异会停止。请先备份并移走冲突文件，不要手动伪造成功标记。清单只约束**原版导入**，不是对后续模型的限制。

## 代码在哪

| 内容 | 入口 |
|---|---|
| 首页与导航 | [index.html](static/index.html)、[app.js](static/app.js)、[sidebar.js](static/sidebar.js)、[style.css](static/style.css) |
| 课程路线与实验 | [课程总览](static/courses.js)、[课序和固定链接标识](static/learning-path.js)、[实验目录](static/studio.html)、[实验加载](static/studio.js)、`static/studio-*.js`、[生图实验](static/prompt-lab.js) |
| 拓展讲义 | `static/course-lesson-*`、`static/ml-*`、`static/nn-*`、`static/rl-*` |
| 拓展讲义中的注意力与 Transformer | [讲义](static/nn-attention-content.js)、[计算](static/nn-attention-core.js)、[可视化](static/nn-attention-visual.js)、[交互](static/nn-attention.js) |
| 推理与模型 | [任务清单](app/catalog.py)、[文本模型](app/llm.py)、[文本及 OCR](app/labs.py)、[视觉](app/inference.py)、[API](app/main.py) |
| 数据和训练 | [数据集](app/dataset_library.py)、[工作坊](app/workshop.py)、[表格](app/tabular.py) |

[原版源码标签](https://github.com/xnftrone/shengshi-ai/tree/portable-v1.86.43) · [原版实测与局限](docs/实测报告.md) · [第三方说明](THIRD_PARTY.md)。Git 克隆仅包含源码和项目文档，原版模型、运行库和配套素材通过 Release 附件单独分发。

## 离线试运行包

**制作端**需要 Git 和 Python 3.10+。从干净检出运行以下命令。只向获授权的同学交接源码补丁 ZIP、提交号和 ZIP 的 SHA-256，Windows 试用端可另行下载上方原版资源。macOS 试用端可按[本机试跑说明](docs/local-install.md)自行准备 Python 依赖和模型。

```powershell
python -B .\scripts\package_trial.py ".\dist\省实 AI 试运行.zip"
```

在 macOS 上用 `python3 -B scripts/package_trial.py "dist/省实 AI 试运行.zip"`。

打包从 `HEAD` 读取允许的应用、课程、预览、启动和校验文件及第三方说明。输出文件须尚不存在。相同提交在同一环境下换文件名重复构建，ZIP 的 SHA-256 应一致。`trial-manifest.json` 记录提交号、相对路径、文件哈希及需另行提供的资源。用 `python -B tests/test_package_trial.py` 可在临时 Git 仓库中用合成资源验证构建、安装和失败清理。

**Windows 试用端**无需 Git。先核对 `Get-FileHash "D:\交接\省实 AI 试运行.zip" -Algorithm SHA256` 与交接值一致，再将补丁解压到新目录。只需静态预览时可用系统 Python 运行解压目录中的 `scripts\preview.py`。

```powershell
$patch = "D:\省实 源码补丁"
$trial = "D:\省实 试运行"
Expand-Archive -LiteralPath "D:\交接\省实 AI 试运行.zip" -DestinationPath $patch -ErrorAction Stop

# 已装 Python 3.10+ 可直接读原 ZIP。否则改用原版解压目录。
$original = "$env:USERPROFILE\Downloads\shengshi-ai-portable-v1.86.43-windows-x64.zip"
& "$patch\trial.cmd" $original $trial
if ($LASTEXITCODE -ne 0) { throw "试装失败，请先检查上方提示" }
& "$trial\runtime\python.exe" -X utf8 -B "$trial\tests\smoke.py"
if ($LASTEXITCODE -ne 0) { throw "冒烟检查失败，请保留输出排查" }
& "$trial\dev.cmd"
```

- 原包、补丁、试运行目录需分开。试运行目录应为空或尚不存在。安装先核对补丁文件和原清单指纹，再逐个校验并导入 `runtime/`、`assets/`、`checkpoints/`、`static/courses/`、`static/samples/`、`static/vendor/`。缺件或校验失败时按提示检查对应文件，换回完整的 v1.86.43 原包或补丁后重试。
- 补丁不含模型、Git 历史、学生作品或本机服务配置。新模型、独立生图引擎和本机凭据需另外准备，放在打包目录之外。安装成功才生成 `.local/resources.ok`。通过 `dev.cmd` 启动后，后端项目数据写入试运行目录的 `.local/data/`。上次打开的课和条纹分类项目保存在当前浏览器，下载的作品另存为文件。
- 复核首页、健康检查和「课程路线」第 01 课的手写数字示例。回到课程总览，在「拓展讲义」的「神经网络与生成」中点「开始学习」，进入该系列第 16 课，按顺序运行三格 Python，核对实际输出。Ctrl+C 停止。换空目录和独立浏览器配置即可复测。
