# DebateForge 组件规范

五页共用 [Design Token](DESIGN_SYSTEM.md)。本页的 HTML 行号指 [原型源文件](DESIGN_SYSTEM.md#证据和取值口径)。页面决定栅格、区域次序和断点，组件决定内部结构、状态和可操作性。业务能力的启用条件见 [实现映射](IMPLEMENTATION_MAP.md)。

## 组件边界与现有契约

优先在现有业务组件内接入布局和样式。下列建议名称用于说明复用边界。只有当结构或交互确实共用时才提取组件。展示层以 Props 读取数据，通过 Emits 上报意图，页面或现有业务组件调用接口、持有状态并处理恢复。

| 现有组件 | Props 与 Emits | 复用边界 |
| --- | --- | --- |
| `App.vue` | 顶层持有认证、当前 hash、目标会话及创建中/待确认状态 | 承接顶部导航和页面框架。保留恢复登录、受保护入口、会话跳转和创建期间的导航约束 |
| `TopicsView` | Props `auth?`、`disabled?`。Emits `created(Debate)`、`creating(boolean)`、`uncertain(boolean)`、`open-history`、`back-to-debate` | 保留取辩题、选题、持方、训练模式、AI 流派、创建和待确认状态。选项卡只上报选择，不提交创建请求 |
| `HistoryView` | Props `auth?`、`pageSize?`（默认 20）、`disabled?`。Emits `select-debate(id, training?)`、`open-topics`、`back-to-debate` | 保留本人历史查询、分页、会话模式识别和异常恢复。供个人中心的历史区复用 |
| `FirstTurnPanel` / `TrainingPanel` | Props `auth`、`route`。Emits `new-practice`、`open-history` | 各自持有 V1 的轮次模型或训练赛的步骤模型。复用外壳、发言卡、编辑区和状态呈现，继续由各自状态对象处理提交、重试和进度 |
| `StrategyPanel` | Props `auth`、`detail: DebateDetail`、`disabled?` | 保留赛前策略的资格、读取、显式生成、轮询和带版本重试。完成内容为破题、论点及应对建议 |
| `SummaryPanel` | Props `summary: SummaryStatus`、`busy?`、`canRetry?`、`canStart?`。Emits `start`、`retry` | 按 `not_started / generating / failed / completed` 展示 V1 总结。完成时显示亮点、问题和建议。请求与写入由调用方负责 |
| `AuthForm` / `LoginForm` / `RegisterForm` | `AuthForm` 接收 `mode: 'login' \| 'register'`、`auth?`，发出 `authenticated(User)`、`registered(User)`、`switch-mode`。两个外层表单接收 `auth?`，转发各自身份事件及 `show-register` 或 `show-login` | 登录与注册共用字段、校验、提交与可见密码切换。保留认证恢复和错误反馈 |

源码见 [应用入口](../../frontend/src/App.vue)、[辩题](../../frontend/src/views/TopicsView.vue)、[历史](../../frontend/src/views/HistoryView.vue)、[V1 竞技场](../../frontend/src/components/debate/FirstTurnPanel.vue)、[训练赛](../../frontend/src/components/debate/TrainingPanel.vue)、[策略](../../frontend/src/components/debate/StrategyPanel.vue)、[总结](../../frontend/src/components/debate/SummaryPanel.vue)和[认证](../../frontend/src/components/auth/AuthForm.vue)。

## 公共控件

| 控件 | Props、Slots 与交互约定 | 原型外观 |
| --- | --- | --- |
| 页面框架和顶部导航 | 建议 `activeView`、`menuOpen`、可用入口及用户状态，发出 `navigate(view)`、`update:menuOpen`。用真实链接、按钮和 `aria-current` 等语义。激活页及移动菜单与可见内容同步 | 吸顶首行 56 px，`z-index: 30`，白底 90%，模糊 12 px。桌面选中项为白底墨字，移动选中项为 pro-light 底、pro 字。证据在第 173–256、2102–2133 行 |
| 按钮 / 图标按钮 | 复用 Arco `Button` 的 `disabled`、`loading`、`html-type` 等原有能力。主要、墨色、次要及纯图标按用途应用 Token。图标按钮具有可读名称，加载和禁用均拦截触发。表单中非提交按钮使用 `type="button"` | 变体、边框及尺寸取 [按钮规范](DESIGN_SYSTEM.md#按钮卡片和表单)。图标使用 [Lucide 图标约定](DESIGN_SYSTEM.md#图标规范) |
| 卡片和区标题 | 共用外壳可用标题、正文和操作插槽。仅布局外壳无点击行为。可选卡用有标签的单选或按钮，给出已选状态和可见焦点 | 主卡 surface、stone-200、圆角 16 px、shadow-sm。子卡按页规用 12 px 圆角及对应边框。标题与操作可换行 |
| 徽标、筛选与右栏标签 | 徽标以 `label`、语义和可选 `icon` 输入。筛选用受控 `modelValue`、`options` 和 `update:modelValue`。右栏只暴露当前 `activeTab` 和切换事件，提供可键盘操作的标签页语义 | 元信息以 11–12 px、6 px 或全圆角。复盘筛选为石灰底与墨色选中，`padding: 4px 10px`，圆角 8 px。右栏为三等列、容器与间隙 4 px，按钮 `padding: 8px`，圆角 8 px。选中底白、字墨、stone-200/80 边框。第 405–417、718–723、2135–2145、3270–3274 行 |
| 输入框、文本域、单选、选择器 | 传入 `modelValue`、标签、`disabled`、`readonly`、错误和说明，发出 `update:modelValue`。字段错误应可读并关联输入。保留表单原有的限制、Autocomplete 和真实校验。凭据规则见 [共享限制](../../frontend/src/shared/limits.ts) | 输入与焦点沿用表单 Token。普通字段横向 14 px、纵向 8 px。选中辩题卡用 pro 边框及 pro/20 的 2 px ring，具体控件用 [页面规范](PAGE_SPEC.md) 对应的样式 |
| 折叠 / 分页 | 折叠内容保持触发按钮及展开状态关联。分页接收 `page`、`pageSize`、`total`、`loading`、`disabled`，只发出请求页码意图，调用方决定边界和加载 | 原型的 `details` 用 `chevron-down` 和 180° 展开旋转。分页使用石灰边框次按钮、禁用透明度 40%、页码说明。原型历史和榜单是两套各 10 条的分页，真实历史使用 `HistoryView` 和服务端数据 |
| 空位与状态反馈 | 状态区域接收可读消息及父级提供的动作。区分加载、空列表、暂不可用、失败、结果待查和成功。待查优先呈现明确的查询入口；长任务与失败提示保留在所属区域。新增通用错误插画、骨架尺寸和这些状态的精确样式**待确认** | 原型常用石灰辅助文字和 12–14 px 文本，短暂反馈另见 [弹层与浮动反馈](#弹层与浮动反馈)。可先复用已核实的卡片、文字和次操作 Token |
| 图表外壳 | 可复用标题、图例和自适应图容器。数据、标签、单位和来源由调用方传入。同步给出简明文本值或等价数据视图 | 雷达高 288 px，趋势高 224 px。雷达我方与 AI 的色值为 pro/pro 16%、con/con 12%，两线宽 2 px。趋势图的曲线和圆点均为 pro，填充 pro 12%，圆点半径 4 px，曲线张力 0.35，纵轴网格使用趋势网格 Token。原型图例与数值仅用于相应数据源。第 670–672、863–866、3384–3425、4480–4512 行 |

## 竞技场和复盘的复用组件

| 建议组件 | Props 与 Emits | 视觉与状态约定 |
| --- | --- | --- |
| `DebateHeader` / `StageTrack` | 辩题全文、双方持方及流派标签，阶段显示项、当前项和服务端允许的动作。阶段项使用稳定 ID、名称及 `upcoming / current / completed` 状态 | 信息标签可折行，阶段条独立横向滚动。阶段胶囊圆角 8 px，内距 4 px 10 px，编号点 16 px。完成用 jade-light、jade 及 `check` 语义（原型为字符 `✓`），当前用 ink 底、白字，后续用 stone-50/400/200。第 2196–2225 行 |
| `SpeechList` / `SpeechCard` | 建议同一张发言卡接收 `messageId` 或临时键、`speaker: 'user' \| 'assistant' \| 'system'`、真实持方、轮次或阶段、原文、时间、`streaming` 和可选批注。列表管理独立滚动与消息定位，卡片只发出 `select-annotation(id)` 等意图 | 竞技场我方右对齐、pro-light/55 底和 red-200/70 边，AI 左对齐、con-light/50 底和 blue-200/70 边。颜色随发言者角色，文字显示真实持方。宽度上限 92%，640 px 起 86%。圆角 16 px，内距 14 px，640 px 起 16 px。系统提示用 stone-100/90、stone-200/80、12 px 正文和 16 px `gavel`。复盘用全宽圆角 12 px、双方浅底 30%、red-100 或 blue-100 的边框。第 2248–2287、3308–3321 行 |
| `DebateComposer` | 接受输入值、码点计数和上限、`busy`、`disabled`、`readonly`、可发送或恢复状态。发出编辑与 `submit` 意图。保留按钮、本地校验与同一提交锁 | 采用 [舞台编辑区](PAGE_SPEC.md#竞技场) 的 3 行输入及宽屏按钮高度。原型的发送快捷键是 `Ctrl/⌘+Enter`，若在复刻阶段接入，跳过 IME 组字并走同一表单提交入口。现有上限为 2000 Unicode 码点，空白、超限及状态锁继续生效。第 344–399、2978–2984、3751–3756 行 |
| `ArenaRail` | `activeTab: 'coach' \| 'clash' \| 'stream'`、可用的各面板内容和切换事件。模式、批注选择和进度读取由页面提供 | 标签置顶，内容独立滚动。教练区内为批注详情、策略折叠、索引。图谱与进度区各自接入经确认的数据。每页/每会话的默认标签及切换后滚动恢复细节**待确认**。第 404–529、2319–2406 行 |
| `AnnotationText` / `AnnotationInspector` | 正文接受原始 `content`、消息 ID 和已验证锚点。详情接受选中项、来源、核对状态与允许的操作。标记和批注列表发 `select-annotation`，详情发 `locate-annotation` 或 `locate-message`。内容由当前会话绑定 | 正文为 14 px、`leading-relaxed`。竞技场详情依次为类别和轮次、引用、诊断、建议，引用用 2 px gold 左边线。复盘引用用纸底、stone-200 边框、12 px 斜体正文和 12 px 内距。第 2248–2406、3245–3382 行 |
| `ResultStatus` / `SummaryPanel` | 保留 `SummaryPanel` 的生成状态及操作。完赛卡接收会话是否完成、查看已有复盘的操作 | 竞技场完赛卡为全宽墨色面板。复盘完成区沿用卡片和列表 Token。生成失败时保留已提交发言与可恢复的操作。得分、评级及来源差异见 [复盘映射](IMPLEMENTATION_MAP.md#深度复盘映射) |

## 长文本、批注和滚动

### 长文本与流式输出

1. 发言和实录用同一份已提交原文。竞技场按原型使用 `white-space: pre-wrap`。复盘原型的实录容器没有该类，Vue 使用同样的保留换行方式来保持段落和锚点可读。两处使用 `overflow-wrap: anywhere`、可收缩的子项和自然高度。完整发言、诊断和改写均可滚动阅读。禁止在正文截断后按显示字符串定位。
2. `SpeechList` 以服务端 ID 为已提交内容的 Vue `key`。临时流式卡使用独立且稳定的本地键，增量更新其文本节点。首个增量前显示等待状态，流中使用 `con` 色 `▍`，左距 2 px、0.8 s 闪烁。`done` 经过现有客户端校验后，以返回的正式内容或随后查询的正式记录接替预览，同一轮/步在列表中只出现一次。取消、断流和解析失败按现有状态查询恢复。发言状态可以播报，频繁增量文本避免反复播报。
3. 提交锁、草稿、结果待查询和版本重试由当前模式的状态对象提供。只读草稿仍可选择文本。失败后显示与该轮/步绑定的错误及真实可用操作。原型的模拟进度、百分比和临时文本不能推进赛况。

### 批注的样式、数据和定位

原型标记为圆角 4 px，内距 1 px 3 px，过渡 180 ms。各类型常态、悬停与激活色如下。下划线均 2 px，激活线均为实线。激活态底色为对应实色，文字为白色 600，内距 2 px 6 px，外圈宽 4 px，原型 `annoPulse` 为 1.1 s 一次。以下百分比为对应颜色的 alpha。证据在第 52–147、1921–1966 行。

| 原型类别 | 常态 / 悬停背景 | 常态线 / 激活线 | 激活外圈 | 标签底 / 字 / 边 |
| --- | --- | --- | --- | --- |
| `strength` 我方亮点 | jade 12% / 24% | jade 实线 / emerald-900 | jade 28% | jade-light / jade / teal-200 |
| `fallacy` 我方漏洞 | pro 12% / 24% | pro 虚线 / red-900 | pro 28% | pro-light / pro / red-200 |
| `evidence` 论据补强 | gold 16% / 28% | gold 点线 / amber-900 | gold 32% | gold-light / amber-800 / amber-200 |
| `ai_weakness` 敌方破绽 | violet-600 12% / 24% | violet-600 虚线 / violet-900 | violet-600 30% | violet-50 / violet-700 / violet-200 |
| `ai_threat` 敌方杀招 | con 12% / 24% | con 实线 / blue-900 | con 30% | con-light / con / blue-200 |

- 用 `message_id` 匹配已提交原文，以 `Array.from(content)` 按 Unicode 码点切取 `[start_cp, end_cp)`，并与 `quote` 逐字比较。用 `Intl.Segmenter` 的 `grapheme` 粒度核对两个端点，保持组合字符和连写表情完整。原文首尾可直接确认。内部边界无法确认、位置有歧义、引文失配或区间切中字素时，显示「原文待核对」，完整呈现已授权原文且跳过高亮。相同引文按已验证的坐标区分。原文与标记内容均用 Vue 文本插值。候选实现见 `9c3113b` 的 `frontend/src/debate/annotations.ts`。
- 完全重叠的区间合用一个入口，部分重叠按区间边界切出互不重叠的文本段，每段只画一层背景，交互中列出该段全部适用标签。正文保留每个字符，任一批注可由列表选中。多标签入口的主色及激活提示**待确认**。
- 产品 V2 四类标记沿用契约。`strength` 用淡绿底及实线，`possible_logic_gap` 用橙色波浪线，`insufficient_support` 用淡蓝底及虚线，`unclear_scope` 用紫色下划线。每类同时提供可读文字标签。以上是产品要求的语义，实际色值、对比度、激活线型及与原型五套标记的对应**待确认**。 [产品 PRD §5.3](../product/PRD.md#53-标记形式颜色--线型--文字标签q41)
- 同一批注从行内、卡底、索引或详情触发时共用选中 ID。竞技场选中可切到教练标签。原型复盘检查器从全量批注取值。Vue 示例沿用原型筛选时，检查器与高亮均以筛选后的批注为准。无匹配时显示空状态，发言保持完整。切源、切会话时清理已失效的选中项。正式赛后类型筛选**待确认**。
- 指定批注可让发言容器把原文滚到可见位置，再在用户明确触发的往返定位中管理目标焦点和返回焦点。定位用正式消息 ID 与区间，键盘可激活原文或卡底标签。优先滚动所属容器，只有目标区在屏外且用户主动定位时才滚动外层。原型用平滑居中，显式跳到消息时的 3 px pro/45 外圈停留 1400 ms。原型定位见第 2303–2317、2391–2423、3347–3382、3945–3950 行。
- 批注交互在桌面使用右侧栏、移动端使用折叠/下方检查区，关闭或切换时保持发言滚动位置稳定，点击批注索引或原文标记时双向平滑定位。

### 独立滚动表

| 容器 | 边界 | 负责的行为 |
| --- | --- | --- |
| 竞技场发言 `#debateFeed` | 520 px 上限，纵向溢出自行滚动 | 距底 `scrollHeight - scrollTop - clientHeight <= 64` 时跟随。追加前保存跟随状态，DOM 更新后才滚到该列表底部。阅读旧内容时固定阅读位置并显示回到底部按钮。主动定位旧发言时暂停跟随。点击回到底部恢复跟随 |
| 右栏当前标签 `#rail-coach / #rail-clash / #rail-stream` | 620 px 上限，标签条在内容滚动区外 | 限制当前标签内容区域高度，切换时隐藏非当前面板，键盘焦点留在可见面板或触发项 |
| 进度步骤 / 遥测日志 | 224 / 144 px 上限 | 两者各管自己的滚动位置。遥测数据属于演示能力，实际入口按 [竞技场映射](IMPLEMENTATION_MAP.md#竞技场映射) |
| `#roundStepper` | 横向溢出的阶段条 | 轨道内可滚动阅读所有阶段，主页面宽度不随阶段条扩张 |
| 复盘 `#reportTranscriptList` | 540 px 上限，右内距 4 px | 筛选或切批注时保留阅读位置，显式定位才移动列表。桌面检查器按页规吸顶，列表和检查器各自决定呈现 |

闪烁、入场和定位动画按系统减少动态效果设置降为静态反馈。保留 64 px 跟随判断、内容可达与选中语义。参考第 293–339、418–526、713–742、3687–3699 行。

## 其他页面的展示组件

| 页面 | 建议的复用层次 | Props、状态与视觉约定 |
| --- | --- | --- |
| 辩题与杯赛 | `TopicCard`、`ChoiceCard`、`TournamentStageCard` | 由父级传入稳定 ID、标题、说明、可选分类和 `selected / available / disabled`。选择卡发 `select(id)`，实际开赛发 `start(id)` 意图，按现有创建状态控制启用。阶段卡 12 px 内距，选手卡 14 px，辩题卡 16 px。所有卡片保留全文或可读详情。选题和开始可分别操作，真实入口的具体位置见页规待确认项。第 537–601、2992–3154 行 |
| 深度复盘 | `ReportOverview`、`JudgeCard`、`TranscriptList` | 页头接受可读的当前来源标识。数据卡接受当前来源的指标和单位。复用 `SpeechCard`、批注与 `SummaryPanel`。没有正式数据的图表和裁判动作仅在明确标记的预览数据源出现。第 604–744、3245–3426 行 |
| 思辨道场 | `QuizCard`、`TechniqueCard` | 预览题卡接收题干、选项、已选项及判定结果，点击选项立即判定并禁用选项。默认项用 surface 和 stone-200 边框，悬停改为 ink 边框。正确项用 jade-light 底和 jade 边框，错选项用 pro-light 底和 pro 边框，其余用 stone-50 底和 stone-100 边框。选项下方的正确反馈用 jade-light 底及 teal-200 边框，错误反馈用 pro-light 底及 red-200 边框。技法详情复用折叠与金色引用，首项默认展开。第 747–799、3556–3647 行 |
| 个人中心 | `ProfileIdentity`、`HistoryList`、`HistoryRow`、`LeaderboardPanel` | 真实身份取当前登录用户。行组件接收标题、持方、流派、模式、状态和进度，发 `open(id)`。历史适配加载、空、失败、完成和继续。榜单为独立折叠区及分页，只使用标明来源的排名数据。第 802–911、4403–4479、4808–4870 行 |

## 弹层与浮动反馈

原型弹层一律使用 16 px 视口外距、白底、16 px 圆角、1 px stone-200、shadow-xl、20 px 内距和 `z-index: 50`。遮罩是黑色 40% 或 45%。具体宽度按 [尺寸 Token](DESIGN_SYSTEM.md#间距尺寸和断点) 选取。以下外观可供已有流程采用，动作启用条件由 [实现映射](IMPLEMENTATION_MAP.md) 确定。

| 原型弹层 | 最大宽 / 高 | 内容组织 |
| --- | --- | --- |
| 确认生成框架、发布 | 384 / 448 px，原型无高度阈值 | 标题、说明、确认操作。遮罩 40% |
| 登录/注册、资料编辑 | 448 px，原型无高度阈值 | 共用标签、字段、页内状态和确认。遮罩 45% |
| 自定义辩题、自定义对手、自定义裁判 | 512 px，原型无高度阈值 | 内容和操作上下排列。辩题遮罩 40%，另两项 45% |
| 模型配置 | 576 px / 90vh | 单独滚动的配置内容，遮罩 45% |
| 社区复盘、公开档案 | 672 px / 85vh、86vh | 内部纵向排列及内容滚动，遮罩 45% |

- 弹层可用受控 `open`、标题、busy 和内容/操作插槽，发出关闭意图。复用现有表单校验。实际启用时确保键盘进入、可见焦点、关闭后合理归还焦点及小屏内容完整可达。具体的焦点/背景滚动锁及遮罩、Esc 关闭策略**待确认**，原型无统一规则。尺寸依据见第 916–1309 行。
- Toast 原型位于右下 20 px，垂直间距 8 px。默认、失败、成功分别为 ink、pro、jade 底，白字，圆角 12 px，12 px、500，内距 10 px 14 px，shadow-lg。2600 ms 后触发 300 ms 淡出。一般提示可用 `role="status"`，需即时处理的失败在相应区域有明确文字及已支持的操作。第 912、1873–1894 行。
