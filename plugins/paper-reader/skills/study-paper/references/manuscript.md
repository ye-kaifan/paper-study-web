# 精读页源稿格式参考

`reader.py init` 会创建一个独立的论文目录，把底本复制为 `source.pdf`，并拷贝离线阅读器模板。日常只需维护三个源稿文件：

- `paper.json`：题录元数据、公式简称、图表裁切坐标、参考文献。
- `body.txt`：章节、页码、逐段正文（原文 / 中英对照）、公式、图表与折叠讲解。
- `examples.js`（可选）：讲解中嵌入的交互式算例。

`reader.py build` 读取上述文件，校验结构、裁切图表并生成 `content.js` 和 A4 打印版 PDF。后续修改请只改源稿并重新 `build`，不要手改 `content.js`。

---

## 一、`body.txt` 语法速查

文件使用 UTF-8 编码，**块与块之间用空行分隔**，块内每段占一行。

| 标记 | 含义 | 示例 | 说明 |
| --- | --- | --- | --- |
| `# id \| ...` | 章节标题 | `# method \| 方法 \| Method \| 方法与假设` | 独立成块；`id` 用小写字母/数字/连字符；附录用 `appendix` 或 `appendix-...` |
| `:页码 标识` | 语义单元头 | `:1 setup` 或 `:2–3 proof` | 跨页用短横线 `–`；标识全篇唯一，不能以 `-p数字` 或 `-eq数字` 结尾 |
| 普通文本行 | 正文段落 | 英文一行，双语模式下紧跟中文一行 | 行内公式用 `$...$`，`$ ` 必须成对 |
| `=编号 TeX` | 独立公式 | `=1 p_i=\frac{e^{z_i/\tau}}{Z}` | 无需再包 `$`；无编号公式写 `=0 TeX`；附录可用 `=A.1` |
| `*编号 简述` | 插图占位 | `*1 损失随温度的变化` | 后紧跟图注（双语为英+中两行，原文版为一行） |
| `~编号 简述` | 表格占位 | `~I 三个温区的定量对比` | 后紧跟表注，对应 `images/table-I.png` |
| `? 读者问题` | 折叠讲解开头 | `? 为什么低温也会梯度消失？` | **必须放在单元末尾**；仅在 `guide: true` 时允许出现 |
| `! 标题` | 讲解内推导小节 | `! 展开式 (1)` | 仅用于 `? ` 讲解块内 |
| `$$ TeX` | 讲解内独立公式 | `$$ \begin{aligned}...\end{aligned}` | 单行书写，仅用于 `? ` 讲解块内 |
| `> 追问` | 讲解内延伸问题 | `> 维度扩大 4 倍会怎样？` | 紧跟回答段落，仅用于 `? ` 讲解块内 |
| `@算例名` | 嵌入交互演示 | `@temperature` | 独占一行，对应 `window.examples.temperature` |
| `@references` | 渲染参考文献表 | 独立单元内只写 `@references` | `paper.json` 的 `references` 非空时有且仅有一个 |

---

## 二、`paper.json` 字段说明

保留 `init` 自动生成的 `id`、`version`、`sha256`、`bilingual`、`guide`（切勿修改已有页面的身份字段）。

| 字段 | 必填 | 格式与说明 |
| --- | --- | --- |
| `topic` | 是 | 顶栏与文献库显示的简短主题名（同时用于打印版 PDF 文件名） |
| `title` | 是 | 论文英文（或原文）完整标题 |
| `translation` | 双语必填 | 中文完整标题；`bilingual: false` 时留空 `""` |
| `authors` | 是 | 非空字符串数组，如 `["A. Vaswani", "N. Shazeer"]` |
| `field` / `scope` | 建议 | 学科领域 / 选读覆盖说明（全文可留空） |
| `journal` / `doi` / `arxiv` | 可选 | 依底本如实填写；`doi` 只填 `10.` 开头的编号，`arxiv` 带版本号 |
| `sourceUrl` / `sourceLabel` / `license` | 可选 | 原文链接（完整 `http(s)://`）、来源标签、许可证 |
| `institutions` / `affiliations` / `contact` | 可选 | 机构列表、与 `authors` 等长的单位编号数组、通讯方式 |
| `equationNames` | 建议 | 公式编号到简短中文名的映射，如 `{"1": "Softmax 权重", "A.1": "自由能恒等式"}` |
| `clips` | 按需 | 从 PDF 自动裁图：`{"fig-1": [页码, x0, y0, x1, y1], "table-I": [...]}`（PyMuPDF 左上原点点坐标）；若手动放入 `images/fig-1.png` 则不要为该图写 `clips` |
| `references` | 按需 | 数字引文列表：`[{"page": 2, "text": "原文书目", "zh": "可选译注"}]`（原文版不填 `zh`）；作者-年份制可改用普通对照单元排版 |
| `extras` | 可选 | 讲解引用的外部链接映射：`{"source": ["https://...", "来源名称"]}`，在讲解中用 `@source` 引用 |

---

## 三、最小完整示例

### 1. 只读原文模式（`bilingual: false`）

章节行写 `# 标识 | 原文标题`（长标题可写 `# 标识 | 目录短题 | 原文标题`）。连续两行即两段原文，**不要**插入译文或占位行。

```text
# method | Method

:1 variance
Let $X$ take the values $-1$ and $1$ with equal probability.
The order of squaring and averaging changes the outcome.
=1 \mathbb{E}[X^2]=1,\qquad (\mathbb{E}[X])^2=0.

:2 comparison
*1 Comparison of the two operations
FIG. 1. Comparison of the two operations.
? 为什么先平方再平均与先平均再平方不同？
先平均时正负两项相消为零；先平方后两项都变成 $1$。
```

### 2. 中英对照 + 讲解模式（`bilingual: true`, `guide: true`）

章节行写 `# 标识 | 中文目录短题 | English Title | 可选中文全标题`。正文按“一行英文 + 一行中文”成对书写。

```text
# method | 方法 | Method | 方法与假设

:1 variance
Let $X$ take the values $-1$ and $1$ with equal probability.
设随机变量 $X$ 等概率取 $-1$ 和 $1$。
=1 \mathbb{E}[X^2]=1,\qquad (\mathbb{E}[X])^2=0.
The two operations do not commute.
这两种运算交换顺序后会得到不同结果。
? 为什么两种次序的结果相差 1？
平方前，正负两项正好抵消；平方后，两项都变成 $1$。
! 一步算出差值
$$ \mathbb{E}[X^2]-(\mathbb{E}[X])^2=1-0=1.
> 什么时候两者才相等？
差值正好等于方差；只有当 $X$ 几乎处处取同一个常数时方差才为零。

# references | 参考文献 | References

:2 refs
@references
```

---

## 四、交互算例（`examples.js`）与构建校验

- 仅写入经过你核验的小型交互代码，不执行论文附带的未知脚本：
  ```js
  window.examples = {
    square(host, math) {
      // math(tex, true) 可返回渲染好的独立公式 HTML
    }
  };
  ```
- `reader.py build` 需要 PyMuPDF 与 lxml；检测到 Chrome / Chromium / Edge 时会自动做真实无头 DOM 渲染检查并导出 A4 打印版 PDF。可通过环境变量 `READER_CHROME` 指定浏览器路径。
- 结构校验无法替代内容审校：译文准确度、图表裁切边界、符号一致性与完整覆盖仍需人工或逐章对照核查。
