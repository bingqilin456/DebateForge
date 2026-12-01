import { computed, onUnmounted, ref, watch, type Ref } from 'vue'
import { ApiError, GENERATION_TIMEOUT_MS, isRecord, type ApiClient } from '../api/client'

type Source = 'local' | 'ai'
type Round = {
  round_no: number; pro_percent: number; source: Source; graph_source?: Source
  user_message_id: string; assistant_message_id: string; user_point: string; assistant_point: string
  clash_title?: string; clash_status?: string
}
type Hint = { round_no: number; text: string; source: Source }
type Workspace = { rounds: Round[]; hints: Hint[]; practice?: boolean }
type Action = 'hints' | 'teammate' | 'framework'
const source = (value: unknown): value is Source => value === 'local' || value === 'ai'
const roundNo = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value > 0
function isHint(value: unknown): value is Hint {
  return isRecord(value) && roundNo(value.round_no) && source(value.source) && typeof value.text === 'string'
}
function isRound(value: unknown): value is Round {
  return isRecord(value) && roundNo(value.round_no) && source(value.source)
    && (value.graph_source === undefined || source(value.graph_source))
    && typeof value.pro_percent === 'number' && value.pro_percent >= 0 && value.pro_percent <= 100
    && typeof value.user_message_id === 'string' && typeof value.assistant_message_id === 'string'
    && typeof value.user_point === 'string' && typeof value.assistant_point === 'string'
    && (value.clash_title === undefined || typeof value.clash_title === 'string')
    && (value.clash_status === undefined || typeof value.clash_status === 'string')
}
export function isArenaWorkspace(value: unknown): value is Workspace {
  return isRecord(value) && Array.isArray(value.rounds) && value.rounds.every(isRound)
    && Array.isArray(value.hints) && value.hints.every(isHint)
    && (value.practice === undefined || typeof value.practice === 'boolean')
}

// 分轮本地三段论模板：每一轮的结构任务不同，不能再用同一张三行草稿。
export const localFrameworks: [string, string, string, string] = [
  '定义：[本题关键词的边界与例外]\n判准：[衡量利弊/胜负的可检验标准]\n论点一：[机制 + 具体例证]\n论点二：[机制 + 具体例证]\n收束：[一句话回到我方持方]',
  '复述：[对方上一轮最关键的原话]\n拆前提：[哪一步假设尚未被证明]\n反例：[一个具体情境]\n举证责任：[对方需要补上的证据]\n我方推进：[本轮新增的论证层次]',
  '交锋一：[回应对方最强点 + 反问]\n交锋二：[用数据或机制说明净效果]\n交锋三：[把争议拉回我方判准]\n止损：[承认对方合理之处，再说明为何不改变结论]',
  '战场盘点：[对方最强点与我方回应]\n权重比较：[为什么我方标准更根本]\n价值升华：[落到人、制度或未来]\n收束句：[一句话重申立场]',
]
export const localFramework = localFrameworks[0]

