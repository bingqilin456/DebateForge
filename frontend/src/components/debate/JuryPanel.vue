<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button, Modal } from '@arco-design/web-vue'
import { ApiError, type ApiClient } from '../../api/client'
import { createJuryApi, type Judge, type JuryModel, type SeatChoice, type Verdict } from '../../api/jury'
import { formatDebateCopy } from '../../utils/debateCopy'
import { parseJudgeCommentary } from '../../utils/jurySummary'
import ArenaIcon from './ArenaIcon.vue'

const props = defineProps<{
  client?: ApiClient
  debateId?: string
  practice?: boolean
  /** 仅当本局含 fake 演示回复时限制为本地演示裁判；普通练手局不限制模型。 */
  restrictDemo?: boolean
  compact?: boolean
  readOnly?: boolean
  previewVerdict?: Verdict
  userStance?: 'pro' | 'con'
}>()
const emit = defineEmits<{ settled: []; verdict: [value: Verdict] }>()
const api = computed(() => props.client && props.debateId ? createJuryApi(props.client, props.debateId) : null)
const outcomes = { win: '我方胜出', loss: 'AI 胜出', draw: '平局' }
const seatDimensions = [
  { short: '逻辑', full: '逻辑严密性' },
  { short: '论据', full: '论据充分度' },
  { short: '反击', full: '临场反击力' },
  { short: '价值', full: '价值升华' },
  { short: '表达', full: '表达感染力' },
] as const
const judges = ref<Judge[]>([])
const models = ref<JuryModel[]>([])
const choices = ref<SeatChoice[]>([])
const verdict = ref<Verdict>(props.previewVerdict ?? { status: 'not_started', seats: [] })
const name = ref('')
const role = ref('')
const publish = ref(false)
const confirmPublish = ref<string>()
const confirmDelete = ref<string>()
const busy = ref(false)
const notice = ref('')
const customOpen = ref(false)
const nameCount = computed(() => [...name.value].length)
const roleCount = computed(() => [...role.value].length)
const modelOpen = ref<string | null>(null)
const expandedSeats = ref<Record<string, boolean>>({})
const judgePage = ref(1)
const JUDGES_PER_PAGE = 6
let active = true

const canEdit = computed(() => !props.readOnly && verdict.value.status === 'not_started')
const availableModels = computed(() => props.restrictDemo ? models.value.filter(model => model.id === 'demo') : models.value)
const selectedJudgeIds = computed(() => {
  const ids = verdict.value.seats.length ? verdict.value.seats.map(seat => seat.judge_id) : choices.value.map(choice => choice.judge_id)
  return [...new Set(ids)]
})
const selectedCount = computed(() => Math.min(selectedJudgeIds.value.length, 3))
const ownedCustomJudges = computed(() => judges.value.filter(judge => judge.owned && !judge.official))
const officialJudges = computed(() => judges.value.filter(judge => judge.official))
const otherJudges = computed(() => judges.value.filter(judge => !judge.official))
const judgePageCount = computed(() => Math.max(1, Math.ceil(otherJudges.value.length / JUDGES_PER_PAGE)))
const pagedOtherJudges = computed(() => {
  const start = (judgePage.value - 1) * JUDGES_PER_PAGE
  return otherJudges.value.slice(start, start + JUDGES_PER_PAGE)
})
const voteBadge = computed(() => {
  const completed = verdict.value.seats.filter(seat => seat.status === 'completed' && seat.user && seat.assistant)
  if (completed.length) {
    const wins = completed.filter(seat => total(seat.user!) > total(seat.assistant!)).length
    const losses = completed.filter(seat => total(seat.user!) < total(seat.assistant!)).length
    const draws = completed.length - wins - losses
    const label = wins > losses ? '我方胜出' : losses > wins ? 'AI 胜出' : '平票'
    return draws && wins === losses ? `${wins} : ${losses} ${label}` : `${wins} : ${losses} ${label}`
  }
  if (verdict.value.score) return outcomes[verdict.value.score.outcome]
  return verdict.value.status === 'generating' ? '分票中' : '等待分票'
})
const seatCards = computed(() => {
  if (verdict.value.seats.length) {
    return verdict.value.seats.map(seat => {
      const judge = judges.value.find(item => item.id === seat.judge_id)
      const reason = formatDebateCopy(seat.reason ?? '', props.userStance ?? 'pro')
      const userAvg = seat.user?.length ? average(seat.user) : null
      const assistantAvg = seat.assistant?.length ? average(seat.assistant) : null
      const outcome: 'win' | 'loss' | 'draw' | null = userAvg !== null && assistantAvg !== null
        ? (total(seat.user!) > total(seat.assistant!) ? 'win' : total(seat.user!) < total(seat.assistant!) ? 'loss' : 'draw')
        : null
      return {
        key: seat.id,
        seat,
        judgeId: seat.judge_id,
        judgeName: seat.judge_name || judge?.name || 'AI 评委',
        judgeRole: judge?.role ?? '',
        official: judge?.official ?? false,
        publicJudge: judge?.public ?? true,
        modelAlias: seat.model_alias,
        modelId: seat.model_id,
        sourceType: seat.source === 'ai' ? 'ai' as const : 'local' as const,
        status: seat.status,
        reason,
        commentary: parseJudgeCommentary(reason),
        user: seat.user,
        assistant: seat.assistant,
        userAvg,
        assistantAvg,
        outcome,
      }
    })
  }
  return choices.value.map((choice, index) => {
    const judge = judges.value.find(item => item.id === choice.judge_id)
    const model = models.value.find(item => item.id === choice.model_id)
    return {
      key: choice.judge_id,
      seat: undefined,
      judgeId: choice.judge_id,
      judgeName: judge?.name ?? `第 ${index + 1} 席`,
      judgeRole: judge?.role ?? '',
      official: judge?.official ?? false,
      publicJudge: judge?.public ?? true,
      modelAlias: model?.alias ?? (choice.model_id === 'demo' ? '演示裁判' : '个人模型'),
      modelId: choice.model_id,
      sourceType: model?.source ?? (choice.model_id === 'demo' ? 'local' as const : 'ai' as const),
      status: 'pending',
      reason: '',
      commentary: parseJudgeCommentary(''),
      user: undefined,
      assistant: undefined,
      userAvg: null,
      assistantAvg: null,
      outcome: null,
    }
  })
})

function total(points: number[]) {
  return points.reduce((sum, value) => sum + value, 0)
}

function average(points: number[]) {
  return points.length ? total(points) / points.length : 0
}

