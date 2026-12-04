<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Button } from '@arco-design/web-vue'
import { ApiError, type ApiClient } from '../api/client'
import { createPersonalModelApi, type ModelBalance } from '../api/personalModel'
import { createJuryApi, type JuryModel } from '../api/jury'
import type { PersonalModelProvider, PersonalModelStatus } from '../types/api'

const props = defineProps<{ client: ApiClient }>()
const emit = defineEmits<{ 'status-change': [status: PersonalModelStatus] }>()
const api = createPersonalModelApi(props.client)
const juryApi = createJuryApi(props.client, '')

type ProviderInfo = {
  value: PersonalModelProvider
  name: string
  mark: string
  description: string
  docs?: string
  modelPreset: string
  modelPlaceholder: string
  modelHint: string
}

const providers: ProviderInfo[] = [
  {
    value: 'deepseek', name: 'DeepSeek', mark: 'DS', description: '中文论证与长文本推理',
    docs: 'https://api-docs.deepseek.com/zh-cn/', modelPreset: 'deepseek-chat', modelPlaceholder: 'deepseek-chat',
    modelHint: '推荐 deepseek-chat；需要更强的推理可填 deepseek-reasoner。',
  },
  {
    value: 'openai', name: 'OpenAI GPT', mark: 'AI', description: '通用对话与结构化输出',
    docs: 'https://platform.openai.com/docs/quickstart', modelPreset: 'gpt-4o-mini', modelPlaceholder: 'gpt-4o-mini',
    modelHint: '推荐 gpt-4o-mini；填写账号实际可用的模型 ID。',
  },
  {
    value: 'doubao', name: '豆包 · 火山方舟', mark: '豆', description: '国内低延迟模型服务',
    docs: 'https://www.volcengine.com/docs/82379/1399008', modelPreset: '', modelPlaceholder: 'ep-xxxxxxxx（推理接入点 ID）或模型名',
    modelHint: '填写火山方舟推理接入点 ID（ep- 开头）或模型名称。',
  },
  {
    value: 'custom', name: '自定义服务', mark: '↗', description: '任意 OpenAI 兼容 HTTPS 端点',
    modelPreset: '', modelPlaceholder: '例如 gpt-4o-mini', modelHint: '填写兼容服务实际支持的模型 ID。',
  },
]
const providerMap = Object.fromEntries(providers.map(item => [item.value, item])) as Record<PersonalModelProvider, ProviderInfo>
const knownPresets = new Set(providers.map(item => item.modelPreset).filter(Boolean))

const status = ref<PersonalModelStatus>()
const provider = ref<PersonalModelProvider>('deepseek')
const model = ref(providerMap.deepseek.modelPreset)
const alias = ref('')
const baseUrl = ref('')
const key = ref('')
const pending = ref<'load' | 'save' | 'test' | 'remove' | 'save-judge' | null>(null)
const judgeBusy = ref('')
const judgeModels = ref<JuryModel[]>([])
const judgeTestState = ref<Record<string, 'testing' | 'ok' | 'fail'>>({})
const notice = ref('')
const error = ref('')
const confirmRemove = ref(false)
const balance = ref<ModelBalance>()
const balanceState = ref<'loading' | 'ready' | 'unsupported' | 'unconfigured' | 'unavailable' | 'error'>('loading')
const balanceBusy = ref(false)
const balanceError = ref('')
let balanceRequest = 0
let active = true