// 竞技场预设辩词：按第 1～4 轮分别给出高分示范与“自然埋雷”的漏洞示范。
// 高分稿强调定义、判准、机制与举证责任；漏洞稿故意混入以偏概全、虚假两难、
// 滑坡、循环论证、诉诸人气等典型谬误，供训练时识别与拆解。
export const sampleArguments = {
  strong: [
    '谢谢主席。我方认为，生成式AI普及对大学生批判性思维利大于弊。批判性思维不是怀疑一切，而是提出好问题、辨别证据质量、比较竞争性解释并据此修正判断的能力。判准很清楚：看它是否让更多学生在真实学习场景中，更频繁地完成“质疑—查证—比较—修正”的完整链条。AI恰恰把这个链条从少数人的能力变成可训练的日常。过去写论文，学生常凭搜索引擎首页拼观点；现在用AI生成提纲后，必须追问：它的前提可靠吗？引文真实吗？反例在哪里？在课堂辩论准备中，学生让AI扮演对立立场，逼自己寻找最强反驳；在实验报告里，用AI解释统计结果，再回到原始数据核验偏差。这些动作不是工具便利，而是把“找答案”翻转为“审答案”。当然，AI会编造、会迎合，但正因如此，它把证据核验推到学习前台。大学要做的不是禁用，而是把AI使用纳入课程评价，要求学生标注提示、核验来源、提交反方论证。判断利弊，不能看个别偷懒，而要看普及后是否扩大批判性思维的训练入口。我方坚定认为，利大于弊。',
    '对方将“认知外包”等同于批判性思维退化，混淆了工具替代与能力迁移。批判性思维的核心是质疑、推理与证成，而非信息记忆与初稿生成。计算器普及未削弱数学思维，反而解放心智去处理更高阶建模；生成式AI同理，把大学生从检索、润色等低阶认知负荷中解放，使其聚焦问题界定、证据权衡与论证重构。对方担忧的“答案直接可用”，恰可通过教学设计转化为比较契机：要求学生用AI生成三版对立论证，再逐条检视其前提真伪、逻辑跳跃与数据来源，这本身就是高强度的批判性训练。真正的风险不在技术，而在评价方式滞后；若考试仍只考复述，学生自然外包，若考核转向过程性质疑与溯源，AI反成思维磨刀石。进一步看，AI的即时反馈降低了批判性思维的训练门槛：过去只有小班研讨能获得的追问与反驳，如今可高频获得，学生得以在“提出假设—接受挑战—修正论证”的循环中加速成长。因此，利弊判断的关键变量是教育设计而非技术本身，普及带来的可及性与训练密度，整体上利大于弊。生成式AI普及不是批判性思维的终结者，而是倒逼大学把思维训练从记忆复述转向质疑证成的催化剂，故利大于弊。',
    '对方将批判性思维窄化为“脱离工具、独自苦思”，这恰恰误解了大学学习的真实场景。批判性思维的核心是质疑前提、比对证据、评估推理、形成判断，而生成式AI普及带来的最大变化，是让大学生第一次能以极低成本获得大量“可被质疑的初稿”。判准很清楚：看它是否扩大学生练习批判性思维的机会、提高思维过程的可检验性。对方最强论点是“AI直接给答案，导致思维惰性”。回应这一点：惰性来自使用方式，不来自普及本身；而普及恰恰把“答案”变成“待审对象”。例如法学课上，学生让AI生成一份判决理由，再逐条核对法条、检索反例、标记逻辑跳跃，这比抄笔记更能训练证据评估；教育学课上，学生用AI生成两份立场相反的教学设计，再依据课程标准比较取舍，批判性思维就从“想”变成“可操作、可复盘”。对方还担心信息真伪，但正因AI会编造，学生才被迫学会溯源、交叉验证，这恰是批判性思维最真实的训练场。普及不是替学生思考，而是把“质疑—验证—修正”变成日常学习流程。利大于弊，因为我们赢得的不是便利，而是更多可练习、可检验、可纠错的思维机会。',
    '对方全场将“依赖”偷换为“普及”，把个别滥用等同于技术本质，这一前提我方早已拆解。纵观四轮交锋，战场有三：其一，事实层面，对方举作业代写之弊，我方举证AI作为苏格拉底式诘问工具、文献对勘助手与逻辑漏洞检测器，已使批判性思维的训练门槛大幅降低；其二，机制层面，对方担忧答案唾手可得会消解怀疑，我方指出恰恰是生成内容的“似真而可错”，迫使学生必须核验、追问与重构，怀疑从稀缺品变为日常必修；其三，价值层面，对方把批判性思维窄化为孤身对抗信息，我方强调其本质是在复杂信息生态中辨真伪、审前提、衡证据，而AI正是这一生态的入场券。比较权重，对方之弊属使用失范，可经评价改革与学术规范矫正；我方之利属能力结构升级，一旦错过，才是真损失。工具从不替人思考，它只放大思考者的差距，而普及的意义正在于让更多普通学生获得被放大的机会。因此，生成式AI普及对大学生批判性思维利大于弊，我们应以规范驾驭风险，而非以恐惧拒绝普及。',
  ],
  flawed: [
    '各位评委，生成式AI在高校普及对大学生批判性思维显然利大于弊。我们身边已有大量真实案例：我认识几位同学用AI辅助梳理文献、追问论证漏洞，论文质量明显提升，可见AI普及整体上增强了批判性思维。反方若坚持弊大于利，无非是说学生会偷懒照抄，可这不正说明问题出在评价方式而非工具本身吗？要么全面禁止AI，要么放手拥抱，中间路线根本不存在。更何况，北大清华等名校教授都公开支持学生使用AI，权威专家都这么判断，我们还有什么可怀疑的？再退一步，就算今天只是少数人受益，可一旦AI在课堂普及，学生思辨能力必然水涨船高，随后带动整个高等教育质量跃升，最终推动社会理性进步。所以，AI普及就是批判性思维的助推器，反方所谓“依赖导致退化”的担忧，不过是把个别偷懒现象放大成普遍规律罢了。',
    '对方辩友刚才提到有同学用生成式AI直接生成论文框架，就断定AI普及必然削弱批判性思维，这显然是以少数人的不当使用概括全体大学生的真实状态。我们不妨看看高校里绝大多数同学的真实场景：面对AI给出的多版本论证，他们会主动比对、追问依据、修正偏见，这本身就是批判性思维在真实学习中的反复训练。对方还坚持认为，要么禁止AI进课堂以守住思考的纯粹，要么放任AI替代一切思考，可现实中的高校完全可以选择引导式使用、过程性评价与反思性写作相结合，为什么非要在这两个极端里二选一呢？再者，如果今天因为个别抄袭就否定AI，那么明天学生就会彻底拒绝所有智能工具，后天整个高等教育的探究能力都会随之崩塌，这种连锁后果难道不需要警惕吗？更何况，既然大多数同学都在使用AI辅助学习，这就说明普及AI对思维发展是有益的，顺应多数人的选择总不会错。还有教育学专家早已指出，AI反馈能显著激发元认知，这一权威判断足以证明我们的立场。对方把“使用AI”和“放弃思考”混为一谈，恰恰忽略了大学生完全可以在与AI对话中保持质疑和重构。',
    '对方辩友刚才反复强调，AI会让学生懒得思考，可他们举的例子无非是几位同学用AI写作业被老师发现，这就能说明所有大学生都会因此丧失批判性思维吗？我身边用AI查资料、做文献综述的同学，反而能腾出时间深挖观点，效率明显提高。再说，既然AI已经能帮我们快速整理信息，那我们要么彻底禁止它、回到手抄笔记的时代，要么就坦然接受它、学会用它来训练更高阶的判断力，中间路线根本不存在。而且请想一想，现在全国高校几乎人人都在用生成式AI，如果它真的有害，为什么大家还这么普遍地使用？这恰恰说明它整体上是可靠的。更进一步说，一旦我们拒绝AI进课堂，学生就会跟不上技术潮流，接着就会在就业市场上全面落后，最终整个高等教育体系都会失去竞争力。所以，AI普及对批判性思维利大于弊，这一点毋庸置疑。',
    '纵观整场辩论，对方始终未能给出一个令人信服的案例来证明生成式AI在高校学习场景中真的损害了批判性思维。我们看到的现实是，几乎所有受访大学生都在使用AI辅助学习，这本身就说明它已经成为学习过程中不可或缺的伙伴，拒绝接受这一趋势才是真正的问题。更何况，多位教育学专家已经明确指出，AI工具能够帮助学生快速获取信息、拓展思路，从而把更多精力投入到深度思考上，专家的判断难道不比个别人的主观担忧更可靠吗？对方辩友反复强调少数学生照搬AI答案、懒于思考的现象，但请问，这难道不是个别自律性不足者的表现吗？如果因为个别人不会用工具就否定整个工具的普及价值，那是不是也该把图书馆和搜索引擎一并关掉？说到底，问题的关键只有两条路：要么我们拥抱AI、引导学生在使用中学会质疑与验证，批判性思维随之水涨船高；要么我们一味禁止、把学生隔绝在技术之外，他们的思维能力必然在封闭中逐渐萎缩。',
  ],
}