function formatAvg(value: number) {
  return value.toFixed(1)
}

function formatDiff(userAvg: number, assistantAvg: number) {
  const diff = Number((userAvg - assistantAvg).toFixed(1))
  if (diff > 0) return `我方 +${diff.toFixed(1)}`
  if (diff < 0) return `AI +${Math.abs(diff).toFixed(1)}`
  return '持平'
}

function seatOutcomeLabel(outcome: 'win' | 'loss' | 'draw') {
  if (outcome === 'win') return '判我方胜'
  if (outcome === 'loss') return '判 AI 胜'
  return '判平局'
}

function isExpanded(key: string) {
  return Boolean(expandedSeats.value[key])
}

function toggleExpand(key: string) {
  expandedSeats.value = {
    ...expandedSeats.value,
    [key]: !expandedSeats.value[key],
  }
}

async function work(action: () => Promise<void>) {
  if (busy.value || props.readOnly) return
  busy.value = true
  notice.value = ''
  try { await action() }
  catch (error) {
    notice.value = error instanceof ApiError ? error.message : '裁判操作未完成，请稍后重试。'
  }
  finally { busy.value = false }
}

function refresh() {
  if (!api.value) return
  return work(async () => {
    const [panel, options, result] = await Promise.allSettled([api.value!.catalog(), api.value!.models(), api.value!.verdict()])
    if (!active) return
    if (result.status === 'fulfilled') applyVerdict(result.value)
    if (panel.status === 'rejected') throw panel.reason
    if (options.status === 'rejected') throw options.reason
    if (result.status === 'rejected') throw result.reason
    judges.value = panel.value.items
    models.value = options.value.items
    choices.value = choices.value.filter(choice => judges.value.some(judge => judge.id === choice.judge_id))
    for (const choice of choices.value) {
      if (!availableModels.value.some(model => model.id === choice.model_id)) choice.model_id = 'demo'
    }
  })
}

function toggle(judge: Judge) {
  if (!canEdit.value) return
  if (choices.value.some(choice => choice.judge_id === judge.id)) {
    choices.value = choices.value.filter(choice => choice.judge_id !== judge.id)
    return
  }
  if (choices.value.length >= 3) {
    notice.value = '裁判席最多 3 位，先取消一位再邀请新的评委。'
    return
  }
  notice.value = ''
  choices.value.push({ judge_id: judge.id, model_id: availableModels.value[0]?.id ?? 'demo' })
}

function isSelected(judgeId: string) {
  return selectedJudgeIds.value.includes(judgeId)
}

function openCustomJudge() {
  notice.value = ''
  confirmPublish.value = undefined
  confirmDelete.value = undefined
  customOpen.value = true
}

function closeCustomJudge() {
  if (busy.value) return
  confirmPublish.value = undefined
  confirmDelete.value = undefined
  customOpen.value = false
}

function createJudge() {
  if (!name.value.trim() || !role.value.trim() || !api.value) return
  return work(async () => {
    const created = await api.value!.add(name.value.trim(), role.value.trim())
    judges.value.push(created)
    if (publish.value) {
      const saved = await api.value!.visibility(created, true)
      judges.value = judges.value.map(item => item.id === saved.id ? saved : item)
    }
    if (canEdit.value && choices.value.length < 3) choices.value.push({ judge_id: created.id, model_id: availableModels.value[0]?.id ?? 'demo' })
    name.value = ''
    role.value = ''
    publish.value = false
    customOpen.value = false
  })
}

function changeVisibility(judge: Judge, visible: boolean) {
  if (!api.value) return
  return work(async () => {
    const saved = await api.value!.visibility(judge, visible)
    judges.value = judges.value.map(item => item.id === saved.id ? saved : item)
    confirmPublish.value = undefined
    confirmDelete.value = undefined
  })
}

function requestDeleteJudge(judge: Judge) {
  confirmPublish.value = undefined
  confirmDelete.value = judge.id
}

function deleteJudge(judge: Judge) {
  if (!api.value) return
  return work(async () => {
    await api.value!.remove(judge)
    judges.value = judges.value.filter(item => item.id !== judge.id)
    choices.value = choices.value.filter(choice => choice.judge_id !== judge.id)
    if (confirmPublish.value === judge.id) confirmPublish.value = undefined
    confirmDelete.value = undefined
  })
}

function send() {
  if (!api.value) return
  return work(async () => { applyVerdict(await api.value!.judge(choices.value)) })
}

function retry(seat: string) {
  if (!api.value) return
  return work(async () => { applyVerdict(await api.value!.retry(seat)) })
}

function chooseModel(judgeId: string, modelId: string) {
  const choice = choices.value.find(item => item.judge_id === judgeId)
  if (choice) choice.model_id = modelId
  modelOpen.value = null
}

function goJudgePage(page: number) {
  judgePage.value = Math.min(judgePageCount.value, Math.max(1, page))
}

function closeModelMenu(event: FocusEvent) {
  const current = event.currentTarget as HTMLElement | null
  const next = event.relatedTarget as Node | null
  if (!next || !current?.contains(next)) modelOpen.value = null
}

function applyVerdict(value: Verdict) {
  if (!active || props.readOnly) return
  if (value.elo_delta != null && verdict.value.elo_delta == null) emit('settled')
  verdict.value = value
  emit('verdict', value)
}

function statusLabel(status: string) {
  if (status === 'completed') return '已评阅'
  if (status === 'failed') return '本席失败'
  if (status === 'generating') return '评阅中'
  return '待评阅'
}

watch(() => props.previewVerdict, value => {
  if (value && props.readOnly) {
    verdict.value = value
    if (!judges.value.length) {
      judges.value = value.seats.map(seat => ({
        id: seat.judge_id, name: seat.judge_name, role: '示例评审视角', public: true, owned: false, official: true,
      }))
    }
    if (!models.value.length) {
      models.value = [...new Map(value.seats.map(seat => [seat.model_id, {
        id: seat.model_id, alias: seat.model_alias, source: seat.source === 'ai' ? 'ai' as const : 'local' as const,
      }])).values()]
    }
  }
}, { immediate: true, deep: true })

watch(() => otherJudges.value.length, () => { judgePage.value = 1 })
watch(judgePageCount, max => { if (judgePage.value > max) judgePage.value = max })

onMounted(() => { if (!props.readOnly) void refresh() })
onBeforeUnmount(() => { active = false })
</script>

