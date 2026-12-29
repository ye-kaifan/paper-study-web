window.paper = {
  "id": "softmax-temperature",
  "version": "v1",
  "sha256": "89756e742be2956d1e45201acccd37df763dfd122b6d8b40595a99f146b84f39",
  "bilingual": true,
  "field": "统计物理与机器学习",
  "topic": "温度缩放与注意力",
  "title": "Temperature Scaling in Softmax Attention: Free-Energy Bounds and Gradient Saturation",
  "translation": "Softmax 注意力中的温度缩放：自由能上界与梯度饱和",
  "authors": [
    "Paper Study Web contributors"
  ],
  "journal": "Original Demo Note",
  "doi": "",
  "arxiv": "",
  "sourceLabel": "原创示例 · v1",
  "sourceUrl": "",
  "license": "MIT",
  "scope": "",
  "equationNames": {
    "1": "温度缩放 Softmax 权重",
    "2": "自由能与 Log-Sum-Exp 夹逼上界",
    "3": "Softmax 精确雅可比矩阵",
    "A.1": "自由能–熵恒等式"
  },
  "clips": {
    "fig-1": [
      1,
      49,
      499,
      546,
      731
    ],
    "table-I": [
      2,
      49,
      107,
      546,
      237
    ]
  },
  "references": [
    {
      "page": 1,
      "text": "E. T. Jaynes, Information Theory and Statistical Mechanics, Physical Review 106, 620–630 (1957).",
      "zh": "最大熵原理与统计力学玻尔兹曼分布的经典文献。"
    },
    {
      "page": 2,
      "text": "A. Vaswani et al., Attention Is All You Need, Advances in Neural Information Processing Systems 30 (2017).",
      "zh": "提出 Transformer 与缩放点积注意力 $1/\\sqrt{d_k}$ 的奠基论文。"
    },
    {
      "page": 2,
      "text": "Paper Study Web contributors, Companion Figure & Verification Script, examples/make_demo.py (2026).",
      "zh": "本示例底本 PDF、双面板示意图与数值检验的生成脚本。"
    }
  ],
  "guide": true,
  "body": "# abstract | 摘要 | Abstract | 摘要\n\n:1 overview\nSoftmax attention assigns weights to candidate scores through a single scalar temperature $\\tau$. Viewed as a Boltzmann distribution, softmax minimizes an exact free energy that smoothly bounds the hard maximum. We derive the tight log-sum-exp sandwich bound, compute the exact Jacobian sensitivity, and show why both overly sharp (low-$\\tau$) and overly flat (high-$\\tau$) attention suffer from vanishing gradients.\nSoftmax 注意力通过单一标量温度 $\\tau$ 为候选得分分配权重。从玻尔兹曼分布的视角看，Softmax 极小化一个精确的自由能泛函，并给出硬最大值的光滑上界。本文推导紧致的 Log-Sum-Exp 夹逼不等式，计算精确的雅可比灵敏度，并说明为何过于尖锐（低温）与过于平坦（高温）的注意力都会陷入梯度消失。\n? 这篇 2 页短文想回答什么核心问题？\n调小温度 $\\tau$ 会让注意力更集中在最高分项上，直觉上“区分度更高”；但训练中把温度调得太低反而容易学不动。全文用统计物理的自由能和精确导数，把「聚焦程度」与「梯度大小」之间的定量权衡一次讲透。\n\n# free-energy | 自由能与上界 | I. Free-Energy Formulation and Bounds | 一、自由能表述与紧上界\n\n:1 setup\nGiven a vector of $K$ candidate logits $z=(z_1,\\dots,z_K)$ and a temperature $\\tau>0$, the scaled softmax attention distribution assigns probability weight $p_i(\\tau)$ to entry $i$ according to the Boltzmann law [1]:\n给定 $K$ 个候选得分（logit）向量 $z=(z_1,\\dots,z_K)$ 以及温度 $\\tau>0$，温度缩放后的 Softmax 注意力按玻尔兹曼分布 [1] 为第 $i$ 项分配概率权重 $p_i(\\tau)$：\n=1 p_i(\\tau)=\\frac{e^{z_i/\\tau}}{\\sum_{j=1}^K e^{z_j/\\tau}},\\qquad i=1,\\dots,K.\n? 温度 $\\tau$ 在统计物理和注意力机制里分别起什么作用？\n在统计物理里，若把 $-z_i$ 看作第 $i$ 个态的能量，式 (1) 就是温度为 $\\tau$ 时的正则系综权重。$\\tau$ 越小，系统越偏向最低能量态（也就是最大得分项）；$\\tau$ 越大，热涨落越强，所有候选态越趋于均匀。\n举个能手算的例子：取 $z=(2,1,0)$。当 $\\tau=1$ 时，三项权重约 $(0.67,\\,0.24,\\,0.09)$；若把温度压到 $\\tau=0.2$，指数比值拉大 5 倍，第一项直接占到 $99.3\\%$，几乎退化成 one-hot 选择。\n\n:1 bound\nDefine the associated free energy $F_\\tau(z)=-\\tau\\ln\\sum_{j=1}^K e^{z_j/\\tau}$. Negating $F_\\tau(z)$ produces the scaled log-sum-exp operator, which tightly sandwiches the hard maximum score $\\max_i z_i$:\n定义相应的自由能 $F_\\tau(z)=-\\tau\\ln\\sum_{j=1}^K e^{z_j/\\tau}$。对其取负号即得到带温度的 Log-Sum-Exp 算子，它把硬最大值 $\\max_i z_i$ 严密地夹在上下界之间：\n=2 \\max_i z_i \\;\\le\\; -F_\\tau(z) \\;\\le\\; \\max_i z_i + \\tau\\ln K.\nAs $\\tau$ approaches zero, the upper error $\\tau\\ln K$ vanishes and $-F_\\tau(z)$ recovers the hard maximum. At finite $\\tau$, the gap $-F_\\tau(z)-\\max_i z_i$ measures how strongly competing scores share attention mass.\n当 $\\tau$ 趋于零时，上界误差 $\\tau\\ln K$ 消失，$-F_\\tau(z)$ 退化为硬最大值。在有限温度下，差值 $-F_\\tau(z)-\\max_i z_i$ 直接刻画次优得分分摊了多少注意力权重。\n? 为什么 Log-Sum-Exp 恰好夹在 $\\max_i z_i$ 和 $\\max_i z_i+\\tau\\ln K$ 之间？\n把最大值 $m=\\max_i z_i$ 提出来，就能一眼看穿上下界。因为每一项 $z_j-m\\le 0$，所以 $e^{(z_j-m)/\\tau}\\in(0,1]$，其中至少有一项恰好等于 $1$。\n! 一步推出式 (2)\n$$ \\begin{aligned}-F_\\tau(z)&=m+\\tau\\ln\\sum_{j=1}^K e^{(z_j-m)/\\tau}\\\\&\\in\\big[m+\\tau\\ln 1,\\;m+\\tau\\ln K\\big]\\\\&=\\big[m,\\;m+\\tau\\ln K\\big].\\end{aligned}\n以 $z=(2,1,0)$、$\\tau=1$ 为例：$m=2$，$\\ln 3\\approx 1.10$，而 $-F_1=\\ln(e^2+e^1+1)\\approx 2.41$，稳稳落在 $[2.00,\\,3.10]$ 内。\n> 等号什么时候分别取到？\n左端等号只在极限 $\\tau\\to 0^+$ 时逼近；右端等号在所有得分完全相等（$z_1=\\dots=z_K$）时精确取到，此时注意力完全均匀。\n\n# regimes | 温区与图表 | II. Attention Regimes and Sensitivity Geometry | 二、注意力温区与灵敏度几何\n\n:1 plot\n*1 温度变化下的权重分布、归一化熵与梯度灵敏度\nFIG. 1. Softmax attention geometry for logits $z=(2,1,0)$ as a function of temperature $\\tau$. (a) Attention weights $p_1, p_2, p_3$ and normalized Shannon entropy $H(\\tau)/\\ln 3$ across the low-, transition-, and high-$\\tau$ regimes from Eq. (1) [1]. (b) Self-sensitivity $\\partial p_1/\\partial z_1$ from Eq. (3) peaks inside the transition band and collapses toward zero in both the saturated low-$\\tau$ and flattened high-$\\tau$ limits [3].\n图 1. 得分 $z=(2,1,0)$ 下 Softmax 注意力随温度 $\\tau$ 变化的几何特征。(a) 由式 (1) 给出的注意力权重 $p_1, p_2, p_3$ 及归一化香农熵 $H(\\tau)/\\ln 3$ 在低温、过渡与高温三个区间的变化 [1]；(b) 由式 (3) 给出的自灵敏度 $\\partial p_1/\\partial z_1$ 在过渡温区内达到峰值，而在低温饱和与高温平坦两端均趋近于零 [3]。\n? 为什么温度太低或太高，注意力梯度都会变小？\n看右面板 (b) 的橙色曲线：横轴是温度 $\\tau$，纵轴是最高分项的梯度灵敏度 $\\partial p_1/\\partial z_1$。曲线并非单调，而是在 $\\tau^*\\approx 0.67$ 处鼓起一个明显的峰。\n拖动下方滑块，把 $\\tau$ 分别调到 $0.20$（低温饱和）、$0.65$（灵敏峰值附近）和 $2.50$（高温均匀），直接对比柱状权重、归一化熵与梯度的变化：\n@temperature\n\n:2 table\n~I 三个温度区间的定量行为对比\nTABLE I. Quantitative summary of the three temperature regimes for $K$ scores with top-two logit gap $\\Delta=z_{(1)}-z_{(2)}$. Staying near $\\tau\\sim\\Delta$ preserves ranked selectivity without collapsing gradients [2].\n表 I. 当 $K$ 个得分的前两名间距为 $\\Delta=z_{(1)}-z_{(2)}$ 时，三个温度区间的定量行为汇总。将温度保持在 $\\tau\\sim\\Delta$ 附近，既能保留排序区分度，又能避免梯度坍塌 [2]。\n? 这张表和 Transformer 的缩放因子 $1/\\sqrt{d_k}$ 有什么关系？\n若查询向量 $q$ 和键向量 $k$ 的各分量近似独立、方差为 $1$，点积 $q\\cdot k$ 的典型涨落量级是 $\\sqrt{d_k}$，意味着未缩放时前两名得分间距 $\\Delta$ 会随维度按 $\\sqrt{d_k}$ 膨胀——等价于把有效温度压低到 $\\tau_{\\mathrm{eff}}\\sim 1/\\sqrt{d_k}$，直接掉进表 I 第一行的低温饱和区。\n除以 $\\sqrt{d_k}$ [2] 正是把 $\\Delta/\\tau$ 拉回 $\\mathcal O(1)$ 的过渡温区（表 I 第二行），让权重仍有排序区分度，同时梯度维持在峰值附近。\n\n# gradient | 梯度与饱和陷阱 | III. Exact Jacobian and the Saturation Trap | 三、精确雅可比与梯度饱和陷阱\n\n:2 jacobian\nDifferentiating Eq. (1) with respect to the raw scores yields the exact softmax Jacobian, whose entries scale inversely with $\\tau$ and quadratically with the mixing probabilities:\n将式 (1) 对原始得分求偏导，可得精确的 Softmax 雅可比矩阵，其元素既反比于温度 $\\tau$，又与概率混合因子成二次关系：\n=3 \\frac{\\partial p_i}{\\partial z_j}=\\frac{1}{\\tau}\\,p_i(\\delta_{ij}-p_j).\nBecause $1/\\tau$ grows as $\\tau$ decreases while $p_1(1-p_1)$ decays exponentially as $e^{-\\Delta/\\tau}$, the diagonal sensitivity $\\partial p_1/\\partial z_1$ is strictly non-monotonic. Its peak occurs when $\\tau$ is comparable to the logit gap $\\Delta$. In scaled dot-product attention, dividing query-key inner products by $\\sqrt{d_k}$ keeps typical gaps $\\Delta$ of order unity so that gradients remain in the sensitive transition band rather than saturating [2].\n当 $\\tau$ 减小时，$1/\\tau$ 仅按幂律增长，而 $p_1(1-p_1)$ 却按 $e^{-\\Delta/\\tau}$ 指数衰减，因此对角灵敏度 $\\partial p_1/\\partial z_1$ 严格非单调，其峰值出现在 $\\tau$ 与得分间距 $\\Delta$ 相当之处。在缩放点积注意力中，将查询与键的内积除以 $\\sqrt{d_k}$，正是为了让典型间距 $\\Delta$ 维持在量级 $1$，使梯度停留在灵敏过渡带而不陷入饱和 [2]。\n? 为什么梯度不是温度越低越大？\n表面看式 (3) 前面有个 $1/\\tau$，似乎 $\\tau\\to 0$ 时导数会发散；但括号里的 $p_1(1-p_1)$ 衰减得快得多。\n! 比较两项的竞争速度\n$$ \\frac{\\partial p_1}{\\partial z_1}=\\frac{p_1(1-p_1)}{\\tau}\\;\\approx\\;\\frac{e^{-\\Delta/\\tau}}{\\tau}\\xrightarrow{\\;\\tau\\to 0^+\\;}0.\n指数压制永远战胜幂律放大。另一方面，当 $\\tau\\to\\infty$ 时，$p_1\\to 1/K$ 为有限常数，于是 $\\partial p_1/\\partial z_1\\approx\\frac{K-1}{K^2\\tau}\\to 0$。两头归零、中间必有极大值。\n> 如果维度 $d_k$ 扩大 4 倍却忘记除以 $\\sqrt{d_k}$，会发生什么？\n得分的典型间距 $\\Delta$ 会扩大约 $2$ 倍，等效温度减半。对于原来刚好处于 $\\tau\\approx 0.65$ 峰值的 token，等效温度跌到 $0.32$ 后，自灵敏度会立刻腰斩；若维度继续增大，梯度按指数塌缩，注意力权重几乎锁死在初始化的胜出项上。\n\n:2 stability\nIn practice, subtracting $m=\\max_j z_j$ before exponentiating leaves Eq. (1) and Eq. (3) unchanged while preventing floating-point overflow at small $\\tau$. Together, Eqs. (2)–(3) explain both numerical stability and why temperature tuning trades sharpness directly against optimization responsiveness.\n工程实现中，在取指数前先减去 $m=\\max_j z_j$，不会改变式 (1) 和式 (3) 的任何结果，却能避免低温下的浮点溢出。式 (2) 与式 (3) 共同说明了数值稳定性的来源，也揭示了温度调节本质上是在「聚焦锐度」与「优化响应度」之间做权衡。\n\n# appendix | 附录 | Appendix: Free-Energy–Entropy Identity | 附录：自由能与熵的恒等式\n\n:2 entropy-proof\nDifferentiating $F_\\tau(z)=-\\tau\\ln Z$ with respect to $\\tau$, where $Z=\\sum_{j=1}^K e^{z_j/\\tau}$, connects the temperature slope of the free energy directly to the Shannon entropy $H(p_\\tau)=-\\sum_{i=1}^K p_i\\ln p_i$:\n将 $F_\\tau(z)=-\\tau\\ln Z$（其中 $Z=\\sum_{j=1}^K e^{z_j/\\tau}$）对温度 $\\tau$ 求导，可以把自由能随温度的变化率直接与香农熵 $H(p_\\tau)=-\\sum_{i=1}^K p_i\\ln p_i$ 联系起来：\n=A.1 -\\frac{\\partial F_\\tau(z)}{\\partial\\tau}=\\ln Z-\\frac{1}{\\tau}\\sum_{i=1}^K p_i z_i=H(p_\\tau)\\ge 0.\nSince $H(p_\\tau)\\ge 0$, the soft maximum $-F_\\tau(z)$ increases monotonically with $\\tau$. Its slope equals the exact uncertainty of the attention weights, linking thermodynamic free energy to attention dispersion [1].\n由于 $H(p_\\tau)\\ge 0$，光滑最大值 $-F_\\tau(z)$ 随温度 $\\tau$ 严格单调递增，其斜率恰好等于注意力权重的香农熵，从而把热力学自由能与注意力的分散程度精确对应起来 [1]。\n? 怎么从 $\\ln Z-\\frac{1}{\\tau}\\sum_i p_i z_i$ 一眼看出它就是香农熵？\n由式 (1) 取对数立刻有 $\\ln p_i = z_i/\\tau - \\ln Z$，两边乘以 $-p_i$ 并对 $i$ 求和：\n! 整理求和项\n$$ H(p_\\tau)=-\\sum_{i=1}^K p_i\\left(\\frac{z_i}{\\tau}-\\ln Z\\right)=\\ln Z\\sum_{i=1}^K p_i-\\frac{1}{\\tau}\\sum_{i=1}^K p_i z_i=\\ln Z-\\frac{1}{\\tau}\\sum_{i=1}^K p_i z_i.\n这也顺便提示了本网页的打印功能：默认导出 A4 对照 PDF 时会省略本附录，在右上角「Aa」阅读设置里勾选「导出时包含附录」即可一并导出。\n\n# references | 参考文献 | References | 参考文献\n\n:2 refs\n@references",
  "generated": {
    "fig-1": "9acebd313968268fcb229e1a814acfd5e16e0cd8a9754a0b9123ed478b4285cc",
    "table-I": "824e2d62de101b3eed74b4df435defc0af6d6e03f0f047f597b9c382bdb11990"
  }
};