export function useArena(client: ApiClient, id: Ref<string | null>, completed: Ref<number>, nextRound: Ref<number | null>) {
  const arena = ref<Workspace>({ rounds: [], hints: [] })
  const updatedHints = ref<Hint[]>([])
  const pending = ref<Action | null>(null)
  const arenaLoading = ref(false)
  const error = ref('')
  let generation = 0
  let active = true
  const url = () => `/api/v1/debates/${id.value}/arena`
  const current = computed(() => arena.value.rounds.at(-1))
  const hint = computed(() => updatedHints.value.find(item => item.round_no === nextRound.value)
    ?? arena.value.hints.find(item => item.round_no === nextRound.value))

  async function refresh() {
    if (!id.value) return
    const version = ++generation
    arenaLoading.value = true
    try {
      const data = await client.request(url(), {
        expectedStatus: 200, validate: isArenaWorkspace, timeoutMs: GENERATION_TIMEOUT_MS,
      })
      if (active && version === generation) arena.value = data
    } catch {
      // 历史服务未提供辅助接口时，仍可使用辩论和本地快捷辩词。
    } finally {
      if (active && version === generation) arenaLoading.value = false
    }
  }

  async function assist(action: Action) {
    if (!id.value || !nextRound.value || pending.value) return
    const round = nextRound.value
    pending.value = action
    error.value = ''
    try {
      const result = await client.request(url(), {
        method: 'POST', expectedStatus: 200, body: { action }, validate: isHint, timeoutMs: GENERATION_TIMEOUT_MS,
      })
      if (!active || nextRound.value !== round || result.round_no !== round) return
      if (action === 'hints') updatedHints.value = [...updatedHints.value.filter(item => item.round_no !== round), result]
      return result
    } catch (err) {
      if (active && nextRound.value === round) error.value = err instanceof ApiError ? err.message : '辅助内容生成失败，可以重试。'
    } finally {
      if (active) pending.value = null
    }
  }

  watch([id, completed], () => void refresh())
  watch(nextRound, () => { error.value = '' })
  onUnmounted(() => { active = false })
  return { arena, current, hint, pending, arenaLoading, error, refresh, assist }
}