<template>
  <section class="jury" :class="{ 'jury-report': compact }" aria-label="AI 裁判团" :aria-busy="busy" data-report-judge>
    <header class="jury-header">
      <div class="jury-title-block">
        <h3>
          <ArenaIcon name="scale" :size="16" />
          {{ compact ? 'AI 裁判团分票与多视角评议' : 'AI 裁判团' }}
          <span class="vote-badge" data-jury-vote>{{ voteBadge }}</span>
        </h3>
        <p>{{ compact ? '支持单 Key 三视角评委，也可用多个模型别名组建跨模型裁判团' : '选择 1–3 位评委，为每一席指定模型或本地演示' }}</p>
      </div>
      <div class="jury-actions">
        <button v-if="verdict.status === 'generating' && !readOnly" type="button" class="jury-action judge-gold" :disabled="busy" @click="refresh">
          <ArenaIcon name="refresh-cw" :size="13" />刷新进度
        </button>
        <button type="button" class="jury-action judge-gold" :disabled="busy || readOnly" @click="openCustomJudge">
          <ArenaIcon name="plus-circle" :size="13" />自定义 AI 裁判风格
        </button>
        <button type="button" class="jury-action judge-primary" :disabled="busy || readOnly || !canEdit || !choices.length" @click="send">
          <ArenaIcon name="gavel" :size="13" />调用 AI 裁判团裁决
        </button>
      </div>
    </header>

    <p v-if="notice" class="jury-notice" role="alert">{{ notice }}</p>
    <p v-if="practice && !restrictDemo" class="jury-practice-note" data-jury-practice>
      <ArenaIcon name="scale" :size="13" />
      当前为练手局：可调用真实 AI 裁判团生成五维评分与评语，但不计入正式 ELO。
    </p>
    <p v-else-if="restrictDemo" class="jury-practice-note is-demo" data-jury-demo-only>
      本局包含演示兜底回复，裁判席仅可使用本地演示裁判。
    </p>

    <section class="judge-pool" aria-label="选择上场评委">
      <div class="pool-heading">
        <span>选择上场评委 · 最多 3 位</span>
        <strong>已选 {{ selectedCount }} / 3</strong>
      </div>
      <div v-if="officialJudges.length" class="judge-group">
        <span class="judge-group-label">官方裁判</span>
        <div class="judge-chips">
          <button
            v-for="judge in officialJudges"
            :key="judge.id"
            type="button"
            class="judge-chip"
            :class="{ selected: isSelected(judge.id) }"
            :disabled="busy || !canEdit"
            :aria-pressed="isSelected(judge.id)"
            :title="judge.name"
            data-judge-chip
            @click="toggle(judge)"
          >
            <span class="judge-name">{{ judge.name }}</span>
            <span class="judge-origin">官方</span>
          </button>
        </div>
      </div>
      <div v-if="otherJudges.length" class="judge-group">
        <span class="judge-group-label">公开与自定义裁判</span>
        <div class="judge-chips">
          <button
            v-for="judge in pagedOtherJudges"
            :key="judge.id"
            type="button"
            class="judge-chip"
            :class="{ selected: isSelected(judge.id) }"
            :disabled="busy || !canEdit"
            :aria-pressed="isSelected(judge.id)"
            :title="judge.name"
            data-judge-chip
            @click="toggle(judge)"
          >
            <span class="judge-name">{{ judge.name }}</span>
            <span class="judge-origin">{{ judge.public ? '公开' : '私密' }}</span>
          </button>
        </div>
      </div>
      <span v-if="!judges.length" class="pool-empty">正在读取裁判池…</span>
      <nav v-if="otherJudges.length > JUDGES_PER_PAGE" class="judge-pagination" aria-label="裁判池分页">
        <button type="button" :disabled="judgePage <= 1" @click="goJudgePage(judgePage - 1)">上一页</button>
        <button
          v-for="page in judgePageCount"
          :key="page"
          type="button"
          :class="{ active: page === judgePage }"
          :aria-current="page === judgePage ? 'page' : undefined"
          @click="goJudgePage(page)"
        >{{ page }}</button>
        <button type="button" :disabled="judgePage >= judgePageCount" @click="goJudgePage(judgePage + 1)">下一页</button>
      </nav>
    </section>

    <div class="seat-grid">
      <article v-for="card in seatCards" :key="card.key" class="seat-card" :class="`is-${card.status}`" data-jury-seat>
        <header class="seat-card-head">
          <div class="seat-identity">
            <div class="seat-title-line">
              <strong :title="card.judgeName">{{ card.judgeName }}</strong>
              <span class="seat-origin-pill">{{ card.official ? '官方' : card.publicJudge ? '公开' : '私密' }}</span>
            </div>
            <span class="seat-meta" :title="card.judgeRole || (card.official ? '官方评审视角' : '自定义评审视角')">
              {{ card.judgeRole || (card.official ? '官方评审视角' : '自定义评审视角') }}
            </span>
          </div>
          <span class="seat-state">{{ statusLabel(card.status) }}</span>
        </header>

        <div v-if="canEdit && card.seat === undefined" class="model-picker" :class="{ open: modelOpen === card.judgeId }" @focusout="closeModelMenu" @keydown.esc="modelOpen = null">
          <button type="button" class="model-trigger" :data-jury-model-trigger="card.judgeId" :disabled="busy" @click="modelOpen = modelOpen === card.judgeId ? null : card.judgeId">
            <span class="model-trigger-name">
              <ArenaIcon name="cpu" :size="13" />
              <span>{{ card.modelAlias }}</span>
            </span>
            <span class="model-trigger-right">
              <small>{{ card.sourceType === 'ai' ? '个人模型' : '演示评分' }}</small>
              <ArenaIcon name="chevron-down" :size="14" />
            </span>
          </button>
          <div v-if="modelOpen === card.judgeId" class="model-menu" role="listbox" aria-label="选择模型">
            <button v-for="model in availableModels" :key="model.id" type="button" role="option" :aria-selected="model.id === card.modelId" :class="{ active: model.id === card.modelId }" @click="chooseModel(card.judgeId, model.id)">
              {{ model.alias }}
              <small>{{ model.source === 'ai' ? '个人模型' : '演示裁判' }}</small>
            </button>
          </div>
        </div>
        <div v-else class="seat-model-bar" data-seat-model-bar>
          <span class="seat-model-info">
            <ArenaIcon name="cpu" :size="12" />
            <strong :title="card.modelAlias">{{ card.modelAlias }}</strong>
            <span class="seat-model-source">{{ card.sourceType === 'ai' ? '个人模型' : '演示评分' }}</span>
          </span>
          <span v-if="card.outcome" class="seat-outcome-pill" :class="`is-${card.outcome}`" data-seat-outcome>
            {{ seatOutcomeLabel(card.outcome) }}
          </span>
        </div>

        <div v-if="card.user && card.assistant && card.userAvg !== null && card.assistantAvg !== null" class="seat-scoreboard" data-seat-scoreboard>
          <div class="score-averages">
            <div class="avg-side is-user" :class="{ 'is-leading': card.outcome === 'win' }">
              <small>我方均分</small>
              <strong data-seat-user-avg>{{ formatAvg(card.userAvg) }}</strong>
            </div>
            <div class="avg-center">
              <span class="avg-vs">VS</span>
              <span class="avg-diff" :class="card.outcome ? `is-${card.outcome}` : ''">{{ formatDiff(card.userAvg, card.assistantAvg) }}</span>
            </div>
            <div class="avg-side is-assistant" :class="{ 'is-leading': card.outcome === 'loss' }">
              <small>AI 均分</small>
              <strong data-seat-assistant-avg>{{ formatAvg(card.assistantAvg) }}</strong>
            </div>
          </div>
          <div class="score-dimensions" aria-label="五维分项评分">
            <div
              v-for="(dim, idx) in seatDimensions"
              :key="dim.short"
              class="dim-cell"
              :title="`${dim.full}：我方 ${Math.round(card.user[idx] ?? 0)} / AI ${Math.round(card.assistant[idx] ?? 0)}`"
            >
              <span class="dim-name">{{ dim.short }}</span>
              <span class="dim-user" :class="{ 'is-higher': (card.user[idx] ?? 0) > (card.assistant[idx] ?? 0) }">{{ Math.round(card.user[idx] ?? 0) }}</span>
              <span class="dim-ai" :class="{ 'is-higher': (card.assistant[idx] ?? 0) > (card.user[idx] ?? 0) }">{{ Math.round(card.assistant[idx] ?? 0) }}</span>
            </div>
          </div>
          <div class="score-legend">
            <span>五维分项：</span>
            <i class="legend-dot is-user" aria-hidden="true"></i><span>上排 我方</span>
            <i class="legend-dot is-ai" aria-hidden="true"></i><span>下排 AI</span>
          </div>
        </div>
        <p v-else-if="card.status === 'failed'" class="seat-reason failed">此席未完成，其他评委结果仍可查看。</p>
        <p v-else class="seat-reason seat-reason-empty">{{ card.status === 'pending' ? '等待调用后显示五维评分与评语' : '评阅完成后显示五维评分与评语' }}</p>

        <div v-if="card.reason" class="seat-commentary" data-seat-commentary>
          <div v-if="card.commentary.verdict" class="verdict-callout" :class="card.outcome ? `is-${card.outcome}` : ''" data-seat-verdict>
            <span class="callout-kicker">最终判断</span>
            <p>{{ card.commentary.verdict }}</p>
          </div>
          <ul v-if="card.commentary.highlights.length && !isExpanded(card.key)" class="commentary-highlights" data-seat-highlights>
            <li v-for="item in card.commentary.highlights" :key="item.key" class="highlight-item" :class="`tone-${item.key}`">
              <span class="highlight-tag">{{ item.label }}</span>
              <p>{{ item.text }}</p>
            </li>
          </ul>
          <div v-if="isExpanded(card.key)" class="seat-full-reason" data-seat-full-reason>
            <span class="full-reason-kicker">完整评审正文</span>
            <p>{{ card.commentary.fullText }}</p>
          </div>
          <button
            v-if="card.commentary.hasDetail"
            type="button"
            class="seat-expand-btn"
            data-seat-toggle-detail
            :aria-expanded="isExpanded(card.key)"
            @click="toggleExpand(card.key)"
          >
            <span>{{ isExpanded(card.key) ? '收起完整评语' : '展开完整评语' }}</span>
            <ArenaIcon name="chevron-down" :size="13" :class="{ 'is-rotated': isExpanded(card.key) }" />
          </button>
        </div>
        <button v-if="card.seat && card.status === 'failed' && !readOnly" type="button" class="seat-retry" :disabled="busy" @click="retry(card.seat.id)">
          <ArenaIcon name="rotate-ccw" :size="13" />重试此席
        </button>
      </article>
      <div v-if="!seatCards.length" class="seat-empty">
        <ArenaIcon name="users" :size="22" />
        <span>先选择评委，席位卡会在这里排开。</span>
      </div>
    </div>

    <Modal
      :visible="customOpen"
      :render-to-body="false"
      :footer="false"
      :closable="!busy"
      :mask-closable="!busy"
      :esc-to-close="!busy"
      align-center
      width="min(580px, calc(100vw - 24px))"
      modal-class="neon-judge-modal"
      @cancel="closeCustomJudge"
    >
      <template #title>
        <div class="judge-modal-header">
          <span class="judge-modal-badge" aria-hidden="true"><ArenaIcon name="scale" :size="17" /></span>
          <div class="judge-modal-title-text">
            <span class="modal-title">自定义 AI 裁判风格</span>
            <span class="modal-subtitle">定制评判侧重与扣分偏好，可随时调整公开状态或删除。</span>
          </div>
        </div>
      </template>
      <div class="judge-form" data-judge-modal>
        <label class="judge-field">
          <span class="judge-field-head">
            <span>裁判名称 <span class="required-dot" aria-hidden="true">*</span></span>
            <span class="char-counter" :class="{ 'is-over': nameCount > 40 }">{{ nameCount }} / 40</span>
          </span>
          <input v-model="name" maxlength="40" placeholder="例如：严苛逻辑学家 / 温和引导导师" />
        </label>
        <label class="judge-field">
          <span class="judge-field-head">
            <span>评判侧重与打分风格 <span class="required-dot" aria-hidden="true">*</span></span>
            <span class="char-counter" :class="{ 'is-over': roleCount > 300 }">{{ roleCount }} / 300</span>
          </span>
          <textarea v-model="role" maxlength="300" rows="4" placeholder="例如：对滑坡谬误与偷换概念零容忍，优先把票投给前提界定更清晰、反驳更直接的一方。" />
        </label>
        <div class="visibility-block" :class="{ 'is-public': publish }">
          <div class="visibility-copy">
            <div class="visibility-title-line">
              <ArenaIcon :name="publish ? 'globe' : 'lock'" :size="14" />
              <strong>裁判库可见性</strong>
              <span class="judge-status-pill" :class="publish ? 'is-public' : 'is-private'">
                {{ publish ? '公开到裁判库' : '仅自己可见' }}
              </span>
            </div>
            <p>默认只对自己可见；公开后其他用户也能在裁判池中选用。</p>
          </div>
          <div class="segmented" role="group" aria-label="裁判库可见性">
            <button type="button" :class="{ active: !publish }" :aria-pressed="!publish" @click="publish = false">私密保存</button>
            <button type="button" :class="{ active: publish }" :aria-pressed="publish" @click="publish = true">公开到裁判库</button>
          </div>
        </div>

        <p v-if="notice" class="judge-modal-notice" role="alert">{{ notice }}</p>
        <div class="judge-modal-actions">
          <button type="button" class="judge-cancel" :disabled="busy" @click="closeCustomJudge">取消</button>
          <button type="button" class="judge-save" :disabled="busy || !name.trim() || !role.trim()" @click="createJudge">
            <ArenaIcon name="plus-circle" :size="14" />{{ busy ? '正在保存…' : '加入裁判团' }}
          </button>
        </div>

        <section v-if="ownedCustomJudges.length" class="custom-manage" aria-label="我的自定义裁判" data-custom-judge-manage>
          <div class="custom-manage-head">
            <h4>我的自定义裁判</h4>
            <span>{{ ownedCustomJudges.length }} 位</span>
          </div>
          <div class="manage-list">
            <div v-for="judge in ownedCustomJudges" :key="judge.id" class="manage-row" :data-custom-judge-row="judge.id">
              <div class="manage-row-info">
                <div class="manage-row-title">
                  <strong :title="judge.name">{{ judge.name }}</strong>
                  <span class="judge-status-pill" :class="judge.public ? 'is-public' : 'is-private'">
                    {{ judge.public ? '已公开' : '仅自己可见' }}
                  </span>
                </div>
                <p class="manage-row-role">{{ judge.role }}</p>
              </div>
              <div class="manage-row-actions">
                <template v-if="confirmDelete === judge.id">
                  <button type="button" class="manage-btn is-danger-solid" :data-confirm-delete-judge="judge.id" :disabled="busy" @click="deleteJudge(judge)">确认删除</button>
                  <button type="button" class="manage-btn" :disabled="busy" @click="confirmDelete = undefined">取消</button>
                </template>
                <template v-else-if="confirmPublish === judge.id">
                  <Button size="mini" type="primary" :disabled="busy" @click="changeVisibility(judge, true)">确认公开裁判</Button>
                  <Button size="mini" @click="confirmPublish = undefined">取消公开</Button>
                </template>
                <template v-else>
                  <Button v-if="judge.public" size="mini" :disabled="busy" @click="changeVisibility(judge, false)">撤回公开</Button>
                  <Button v-else size="mini" :disabled="busy" @click="confirmDelete = undefined; confirmPublish = judge.id">公开裁判</Button>
                  <button type="button" class="manage-btn is-danger" :data-delete-judge="judge.id" :disabled="busy" @click="requestDeleteJudge(judge)">
                    <ArenaIcon name="trash-2" :size="11" />删除
                  </button>
                </template>
              </div>
            </div>
          </div>
        </section>
      </div>
    </Modal>
  </section>
