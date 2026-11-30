# DebateForge 设计系统

本规范适用于竞技场、辩题与杯赛、深度复盘、思辨道场、个人中心。页面消费同一套 Token。布局看 [页面规范](PAGE_SPEC.md)，组件状态看 [组件规范](COMPONENT_SPEC.md)，可接入的数据和动作看 [实现映射](IMPLEMENTATION_MAP.md)。

## 证据和取值口径

- **原型**指本次读取的附件 `siyige_v2_complete_bundle/frontend/siyige_debate_studio.html`。仓库内预期路径 `docs/ui-reference/siyige_debate_studio.html` 当前缺失。附件共 5,278 行，SHA-256 为 `0692F413B2692FB0A0365DF05EF4075576B5B6FF18DB72C402E1AEB54213A637`。下文的 HTML 行号均指该文件。
- **原型取值**来自 HTML、内联 CSS 和实际改写类名的脚本。实用类按原型引用的 Tailwind CSS **3.4.17** 解析。下文 rem 换算按根字号 16 px，写 CSS 时保留 rem 语义。源文件中未指定的浏览器字体与控件实际外观按运行环境决定。
- **实现约束**标明为接入 Vue、兼容长文本、保护可访问性或保留现有流程所需的做法。**待确认**项没有已批准的精确样式。后续实现者不得自行补作原型规则。
- CSS 变量名属于本规范的实现命名。共用样式从一个主题入口读取，业务组件只引用 Token。透明度保留在对应变体上，避免把半透明颜色换成只适合纸底的混合色。Media Query 使用下表固定阈值，原生 CSS 的 `var()` 不写入 `@media` 条件。

