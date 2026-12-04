<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId } from 'vue'
import { ApiError, type ApiClient } from '../api/client'
import { createPersonalModelApi, type ModelBalance } from '../api/personalModel'
import type { OwnActivity, UsageSceneItem } from '../api/profile'

export interface ModelUsageCardProps {
  client: ApiClient
  /** 本人活动与账本；缺失时仍展示余额和预算设置。 */
  activity?: OwnActivity | null
}

const props = withDefaults(defineProps<ModelUsageCardProps>(), { activity: null })

type BalanceState = 'loading' | 'ready' | 'unsupported' | 'unconfigured' | 'unavailable' | 'failed' | 'error'

const BUDGET_KEY = 'siyige.usageBudgetCny'
const PROVIDER_NAMES: Record<string, string> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  doubao: '豆包 · 火山方舟',
  custom: '自定义服务',
}
const PROVIDER_CONSOLE: Record<string, string> = {
  deepseek: 'https://platform.deepseek.com/usage',
  openai: 'https://platform.openai.com/usage',
  doubao: 'https://console.volcengine.com/ark',
}

const api = createPersonalModelApi(props.client)
const uid = useId()
const headingId = `usage-heading-${uid}`
const budgetInputId = `usage-budget-${uid}`
const balance = ref<ModelBalance>()
const state = ref<BalanceState>('loading')
const refreshing = ref(false)
const errorText = ref('')
const budget = ref<number | null>(readBudget())
const budgetDraft = ref(budget.value === null ? '' : String(budget.value))
const budgetNotice = ref('')
let balanceRequest = 0
let disposed = false

function readBudget(): number | null {
  try {
    const raw = window.localStorage.getItem(BUDGET_KEY)
    if (!raw) return null
    const value = Number(raw)
    return Number.isFinite(value) && value > 0 && value <= 1_000_000 ? value : null
  } catch {
    return null
  }
}

function writeBudget(value: number | null) {
  try {
    if (value === null) window.localStorage.removeItem(BUDGET_KEY)
    else window.localStorage.setItem(BUDGET_KEY, String(value))
  } catch {
    // 隐私模式禁用存储时只在本次会话生效，不影响页面其余功能。
  }
}

function saveBudget() {
  const raw = String(budgetDraft.value ?? '').trim()
  const value = Number(raw)
  if (!raw || !Number.isFinite(value) || value <= 0) {
    clearBudget()
    return
  }
  budget.value = Math.round(value * 100) / 100
  budgetDraft.value = String(budget.value)
  writeBudget(budget.value)
  budgetNotice.value = `月度预算提醒线已保存为 ${money(budget.value)}。`
}

function clearBudget() {
  budget.value = null
  budgetDraft.value = ''
  writeBudget(null)
  budgetNotice.value = '已关闭月度预算提醒。'
}

function classify(data: ModelBalance): BalanceState {
  if (!data.configured) return 'unconfigured'
  if (!data.supported) return 'unsupported'
  if (data.error_code || !data.total_balance) return 'failed'
  return 'ready'
}

async function loadBalance(refresh = false) {
  if (disposed || (refresh && refreshing.value)) return
  const request = ++balanceRequest
  if (refresh) refreshing.value = true
  else if (!balance.value) state.value = 'loading'
  errorText.value = ''
  try {
    const data = await api.balance(refresh)
    if (disposed || request !== balanceRequest) return
    balance.value = data
    state.value = classify(data)
  } catch (cause) {
    if (disposed || request !== balanceRequest) return
    if (cause instanceof ApiError && cause.status === 404) {
      state.value = 'unavailable'
      return
    }
    errorText.value = cause instanceof ApiError ? cause.message : '余额读取失败，请稍后手动重试。'
    state.value = balance.value ? classify(balance.value) : 'error'
  } finally {
    if (!disposed && request === balanceRequest) refreshing.value = false
  }
}

onMounted(() => { void loadBalance(false) })
onUnmounted(() => {
  disposed = true
  balanceRequest += 1
})