</template>

<style scoped>
.jury { margin-block: 22px; padding: 16px; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); background: var(--df-card-bg); font-variant-numeric: tabular-nums; }
.jury-report { display: grid; gap: 14px; margin: 0; min-width: 0; padding: 20px; border-color: var(--df-card-border); border-radius: var(--df-card-radius); background: var(--df-card-bg); box-shadow: var(--df-card-shadow); }
.jury-header { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.jury-title-block { min-width: 0; flex: 1 1 420px; }
.jury-title-block h3 { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0; color: var(--df-ink); font-size: 15px; font-weight: 700; }
.jury-title-block h3 .arena-icon { color: var(--df-pro); }
.jury-title-block > p { margin: 4px 0 0; color: var(--df-stone-500); font-size: 13px; line-height: 1.6; }
.vote-badge { padding: 2px 10px; border: 1px solid var(--df-red-200); border-radius: var(--df-radius-pill); color: var(--df-pro); background: var(--df-pro-light); font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }
.jury-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.jury-action { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 34px; padding: 7px 12px; border: 1px solid transparent; border-radius: var(--df-inset-radius); font: 600 12px/1.2 var(--df-font-body); font-variant-numeric: tabular-nums; }
.jury-action:disabled { opacity: .55; }
.judge-gold { border-color: var(--df-amber-200); color: var(--df-amber-900); background: var(--df-gold-light); }
.judge-primary { color: var(--df-surface); background: var(--df-pro); box-shadow: var(--df-shadow-sm); }
.judge-primary:enabled:hover { background: var(--df-red-700); }
.jury-notice { margin: 0; padding: 9px 12px; border: 1px solid var(--df-amber-200); border-radius: var(--df-inset-radius); color: var(--df-amber-900); background: var(--df-gold-light); font-size: 12px; line-height: 1.6; }
.jury-practice-note { display: flex; align-items: flex-start; gap: 7px; margin: 0; padding: 9px 12px; border: 1px solid var(--df-blue-200); border-radius: var(--df-inset-radius); color: var(--df-con); background: color-mix(in srgb, var(--df-con-light) 72%, transparent); font-size: 12px; line-height: 1.6; }
.jury-practice-note .arena-icon { flex: none; margin-top: 2px; }
.jury-practice-note.is-demo { border-color: var(--df-amber-200); color: var(--df-amber-900); background: var(--df-gold-light); }
.judge-pool { display: grid; gap: 2px; padding: 13px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.pool-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; color: var(--df-stone-700); font-size: 12px; font-weight: 600; }
.pool-heading strong { color: var(--df-pro); font-size: 12px; font-variant-numeric: tabular-nums; }
.judge-group + .judge-group { margin-top: 11px; }
.judge-group-label { display: block; color: var(--df-stone-500); font-size: 11px; font-weight: 700; letter-spacing: .04em; }
.judge-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.judge-chip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 32px; padding: 6px 12px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-pill); color: var(--df-stone-700); background: var(--df-surface); font-size: 12px; transition: background-color .15s, color .15s, border-color .15s, box-shadow .15s; }
.judge-name { min-width: 0; max-width: min(220px, 55vw); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.judge-chip .judge-origin { flex: none; padding: 1px 6px; border-radius: 999px; color: var(--df-stone-500); background: var(--df-stone-100); font-size: 11px; }
.judge-chip.selected { border-color: var(--df-ink); color: var(--df-surface); background: var(--df-ink); box-shadow: var(--df-shadow-sm); }
.judge-chip.selected .judge-origin { color: var(--df-stone-700); background: var(--df-stone-100); }
.judge-chip:disabled { cursor: not-allowed; }
.judge-pagination { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--df-stone-200); }
.judge-pagination button { min-width: 30px; height: 30px; padding: 0 10px; border: 1px solid var(--df-stone-200); border-radius: 9px; color: var(--df-stone-600); background: var(--df-surface); font: 600 12px/1 var(--df-font-body); font-variant-numeric: tabular-nums; transition: background-color .15s, color .15s, border-color .15s; }
.judge-pagination button:hover:not(:disabled) { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.judge-pagination button.active { border-color: var(--df-ink); color: var(--df-surface); background: var(--df-ink); box-shadow: var(--df-shadow-sm); }
.judge-pagination button:disabled { cursor: not-allowed; opacity: .4; }
.pool-empty { padding-top: 6px; color: var(--df-stone-400); font-size: 12px; }
.seat-grid { display: grid; grid-template-columns: minmax(0, 1fr); align-items: stretch; gap: 12px; }
.seat-card { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 14px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-surface); }
.seat-card.is-failed { border-color: var(--df-red-200); background: color-mix(in srgb, var(--df-pro-light) 60%, transparent); }
.seat-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.seat-identity { display: grid; gap: 3px; min-width: 0; }
.seat-title-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
.seat-title-line strong { display: block; color: var(--df-ink); font-size: 14px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.seat-origin-pill { flex: none; padding: 1px 6px; border: 1px solid var(--df-stone-200); border-radius: 999px; color: var(--df-stone-500); background: var(--df-inset-bg); font-size: 10.5px; font-weight: 600; line-height: 1.45; }
.seat-meta { display: -webkit-box; overflow: hidden; color: var(--df-stone-500); font-size: 11.5px; line-height: 1.45; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.seat-state { flex: none; padding: 2px 8px; border-radius: var(--df-radius-pill); color: var(--df-stone-600); background: var(--df-stone-100); font-size: 11px; font-weight: 600; white-space: nowrap; }
.seat-card.is-completed .seat-state { color: var(--df-jade); background: var(--df-jade-light); }
.seat-card.is-failed .seat-state { color: var(--df-pro); background: var(--df-pro-light); }

.model-picker { position: relative; }
.model-trigger { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-height: 34px; padding: 6px 10px; border: 1px solid var(--df-stone-300); border-radius: var(--df-radius-lg); color: var(--df-stone-700); background: var(--df-surface); font-size: 12px; }
.model-trigger:hover { border-color: var(--df-pro); }
.model-trigger-name, .model-trigger-right { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
.model-trigger-name > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.model-trigger-right small { color: var(--df-stone-400); font-size: 11px; white-space: nowrap; }
.model-picker.open .model-trigger { border-color: var(--df-pro); box-shadow: 0 0 0 2px rgb(201 59 43 / .12); }
.model-menu { position: absolute; top: calc(100% + 5px); right: 0; left: 0; z-index: 12; display: grid; padding: 5px; border: 1px solid var(--df-stone-200); border-radius: var(--df-inset-radius); background: var(--df-surface); box-shadow: var(--df-shadow-lg); }
.model-menu button { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 10px; border: 0; border-radius: 7px; color: var(--df-stone-700); background: transparent; text-align: left; font-size: 12px; }
.model-menu button:hover, .model-menu button.active { color: var(--df-ink); background: var(--df-stone-100); }
.model-menu small { color: var(--df-stone-400); font-size: 11px; }

.seat-model-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-lg); background: var(--df-inset-bg); font-size: 11.5px; }
.seat-model-info { display: inline-flex; align-items: center; gap: 5px; min-width: 0; color: var(--df-stone-600); }
.seat-model-info .arena-icon { color: var(--df-stone-400); flex: none; }
.seat-model-info strong { color: var(--df-ink); font-family: var(--df-font-mono); font-size: 11.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.seat-model-source { flex: none; padding-left: 6px; border-left: 1px solid var(--df-stone-200); color: var(--df-stone-500); font-size: 11px; white-space: nowrap; }
.seat-outcome-pill { flex: none; padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700; white-space: nowrap; }
.seat-outcome-pill.is-win { color: var(--df-pro); background: var(--df-pro-light); }
.seat-outcome-pill.is-loss { color: var(--df-con); background: var(--df-con-light); }
.seat-outcome-pill.is-draw { color: var(--df-stone-600); background: var(--df-stone-100); }

.seat-scoreboard { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.score-averages { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 6px; }
.avg-side { display: grid; gap: 2px; }
.avg-side.is-assistant { text-align: right; }
.avg-side small { color: var(--df-stone-500); font-size: 11px; font-weight: 500; }
.avg-side strong { color: var(--df-ink); font: 700 22px/1.1 var(--df-font-serif); font-variant-numeric: tabular-nums; }
.avg-side.is-user.is-leading strong { color: var(--df-pro); }
.avg-side.is-assistant.is-leading strong { color: var(--df-con); }
.avg-center { display: grid; justify-items: center; gap: 3px; }
.avg-vs { color: var(--df-stone-400); font: 700 10px/1 var(--df-font-mono); letter-spacing: .06em; }
.avg-diff { padding: 2px 7px; border-radius: 999px; color: var(--df-stone-600); background: var(--df-surface); border: 1px solid var(--df-stone-200); font: 600 10.5px/1.3 var(--df-font-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
.avg-diff.is-win { border-color: var(--df-red-200); color: var(--df-pro); background: var(--df-pro-light); }
.avg-diff.is-loss { border-color: var(--df-blue-200); color: var(--df-con); background: var(--df-con-light); }

.score-dimensions { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 4px; padding-top: 8px; border-top: 1px solid var(--df-stone-200); }
.dim-cell { display: grid; justify-items: center; gap: 2px; padding: 5px 2px; border-radius: 7px; background: var(--df-surface); border: 1px solid color-mix(in srgb, var(--df-stone-200) 75%, transparent); }
.dim-name { color: var(--df-stone-500); font-size: 10.5px; line-height: 1.2; }
.dim-user, .dim-ai { font: 600 11.5px/1.25 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.dim-user { color: var(--df-stone-700); }
.dim-user.is-higher { color: var(--df-pro); font-weight: 700; }
.dim-ai { color: var(--df-stone-400); }
.dim-ai.is-higher { color: var(--df-con); font-weight: 700; }
.score-legend { display: flex; align-items: center; justify-content: flex-end; gap: 5px; color: var(--df-stone-400); font-size: 10.5px; line-height: 1.2; }
.legend-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; }
.legend-dot.is-user { background: var(--df-pro); }
.legend-dot.is-ai { background: var(--df-con); }

.seat-commentary { display: flex; flex: 1 1 auto; flex-direction: column; gap: 8px; min-height: 0; }
.verdict-callout { display: grid; gap: 4px; padding: 9px 11px; border: 1px solid var(--df-stone-200); border-left: 3px solid var(--df-stone-500); border-radius: 9px; background: var(--df-inset-bg); }
.verdict-callout.is-win { border-color: color-mix(in srgb, var(--df-red-200) 80%, transparent); border-left-color: var(--df-pro); background: color-mix(in srgb, var(--df-pro-light) 70%, transparent); }
.verdict-callout.is-loss { border-color: color-mix(in srgb, var(--df-blue-200) 80%, transparent); border-left-color: var(--df-con); background: color-mix(in srgb, var(--df-con-light) 70%, transparent); }
.callout-kicker { color: var(--df-stone-500); font-size: 10.5px; font-weight: 700; letter-spacing: .04em; }
.verdict-callout.is-win .callout-kicker { color: var(--df-pro); }
.verdict-callout.is-loss .callout-kicker { color: var(--df-con); }
.verdict-callout p { margin: 0; color: var(--df-ink); font-size: 12.5px; font-weight: 600; line-height: 1.6; overflow-wrap: anywhere; }

.commentary-highlights { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.highlight-item { display: grid; gap: 3px; padding: 7px 9px; border: 1px solid var(--df-stone-100); border-radius: 8px; background: color-mix(in srgb, var(--df-inset-bg) 70%, transparent); }
.highlight-tag { display: inline-flex; justify-self: start; padding: 1px 6px; border-radius: 4px; font-size: 10.5px; font-weight: 700; line-height: 1.4; }
.highlight-item.tone-pro .highlight-tag { color: var(--df-pro); background: var(--df-pro-light); }
.highlight-item.tone-con .highlight-tag { color: var(--df-con); background: var(--df-con-light); }
.highlight-item.tone-clash .highlight-tag { color: var(--df-amber-900); background: var(--df-gold-light); }
.highlight-item p { margin: 0; color: var(--df-stone-600); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }

.seat-full-reason { display: grid; gap: 4px; padding: 9px 11px; border: 1px solid var(--df-stone-200); border-radius: 9px; background: var(--df-inset-bg); }
.full-reason-kicker { color: var(--df-stone-500); font-size: 10.5px; font-weight: 700; }
.seat-full-reason p { margin: 0; color: var(--df-stone-600); font-size: 12.5px; line-height: 1.72; overflow-wrap: anywhere; }

.seat-expand-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; align-self: flex-start; margin-top: auto; padding: 4px 9px; border: 1px solid var(--df-stone-200); border-radius: 999px; color: var(--df-stone-600); background: var(--df-surface); font: 600 11.5px/1.3 var(--df-font-body); transition: color .15s, border-color .15s, background-color .15s; }
.seat-expand-btn:hover { border-color: var(--df-stone-300); color: var(--df-ink); background: var(--df-stone-50); }
.seat-expand-btn .arena-icon { transition: transform .18s ease; }
.seat-expand-btn .arena-icon.is-rotated { transform: rotate(180deg); }

.seat-reason { margin: 0; color: var(--df-stone-600); font-size: 12.5px; line-height: 1.65; overflow-wrap: anywhere; }
.seat-reason-empty { color: var(--df-stone-400); }
.seat-reason.failed { color: var(--df-pro); }
.seat-retry { display: inline-flex; align-items: center; justify-content: center; gap: 5px; align-self: flex-start; padding: 7px 11px; border: 1px solid var(--df-red-200); border-radius: var(--df-radius-lg); color: var(--df-pro); background: var(--df-surface); font-size: 12px; font-weight: 600; }
.seat-empty { display: grid; justify-items: center; gap: 8px; padding: 20px; border: 1px dashed var(--df-stone-200); border-radius: var(--df-radius-xl); color: var(--df-stone-400); font-size: 12px; }
.judge-modal-header { display: flex; align-items: center; gap: 11px; text-align: left; }
.judge-modal-badge { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border: 1px solid var(--df-amber-200); border-radius: 10px; color: var(--df-amber-800); background: var(--df-gold-light); flex: none; }
.judge-modal-title-text { display: grid; gap: 2px; min-width: 0; }
.modal-title { display: inline-flex; align-items: center; gap: 7px; color: var(--df-ink); font: 700 17px/1.3 var(--df-font-serif); }
.modal-subtitle { color: var(--df-stone-500); font: 400 12px/1.4 var(--df-font-body); }
.judge-form { display: grid; gap: 14px; }
.judge-field { display: grid; gap: 6px; color: var(--df-stone-700); font-size: 12.5px; font-weight: 650; }
.judge-field-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.required-dot { color: var(--df-pro); }
.char-counter { color: var(--df-stone-400); font: 500 11px/1 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.char-counter.is-over { color: var(--df-pro); font-weight: 700; }
.judge-form input, .judge-form textarea { width: 100%; min-height: 40px; padding: 9px 12px; border: 1px solid var(--df-stone-200); border-radius: 11px; color: var(--df-ink); background: var(--df-inset-bg); font: 400 13.5px/1.55 var(--df-font-body); outline: 0; transition: border-color .15s, background-color .15s, box-shadow .15s; }
.judge-form input::placeholder, .judge-form textarea::placeholder { color: var(--df-stone-400); font-size: 12.5px; }
.judge-form input:hover, .judge-form textarea:hover { border-color: var(--df-stone-300); }
.judge-form textarea { resize: vertical; min-height: 92px; }
.judge-form input:focus, .judge-form textarea:focus { border-color: var(--df-pro); background: var(--df-surface); box-shadow: 0 0 0 3px rgb(201 59 43 / .12); }
.visibility-block { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 12px 14px; border: 1px solid var(--df-inset-border); border-radius: 12px; background: var(--df-inset-bg); transition: border-color .15s, background-color .15s; }
.visibility-block.is-public { border-color: color-mix(in srgb, var(--df-jade) 32%, transparent); background: color-mix(in srgb, var(--df-jade-light) 55%, var(--df-inset-bg)); }
.visibility-copy { display: grid; gap: 3px; min-width: 0; flex: 1 1 220px; }
.visibility-title-line { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.visibility-title-line .arena-icon { color: var(--df-stone-500); }
.visibility-block.is-public .visibility-title-line .arena-icon { color: var(--df-jade); }
.visibility-block strong { color: var(--df-ink); font-size: 12.5px; }
.visibility-block p { margin: 0; color: var(--df-stone-500); font-size: 11.5px; line-height: 1.5; }
.judge-status-pill { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 600; line-height: 1.45; }
.judge-status-pill.is-public { color: var(--df-jade); background: var(--df-jade-light); }
.judge-status-pill.is-private { color: var(--df-stone-500); background: var(--df-stone-100); }
.segmented { display: flex; padding: 3px; border: 1px solid var(--df-stone-200); border-radius: 10px; background: var(--df-surface); flex: none; }
.segmented button { padding: 6px 11px; border: 0; border-radius: 7px; color: var(--df-stone-600); background: transparent; font-size: 12px; font-weight: 600; cursor: pointer; transition: color .15s, background-color .15s; }
.segmented button.active { color: var(--df-surface); background: var(--df-ink); }
.custom-manage { display: grid; gap: 8px; padding-top: 12px; border-top: 1px solid var(--df-inset-border); }
.custom-manage-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.custom-manage-head h4 { margin: 0; color: var(--df-ink); font-size: 12.5px; font-weight: 700; }
.custom-manage-head span { color: var(--df-stone-400); font-size: 11px; font-variant-numeric: tabular-nums; }
.manage-list { display: grid; gap: 6px; max-height: 196px; overflow-y: auto; padding-right: 2px; }
.manage-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 10px; padding: 9px 11px; border: 1px solid var(--df-inset-border); border-radius: 10px; background: var(--df-inset-bg); }
.manage-row-info { display: grid; gap: 2px; min-width: 0; flex: 1 1 200px; }
.manage-row-title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.manage-row-title strong { color: var(--df-ink); font-size: 12.5px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.manage-row-role { margin: 0; color: var(--df-stone-500); font-size: 11px; line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.manage-row-actions { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 5px; flex: none; }
.manage-btn { display: inline-flex; align-items: center; justify-content: center; gap: 3px; min-height: 24px; padding: 3px 8px; border: 1px solid var(--df-stone-200); border-radius: 7px; color: var(--df-stone-700); background: var(--df-surface); font: 600 11px/1 var(--df-font-body); cursor: pointer; transition: color .15s, background-color .15s, border-color .15s; }
.manage-btn:hover:not(:disabled) { border-color: var(--df-stone-300); color: var(--df-ink); background: var(--df-stone-50); }
.manage-btn.is-danger { border-color: color-mix(in srgb, var(--df-red-200) 80%, transparent); color: var(--df-pro); }
.manage-btn.is-danger:hover:not(:disabled) { border-color: var(--df-pro); background: var(--df-pro-light); }
.manage-btn.is-danger-solid { border-color: var(--df-pro); color: #fff; background: var(--df-pro); }
.manage-btn.is-danger-solid:hover:not(:disabled) { background: var(--df-red-700); }
.manage-btn:disabled { opacity: .5; cursor: not-allowed; }
.judge-modal-notice { margin: 0; padding: 9px 12px; border: 1px solid var(--df-red-200); border-radius: 10px; color: var(--df-pro); background: var(--df-pro-light); font-size: 12px; line-height: 1.55; }
.judge-modal-actions { display: flex; justify-content: flex-end; gap: 8px; padding-top: 2px; }
.judge-cancel, .judge-save { min-height: 38px; padding: 8px 16px; border-radius: 10px; font-size: 13px; font-weight: 600; cursor: pointer; transition: color .15s, background-color .15s, border-color .15s; }
.judge-cancel { border: 1px solid var(--df-stone-200); color: var(--df-stone-700); background: var(--df-surface); }
.judge-cancel:hover:not(:disabled) { border-color: var(--df-stone-300); color: var(--df-ink); background: var(--df-inset-bg); }
.judge-save { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--df-amber-700); color: #fff; background: var(--df-gold); box-shadow: 0 1px 2px rgba(180, 138, 62, .25); }
.judge-save:hover:not(:disabled) { background: var(--df-amber-700); }
.judge-save:disabled { opacity: .5; cursor: not-allowed; }

@media (min-width: 640px) and (max-width: 1023px) {
  .seat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (min-width: 1024px) {
  .seat-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 767px) {
  .jury-actions, .jury-action { width: 100%; }
  .jury-action { flex: 1 1 100%; }
}

/* 暗夜模式：选中评委用柔和印章红，分页激活用高对比炭墨，避免纯白块。 */
:global(:root[data-theme='dark']) .judge-chip.selected {
  border-color: var(--df-pro);
  color: var(--df-pro);
  background: var(--df-pro-light);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--df-pro) 28%, transparent);
}
:global(:root[data-theme='dark']) .judge-chip.selected .judge-origin {
  color: var(--df-pro);
  background: color-mix(in srgb, var(--df-pro) 16%, transparent);
}
:global(:root[data-theme='dark']) .judge-pagination button.active {
  border-color: #5a534d;
  color: var(--df-ink);
  background: #2c2925;
  box-shadow: inset 0 0 0 1px rgb(243 239 232 / .06);
}
:global(:root[data-theme='dark']) .segmented button.active {
  border-color: #5a534d;
  color: var(--df-ink);
  background: #2c2925;
}
:global(:root[data-theme='dark']) .judge-save {
  border-color: #c79a49;
  color: #fff;
  background: #9f752b;
}
:global(:root[data-theme='dark']) .judge-save:hover:not(:disabled) {
  border-color: #d6aa59;
  background: #b28434;
}
:global(:root[data-theme='dark']) .manage-btn.is-danger-solid {
  border-color: var(--app-pro);
  color: #fff;
  background: var(--app-pro);
}
:global(:root[data-theme='dark']) .manage-btn.is-danger-solid:hover:not(:disabled) {
  border-color: #b43e2f;
  background: #b43e2f;
}
</style>

<style>
.neon-judge-modal { border: 1px solid var(--df-card-border); border-radius: var(--df-radius-2xl); background: var(--df-surface); box-shadow: var(--df-shadow-xl); overflow: hidden; }
.neon-judge-modal .arco-modal-header { height: auto; padding: 18px 22px 14px; border-bottom: 1px solid var(--df-inset-border); align-items: flex-start; }
.neon-judge-modal .arco-modal-title { text-align: left; justify-content: flex-start; }
.neon-judge-modal .arco-modal-close-btn { margin-top: 2px; }
.neon-judge-modal .arco-modal-body { padding: 18px 22px 22px; max-height: min(76vh, 680px); overflow-y: auto; }
</style>
