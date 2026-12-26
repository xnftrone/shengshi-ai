# 省实 AI 教学实验室

面向高中生的 AI 科普网站，让学生通过操作、对比和验证理解 AI 原理。基于 Windows 便携版 v1.86.43 开发。当前源码包含 4 个课程系列、72 个课程单元、48 个体验入口、数据集和训练工作坊。

**[可独立开始的任务](https://github.com/xnftrone/shengshi-ai/issues?q=is%3Aissue%20is%3Aopen%20label%3A%E5%8F%AF%E7%8B%AC%E7%AB%8B%E5%BC%80%E5%A7%8B) · [按方向找任务](docs/任务看板.md) · [项目需求](docs/项目需求.md) · [提交改动](CONTRIBUTING.md)**

打开 Issue，先看有没有人留言认领，再说明你准备做什么。可自选实现、提新课题或建议调整范围。任务看目标和实际结果，不统一指定模型、框架、课表或人员。

**[下载无模型便携包 · Windows x64（467 MiB，推荐）](https://github.com/xnftrone/shengshi-ai/releases/download/portable-v1.86.43/shengshi-ai-portable-v1.86.43-windows-x64-no-models.zip)** · [独立模型包（1.51 GiB）](https://github.com/xnftrone/shengshi-ai/releases/download/portable-v1.86.43/shengshi-ai-models-v1.86.43.zip) · [原版完整包（1.97 GiB）](https://github.com/xnftrone/shengshi-ai/releases/download/portable-v1.86.43/shengshi-ai-portable-v1.86.43-windows-x64.zip) · [版本说明与校验值](https://github.com/xnftrone/shengshi-ai/releases/tag/portable-v1.86.43)

只想运行原版？下载**无模型便携包**解压后打开 `知觉AI便携版\启动网站.cmd` 即可体验全部课程、浏览器实验、Pyodide、OCR 与工作坊基础功能；需要本地大模型与视觉/语音推理时，再把**独立模型包**解压到同一目录（或直接下载原版完整包）。参与当前版本开发请先克隆仓库，再按[本地开发](#本地开发)导入资源；只做静态预览无需下载原包。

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

### 只看页面、改样式或讲义

安装 Python 3.10+ 后，在仓库根目录运行：

```powershell
python scripts/preview.py
```

打开 [静态预览](http://127.0.0.1:8010/)。不需要模型、原包或 pip 安装。可浏览页面和部分纯浏览器实验。**这是静态模式**：顶部显示服务未连接；推理、保存、训练不可用，原包中的样图、公式排版和课内 Python 依赖也未提供。完整验证请用下方环境。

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
| 课程 | [courses.js](static/courses.js)、`static/course-lesson-*`、`static/ml-*`、`static/nn-*`、`static/rl-*` |
| 注意力与 Transformer | [讲义](static/nn-attention-content.js)、[计算](static/nn-attention-core.js)、[可视化](static/nn-attention-visual.js)、[交互](static/nn-attention.js) |
| 推理与模型 | [任务清单](app/catalog.py)、[文本模型](app/llm.py)、[文本及 OCR](app/labs.py)、[视觉](app/inference.py)、[API](app/main.py) |
| 数据和训练 | [数据集](app/dataset_library.py)、[工作坊](app/workshop.py)、[表格](app/tabular.py) |

[原版源码标签](https://github.com/xnftrone/shengshi-ai/tree/portable-v1.86.43) · [原版实测与局限](docs/实测报告.md) · [第三方说明](THIRD_PARTY.md)。Git 克隆仅包含源码和项目文档，原版模型、运行库和配套素材通过 Release 附件单独分发。