Tailwind 取值依据见 [v3.4.17 默认主题](https://github.com/tailwindlabs/tailwindcss/blob/v3.4.17/stubs/config.full.js) 和 [v3.4.17 调色板](https://github.com/tailwindlabs/tailwindcss/blob/v3.4.17/src/public/colors.js)。

## 颜色 Token

| Token | 值 | 用途 |
| --- | --- | --- |
| `--df-paper` / `--df-surface` | `#F7F6F2` / `#FFFFFF` | 页面纸底 / 卡片、输入、弹层底色 |
| `--df-ink` / `--df-muted` | `#18181B` / `#64748B` | 标题、正文和墨色按钮 / 原型声明的 muted。常见辅助文字依实际类名用 stone-500 或 stone-600 |
| `--df-pro` / `--df-pro-light` | `#C93B2B` / `#FDF2F0` | 正方语义、主操作、警示 / 对应浅面 |
| `--df-con` / `--df-con-light` | `#1D4ED8` / `#EFF6FF` | 反方语义、AI 侧强调、流式光标 / 对应浅面 |
| `--df-gold` / `--df-gold-light` | `#B48A3E` / `#FEF9EC` | 杯赛、奖励、锦囊和证据 / 对应浅面 |
| `--df-jade` / `--df-jade-light` | `#0F766E` / `#F0FDFA` | 完成、正确和亮点 / 对应浅面 |
| `--df-black` | `#000000` | 弹层遮罩和深色阴影 |
| `--df-scroll-thumb` / `--df-scroll-thumb-hover` | `#D6D3CD` / `#A8A29E` | 滚动条拇指 / 悬停 |
| `--df-trend-grid` | `#F1F0EC` | ELO 趋势图网格，雷达网格使用 stone-200 |

下面的辅助色同样来自原型，Token 命名为 `--df-<色族>-<档位>`。用途按页面和组件表选取。

| 色族 | 原型使用的档位和值 |
| --- | --- |
| stone | 50 `#FAFAF9`、100 `#F5F5F4`、200 `#E7E5E4`、300 `#D6D3D1`、400 `#A8A29E`、500 `#78716C`、600 `#57534E`、700 `#44403C`、800 `#292524`、900 `#1C1917` |
| red | 100 `#FEE2E2`、200 `#FECACA`、400 `#F87171`、700 `#B91C1C`、900 `#7F1D1D` |
| blue | 100 `#DBEAFE`、200 `#BFDBFE`、400 `#60A5FA`、700 `#1D4ED8`、900 `#1E3A8A` |
| amber | 100 `#FEF3C7`、200 `#FDE68A`、300 `#FCD34D`、400 `#FBBF24`、500 `#F59E0B`、600 `#D97706`、700 `#B45309`、800 `#92400E`、900 `#78350F`、950 `#451A03` |
| teal | 100 `#CCFBF1`、200 `#99F6E4`、800 `#115E59`、900 `#134E4A`、950 `#042F2E` |
| violet | 50 `#F5F3FF`、200 `#DDD6FE`、600 `#7C3AED`、700 `#6D28D9`、900 `#4C1D95` |
| emerald | 50 `#ECFDF5`、100 `#D1FAE5`、200 `#A7F3D0`、300 `#6EE7B7`、500 `#10B981`、800 `#065F46`，亮点选中下划线另用 `#064E3B` |
| sky / indigo | sky-300 `#7DD3FC`、indigo-700 `#4338CA` |

**原型中的用法。** 一级卡片底色为 surface，边框 stone-200（竞技场主要卡片用 90%）。弱分隔线为 stone-100。输入边框用 stone-300。标签、元信息与说明按各自类名用 stone-400～700。文中 `proLight/55` 一类写法表示该 Token 以 55% alpha 合成。气势条按红到 red-400、蓝到 blue-400 渐变，背景 con 20%。原型颜色配置见第 11–32 行，组件透明度见 [组件规范](COMPONENT_SPEC.md)。

## 字体 Token

| Token | 原型值 | 使用场景 |
| --- | --- | --- |
| `--df-font-body` | `Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif` | body 实际继承栈，UI 正文、控制项 |
| `--df-font-sans` | `Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif` | 原型 Tailwind `fontFamily.sans` 配置，保留与 body 声明的区别 |
| `--df-font-serif` | `"Noto Serif SC", "Songti SC", "STSong", Georgia, serif` | 品牌印章、页标题、辩题标题、比分和技法话术 |
| `--df-font-mono` | `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` | 计时、发言时间、技术进度、历史比分 |

| 尺度 | 字号 / 默认行高（px） | 典型位置 |
| --- | --- | --- |
| `--df-text-xs` / `--df-text-sm` | 12 / 16、14 / 20 | 标签/按钮/说明、正文/表单/卡片小标题 |
| `--df-text-base` / `--df-text-lg` | 16 / 24、18 / 28 | 辩题卡标题、竞技场窄屏标题、弹层标题、局部数据 |
| `--df-text-xl` / `--df-text-2xl` / `--df-text-3xl` | 20 / 28、24 / 32、30 / 36 | 竞技场宽屏标题、其余页标题和局部比分、主比分 |
| `--df-text-9` / `--df-text-10` / `--df-text-11` | 9 / 10 / 11，行高继承或随显式 `leading-*` | 角标、时间、图例与次要元信息 |
| `--df-leading-tight` / `--df-leading-snug` / `--df-leading-relaxed` | 1.25 / 1.375 / 1.625 | 品牌、标题、长文；14 px 正文配 relaxed 时为 22.75 px |
| `--df-weight-normal` / `--df-weight-medium` / `--df-weight-semibold` / `--df-weight-bold` | 400 / 500 / 600 / 700 | 正文 / 紧凑按钮 / 标签和主操作 / 标题和主要数据 |

原型无字体文件加载。`tracking-tight`、`tracking-wide`、`tracking-wider` 分别为 −0.025em、0.025em、0.05em，只用于原型已声明的品牌及标签等位置。正文保留中文换行，完整发言的处理见 [长文本、批注和滚动](COMPONENT_SPEC.md#长文本批注和滚动)。

## 间距、尺寸和断点

- 间距变量 `--df-space-<像素值>` 对应原型常用的 2、4、6、8、10、12、14、16、20、24、28 px。例：`gap-1.5` 为 6 px，`p-3.5` 为 14 px，`space-y-5` 为 20 px。功能区间距用 16 / 20 / 24 px，控件与标签内部多用 4 / 6 / 8 px。
- 横向区域按 `minmax(0, 1fr)` 构造等宽轨道。12 列模式按跨度分配列，列间距按各页表，竞技场使用 `repeat(12, minmax(0, 1fr))` 配 `span 8`、`span 4` 与 16 px gap。子项允许收缩，长标题、选中标签和发言不能扩大轨道。

| 语义 Token | 原型值 | 来源 |
| --- | --- | --- |
| `--df-shell-max`、`--df-header-height` | 1280 px、56 px | 第 174–175、256 行 |
| `--df-gutter` | 手机 16 px，640 px 起 24 px | 第 175、256 行。主内容上下 padding 同步变化 |
| `--df-arena-stage-min`、`--df-feed-max`、`--df-rail-max` | 560 / 520 / 620 px | 第 320、338、418–477 行 |
| `--df-progress-max`、`--df-telemetry-max` | 224 / 144 px | 第 486、524 行 |
| `--df-transcript-max`、`--df-inspector-top` | 540 / 80 px | 第 726、732 行。检查器偏移只在 `lg` 起生效 |
| `--df-chart-radar-height`、`--df-chart-trend-height` | 288 / 224 px | 第 670、864 行 |
| `--df-composer-action-height` | 640 px 起 86 px，窄屏用内容高度 | 第 367–380 行 |
| `--df-dialog-sm/md/lg/xl/2xl` | 384 / 448 / 512 / 576 / 672 px | 第 916–1309 行，按弹层用途选择，宽度同时受视口限制 |

| 断点 | 最小视口宽 | 公共变化 |
| --- | --- | --- |
| 基础 | 未加前缀 | 小屏菜单、单列主布局。局部格子的例外见各页 |
| `sm` | 640 px | 主内容边距切换为 24 px。品牌显示 DebateForge，部分表头与编辑区转横排 |
| `md` | 768 px | 桌面导航替代移动菜单，部分子卡与列表增列 |
| `lg` | 1024 px | 各页主 12 列布局生效，竞技场 8:4，ELO 徽标在原型可见 |
| `xl` | 1280 px | 容器达到上限，原型显示品牌副标题和示例快捷按钮 |

**实现约束。** 使用相同的断点值和 DOM 顺序。可交互区在窄屏保持可达，独立滚动区域按 [页面规范](PAGE_SPEC.md) 分开。极窄屏顶栏溢出时的收纳优先级、最小验收视口和小屏批注呈现形态均**待确认**。保持原型纵向堆叠为已有依据。

## 圆角、边框与阴影

| 项目 | 值 | 对应原型 |
| --- | --- | --- |
| `--df-radius-sm`、`--df-radius-base`、`--df-radius-md`、`--df-radius-lg` | 2 / 4 / 6 / 8 px | `rounded-sm` / `rounded` / `rounded-md` / `rounded-lg`。标记、进度、紧凑按钮 |
| `--df-radius-xl`、`--df-radius-2xl`、`--df-radius-pill` | 12 / 16 / 9999 px | 小卡与输入、外层卡与弹层、胶囊。滚动条拇指的独立圆角为 999 px |
| `--df-border-width`、`--df-annotation-underline` | 1 / 2 px | 常规边框及分隔线 / 行内批注下划线 |
| `--df-shadow-sm` | `0 1px 2px 0 rgb(0 0 0 / 0.05)` | 外层卡、主按钮、桌面导航选中项 |
| `--df-shadow-md` | `0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)` | 辩题悬停、回到底部按钮 |
| `--df-shadow-lg` | `0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)` | Toast |
| `--df-shadow-xl` | `0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)` | 弹层 |
| `--df-shadow-inner` | `inset 0 2px 4px 0 rgb(0 0 0 / 0.05)` | 气势条底槽 |
| `--df-z-local` / `--df-z-header` / `--df-z-overlay` | 10 / 30 / 50 | 回到底部 / 顶栏 / 弹层和 Toast |

原型顶栏 backdrop blur 为 12 px，背景为白色 90%。遮罩按对应弹层为黑色 40% 或 45%。`shadow-xs`、`shadow-2xs` 和 `backdrop-blur-xs` 在该版本的默认主题没有定义，HTML 也无扩展定义。仅出现这些类的节点按其已生效的边框、背景等规则呈现。

## 按钮、卡片和表单

| 变体 | 默认 / 悬停 | 尺寸规则 |
| --- | --- | --- |
| 主操作 | pro 白字 / red-700，适用时 shadow-sm | 主要卡片按钮 12 px、600，圆角 12 px。竞技场发送 14 px、500，padding 10 px 20 px |
| 墨色操作 | ink 白字 / stone-800 | 默认用于历史打开、示例或导出这类已有对应的动作，圆角 8 或 12 px 由页面指定 |
| 次操作 | surface、stone-200 边框、stone-700 文字 / stone-50 | 行内按钮常用 12 px，横向 12–14 px、纵向 6–8 px |
| 图标按钮 | 透明、stone-500/600 / stone-100 底 | 顶栏常用 p-2、8 px 圆角。弹层关闭用 p-1.5。图标名字和标签见下文 |
| 外层卡 | surface、1 px stone-200、16 px 圆角、shadow-sm | 竞技场常用 padding 16 px。复盘、道场和个人中心常用 20 px。子卡常用 12 px 圆角、12–14 px padding |
| 表单 | surface、stone-300 1 px、ink、stone-400 占位 | 主输入 14 px、圆角 12 px、水平 padding 14 px。普通表单垂直 8 px，辩词 10 px，覆层工具与计数的底部余量 28 px |
| 聚焦 | 输入边框 pro，原型带 ring 的输入使用 2 px、pro 30% | 原型另有仅改边框的输入。键盘状态仍需可见，统一的全局 `focus-visible` 细节**待确认** |

## 图标规范

原型加载 Lucide `0.460.0`。以 `data-lucide` 中的图标名为图形依据，常见尺寸为 12、14、16、20 px。图标随文字继承颜色，原型显式标色的位置使用相应 Token。品牌「弈」为衬线字符置于 32 px 方形印章，圆角 8 px。舞台状态圆点为 8 px，图例色片为 10 × 6 px。主导航示例为 `swords`、`compass`、`file-bar-chart-2`、`shield-alert`、`user-circle-2`，右栏为 `bot`、`git-branch`、`activity`。附文图标设为装饰，纯图标按钮提供可读名称，按状态变换图标的操作同步读出准确名称。Vue 图标接入方式与依赖选择**待确认**。

## 交互状态与动效

| 状态 | 原型细节 | Vue 实现约束 |
| --- | --- | --- |
| 选中 | 导航白底墨字。移动菜单 pro-light 底、pro 字。筛选深墨底白字。卡片 pro 描边，按类型用 1 或 2 px pro 20% ring | 使用真实选中状态与可读标签。Tab、单选和折叠使用对应语义 |
| 禁用 | 发送按钮 stone-300 底、`not-allowed`，历史分页禁用 40% opacity | 同时禁用事件入口。加载、服务端进行中、失败及结果待查询按组件状态单独呈现 |
| 流式 | 蓝色 `▍`，左距 2 px，0.8 s 两步循环闪烁。发言最终态移除光标 | 光标只出现在临时文本。取消、失败和恢复状态沿用已接入的业务提示 |
| 反馈 | Toast 白字，默认 ink、错误 pro、成功 jade。右下 20 px，间距 8 px，停留 2600 ms，300 ms 淡出 | 关键失败及恢复入口保留在相关区域。一般状态可读，连续增量避免逐字播报 |
| 展开与入场 | `fade-in` 为 250 ms ease-out，Y 轴 6 px 到 0。折叠箭头旋转 180°。气势条 700 ms ease-out | 展开同步 DOM 可见性与无障碍状态。尊重系统减少动态效果的设置，静态标识保留 |
| 滚动反馈 | WebKit 滚动条宽高 6 px、透明轨道。距发言列表底部 ≤64 px 自动跟随 | 独立容器自己负责跟随与定位。其他浏览器的滚动条细节**待确认** |
| 批注 | 4 px 圆角、padding 1 px 3 px、180 ms ease。激活时 padding 2 px 6 px、白字 600，脉冲 1.1 s ease-out 一次 | 状态共享、语义、色值及重叠降级见 [批注组件](COMPONENT_SPEC.md#批注的样式数据和定位) |

原型未统一规定弹层焦点恢复、遮罩点击、手持设备安全区、最低点击热区、键盘与减少动画时的精确视觉样式。上述具体视觉参数标为**待确认**。实现应保留可见焦点、正常键盘操作和现有校验行为，具体复刻偏差在对应批次验收中记录。
