# Paper Study Web · 文献精读工作台

把一篇论文 PDF 交给 Codex，一键整理成**单篇自包含、可完全离线打开的交互式精读网页**——支持中英双栏对照、AI 逐段讲解、交互算例、实时 Markdown/LaTeX 笔记，以及 A4 对照打印版。

[在线试读](#-试读示例) · [30 秒安装](#-30-秒安装) · [怎么用](#-安装后怎么用) · [核心功能](#-核心功能一览) · [三平台速查](#-日常使用三平台速查) · [English Quick Start](#english-quick-start)

---

![示例精读页预览：左侧目录与文献库，中间为中英双栏原文、公式与高清原图，右侧为可折叠 AI 讲解与交互式温度滑块](examples/preview.png)

> **在线试读**：[点击直接体验原创示例页《Softmax 注意力中的温度缩放》](https://ye-kaifan.github.io/paper-study-web/)（启用 GitHub Pages 后即可访问；也可本地打开 [examples/demo-paper/index.html](examples/demo-paper/index.html)）。试着点图 1 旁的 **💡 小灯泡**，拖动右栏滑块观察温度变化下的权重分布、熵与梯度饱和。

---

## ✨ 核心功能一览

| 维度 | 你能得到什么 |
| --- | --- |
| **沉浸精读** | 原文单栏 / 中英双栏（55% / 45%）自由切换；AI 逐段讲解可独立开关；完整保留原图、表格与公式编号；支持深浅色与手机窄屏 |
| **实时笔记与批注** | 高亮、分栏段落注释、书签、草稿本与**多份独立论文笔记**；内置实时 Markdown + KaTeX/MathJax 公式 + 表格编辑 + 粘贴插图 + 历史版本恢复 |
| **AI 联动与文献库** | 选文自动附带章节、页码、单份 TeX 公式与本地路径，一键复制/拖拽/预填给 Codex；左栏支持跨篇切换、主题文件夹、排序与置顶 |
| **彻底离线与跨平台** | 字体、KaTeX、CodeMirror 随页面分发，断网也能完整阅读；本机保存服务只用 **Python 3.9+ 标准库**，兼容 **macOS / Linux / Windows** |

本仓库包含两个配套 Codex Skill，安装插件后一次获得：

- **`$study-paper`（论文精读）**：将 PDF 整理为离线精读网页，按需生成中英对照、逐段讲解、交互算例和 A4 打印版。
- **`$add-paper-notes`（补写论文笔记）**：把和 Codex 讨论明白的直觉例子与推导，规范写入当前论文的 `data/论文笔记.md` 并链接回原句公式。

---

## ⚡ 30 秒安装

三种安装方式任选其一（避免重复装同名 Skill）。

### 方式一：Codex Plugin（推荐，一键装全套并支持更新）

在 macOS、Linux 或 Windows 终端执行：

```sh
codex plugin marketplace add ye-kaifan/paper-study-web
codex plugin add paper-reader@paper-study-web
```

或者直接把这句话发给 Codex：

> 请从 GitHub 仓库 `ye-kaifan/paper-study-web` 添加插件市场并安装 `paper-reader@paper-study-web`；如果我本机已有同名个人技能，请保留原文件并提醒我。

装完后**新开一个对话**即可使用。后续有新版本时，运行 `codex plugin marketplace upgrade paper-study-web` 即可刷新。

<details>
<summary>方式二：用 <code>$skill-installer</code> 单独安装 Skill / 方式三：团队项目共享</summary>

#### 方式二 · 通过 `$skill-installer` 安装

在 Codex 中发送以下任一条指令：

```text
# 仅安装论文精读技能
$skill-installer 请从 ye-kaifan/paper-study-web 安装 plugins/paper-reader/skills/study-paper

# 同时安装论文精读 + 补写笔记两个技能
$skill-installer 请从 ye-kaifan/paper-study-web 安装 plugins/paper-reader/skills/study-paper 和 plugins/paper-reader/skills/add-paper-notes
```

#### 方式三 · 团队项目共享（`.agents/skills/`）

将 `plugins/paper-reader/skills/` 下的 `study-paper/` 和 `add-paper-notes/` 完整复制到项目根目录的 `.agents/skills/` 并纳入 Git 管理，团队成员拉取仓库即可直接调用。详见 [Codex 插件说明](https://developers.openai.com/plugins/build/plugins) 与 [Skill 发现规则](https://learn.chatgpt.com/docs/build-skills)。

</details>

---

## 🚀 安装后怎么用

把一篇 PDF 拖进 Codex 对话（或给出本地路径），直接发送下面任意一句即可开始：

1. **完整中英对照 + AI 逐段讲解**
   ```text
   $study-paper 请把这篇 PDF 做成中英逐段对照精读页，配中文逐段讲解，保留原图、表格、附录和参考文献。
   ```
2. **快速只读原文（不翻译、不加讲解）**
   ```text
   $study-paper 请只整理这篇 PDF 的第 2、3 节，保留英文原文，不要翻译和讲解，并标明选读范围。
   ```
3. **把讨论透的推导沉淀进论文笔记**
   ```text
   $add-paper-notes 请把刚才的推导补进当前精读页的论文笔记里，先用一个能手算的小例子讲清关键一步，再对应回式 (3)。
   ```

> **构建依赖**：仅在制作新精读页或导出打印版时需要 `PyMuPDF` 和 `lxml`。推荐使用 [uv](https://docs.astral.sh/uv/)（首次运行自动拉取，零配置），也可用 `pip install -r plugins/paper-reader/skills/study-paper/scripts/requirements.txt`。日常阅读和本地保存**不需要**这些依赖。

---

## 📖 试读示例

仓库自带一篇完全原创的 2 页示例论文《Temperature Scaling in Softmax Attention: Free-Energy Bounds and Gradient Saturation》（《Softmax 注意力中的温度缩放》），完整展示**摘要、中英双栏、多行推导、双面板原图、对比表格、交互温度滑块、附录与参考文献**：

- **在线体验**：直接打开 [GitHub Pages 在线演示](https://ye-kaifan.github.io/paper-study-web/)（静态托管模式，标注暂存在浏览器）。
- **查看底本与成品**：[英文原稿 PDF](examples/demo-paper/source.pdf) · [A4 中英对照打印版](examples/demo-paper/assets/print/温度缩放与注意力-中英对照.pdf) · [生成脚本](examples/make_demo.py)。
- **本机体验完整写盘与多笔记**：克隆仓库后运行下面一行，会自动启动本地服务并在浏览器打开：
  ```sh
  # macOS / Linux
  python3 examples/demo-paper/reader_server.py --open

  # Windows
  py -3 examples/demo-paper/reader_server.py --open
  ```

---

## 💻 日常使用：三平台速查

生成精读页后，直接双击 `index.html` 即可离线阅读；需要持久保存高亮、注释和多份 Markdown 笔记时，在单篇目录中运行（纯 Python 3.9+ 标准库）：

| 平台 | 启动保存服务并打开页面 | 右键定位与打开本地文件 |
| --- | --- | --- |
| **macOS** | `python3 reader_server.py --open` | 访达选中文件；Markdown 优先用 Obsidian 打开，未安装时回退默认应用 |
| **Linux** | `python3 reader_server.py --open` | 通过 `xdg-open` 打开文件或所在目录 |
| **Windows** | `py -3 reader_server.py --open` | 资源管理器选中文件；笔记与 PDF 使用系统默认应用打开 |

常用操作小贴士：
- **服务控制**：`--start` 仅后台启动、`--stop` 停止服务；关闭网页前确认左下角状态为「已保存到项目」。
- **组建文献库**：把多篇精读目录放在同一文件夹即可切篇；若要按主题分两层文件夹，在公共父目录新建一个空文件 `.paper-library` 即可。
- **自定义打印版**：默认 A4 打印版保留正文引用、省去附录和文末书目；点顶栏 **「Aa」** 可单独勾选「导出时包含附录」或「导出时包含参考文献」。

> [!IMPORTANT]
> **隐私与对外分享须知**：分享单篇精读页或整个文献库时，**务必排除所有 `data/` 目录**（其中包含本机连接凭据、绝对路径、个人笔记、附件图片与历史快照），并确认你拥有原论文 PDF 与插图的再分发权限。默认论文笔记为 `data/论文笔记.md`，注释同步文件为 `data/读书笔记.md`（请勿用一次性导出的 Markdown 覆盖它）。

---

## 🔧 进阶：手动构建、升级旧页与开发测试

<details>
<summary>手动 CLI 构建、导出 PDF 与 <code>upgrade</code> 一键升级旧页面</summary>

以下命令在仓库根目录执行（没有 `uv` 时可将 `uv run` 换为已装依赖的 `python3` / `py -3`）：

```sh
# 1. 初始化新论文目录（--translation / --no-translation 与 --guide / --no-guide 独立组合）
uv run plugins/paper-reader/skills/study-paper/scripts/reader.py init paper.pdf papers/example-v1 \
  --id example --version v1 --translation --guide

# 2. 按源稿格式写完 paper.json / body.txt / 可选 examples.js 后构建网页与打印版
uv run plugins/paper-reader/skills/study-paper/scripts/reader.py build papers/example-v1

# 3. 仅重建 A4 打印版 PDF
uv run plugins/paper-reader/skills/study-paper/scripts/reader.py print papers/example-v1

# 4. 升级已有精读页的前端模板与 reader_server.py（纯标准库，严守不碰源稿、图片、原打印版与 data/）
python3 plugins/paper-reader/skills/study-paper/scripts/reader.py upgrade papers/example-v1
```

自动探测本机 Chrome / Chromium / Edge，也可用环境变量 `READER_CHROME` 指定浏览器路径；Linux 生成中文打印版需安装中文字体（如 `fonts-noto-cjk`）。源稿语法详见 [源稿格式参考](plugins/paper-reader/skills/study-paper/references/manuscript.md)。

</details>

<details>
<summary>macOS 可选增强（按需唤醒与桌面草稿预填助手）</summary>

- **按需自动唤醒**：在单篇目录运行 `python3 reader_server.py --install` 注册当前用户的 LaunchAgent（空闲 1 分钟自动退出）；迁移目录前先运行 `--uninstall`。
- **草稿预填助手**：如需在预填 Gemini 任务模式 / Antigravity 前自动检测输入框是否为空，可按 [extras/macos-prefill/README.md](extras/macos-prefill/README.md) 在本机编译源码。普通用户直接复制或拖拽选文即可，无需安装。

</details>

<details>
<summary>开发、维护与自动化测试</summary>

唯一维护的阅读器模板位于 [plugins/paper-reader/skills/study-paper/assets/reader](plugins/paper-reader/skills/study-paper/assets/reader/)。改动模板后，用 `upgrade` + `build` 同步更新 `examples/demo-paper`。

```sh
python3 tests/test_package.py
python3 tests/test_cross_platform.py

cd tests
npm ci --ignore-scripts
npx playwright install chromium
npm test
npm run test:extended
```

- 仅在更新笔记离线依赖时进入 [tests/note-libs](tests/note-libs/)，执行 `npm ci --ignore-scripts && sh build.sh`。
- 插件验收清单见 [references/checklist.md](plugins/paper-reader/skills/study-paper/references/checklist.md)；本地克隆也可通过 `codex plugin marketplace add .` 与 `codex plugin list -m paper-study-web --available --json` 检查。

</details>

---

## English Quick Start

Turn any research PDF into a self-contained offline close-reading web workbench with optional Chinese translations, collapsible AI explanations, interactive widgets, and persistent local Markdown/LaTeX notes.

### Install via Codex Plugin (macOS / Linux / Windows)

```sh
codex plugin marketplace add ye-kaifan/paper-study-web
codex plugin add paper-reader@paper-study-web
```

Start a new Codex thread, attach a PDF, and try:

```text
$study-paper Build an offline reader for this PDF with the original English text and no explanations.
```

Use `$add-paper-notes` to save worked derivations into the current paper's local Markdown notebook.

### Run Locally

- **Read offline**: open `index.html` directly in any browser (or try the [live demo](https://ye-kaifan.github.io/paper-study-web/)).
- **Save highlights & notes**: run `python3 reader_server.py --open` (macOS/Linux) or `py -3 reader_server.py --open` (Windows) inside the paper folder — Python 3.9+ stdlib only.
- **Build dependencies**: use [uv](https://docs.astral.sh/uv/) or `pip install -r plugins/paper-reader/skills/study-paper/scripts/requirements.txt`.
- **Before sharing**: always exclude every `data/` folder and verify redistribution rights for the paper PDF and figures.

---

## 许可

原创代码与示例材料采用 [MIT License](LICENSE)。内置离线库与字体分别遵循各自开源许可，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