const currentProvider = computed(() => providerMap[provider.value])
const docsUrl = computed(() => currentProvider.value.docs ?? '')
const balanceProvider = computed(() => balance.value?.provider ?? '')
const balanceConsoleUrl = computed(() => {
  const server = balance.value?.console_url
  if (server && /^https:\/\//i.test(server)) return server
  if (balanceProvider.value === 'deepseek') return 'https://platform.deepseek.com/usage'
  if (balanceProvider.value === 'openai') return 'https://platform.openai.com/usage'
  if (balanceProvider.value === 'doubao') return 'https://console.volcengine.com/ark'
  return ''
})
const balanceMark = computed(() => (balance.value?.currency ?? 'CNY') === 'CNY' ? '¥' : `${balance.value?.currency ?? ''} `)
const balanceAmount = computed(() => {
  const raw = balance.value?.total_balance
  if (!raw) return ''
  const amount = Number(raw)
  return Number.isFinite(amount) ? amount.toFixed(2) : ''
})
const balanceTitle = computed(() => balanceError.value || balance.value?.message || '点击刷新余额')
const canSave = computed(() => Boolean(status.value?.enabled) && Boolean(model.value.trim()) && Boolean(alias.value.trim())
  && key.value.trim().length >= 16 && (provider.value !== 'custom' || baseUrl.value.trim().startsWith('https://')))

function classifyBalance(data: ModelBalance) {
  if (!data.configured) return 'unconfigured' as const
  if (!data.supported) return 'unsupported' as const
  if (data.error_code || !data.total_balance) return 'error' as const
  return 'ready' as const
}

function resetBalance() {
  balanceRequest += 1
  balance.value = undefined
  balanceState.value = 'loading'
  balanceBusy.value = false
  balanceError.value = ''
}

async function loadBalance(refresh = false) {
  if (!active || !status.value?.enabled || !status.value.configured || balanceBusy.value) return
  const request = ++balanceRequest
  balanceBusy.value = true
  balanceError.value = ''
  if (!balance.value) balanceState.value = 'loading'
  try {
    const data = await api.balance(refresh)
    if (!active || request !== balanceRequest) return
    balance.value = data
    balanceState.value = classifyBalance(data)
  } catch (cause) {
    if (!active || request !== balanceRequest) return
    if (cause instanceof ApiError && cause.status === 404) {
      balanceState.value = 'unavailable'
      return
    }
    balanceError.value = cause instanceof ApiError ? cause.message : '余额读取失败，请稍后重试。'
    balanceState.value = balance.value ? classifyBalance(balance.value) : 'error'
  } finally {
    if (active && request === balanceRequest) balanceBusy.value = false
  }
}

function refreshBalance() {
  void loadBalance(true)
}

watch(provider, next => {
  const value = model.value.trim()
  if (!value || knownPresets.has(value)) model.value = providerMap[next].modelPreset
})

async function run(action: NonNullable<typeof pending.value>, operation: () => Promise<void>) {
  if (pending.value) return
  pending.value = action
  error.value = ''
  notice.value = ''
  try { await operation() }
  catch (cause) {
    if (active) error.value = cause instanceof ApiError ? cause.message : '操作未完成，请手动重试。'
  } finally { pending.value = null }
}

function load() {
  return run('load', async () => {
    status.value = await api.get()
    if (!status.value.enabled) return
    void getJudgeModels()
    if (!status.value.configured) {
      resetBalance()
      model.value = providerMap[provider.value].modelPreset
      return
    }
    provider.value = status.value.provider ?? 'deepseek'
    model.value = status.value.model ?? providerMap[provider.value].modelPreset
    alias.value = status.value.alias ?? ''
    baseUrl.value = status.value.base_url ?? ''
    void loadBalance(false)
  })
}

async function getJudgeModels() {
  try {
    const { items } = await juryApi.models()
    if (!active) return
    const saved = items.filter(item => /^[1-9]\d*$/.test(item.id))
    judgeModels.value = saved
    const ids = new Set(saved.map(item => item.id))
    judgeTestState.value = Object.fromEntries(Object.entries(judgeTestState.value).filter(([id]) => ids.has(id)))
  } catch (cause) {
    if (active && cause instanceof ApiError && cause.status !== 404) error.value = cause.message
  }
}

function buildConfig(secret: string) {
  return {
    provider: provider.value,
    model: model.value.trim(),
    alias: alias.value.trim(),
    ...(provider.value === 'custom' ? { base_url: baseUrl.value.trim() } : {}),
    api_key: secret,
  }
}

function save(saveForJudge = false) {
  if (!canSave.value) return
  return run(saveForJudge ? 'save-judge' : 'save', async () => {
    const secret = key.value.trim()
    key.value = ''
    const config = buildConfig(secret)
    if (saveForJudge) {
      await juryApi.addModel(config)
      await getJudgeModels()
      notice.value = '附加裁判模型已保存，可以在多模型裁判团中按别名选择。'
      return
    }
    status.value = await api.save(config)
    if (active) emit('status-change', status.value)
    confirmRemove.value = false
    notice.value = '主模型配置已保存，下一次生成将使用此配置。'
    resetBalance()
    void loadBalance(true)
  })
}

function removeJudgeModel(id: string) {
  if (judgeBusy.value || pending.value) return
  judgeBusy.value = id
  error.value = ''
  notice.value = ''
  void (async () => {
    try {
      await juryApi.removeModel(id)
      await getJudgeModels()
      notice.value = '附加裁判模型已移除。'
    } catch (cause) {
      if (active) error.value = cause instanceof ApiError ? cause.message : '裁判模型移除失败，请重试。'
    } finally {
      if (active) {
        judgeBusy.value = ''
        const next = { ...judgeTestState.value }
        delete next[id]
        judgeTestState.value = next
      }
    }
  })()
}

function testJudgeModel(id: string) {
  if (judgeBusy.value || pending.value) return
  judgeBusy.value = id
  judgeTestState.value = { ...judgeTestState.value, [id]: 'testing' }
  error.value = ''
  notice.value = ''
  void (async () => {
    try {
      await juryApi.testModel(id)
      if (!active) return
      judgeTestState.value = { ...judgeTestState.value, [id]: 'ok' }
      notice.value = '裁判席模型已通过连接测试。'
    } catch (cause) {
      if (!active) return
      judgeTestState.value = { ...judgeTestState.value, [id]: 'fail' }
      error.value = cause instanceof ApiError ? cause.message : '裁判席模型连接测试失败，请重试。'
    } finally {
      if (active) judgeBusy.value = ''
    }
  })()
}

function testConnection() {
  if (!status.value?.configured) return
  return run('test', async () => {
    await api.test()
    status.value = await api.get()
    notice.value = '主模型已通过连接测试。'
  })
}

function remove() {
  if (!status.value?.configured || !confirmRemove.value) return
  return run('remove', async () => {
    await api.remove()
    status.value = { enabled: true, configured: false }
    if (active) emit('status-change', status.value)
    key.value = ''
    resetBalance()
    confirmRemove.value = false
    notice.value = '主模型已移除，之后可重新录入。'
  })
}

onMounted(load)
onUnmounted(() => {
  active = false
  balanceRequest += 1
  key.value = ''
})
</script>

<template>
  <section class="model-settings" aria-label="模型连接设置" :aria-busy="pending !== null">
    <p v-if="pending === 'load'" role="status">正在读取模型配置…</p>
    <template v-if="status?.enabled">
      <section class="model-manager" aria-label="已配置模型管理">
        <header class="manager-head">
          <h3>已配置模型</h3>
          <p>主模型负责全部真实生成；裁判席模型只用于多模型裁判团分票。</p>
        </header>
        <div class="model-list">
          <article class="model-row">
            <div class="model-row-head">
              <span class="role-tag primary">主模型</span>
              <strong>{{ status.configured ? status.alias || '个人模型' : '尚未配置主模型' }}</strong>
              <div v-if="status.configured" class="model-status-group">
                <span class="model-state">
                  <i class="state-dot" :class="status.verified ? 'ok' : 'warn'" aria-hidden="true"></i>
                  {{ status.verified ? '已连接' : '待验证' }}
                </span>
                <span v-if="balanceState === 'loading'" class="balance-pill is-loading" role="status">
                  余额读取中…
                </span>
                <button
                  v-else-if="balanceState === 'ready'"
                  type="button"
                  class="balance-pill is-action"
                  :disabled="balanceBusy"
                  :title="balanceTitle"
                  :aria-label="`余额 ${balanceMark}${balanceAmount}，点击刷新`"
                  @click="refreshBalance"
                >
                  <span>余额 {{ balanceMark }}{{ balanceAmount }}</span>
                  <svg class="balance-refresh" width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 4v5h5M4 13a8.1 8.1 0 0 0 15.5 2M20 20v-5h-5" />
                  </svg>
                </button>
                <a
                  v-else-if="balanceState === 'unsupported' && balanceConsoleUrl"
                  class="balance-link"
                  :href="balanceConsoleUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >查看官方账单 ↗</a>
                <span v-else-if="balanceState === 'unsupported'" class="balance-pill is-muted">暂不支持直查余额</span>
                <span v-else-if="balanceState === 'unavailable'" class="balance-pill is-muted">余额查询暂未开放</span>
                <button
                  v-else
                  type="button"
                  class="balance-pill is-muted"
                  :disabled="balanceBusy"
                  :title="balanceTitle"
                  @click="refreshBalance"
                >
                  余额暂不可查
                  <svg class="balance-refresh" width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 4v5h5M4 13a8.1 8.1 0 0 0 15.5 2M20 20v-5h-5" />
                  </svg>
                </button>
              </div>
            </div>
            <p class="usage">用于对辩、教练批注、队友/框架/锦囊、修订重评、道场 AI 与默认裁判。</p>
            <div v-if="status.configured" class="row-actions">
              <button type="button" class="row-btn" :disabled="pending !== null" @click="testConnection">
                {{ pending === 'test' ? '测试中…' : '测试' }}
              </button>
              <button type="button" class="row-btn danger" :disabled="pending !== null" @click="confirmRemove = !confirmRemove">移除</button>
            </div>
            <p v-else class="row-empty">在下方表单保存后显示在这里。</p>
          </article>

          <article v-for="item in judgeModels" :key="item.id" class="model-row">
            <div class="model-row-head">
              <span class="role-tag">裁判席</span>
              <strong>{{ item.alias }}</strong>
              <span class="model-state" :data-judge-test-state="judgeTestState[item.id] ?? 'saved'" role="status">
                <i
                  class="state-dot"
                  :class="judgeTestState[item.id] === 'fail' ? 'fail' : judgeTestState[item.id] === 'testing' ? 'warn' : 'ok'"
                  aria-hidden="true"
                ></i>
                {{ judgeTestState[item.id] === 'testing' ? '测试中' : judgeTestState[item.id] === 'ok' ? '已连接' : judgeTestState[item.id] === 'fail' ? '连接失败' : '已保存' }}
              </span>
            </div>
            <p class="usage">用于多模型裁判团分票，不替代主模型。</p>
            <div class="row-actions">
              <button type="button" class="row-btn" data-judge-test :disabled="!!judgeBusy || pending !== null" @click="testJudgeModel(item.id)">
                {{ judgeTestState[item.id] === 'testing' ? '测试中…' : '测试' }}
              </button>
              <button type="button" class="row-btn danger" :disabled="!!judgeBusy || pending !== null" @click="removeJudgeModel(item.id)">
                {{ judgeBusy === item.id && judgeTestState[item.id] !== 'testing' ? '移除中…' : '移除' }}
              </button>
            </div>
          </article>

          <p v-if="!judgeModels.length" class="judge-empty">
            还没有裁判席模型，可在下方表单点击「保存为裁判席模型」添加。
          </p>
        </div>

        <div v-if="confirmRemove" class="remove-confirm" role="group" aria-label="确认移除主模型">
          <p>移除会删除已保存的主模型配置，裁判席模型不受影响；之后可重新录入。</p>
          <div class="confirm-actions">
            <button type="button" class="row-btn danger" :disabled="pending !== null" @click="remove">
              {{ pending === 'remove' ? '移除中…' : '确认移除' }}
            </button>
            <button type="button" class="row-btn" :disabled="pending !== null" @click="confirmRemove = false">返回</button>
          </div>
        </div>
      </section>

      <form class="model-form" @submit.prevent="save()">
        <header class="form-head">
          <h3>{{ status.configured ? '更新模型配置' : '接入一个新的模型' }}</h3>
          <p>密钥由服务端加密保存，前端只展示别名，不写入本地存储。</p>
        </header>
        <fieldset class="model-fields" :disabled="pending !== null">
          <div class="field">
            <span id="neon-provider-label" class="field-label">服务商</span>
            <div class="provider-grid" role="radiogroup" aria-labelledby="neon-provider-label">
              <button v-for="item in providers" :key="item.value" type="button" class="provider-card"
                :class="{ selected: provider === item.value }" role="radio" :aria-checked="provider === item.value"
                :data-provider="item.value" @click="provider = item.value">
                <span class="provider-mark">{{ item.mark }}</span>
                <strong>{{ item.name }}</strong>
                <small>{{ item.description }}</small>
              </button>
            </div>
          </div>
          <div class="field">
            <label for="neon-model-id">模型 ID</label>
            <input id="neon-model-id" v-model="model" maxlength="128" autocomplete="off"
              :placeholder="currentProvider.modelPlaceholder" required />
            <p class="field-hint">{{ currentProvider.modelHint }}</p>
          </div>
          <div class="field">
            <label for="neon-model-alias">显示别名</label>
            <input id="neon-model-alias" v-model="alias" maxlength="128" autocomplete="off"
              placeholder="例如：我的 DeepSeek" required />
          </div>
          <div v-if="provider === 'custom'" class="field">
            <label for="neon-model-url">API 地址</label>
            <input id="neon-model-url" v-model="baseUrl" type="url" placeholder="https://你的服务/v1" maxlength="512" required />
          </div>
          <div class="field">
            <div class="label-row">
              <label for="neon-model-key">API Key</label>
              <a v-if="docsUrl" class="docs-link" :href="docsUrl" target="_blank" rel="noopener noreferrer">获取对应服务商 Key · 官方教程 ↗</a>
            </div>
            <input id="neon-model-key" v-model="key" type="password" minlength="16" maxlength="256" autocomplete="new-password" required />
          </div>
        </fieldset>
        <p class="hint">「测试」只检查认证与连通性，不发起文本生成。</p>
        <div class="model-actions">
          <Button html-type="submit" type="primary" :loading="pending === 'save'" :disabled="!canSave || pending !== null">保存为主模型</Button>
          <Button :loading="pending === 'save-judge'" :disabled="!canSave || pending !== null" @click="save(true)">保存为裁判席模型</Button>
        </div>
      </form>
    </template>
    <section v-else-if="status" class="demo-state" aria-label="本地演示模式说明">
      <div class="demo-heading">
        <span class="demo-mark">DEMO</span>
        <div>
          <h3>当前运行在本地演示模式</h3>
          <p>该环境未开放个人模型接入，辩词生成由受控演示服务完成，不会读取或保存你的 API Key。</p>
        </div>
      </div>
      <div class="demo-providers">
        <article v-for="item in providers" :key="item.value">
          <span class="provider-mark">{{ item.mark }}</span>
          <div>
            <strong>{{ item.name }}</strong>
            <small>{{ item.description }}</small>
            <a v-if="item.docs" :href="item.docs" target="_blank" rel="noopener noreferrer">官方 API 教程 ↗</a>
          </div>
          <em>待启用</em>
        </article>
      </div>
      <p class="demo-foot">在支持 BYOK 的部署中，可任选以上厂商接入自己的模型；密钥仅由服务端加密保存，前端只展示自定义别名。</p>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" class="model-error" role="alert">{{ error }}</p>
    <Button v-if="error && !status" @click="load">重新读取</Button>
  </section>
</template>

<style scoped>
.model-settings { display: grid; gap: 18px; }
.model-manager { display: grid; gap: 10px; min-width: 0; }
.manager-head h3, .form-head h3 { margin: 0; color: var(--df-ink); font: 700 14px/1.4 var(--df-font-body); }
.manager-head p, .form-head p { margin: 4px 0 0; color: var(--df-stone-500); font-size: 12px; line-height: 1.65; }
.model-list { display: grid; gap: 8px; }
.model-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 2px 12px;
  min-width: 0;
  min-height: 58px;
  padding: 11px 14px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-inset-radius);
  background: var(--df-inset-bg);
  box-shadow: none;
}
.model-row-head { display: flex; align-items: center; gap: 7px; min-width: 0; flex-wrap: wrap; }
.model-row-head strong { color: var(--df-ink); font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
.role-tag {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  color: var(--df-stone-600);
  background: var(--df-stone-100);
  font-size: 11px;
  font-weight: 700;
  line-height: 18px;
  white-space: nowrap;
}
.role-tag.primary { color: var(--df-pro); background: var(--df-pro-light); }
.model-state { display: inline-flex; align-items: center; gap: 5px; color: var(--df-stone-500); font-size: 11px; line-height: 1.2; white-space: nowrap; }
.model-status-group { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.state-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--df-stone-300); }
.state-dot.ok { background: var(--df-jade); }
.state-dot.warn { background: var(--df-gold); }
.state-dot.fail { background: var(--df-pro); }
.balance-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 20px;
  padding: 2px 7px;
  border: 1px solid color-mix(in srgb, var(--df-teal-200) 72%, transparent);
  border-radius: 999px;
  color: var(--df-jade);
  background: var(--df-jade-light);
  font: 650 11px/1.3 var(--df-font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
button.balance-pill { cursor: pointer; }
.balance-pill.is-action:hover:not(:disabled) {
  border-color: var(--df-jade);
  background: color-mix(in srgb, var(--df-jade-light) 76%, var(--df-card-bg));
}
.balance-pill:disabled { cursor: wait; opacity: .65; }
.balance-pill.is-loading,
.balance-pill.is-muted {
  border-color: var(--df-inset-border);
  color: var(--df-stone-500);
  background: var(--df-inset-bg);
  font-family: var(--df-font-body);
  font-weight: 500;
}
.balance-refresh { flex: none; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.balance-link { color: var(--df-jade); font-size: 11px; font-weight: 650; line-height: 1.4; text-decoration: none; white-space: nowrap; }
.balance-link:hover { text-decoration: underline; }
.usage { grid-column: 1; margin: 0; color: var(--df-stone-500); font-size: 11px; line-height: 1.55; }
.row-actions { grid-column: 2; grid-row: 1 / span 2; display: flex; align-items: center; gap: 4px; }
.row-btn {
  min-height: 30px;
  padding: 4px 10px;
  border: 1px solid var(--df-stone-200);
  border-radius: 8px;
  background: var(--df-card-bg);
  color: var(--df-stone-600);
  font: 600 12px/1 var(--df-font-body);
}
.row-btn:hover:not(:disabled) { border-color: var(--df-stone-300); color: var(--df-ink); background: var(--df-stone-50); }
.row-btn.danger { color: var(--df-pro); }
.row-btn.danger:hover:not(:disabled) { border-color: var(--df-red-200); background: var(--df-pro-light); }
.row-btn:disabled { cursor: not-allowed; opacity: .55; }
.row-empty { grid-column: 1; margin: 0; color: var(--df-stone-400); font-size: 11px; line-height: 1.55; }
.judge-empty {
  margin: 0;
  padding: 12px 14px;
  border: 1px dashed var(--df-stone-200);
  border-radius: var(--df-inset-radius);
  color: var(--df-stone-500);
  background: transparent;
  font-size: 12px;
  line-height: 1.65;
}
.remove-confirm { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 9px 12px; border: 1px solid var(--df-red-200); border-radius: var(--df-inset-radius); background: var(--df-pro-light); }
.remove-confirm p { flex: 1; min-width: 180px; margin: 0; color: var(--df-red-900); font-size: 12px; line-height: 1.6; }
.confirm-actions { display: flex; gap: 6px; }
.model-form { display: grid; gap: 12px; padding-top: 14px; border-top: 1px solid var(--df-card-border); }
.model-fields { display: grid; gap: 12px; margin: 0; padding: 0; border: 0; min-width: 0; }
.field { display: grid; gap: 6px; min-width: 0; }
.field-label, .model-fields label { color: var(--df-ink); font-size: 12px; font-weight: 650; }
.model-fields input {
  width: 100%;
  min-height: 42px;
  padding: 8px 12px;
  border: 1px solid var(--df-stone-300);
  border-radius: 10px;
  background: var(--df-card-bg);
  color: var(--app-text);
  font: 400 14px/1.5 var(--df-font-body);
  transition: border-color .15s, box-shadow .15s;
}
.model-fields input:hover:not(:disabled) { border-color: var(--df-stone-400); }
.model-fields input:focus { outline: 0; border-color: var(--df-pro); box-shadow: 0 0 0 3px rgb(201 59 43 / .14); }
.provider-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.provider-card {
  display: grid;
  grid-template-rows: auto auto 1fr;
  align-content: start;
  gap: 5px;
  min-width: 0;
  min-height: 104px;
  padding: 12px;
  border: 1px solid var(--df-card-border);
  border-radius: var(--df-inset-radius);
  background: var(--df-card-bg);
  color: var(--df-stone-700);
  text-align: left;
  transition: border-color .15s, background-color .15s, box-shadow .15s;
}
.provider-card:hover:not(:disabled) { border-color: var(--df-stone-300); background: var(--df-stone-50); }
.provider-card:focus-visible { outline: 2px solid var(--df-pro); outline-offset: 2px; }
.provider-card.selected { border-color: var(--df-pro); background: var(--df-pro-light); box-shadow: inset 0 0 0 1px var(--df-pro); }
.provider-card:disabled { opacity: .6; cursor: not-allowed; }
.provider-mark { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 7px; color: var(--df-stone-600); background: var(--df-stone-100); font: 700 11px/1 var(--df-font-mono); }
.provider-card.selected .provider-mark { color: var(--df-pro); background: var(--df-card-bg); }
.provider-card strong { color: var(--df-ink); font-size: 12px; line-height: 1.4; }
.provider-card.selected strong { color: var(--df-pro); }
.provider-card small { color: var(--df-stone-500); font-size: 11px; line-height: 1.5; }
.label-row { display: flex; align-items: baseline; justify-content: space-between; gap: 6px 10px; flex-wrap: wrap; min-width: 0; }
.docs-link { color: var(--df-pro); font-size: 12px; font-weight: 650; text-decoration: none; }
.docs-link:hover { text-decoration: underline; }
.field-hint { margin: -2px 0 0; color: var(--df-stone-500); font-size: 12px; line-height: 1.6; }
.model-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.model-actions :deep(.arco-btn) { min-height: 38px; padding-inline: 14px; border-radius: 10px; font-size: 12px; font-weight: 600; }
.model-actions :deep(.arco-btn-primary:not([disabled])) { border-color: var(--df-pro); background-color: var(--df-pro); }
.model-actions :deep(.arco-btn-primary:not([disabled]):hover) { border-color: var(--df-red-700); background-color: var(--df-red-700); }
.model-actions :deep(.arco-btn-primary[disabled]) { border-color: var(--df-stone-200); color: var(--df-stone-400); background-color: var(--df-stone-100); }
.hint { margin: 0; color: var(--app-text-muted); font-size: 12px; line-height: 1.6; }
.model-error { margin: 0; color: var(--app-error-text); font-size: 12px; overflow-wrap: anywhere; }
.demo-state { display: grid; gap: 14px; padding: 16px; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); background: var(--df-card-bg); box-shadow: var(--df-card-shadow); }
.demo-heading { display: flex; align-items: flex-start; gap: 11px; }
.demo-mark { flex: none; padding: 4px 8px; border: 1px solid rgb(253 230 138 / .9); border-radius: 8px; color: var(--df-amber-800); background: var(--df-gold-light); font: 700 10px/1 var(--df-font-mono); letter-spacing: .06em; }
.demo-heading h3 { margin: 0; color: var(--df-ink); font: 700 14px/1.4 var(--df-font-body); }
.demo-heading p { margin: 4px 0 0; color: var(--df-stone-500); font-size: 12px; line-height: 1.65; }
.demo-providers { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.demo-providers article { display: flex; align-items: flex-start; gap: 8px; min-width: 0; padding: 9px 10px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); box-shadow: none; }
.demo-providers .provider-mark { display: grid; flex: none; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: var(--df-stone-700); background: var(--df-stone-100); font: 700 11px/1 var(--df-font-mono); }
.demo-providers article > div { display: grid; min-width: 0; flex: 1; gap: 1px; }
.demo-providers strong { color: var(--df-ink); font-size: 12px; line-height: 1.4; }
.demo-providers small { color: var(--df-stone-500); font-size: 11px; line-height: 1.45; overflow-wrap: anywhere; }
.demo-providers a { color: var(--df-pro); font-size: 11px; font-weight: 650; text-decoration: none; }
.demo-providers a:hover { text-decoration: underline; }
.demo-providers em { flex: none; padding: 2px 7px; border-radius: 999px; color: var(--df-stone-600); background: var(--df-stone-100); font-size: 10px; font-style: normal; font-weight: 600; }
.demo-foot { margin: 0; padding-top: 10px; border-top: 1px solid var(--df-stone-200); color: var(--df-stone-500); font-size: 11px; line-height: 1.7; }
@media (max-width: 560px) {
  .provider-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .model-row { grid-template-columns: minmax(0, 1fr); }
  .row-actions { grid-column: 1; grid-row: auto; justify-content: flex-end; }
  .demo-providers { grid-template-columns: minmax(0, 1fr); }
}
</style>
