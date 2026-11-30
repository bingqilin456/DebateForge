<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Button } from '@arco-design/web-vue'
import { ApiError, type ApiClient } from '../api/client'
import { createPersonalModelApi } from '../api/personalModel'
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
    value: 'custom', name: '自定义兼容服务', mark: '↗', description: '任意 OpenAI 兼容 HTTPS 端点',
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
const judgeStatus = ref<Record<string, string>>({})
const notice = ref('')
const error = ref('')
const confirmRemove = ref(false)
let active = true

const currentProvider = computed(() => providerMap[provider.value])
const docsUrl = computed(() => currentProvider.value.docs ?? '')
const canSave = computed(() => Boolean(status.value?.enabled) && Boolean(model.value.trim()) && Boolean(alias.value.trim())
  && key.value.trim().length >= 16 && (provider.value !== 'custom' || baseUrl.value.trim().startsWith('https://')))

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
      model.value = providerMap[provider.value].modelPreset
      return
    }
    provider.value = status.value.provider ?? 'deepseek'
    model.value = status.value.model ?? providerMap[provider.value].modelPreset
    alias.value = status.value.alias ?? ''
    baseUrl.value = status.value.base_url ?? ''
  })
}

async function getJudgeModels() {
  try {
    const { items } = await juryApi.models()
    if (!active) return
    judgeModels.value = items.filter(item => /^[1-9]\d*$/.test(item.id))
    const ids = new Set(judgeModels.value.map(item => item.id))
    judgeStatus.value = Object.fromEntries(Object.entries(judgeStatus.value).filter(([id]) => ids.has(id)))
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
      judgeBusy.value = ''
    }
  })()
}