const provider = computed(() => balance.value?.provider ?? '')
const providerName = computed(() => PROVIDER_NAMES[provider.value] ?? '个人模型')
const consoleUrl = computed(() => {
  const server = balance.value?.console_url
  if (server && /^https:\/\//i.test(server)) return server
  return PROVIDER_CONSOLE[provider.value] ?? ''
})
const currency = computed(() => balance.value?.currency || 'CNY')
const currencyMark = computed(() => currency.value === 'CNY' ? '¥' : `${currency.value} `)
const balanceAmount = computed(() => {
  const raw = balance.value?.total_balance
  if (!raw) return ''
  const amount = Number(raw)
  return Number.isFinite(amount) ? amount.toFixed(2) : ''
})
const checkedLabel = computed(() => {
  const value = balance.value?.checked_at
  if (!value) return '尚未刷新'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '尚未刷新'
  return date.toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  })
})
const balanceMessage = computed(() => errorText.value || balance.value?.message || '')

function money(value: number | string | undefined) {
  if (value === undefined || value === '') return '—'
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '—'
  return `${currencyMark.value}${amount.toFixed(2)}`
}

function formatTokens(value: number) {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(2).replace(/\.?0+$/, '')} 亿`
  if (value >= 10_000) return `${(value / 10_000).toFixed(1).replace(/\.0$/, '')} 万`
  return value.toLocaleString('zh-CN')
}

const ledger = computed(() => props.activity)
const monthTokens = computed(() => {
  const now = new Date()
  const prefix = `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, '0')}`
  return (ledger.value?.days ?? [])
    .filter(day => day.date.startsWith(prefix))
    .reduce((sum, day) => sum + day.tokens, 0)
})
const monthCost = computed(() => {
  const value = ledger.value
  if (!value || value.summary.total_tokens <= 0) return 0
  return monthTokens.value * (value.summary.estimated_cost_cny / value.summary.total_tokens)
})
const overBudget = computed(() => (
  budget.value !== null && monthCost.value > 0 && monthCost.value > budget.value
))

interface SceneRow extends UsageSceneItem {
  tokens: number
  rank: number
  percent: number
}

const scenes = computed<SceneRow[]>(() => {
  const rows = (ledger.value?.usage_by_scene ?? [])
    .map(item => ({ ...item, tokens: item.input_tokens + item.output_tokens }))
    .filter(item => item.calls > 0 || item.tokens > 0 || item.estimated_cost_cny > 0)
    .sort((left, right) => right.tokens - left.tokens || right.calls - left.calls)
  const total = rows.reduce((sum, item) => sum + item.tokens, 0)
  return rows.map((item, index) => ({
    ...item,
    rank: Math.min(index, 4),
    percent: total > 0 ? Math.min(100, Math.max(0, item.tokens / total * 100)) : 0,
  }))
})
</script>

<template>
  <section class="usage-card" :aria-labelledby="headingId">
    <header class="card-head">
      <div class="head-copy">
        <h3 :id="headingId">模型余额与用量账本</h3>
        <p>余额取自服务商账单接口，用量由思弈阁在本地估算；两端都不读取或展示 Key。</p>
      </div>
      <span class="scope-badge">仅本人可见</span>
    </header>

    <div class="usage-grid">
      <section class="pane balance-pane" aria-labelledby="usage-balance-title">
        <div class="pane-head">
          <h4 id="usage-balance-title">账户余额</h4>
          <span v-if="balance?.provider" class="provider-chip">{{ providerName }}</span>
        </div>

        <div v-if="state === 'loading'" class="pane-note" role="status">正在读取余额…</div>

        <template v-else-if="state === 'ready'">
          <div class="balance-block">
            <p class="balance-figure"><small>{{ currencyMark }}</small>{{ balanceAmount }}</p>
            <span class="balance-caption">{{ balance?.is_available === false ? '当前账户不可用' : '当前可用余额' }}</span>
          </div>
          <dl class="balance-split">
            <div><dt>赠送</dt><dd>{{ money(balance?.granted_balance) }}</dd></div>
            <div><dt>充值</dt><dd>{{ money(balance?.topped_up_balance) }}</dd></div>
          </dl>
          <p v-if="balanceMessage" class="balance-note">{{ balanceMessage }}</p>
          <p class="balance-meta">
            上次刷新 {{ checkedLabel }}<template v-if="balance?.cached"> · 缓存结果</template>
          </p>
          <div class="pane-actions">
            <button type="button" class="mini-button" :disabled="refreshing" @click="loadBalance(true)">
              {{ refreshing ? '刷新中…' : '刷新余额' }}
            </button>
            <a v-if="consoleUrl" class="text-link" :href="consoleUrl" target="_blank" rel="noopener noreferrer">官方账单 ↗</a>
          </div>
        </template>

        <template v-else-if="state === 'unsupported'">
          <p class="pane-note">
            暂不支持 Key 直查余额
            <small>{{ providerName }} 未开放账单接口，可前往官方控制台查看。</small>
          </p>
          <div class="pane-actions">
            <a v-if="consoleUrl" class="text-link" :href="consoleUrl" target="_blank" rel="noopener noreferrer">前往官方控制台 ↗</a>
            <button type="button" class="mini-button" :disabled="refreshing" @click="loadBalance(true)">
              {{ refreshing ? '刷新中…' : '刷新' }}
            </button>
          </div>
        </template>

        <template v-else-if="state === 'unconfigured'">
          <p class="pane-note">
            还没有配置主模型
            <small>在页面右上角「接入真实模型」保存自己的 Key，这里就会显示余额。</small>
          </p>
        </template>

        <template v-else-if="state === 'unavailable'">
          <p class="pane-note">
            余额查询暂未开放
            <small>当前部署还没有接通账单接口，可在服务商控制台自助查看。</small>
          </p>
          <div class="pane-actions">
            <a v-if="consoleUrl" class="text-link" :href="consoleUrl" target="_blank" rel="noopener noreferrer">前往官方控制台 ↗</a>
            <button type="button" class="mini-button" :disabled="refreshing" @click="loadBalance(true)">
              {{ refreshing ? '刷新中…' : '重试' }}
            </button>
          </div>
        </template>

        <template v-else>
          <p class="pane-note" :class="{ 'is-error': state === 'error' }" role="alert">
            {{ state === 'failed' ? '暂时无法获取当前余额' : '余额读取失败' }}
            <small>{{ balanceMessage || '请稍后手动刷新，或前往官方控制台核对。' }}</small>
          </p>
          <div class="pane-actions">
            <button type="button" class="mini-button" :disabled="refreshing" @click="loadBalance(true)">
              {{ refreshing ? '刷新中…' : '重试' }}
            </button>
            <a v-if="consoleUrl" class="text-link" :href="consoleUrl" target="_blank" rel="noopener noreferrer">官方账单 ↗</a>
          </div>
        </template>
      </section>

      <section class="pane ledger-pane" aria-labelledby="usage-ledger-title">
        <div class="pane-head">
          <h4 id="usage-ledger-title">思弈阁用量账本</h4>
          <span v-if="overBudget" class="budget-badge" role="status">已超月度提醒线</span>
          <span v-else class="pane-hint">本地估算</span>
        </div>

        <template v-if="ledger">
          <dl class="ledger-figures">
            <div>
              <dt>累计消耗 Token</dt>
              <dd>{{ formatTokens(ledger.summary.total_tokens) }}<small>Token</small></dd>
            </div>
            <div>
              <dt>估算花费</dt>
              <dd>{{ money(ledger.summary.estimated_cost_cny) }}</dd>
            </div>
            <div>
              <dt>本月估算</dt>
              <dd>{{ money(monthCost) }}</dd>
            </div>
          </dl>

          <div v-if="scenes.length" class="scene-bars" role="list" aria-label="按场景拆分的 Token 占比">
            <div v-for="scene in scenes" :key="scene.scene" class="scene-row" role="listitem">
              <span class="scene-label">{{ scene.label }}</span>
              <span
                class="scene-track"
                role="progressbar"
                :aria-label="`${scene.label}占全部 Token 比例`"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="Math.round(scene.percent)"
              >
                <i class="scene-fill" :data-rank="scene.rank" :style="{ width: `${scene.percent}%` }"></i>
              </span>
              <span class="scene-value">{{ scene.percent.toFixed(0) }}%</span>
            </div>
          </div>
          <p v-else class="pane-note">还没有可统计的模型调用。<small>完成一次对辩、批注或道场后，这里会显示场景占比。</small></p>
        </template>
        <p v-else class="pane-note">
          用量账本暂不可用
          <small>完成一次对辩或道场后，这里会显示 Token 与花费估算。</small>
        </p>

        <div class="budget-row">
          <label :for="budgetInputId">月度预算提醒线</label>
          <input
            :id="budgetInputId"
            v-model="budgetDraft"
            type="number"
            min="0.01"
            max="1000000"
            step="0.01"
            inputmode="decimal"
            placeholder="未设置"
          />
          <button type="button" class="mini-button" @click="saveBudget">保存</button>
          <button v-if="budget !== null" type="button" class="mini-button ghost" @click="clearBudget">清除</button>
        </div>
        <p class="budget-hint">提醒线只保存在当前浏览器；超出时会显示琥珀金提示，不阻断模型调用。</p>
        <p v-if="budgetNotice" class="budget-notice" role="status">{{ budgetNotice }}</p>
        <p v-else-if="overBudget" class="budget-notice">
          本月估算 {{ money(monthCost) }}，已高于提醒线 {{ money(budget ?? 0) }}。
        </p>
      </section>
    </div>
  </section>
</template>

<style scoped>
.usage-card {
  min-width: 0;
  padding: 20px;
  border: 1px solid var(--df-card-border);
  border-radius: var(--df-card-radius);
  background: var(--df-card-bg);
  box-shadow: var(--df-card-shadow);
  font-family: var(--df-font-body);
  font-variant-numeric: tabular-nums;
}
.usage-card :is(h3, h4, p, dl, dd) { margin: 0; }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px 14px; flex-wrap: wrap; }
.head-copy { min-width: 0; }
.head-copy h3 { color: var(--df-ink); font: 700 15px/1.4 var(--df-font-serif); }
.head-copy p { margin-top: 4px; color: var(--df-stone-500); font-size: 12px; line-height: 1.6; }
.scope-badge {
  flex: none;
  padding: 2px 8px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-radius-pill);
  color: var(--df-stone-500);
  background: var(--df-inset-bg);
  font-size: 11px;
  font-weight: 600;
}
.usage-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; margin-top: 16px; }
.pane {
  display: grid;
  align-content: start;
  gap: 10px;
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-inset-radius);
  background: var(--df-inset-bg);
}
.pane-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.pane-head h4 { color: var(--df-ink); font-size: 13px; font-weight: 700; line-height: 1.5; }
.provider-chip {
  padding: 1px 7px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-radius-pill);
  color: var(--df-stone-600);
  background: var(--df-card-bg);
  font-size: 11px;
  font-weight: 600;
}
.pane-hint { color: var(--df-stone-400); font-size: 11px; }
.budget-badge {
  padding: 2px 8px;
  border: 1px solid var(--df-amber-300);
  border-radius: var(--df-radius-pill);
  color: var(--df-amber-800);
  background: var(--df-gold-light);
  font-size: 11px;
  font-weight: 700;
}
.balance-block { display: grid; gap: 2px; }
.balance-figure {
  color: var(--df-jade);
  font: 700 clamp(30px, 4vw, 42px)/1.05 var(--df-font-serif);
  font-variant-numeric: tabular-nums;
  letter-spacing: -.02em;
  overflow-wrap: anywhere;
}
.balance-figure small { margin-inline-end: 3px; font-size: .52em; font-weight: 600; }
.balance-caption { color: var(--df-stone-500); font-size: 12px; }
.balance-split { display: flex; flex-wrap: wrap; gap: 4px 16px; }
.balance-split > div { display: flex; align-items: baseline; gap: 5px; }
.balance-split dt { color: var(--df-stone-500); font-size: 11px; }
.balance-split dd { color: var(--df-stone-700); font: 600 12px/1.45 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.balance-meta { color: var(--df-stone-400); font-size: 11px; line-height: 1.5; }
.balance-note { color: var(--df-amber-800); font-size: 11px; line-height: 1.55; }
.pane-note { display: grid; gap: 3px; color: var(--df-stone-600); font-size: 13px; line-height: 1.6; }
.pane-note small { color: var(--df-stone-500); font-size: 12px; line-height: 1.6; }
.pane-note.is-error { color: var(--df-red-700); }
.pane-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.mini-button {
  min-height: 30px;
  padding: 4px 11px;
  border: 1px solid var(--df-stone-200);
  border-radius: 8px;
  color: var(--df-stone-600);
  background: var(--df-card-bg);
  font: 600 12px/1.1 var(--df-font-body);
  cursor: pointer;
  transition: border-color .15s, color .15s, background-color .15s;
}
.mini-button:hover:not(:disabled) { border-color: var(--df-stone-300); color: var(--df-ink); background: var(--df-stone-50); }
.mini-button:disabled { cursor: not-allowed; opacity: .55; }
.mini-button.ghost { border-color: transparent; color: var(--df-stone-500); background: transparent; }
.text-link { color: var(--df-jade); font-size: 12px; font-weight: 650; text-decoration: none; }
.text-link:hover { text-decoration: underline; }
.ledger-figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(94px, 1fr)); gap: 8px; }
.ledger-figures > div {
  display: grid;
  gap: 3px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-inset-radius);
  background: var(--df-card-bg);
}
.ledger-figures dt { color: var(--df-stone-500); font-size: 11px; }
.ledger-figures dd {
  color: var(--df-ink);
  font: 700 16px/1.3 var(--df-font-serif);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.ledger-figures dd small { margin-inline-start: 3px; color: var(--df-stone-400); font: 500 11px/1 var(--df-font-body); }
.scene-bars { display: grid; gap: 7px; }
.scene-row { display: grid; grid-template-columns: minmax(5em, 6.8em) minmax(0, 1fr) 2.7em; align-items: center; gap: 8px; }
.scene-label {
  color: var(--df-stone-600);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.scene-track { display: block; height: 8px; border-radius: 999px; background: var(--df-stone-100); overflow: hidden; }
.scene-fill { display: block; height: 100%; border-radius: 999px; background: #0f766e; transition: width .25s ease; }
.scene-fill[data-rank='1'] { background: #14b8a6; }
.scene-fill[data-rank='2'] { background: #2dd4bf; }
.scene-fill[data-rank='3'] { background: #5eead4; }
.scene-fill[data-rank='4'] { background: #99f6e4; }
.scene-value { color: var(--df-stone-500); font: 600 12px/1 var(--df-font-mono); font-variant-numeric: tabular-nums; text-align: end; }
.budget-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  padding-top: 10px;
  border-top: 1px solid var(--df-inset-border);
}
.budget-row label { color: var(--df-stone-600); font-size: 11px; font-weight: 600; }
.budget-row input {
  width: 84px;
  min-height: 30px;
  padding: 4px 9px;
  border: 1px solid var(--df-stone-300);
  border-radius: 8px;
  color: var(--df-ink);
  background: var(--df-card-bg);
  font: 600 12px/1 var(--df-font-mono);
  font-variant-numeric: tabular-nums;
}
.budget-row input:focus { outline: 0; border-color: var(--df-jade); box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-jade) 22%, transparent); }
.budget-hint, .budget-notice { color: var(--df-stone-500); font-size: 11px; line-height: 1.6; }
.budget-notice { color: var(--df-amber-800); }
:global(:root[data-theme='dark']) .scene-fill[data-rank='0'] { background: #2dd4bf; }
:global(:root[data-theme='dark']) .scene-fill[data-rank='1'] { background: #14b8a6; }
:global(:root[data-theme='dark']) .scene-fill[data-rank='2'] { background: #0d9488; }
:global(:root[data-theme='dark']) .scene-fill[data-rank='3'] { background: #0f766e; }
:global(:root[data-theme='dark']) .scene-fill[data-rank='4'] { background: #115e59; }
:global(:root[data-theme='dark']) .mini-button:hover:not(:disabled) { background: var(--df-stone-100); }
@media (min-width: 860px) {
  .usage-grid { grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); }
  .pane { padding: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .scene-fill { transition: none; }
}
</style>
