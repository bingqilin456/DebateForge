<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Button } from '@arco-design/web-vue'
import { ApiError, type ApiClient } from '../../api/client'
import { createJuryApi, type Judge, type JuryModel, type SeatChoice, type Verdict } from '../../api/jury'

const props = defineProps<{ client: ApiClient; debateId: string; practice?: boolean; compact?: boolean }>()
const emit = defineEmits<{ settled: []; verdict: [value: Verdict] }>()
const api = createJuryApi(props.client, props.debateId)
const dimensions = ['逻辑严密性', '论据充分度', '临场反击力', '价值升华', '表达感染力']
const outcomes = { win: '我方胜出', loss: 'AI 胜出', draw: '平局' }
const judges = ref<Judge[]>([])
const models = ref<JuryModel[]>([])
const choices = ref<SeatChoice[]>([])
const verdict = ref<Verdict>()
const name = ref('')
const role = ref('')
const confirmPublish = ref<string>()
const busy = ref(false)
const notice = ref('')
const judgeDialog = ref<HTMLDialogElement | null>(null)
let active = true
const canEdit = computed(() => !verdict.value || verdict.value.status === 'not_started')
const availableModels = computed(() => props.practice ? models.value.filter(model => model.id === 'demo') : models.value)

async function work(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  notice.value = ''
  try { await action() }
  catch (error) { notice.value = error instanceof ApiError ? error.message : '裁判操作未完成，请查询结果后重试。' }
  finally { busy.value = false }
}
function refresh() {
  return work(async () => {
    const [panel, options, result] = await Promise.allSettled([api.catalog(), api.models(), api.verdict()])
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
  if (choices.value.some(choice => choice.judge_id === judge.id)) {
    choices.value = choices.value.filter(choice => choice.judge_id !== judge.id)
  } else if (choices.value.length < 3) {
    choices.value.push({ judge_id: judge.id, model_id: 'demo' })
  }
}
function createJudge() {
  if (!name.value.trim() || !role.value.trim()) return
  return work(async () => {
    judges.value.push(await api.add(name.value.trim(), role.value.trim()))
    name.value = ''
    role.value = ''
  })
}
function changeVisibility(judge: Judge, visible: boolean) {
  return work(async () => {
    const saved = await api.visibility(judge, visible)
    judges.value = judges.value.map(item => item.id === saved.id ? saved : item)
    confirmPublish.value = undefined
  })
}
function send() {
  return work(async () => { applyVerdict(await api.judge(choices.value)) })
}
function retry(seat: string) {
  return work(async () => { applyVerdict(await api.retry(seat)) })
}
function applyVerdict(value: Verdict) {
  if (!active) return
  if (value.elo_delta != null && verdict.value?.elo_delta == null) emit('settled')
  verdict.value = value
  emit('verdict', value)
}
onMounted(refresh)
onBeforeUnmount(() => { active = false })
</script>

<template>
  <section class="jury" :class="{ 'jury-report': compact }" aria-label="AI 裁判团" :aria-busy="busy" data-report-judge>
    <header>
      <h3>{{ compact ? 'AI 裁判团分票与多视角评议' : 'AI 裁判团' }}</h3>
      <div class="jury-actions">
        <Button size="small" :disabled="busy" @click="refresh">查询裁决状态</Button>
        <Button v-if="compact && verdict" size="small" class="judge-gold" :disabled="busy" @click="judgeDialog?.showModal()">自定义 AI 裁判风格</Button>
        <Button v-if="compact && verdict && canEdit" size="small" class="judge-primary" :disabled="busy || !choices.length" @click="send">启动裁决</Button>
      </div>
    </header>
    <p v-if="notice" role="alert">{{ notice }}</p>
    <template v-if="verdict">
      <component :is="compact ? 'dialog' : 'details'" ref="judgeDialog" data-judge-pool :aria-label="compact ? '自定义 AI 裁判风格' : undefined">
        <header v-if="compact"><h4>自定义 AI 裁判风格</h4><Button size="small" @click="judgeDialog?.close()">关闭</Button></header>
        <summary v-else>管理裁判池</summary>
        <p v-if="compact && notice" role="alert">{{ notice }}</p>
        <form class="judge-form" @submit.prevent="createJudge">
          <label>裁判名称<input v-model="name" required maxlength="40" /></label>
          <label>评判风格<textarea v-model="role" required maxlength="300" rows="2" /></label>
          <Button html-type="submit" :disabled="busy">新增私密裁判</Button>
        </form>
        <ul class="pool">
          <li v-for="judge in judges" :key="judge.id">
            <strong>{{ judge.name }}</strong>
            <span>{{ judge.official ? '官方' : judge.public ? '公开' : '私密' }}</span>
            <p>{{ judge.role }}</p>
            <template v-if="judge.owned && !judge.official">
              <Button v-if="judge.public" size="small" :disabled="busy" @click="changeVisibility(judge, false)">撤回公开</Button>
              <template v-else-if="confirmPublish === judge.id">
                <Button size="small" :disabled="busy" @click="changeVisibility(judge, true)">确认公开裁判</Button>
                <Button size="small" @click="confirmPublish = undefined">取消公开</Button>
              </template>
              <Button v-else size="small" :disabled="busy" @click="confirmPublish = judge.id">公开裁判</Button>
            </template>
          </li>
        </ul>
      </component>
      <template v-if="canEdit">
        <p>选择 1～3 位裁判，每席可选已保存的模型别名或本地演示。</p>
        <fieldset :disabled="busy">
          <legend>{{ compact ? '选择上场评委（已选 ' + choices.length + ' / 3）' : '裁判席位' }}</legend>
          <label v-for="judge in judges" :key="judge.id" class="judge-choice">
            <input type="checkbox" :checked="choices.some(seat => seat.judge_id === judge.id)"
              :disabled="choices.length >= 3 && !choices.some(seat => seat.judge_id === judge.id)" @change="toggle(judge)" />
            {{ judge.name }}
          </label>
        </fieldset>
        <div class="model-grid">
        <label v-for="(seat, i) in choices" :key="seat.judge_id" class="model-choice">
          第 {{ i + 1 }} 席 · {{ judges.find(judge => judge.id === seat.judge_id)?.name }}
          <select v-model="seat.model_id" :disabled="busy">
            <option v-for="model in availableModels" :key="model.id" :value="model.id">{{ model.alias }}</option>
          </select>
        </label>
        </div>
        <Button v-if="!compact" type="primary" :disabled="busy || !choices.length" @click="send">启动裁决</Button>
      </template>
      <p v-else-if="verdict.status === 'generating'" role="status">裁判正在评阅。可查询当前结果。</p>
      <div v-if="verdict.score && !compact" class="jury-score">
        <h4>{{ outcomes[verdict.score.outcome] }} <span>{{ verdict.score.user_total }} : {{ verdict.score.assistant_total }}</span></h4>
        <p>{{ verdict.score.source === 'ai' ? '模型裁决' : '本地演示评分' }}</p>
        <p v-if="verdict.elo_delta != null">ELO {{ verdict.elo_delta > 0 ? '+' : '' }}{{ verdict.elo_delta }}</p>
        <p v-else>本场暂无正式积分结算</p>
        <table aria-label="五维评分">
          <thead><tr><th>维度</th><th>我方</th><th>AI</th></tr></thead>
          <tbody><tr v-for="(dimension, i) in dimensions" :key="dimension">
            <th scope="row">{{ dimension }}</th>
            <td><meter min="0" max="100" :value="verdict.score.user[i] ?? 0" /> {{ verdict.score.user[i] }}</td>
            <td><meter min="0" max="100" :value="verdict.score.assistant[i] ?? 0" /> {{ verdict.score.assistant[i] }}</td>
          </tr></tbody>
        </table>
      </div>
      <ul v-if="verdict.seats.length" class="pool seat-results" aria-label="各席裁判意见">
        <li v-for="seat in verdict.seats" :key="seat.id" data-jury-seat>
          <strong>{{ seat.judge_name }}</strong><span>{{ seat.model_alias }}</span>
          <p v-if="seat.source === 'local' || seat.source === 'demo'">本地演示</p>
          <p v-else>个人模型</p>
          <p v-if="seat.user && seat.assistant">我方 {{ seat.user.join(' / ') }} · AI {{ seat.assistant.join(' / ') }}</p>
          <p v-if="seat.reason">{{ seat.reason }}</p>
          <template v-if="seat.status === 'failed'">
            <p>此席裁决失败，其他席位结果仍可查看。</p>
            <Button size="small" :disabled="busy" @click="retry(seat.id)">重试此席</Button>
          </template>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.jury { margin-block: 22px; border: 1px solid var(--app-border); border-radius: var(--app-radius-panel); padding: 16px; }
header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
h3, h4 { margin: 0; font-family: var(--app-serif); }
details { margin-block: 12px; }
summary { cursor: pointer; }
.judge-form { display: grid; gap: 10px; margin-block: 10px; }
.judge-form input, .judge-form textarea, select { display: block; width: 100%; padding: 6px; border: 1px solid var(--app-input-border); border-radius: 8px; background: var(--app-surface); color: inherit; }
.pool { list-style: none; padding: 0; }
.pool li { padding-block: 8px; border-bottom: 1px solid var(--app-border); overflow-wrap: anywhere; }
.pool span { margin-inline-start: 10px; color: var(--app-text-muted); }
.pool p { margin-block: 4px; }
.judge-choice { display: inline-flex; align-items: center; gap: 5px; margin: 4px 10px 4px 0; }
.model-choice { display: block; margin-block: 8px; }
.jury-score { margin-block: 15px; }
.jury-score span { margin-inline-start: 8px; font-variant-numeric: tabular-nums; }
table { width: 100%; text-align: left; }
th, td { padding: 4px; }
meter { width: min(60%, 110px); }
.jury-report { margin: 0; min-width: 0; padding: 20px; border-color: var(--df-stone-200); border-radius: var(--df-radius-2xl); background: var(--df-surface); box-shadow: var(--df-shadow-sm); }
.jury-report h3 { font-size: 16px; }
.jury-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.jury-report .judge-gold { color: var(--df-amber-900); background: var(--df-gold-light); }
.jury-report .judge-primary { color: var(--df-surface); background: var(--df-pro); }
.jury-report fieldset { min-width: 0; padding: 8px 12px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-xl); background: var(--df-paper); }
.jury-report .judge-choice { padding: 5px 8px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-lg); background: var(--df-surface); }
.jury-report .judge-choice:has(input:checked) { border-color: var(--df-pro); color: var(--df-pro); }
.jury-report .model-grid, .jury-report .seat-results { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 12px; }
.jury-report .model-choice, .jury-report .seat-results li { padding: 12px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-xl); background: var(--df-paper); }
dialog { box-sizing: border-box; width: min(460px, calc(100% - 32px)); max-height: calc(100% - 32px); padding: 20px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-2xl); color: var(--df-ink); background: var(--df-surface); }
dialog::backdrop { background: rgb(0 0 0 / .45); }
</style>