function testJudgeModel(item: JuryModel) {
  if (judgeBusy.value || pending.value) return
  judgeBusy.value = item.id
  error.value = ''
  notice.value = ''
  void (async () => {
    try {
      await juryApi.testModel(item.id)
      judgeStatus.value = { ...judgeStatus.value, [item.id]: '连接正常' }
      notice.value = `附加裁判模型「${item.alias}」连接正常。`
    } catch (cause) {
      judgeStatus.value = { ...judgeStatus.value, [item.id]: '测试失败' }
      if (active) error.value = cause instanceof ApiError ? cause.message : '裁判模型测试失败，请重试。'
    } finally {
      judgeBusy.value = ''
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
    confirmRemove.value = false
    notice.value = '主模型已移除，之后可重新录入。'
  })
}

onMounted(load)
onUnmounted(() => { active = false; key.value = '' })
</script>

<template>
  <section class="model-settings" aria-label="模型连接设置" :aria-busy="pending !== null">
    <p v-if="pending === 'load'" role="status">正在读取模型配置…</p>
    <template v-if="status?.enabled">
      <section class="model-manager" aria-label="已配置模型管理">
        <header class="manager-head">
          <h3>已配置模型</h3>
          <p>主模型负责全部真实生成；附加裁判席模型只用于多模型裁判团分票。</p>
        </header>
        <div class="manager-grid">
          <article class="model-card main-card">
            <div class="card-head">
              <div class="card-title">
                <span class="role-tag primary">主模型</span>
                <strong>{{ status.configured ? status.alias || '个人模型' : '尚未配置主模型' }}</strong>
              </div>
              <div v-if="status.configured" class="status-tags" aria-label="主模型状态">
                <span class="status-tag ok">已保存</span>
                <span class="status-tag" :class="{ ok: status.verified }">{{ status.verified ? '连接已验证' : '连接待验证' }}</span>
                <span class="status-tag" :class="{ ok: status.used }">{{ status.used ? '已实际调用' : '尚无实际调用' }}</span>
              </div>
            </div>
            <p class="usage">用于对辩、教练批注、队友/框架/锦囊、修订重评、道场 AI 与默认裁判。</p>
            <div v-if="status.configured" class="card-actions">
              <Button size="small" :loading="pending === 'test'" :disabled="pending !== null" @click="testConnection">测试连接</Button>
              <Button size="small" status="danger" :disabled="pending !== null" @click="confirmRemove = !confirmRemove">移除</Button>
            </div>
            <p v-else class="card-empty">在下方表单保存后，主模型会显示在这里。</p>
            <div v-if="confirmRemove" class="remove-confirm" role="group" aria-label="确认移除主模型">
              <p>移除会删除已保存的主模型配置，附加裁判席模型不受影响。之后可重新录入。</p>
              <div class="card-actions">
                <Button size="small" status="danger" :loading="pending === 'remove'" :disabled="pending !== null" @click="remove">确认移除</Button>
                <Button size="small" :disabled="pending !== null" @click="confirmRemove = false">返回</Button>
              </div>
            </div>
          </article>

          <article v-for="item in judgeModels" :key="item.id" class="model-card">
            <div class="card-head">
              <div class="card-title">
                <span class="role-tag">附加裁判席</span>
                <strong>{{ item.alias }}</strong>
              </div>
              <span class="status-tag" :class="{ ok: judgeStatus[item.id] === '连接正常', warn: judgeStatus[item.id] === '测试失败' }">
                {{ judgeStatus[item.id] || '已保存' }}
              </span>
            </div>
            <p class="usage">用于多模型裁判团分票，不替代主模型，也不改动主模型配置。</p>
            <div class="card-actions">
              <Button size="small" :loading="judgeBusy === item.id" :disabled="!!judgeBusy || pending !== null" @click="testJudgeModel(item)">测试连接</Button>
              <Button size="small" status="danger" :disabled="!!judgeBusy || pending !== null" @click="removeJudgeModel(item.id)">移除</Button>
            </div>
          </article>

          <p v-if="!judgeModels.length" class="judge-empty">
            还没有附加裁判席模型。可在下方表单点击「保存为附加裁判模型」添加，用于多模型裁判团分票。
          </p>
        </div>
      </section>

      <form class="model-form" @submit.prevent="save()">
        <header class="form-head">
          <h3>{{ status.configured ? '更新模型配置' : '接入一个新的模型' }}</h3>
          <p>密钥由服务端加密保存，前端只展示别名，不写入本地存储。</p>
        </header>
        <fieldset class="model-fields" :disabled="pending !== null">
          <label for="neon-provider">服务商</label>
          <div class="provider-row">
            <select id="neon-provider" v-model="provider">
              <option v-for="item in providers" :key="item.value" :value="item.value">{{ item.name }}</option>
            </select>
            <a v-if="docsUrl" class="docs-link" :href="docsUrl" target="_blank" rel="noopener noreferrer">官方 API 教程 ↗</a>
          </div>
          <label for="neon-model-id">模型 ID</label>
          <input id="neon-model-id" v-model="model" maxlength="128" autocomplete="off"
            :placeholder="currentProvider.modelPlaceholder" required />
          <p class="field-hint">{{ currentProvider.modelHint }}</p>
          <label for="neon-model-alias">显示别名</label>
          <input id="neon-model-alias" v-model="alias" maxlength="128" autocomplete="off"
            placeholder="例如：我的 DeepSeek" required />
          <template v-if="provider === 'custom'">
            <label for="neon-model-url">API 地址</label>
            <input id="neon-model-url" v-model="baseUrl" type="url" placeholder="https://你的服务/v1" maxlength="512" required />
          </template>
          <label for="neon-model-key">API Key</label>
          <input id="neon-model-key" v-model="key" type="password" minlength="16" maxlength="256" autocomplete="new-password" required />
        </fieldset>
        <p class="hint">「测试连接」只检查认证与连通性，不发起文本生成。</p>
        <div class="model-actions">
          <Button html-type="submit" type="primary" :loading="pending === 'save'" :disabled="!canSave || pending !== null">保存为主模型</Button>
          <Button :loading="pending === 'save-judge'" :disabled="!canSave || pending !== null" @click="save(true)">保存为附加裁判模型</Button>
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
.model-settings { display: grid; gap: 16px; }
.model-manager {
  display: grid;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--df-stone-200);
  border-radius: 14px;
  background: var(--df-paper);
}
.manager-head h3, .form-head h3 { margin: 0; color: var(--df-ink); font: 700 14px/1.4 var(--df-font-body); }
.manager-head p, .form-head p { margin: 4px 0 0; color: var(--df-stone-500); font-size: 12px; line-height: 1.65; }
.manager-grid { display: grid; gap: 10px; }
.model-card {
  display: grid;
  gap: 10px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--df-stone-200);
  border-radius: 12px;
  background: var(--df-surface);
}
.model-card.main-card { border-color: color-mix(in srgb, var(--df-pro) 26%, var(--df-stone-200)); }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.card-title { display: flex; align-items: center; gap: 7px; min-width: 0; }
.card-title strong { color: var(--df-ink); font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
.role-tag, .status-tag {
  flex: none;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
  white-space: nowrap;
}
.role-tag { color: var(--df-stone-600); background: var(--df-stone-100); }
.role-tag.primary { color: var(--df-pro); background: var(--df-pro-light); }
.status-tags { display: flex; gap: 4px; flex-wrap: wrap; }
.status-tag { color: var(--df-stone-500); background: var(--df-stone-100); }
.status-tag.ok { color: var(--df-jade); background: var(--df-jade-light); }
.status-tag.warn { color: var(--df-amber-800); background: var(--df-gold-light); }
.usage { margin: 0; color: var(--df-stone-600); font-size: 12px; line-height: 1.65; }
.card-empty { margin: 0; color: var(--df-stone-400); font-size: 11px; line-height: 1.6; }
.card-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.card-actions :deep(.arco-btn) { min-height: 30px; border-radius: 8px; font-weight: 600; }
.card-actions :deep(.arco-btn-primary:not([disabled])) { border-color: var(--df-pro); background-color: var(--df-pro); }
.card-actions :deep(.arco-btn-primary:not([disabled]):hover) { border-color: var(--df-red-700); background-color: var(--df-red-700); }
.judge-empty {
  margin: 0;
  padding: 12px;
  border: 1px dashed var(--df-stone-200);
  border-radius: 10px;
  color: var(--df-stone-500);
  background: color-mix(in srgb, var(--df-surface) 60%, transparent);
  font-size: 11px;
  line-height: 1.65;
}
.remove-confirm { padding: 10px 12px; border: 1px solid var(--df-red-200); border-radius: 10px; background: var(--df-pro-light); }
.remove-confirm p { margin: 0 0 8px; color: var(--df-red-900); font-size: 11px; line-height: 1.6; }
.model-form { display: grid; gap: 10px; }
.form-head { padding-top: 2px; }
.model-fields { display: grid; align-items: center; grid-template-columns: 6em minmax(0, 1fr); gap: 10px; margin: 0; padding: 0; border: 0; min-width: 0; }
.model-fields label { font-weight: 650; color: var(--df-ink); font-size: 12px; }
.model-fields input, .model-fields select {
  width: 100%;
  min-height: 42px;
  padding: 8px 12px;
  border: 1px solid var(--df-stone-300);
  border-radius: 10px;
  background: white;
  color: var(--app-text);
  font: inherit;
  transition: border-color .15s, box-shadow .15s;
}
.model-fields input:focus, .model-fields select:focus { outline: 0; border-color: var(--df-pro); box-shadow: 0 0 0 3px rgb(201 59 43 / .12); }
.provider-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.provider-row select { flex: 1; min-width: 0; }
.docs-link { flex: none; color: var(--df-pro); font-size: 11px; font-weight: 650; text-decoration: none; white-space: nowrap; }
.docs-link:hover { text-decoration: underline; }
.field-hint { grid-column: 2; margin: -4px 0 2px; color: var(--df-stone-500); font-size: 11px; line-height: 1.55; }
.model-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.model-actions :deep(.arco-btn) { min-height: 34px; border-radius: 10px; font-weight: 600; }
.model-actions :deep(.arco-btn-primary:not([disabled])) { border-color: var(--df-pro); background-color: var(--df-pro); }
.model-actions :deep(.arco-btn-primary:not([disabled]):hover) { border-color: var(--df-red-700); background-color: var(--df-red-700); }
.hint { margin: 0; color: var(--app-text-muted); font-size: 12px; line-height: 1.6; }
.model-error { margin: 0; color: var(--app-error-text); font-size: 12px; overflow-wrap: anywhere; }
.demo-state { display: grid; gap: 14px; padding: 16px; border: 1px solid var(--df-stone-200); border-radius: 14px; background: var(--df-paper); }
.demo-heading { display: flex; align-items: flex-start; gap: 11px; }
.demo-mark { flex: none; padding: 4px 7px; border: 1px solid rgb(253 230 138 / .9); border-radius: 8px; color: var(--df-amber-800); background: var(--df-gold-light); font: 700 9px/1 var(--df-font-mono); letter-spacing: .06em; }
.demo-heading h3 { margin: 0; color: var(--df-ink); font: 700 14px/1.4 var(--df-font-body); }
.demo-heading p { margin: 4px 0 0; color: var(--df-stone-500); font-size: 12px; line-height: 1.65; }
.demo-providers { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.demo-providers article { display: flex; align-items: flex-start; gap: 8px; min-width: 0; padding: 9px 10px; border: 1px solid var(--df-stone-200); border-radius: 10px; background: white; }
.provider-mark { display: grid; flex: none; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: var(--df-stone-700); background: var(--df-stone-100); font: 700 10px/1 var(--df-font-mono); }
.demo-providers article > div { display: grid; min-width: 0; flex: 1; gap: 1px; }
.demo-providers strong { color: var(--df-ink); font-size: 11px; line-height: 1.4; }
.demo-providers small { color: var(--df-stone-500); font-size: 10px; line-height: 1.4; overflow-wrap: anywhere; }
.demo-providers a { color: var(--df-pro); font-size: 10px; font-weight: 650; text-decoration: none; }
.demo-providers a:hover { text-decoration: underline; }
.demo-providers em { flex: none; padding: 2px 5px; border-radius: 999px; color: var(--df-stone-500); background: var(--df-stone-100); font-size: 9px; font-style: normal; font-weight: 600; }
.demo-foot { margin: 0; padding-top: 10px; border-top: 1px solid var(--df-stone-200); color: var(--df-stone-500); font-size: 10px; line-height: 1.65; }
@media (max-width: 520px) { .demo-providers { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 480px) {
  .model-fields { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .field-hint { grid-column: 1; }
}
</style>
