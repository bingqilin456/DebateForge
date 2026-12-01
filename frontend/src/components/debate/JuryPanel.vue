<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button, Modal } from '@arco-design/web-vue'
import { ApiError, type ApiClient } from '../../api/client'
import { createJuryApi, type Judge, type JuryModel, type SeatChoice, type Verdict } from '../../api/jury'
import { formatDebateCopy } from '../../utils/debateCopy'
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
const judges = ref<Judge[]>([])
const models = ref<JuryModel[]>([])
const choices = ref<SeatChoice[]>([])
const verdict = ref<Verdict>(props.previewVerdict ?? { status: 'not_started', seats: [] })
const name = ref('')
const role = ref('')
const publish = ref(false)
const confirmPublish = ref<string>()
const busy = ref(false)
const notice = ref('')
const customOpen = ref(false)
const modelOpen = ref<string | null>(null)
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
        status: seat.status,
        reason: formatDebateCopy(seat.reason ?? '', props.userStance ?? 'pro'),
        user: seat.user,
        assistant: seat.assistant,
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
      status: 'pending',
      reason: '',
      user: undefined,
      assistant: undefined,
    }
  })
})

function total(points: number[]) {
  return points.reduce((sum, value) => sum + value, 0)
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
  customOpen.value = true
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
        <header>
          <div>
            <strong :title="card.judgeName">{{ card.judgeName }}</strong>
            <span class="seat-meta" :title="card.judgeRole || (card.official ? '官方评审视角' : '自定义评审视角')">{{ card.judgeRole || (card.official ? '官方评审视角' : '自定义评审视角') }}</span>
          </div>
          <span class="seat-state">{{ statusLabel(card.status) }}</span>
        </header>
        <div class="seat-source">
          <span>{{ card.official ? '官方' : card.publicJudge ? '公开' : '私密' }}</span>
          <span>{{ card.seat?.source === 'ai' ? '个人模型' : '演示评分' }}</span>
        </div>
        <div v-if="canEdit && card.seat === undefined" class="model-picker" :class="{ open: modelOpen === card.judgeId }" @focusout="closeModelMenu" @keydown.esc="modelOpen = null">
          <button type="button" class="model-trigger" :data-jury-model-trigger="card.judgeId" :disabled="busy" @click="modelOpen = modelOpen === card.judgeId ? null : card.judgeId">
            <span>{{ card.modelAlias }}</span>
            <ArenaIcon name="chevron-down" :size="14" />
          </button>
          <div v-if="modelOpen === card.judgeId" class="model-menu" role="listbox" aria-label="选择模型">
            <button v-for="model in availableModels" :key="model.id" type="button" role="option" :aria-selected="model.id === card.modelId" :class="{ active: model.id === card.modelId }" @click="chooseModel(card.judgeId, model.id)">
              {{ model.alias }}
              <small>{{ model.source === 'ai' ? '个人模型' : '演示裁判' }}</small>
            </button>
          </div>
        </div>
        <div v-else class="model-static">{{ card.modelAlias }}</div>

        <div v-if="card.user && card.assistant" class="seat-score">
          <div><small>我方</small><strong>{{ card.user.map(value => Math.round(value)).join(' · ') }}</strong></div>
          <div><small>AI 对手</small><strong>{{ card.assistant.map(value => Math.round(value)).join(' · ') }}</strong></div>
        </div>
        <p v-else-if="card.status === 'failed'" class="seat-reason failed">此席未完成，其他评委结果仍可查看。</p>
        <p v-else class="seat-reason">{{ card.status === 'pending' ? '等待调用后显示五维评分与评语' : '评阅完成后显示五维评分与评语' }}</p>
        <p v-if="card.reason" class="seat-reason">{{ card.reason }}</p>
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
      align-center
      width="min(560px, calc(100vw - 24px))"
      modal-class="neon-judge-modal"
      @cancel="customOpen = false"
    >
      <template #title>
        <span class="modal-title"><ArenaIcon name="scale" :size="17" />自定义 AI 裁判风格</span>
      </template>
      <div class="judge-form" data-judge-modal>
        <label>
          <span>裁判名称</span>
          <input v-model="name" maxlength="40" placeholder="例如：严苛逻辑学家 / 温和引导导师" />
        </label>
        <label>
          <span>评判侧重与打分风格</span>
          <textarea v-model="role" maxlength="300" rows="4" placeholder="例如：对滑坡谬误与偷换概念零容忍，优先把票投给前提界定更清晰、反驳更直接的一方。" />
        </label>
        <div class="visibility-block">
          <div>
            <strong>裁判库可见性</strong>
            <p>默认只对自己可见；公开后其他用户也能在裁判池中选用。</p>
          </div>
          <div class="segmented" role="group" aria-label="裁判库可见性">
            <button type="button" :class="{ active: !publish }" :aria-pressed="!publish" @click="publish = false">私密保存</button>
            <button type="button" :class="{ active: publish }" :aria-pressed="publish" @click="publish = true">公开到裁判库</button>
          </div>
        </div>

        <section v-if="ownedCustomJudges.length" class="custom-manage" aria-label="我的自定义裁判">
          <h4>我的自定义裁判</h4>
          <div class="manage-list">
            <div v-for="judge in ownedCustomJudges" :key="judge.id" class="manage-row">
              <div><strong>{{ judge.name }}</strong><span>{{ judge.public ? '已公开' : '仅自己可见' }}</span></div>
              <template v-if="judge.public">
                <Button size="mini" :disabled="busy" @click="changeVisibility(judge, false)">撤回公开</Button>
              </template>
              <template v-else-if="confirmPublish === judge.id">
                <Button size="mini" type="primary" :disabled="busy" @click="changeVisibility(judge, true)">确认公开裁判</Button>
                <Button size="mini" @click="confirmPublish = undefined">取消公开</Button>
              </template>
              <Button v-else size="mini" :disabled="busy" @click="confirmPublish = judge.id">公开裁判</Button>
            </div>
          </div>
        </section>
        <p v-if="notice" class="judge-modal-notice" role="alert">{{ notice }}</p>
        <div class="judge-modal-actions">
          <button type="button" class="judge-cancel" :disabled="busy" @click="customOpen = false">取消</button>
          <button type="button" class="judge-save" :disabled="busy || !name.trim() || !role.trim()" @click="createJudge">
            <ArenaIcon name="plus-circle" :size="13" />{{ busy ? '正在保存…' : '加入裁判团' }}
          </button>
        </div>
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
.seat-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.seat-card { display: grid; align-content: start; gap: 10px; min-width: 0; padding: 14px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-surface); }
.seat-card.is-failed { border-color: var(--df-red-200); background: color-mix(in srgb, var(--df-pro-light) 60%, transparent); }
.seat-card header { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; min-height: 82px; }
.seat-card header div { display: grid; gap: 3px; min-width: 0; }
.seat-card header strong { display: block; color: var(--df-ink); font-size: 13px; line-height: 1.5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.seat-meta { display: -webkit-box; min-height: calc(1.55em * 3); overflow: hidden; color: var(--df-stone-500); font-size: 11px; line-height: 1.55; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
.seat-state { flex: none; padding: 2px 8px; border-radius: var(--df-radius-pill); color: var(--df-stone-600); background: var(--df-stone-100); font-size: 11px; font-weight: 600; white-space: nowrap; }
.seat-card.is-completed .seat-state { color: var(--df-jade); background: var(--df-jade-light); }
.seat-card.is-failed .seat-state { color: var(--df-pro); background: var(--df-pro-light); }
.seat-source { display: flex; flex-wrap: wrap; gap: 6px; color: var(--df-stone-500); font-size: 11px; line-height: 1.5; }
.seat-source span { padding: 2px 8px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-md); background: var(--df-stone-50); }
.model-picker { position: relative; }
.model-trigger { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-height: 36px; padding: 8px 11px; border: 1px solid var(--df-stone-300); border-radius: var(--df-radius-lg); color: var(--df-stone-700); background: var(--df-surface); font-size: 12px; }
.model-trigger:hover { border-color: var(--df-pro); }
.model-picker.open .model-trigger { border-color: var(--df-pro); box-shadow: 0 0 0 2px rgb(201 59 43 / .12); }
.model-static { display: flex; align-items: center; min-height: 36px; padding: 8px 11px; border-radius: var(--df-radius-lg); color: var(--df-stone-600); background: var(--df-stone-50); font-size: 12px; }
.model-menu { position: absolute; top: calc(100% + 5px); right: 0; left: 0; z-index: 12; display: grid; padding: 5px; border: 1px solid var(--df-stone-200); border-radius: var(--df-inset-radius); background: var(--df-surface); box-shadow: var(--df-shadow-lg); }
.model-menu button { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 10px; border: 0; border-radius: 7px; color: var(--df-stone-700); background: transparent; text-align: left; font-size: 12px; }
.model-menu button:hover, .model-menu button.active { color: var(--df-ink); background: var(--df-stone-100); }
.model-menu small { color: var(--df-stone-400); font-size: 11px; }
.seat-score { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.seat-score div { padding: 9px 10px; border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.seat-score small { display: block; color: var(--df-stone-500); font-size: 11px; }
.seat-score strong { display: block; margin-top: 3px; color: var(--df-ink); font: 700 12px/1.55 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.seat-reason { margin: 0; color: var(--df-stone-600); font-size: 13px; line-height: 1.7; overflow-wrap: anywhere; }
.seat-reason.failed { color: var(--df-pro); }
.seat-retry { display: inline-flex; align-items: center; justify-content: center; gap: 5px; justify-self: start; padding: 7px 11px; border: 1px solid var(--df-red-200); border-radius: var(--df-radius-lg); color: var(--df-pro); background: var(--df-surface); font-size: 12px; font-weight: 600; }
.seat-empty { display: grid; justify-items: center; gap: 8px; padding: 20px; border: 1px dashed var(--df-stone-200); border-radius: var(--df-radius-xl); color: var(--df-stone-400); font-size: 12px; }
.modal-title { display: inline-flex; align-items: center; gap: 7px; color: var(--df-ink); font: 700 18px/1.4 var(--df-font-serif); }
.modal-title .arena-icon { color: var(--df-pro); }
.judge-form { display: grid; gap: 14px; }
.judge-form > label { display: grid; gap: 6px; color: var(--df-stone-700); font-size: 13px; font-weight: 600; }
.judge-form input, .judge-form textarea { width: 100%; padding: 9px 11px; border: 1px solid var(--df-stone-300); border-radius: 11px; color: var(--df-ink); background: var(--df-surface); font: 400 13px/1.6 var(--df-font-body); outline: 0; }
.judge-form textarea { resize: vertical; }
.judge-form input:focus, .judge-form textarea:focus { border-color: var(--df-pro); box-shadow: 0 0 0 2px rgb(201 59 43 / .16); }
.visibility-block { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 12px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.visibility-block strong { color: var(--df-ink); font-size: 13px; }
.visibility-block p { margin: 3px 0 0; color: var(--df-stone-500); font-size: 12px; line-height: 1.55; }
.segmented { display: flex; padding: 3px; border: 1px solid var(--df-stone-200); border-radius: 9px; background: var(--df-surface); }
.segmented button { padding: 6px 10px; border: 0; border-radius: 7px; color: var(--df-stone-600); background: transparent; font-size: 12px; font-weight: 600; }
.segmented button.active { color: var(--df-surface); background: var(--df-ink); }
.custom-manage { display: grid; gap: 8px; padding-top: 4px; }
.custom-manage h4 { margin: 0; color: var(--df-ink); font-size: 13px; }
.manage-list { display: grid; gap: 6px; }
.manage-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 7px; padding: 8px 10px; border: 1px solid var(--df-stone-200); border-radius: 9px; }
.manage-row > div { display: flex; align-items: baseline; flex-wrap: wrap; gap: 7px; }
.manage-row strong { color: var(--df-ink); font-size: 13px; }
.manage-row span { color: var(--df-stone-500); font-size: 11px; }
.judge-modal-notice { margin: 0; color: var(--df-pro); font-size: 12px; }
.judge-modal-actions { display: flex; justify-content: flex-end; gap: 8px; padding-top: 4px; }
.judge-cancel, .judge-save { min-height: 34px; padding: 7px 13px; border-radius: 10px; font-size: 12px; font-weight: 600; }
.judge-cancel { border: 1px solid var(--df-stone-200); color: var(--df-stone-600); background: var(--df-surface); }
.judge-save { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--df-amber-700); color: var(--df-surface); background: var(--df-gold); }
.judge-save:disabled { opacity: .55; }

@media (min-width: 768px) {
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
</style>

<style>
.neon-judge-modal { border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-2xl); box-shadow: var(--df-shadow-xl); }
.neon-judge-modal .arco-modal-header { border-bottom: 1px solid var(--df-stone-100); }
.neon-judge-modal .arco-modal-content { padding: 18px 20px 20px; }
</style>
