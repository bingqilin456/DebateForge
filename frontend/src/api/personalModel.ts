import { GENERATION_TIMEOUT_MS, isRecord, type ApiClient } from './client'
import type { PersonalModelInput, PersonalModelProvider, PersonalModelStatus } from '../types/api'

const path = '/api/v1/settings/model'
// 余额接口可能在本机缓存未命中时等待服务商，超时后只保留受控提示，绝不自动重试。
const BALANCE_TIMEOUT_MS = 12_000
const PROVIDERS: readonly string[] = ['deepseek', 'openai', 'doubao', 'custom']
// 只接受这些字段，防止服务商原始账单、凭据或余额之外的隐私混入前端。
const BALANCE_FIELDS = new Set([
  'supported', 'provider', 'configured', 'currency', 'total_balance', 'granted_balance',
  'topped_up_balance', 'is_available', 'checked_at', 'cached', 'console_url', 'message', 'error_code',
])

/** 主模型账户余额快照；不支持的厂商只返回说明与官方控制台入口。 */
export interface ModelBalance {
  supported: boolean
  /** 未配置主模型时服务端返回空字符串。 */
  provider: PersonalModelProvider | ''
  configured: boolean
  currency?: string
  /** 两位小数金额字符串；未查询成功时为空字符串。 */
  total_balance?: string
  granted_balance?: string
  topped_up_balance?: string
  is_available?: boolean
  checked_at?: string
  cached?: boolean
  console_url?: string
  message?: string
  error_code?: string
}

function isStatus(value: unknown): value is PersonalModelStatus {
  if (!isRecord(value) || 'api_key' in value || 'key' in value) return false
  if (typeof value.enabled !== 'boolean' || typeof value.configured !== 'boolean') return false
  if (!value.enabled && value.configured) return false
  if (value.provider !== undefined && !['deepseek', 'openai', 'doubao', 'custom'].includes(String(value.provider))) return false
  if (value.expires_at !== undefined && (typeof value.expires_at !== 'string' || !Number.isFinite(Date.parse(value.expires_at)))) return false
  return (['base_url', 'model', 'alias'] as const).every(key => value[key] === undefined || typeof value[key] === 'string')
    && (['verified', 'used'] as const).every(key => value[key] === undefined || typeof value[key] === 'boolean')
}

// Go 侧以 DECIMAL 字符串返回金额，固定两位小数，避免浮点数在账本展示中丢精度。
function isAmount(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,9})\.\d{2}$/.test(value)) return false
  const amount = Number(value)
  return Number.isFinite(amount) && amount >= 0 && amount <= 1_000_000_000
}

function isBlankOrAmount(value: unknown): value is string | undefined {
  return value === undefined || value === '' || isAmount(value)
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && Number.isFinite(Date.parse(value))
}

// 官方控制台链接会直接进入 href，只放行 https，避免 javascript:/data: 一类伪协议。
function isConsoleUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (value === '') return true
  if (!/^https:\/\/[^\s]+$/i.test(value)) return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

export function isModelBalance(value: unknown): value is ModelBalance {
  if (!isRecord(value) || 'api_key' in value || 'key' in value) return false
  if (Object.keys(value).some(key => !BALANCE_FIELDS.has(key))) return false
  if (typeof value.supported !== 'boolean' || typeof value.configured !== 'boolean') return false
  if (typeof value.provider !== 'string' || (value.provider !== '' && !PROVIDERS.includes(value.provider))) return false
  if (value.configured && value.provider === '') return false
  if (value.currency !== undefined && (typeof value.currency !== 'string' || (value.currency !== '' && !/^[A-Z]{3}$/.test(value.currency)))) return false
  for (const key of ['total_balance', 'granted_balance', 'topped_up_balance'] as const) {
    if (!isBlankOrAmount(value[key])) return false
  }
  for (const key of ['is_available', 'cached'] as const) {
    if (value[key] !== undefined && typeof value[key] !== 'boolean') return false
  }
  if (value.checked_at !== undefined && !isTimestamp(value.checked_at)) return false
  if (value.console_url !== undefined && !isConsoleUrl(value.console_url)) return false
  if (value.message !== undefined && (typeof value.message !== 'string' || value.message.length > 200)) return false
  if (value.error_code !== undefined && (typeof value.error_code !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(value.error_code))) return false
  if (!value.configured && (value.provider !== '' || value.supported)) return false
  if (!value.supported) {
    return ['total_balance', 'granted_balance', 'topped_up_balance']
      .every(key => value[key] === undefined || value[key] === '')
  }
  // 支持直查但缺少金额时必须带受控错误码，避免把“查询失败”渲染成 0 元。
  if (value.error_code) return true
  return isAmount(value.total_balance)
}

export function createPersonalModelApi(client: ApiClient) {
  function action(name: 'remove' | 'test') {
    return client.request(`${path}/${name}`, {
      method: 'POST', body: {}, expectedStatus: 200,
      ...(name === 'test' ? { timeoutMs: GENERATION_TIMEOUT_MS } : {}),
      validate: (value): value is { ok: true } => isRecord(value) && value.ok === true,
    })
  }
  return {
    get: () => client.request(path, { expectedStatus: 200, validate: isStatus }),
    save: (body: PersonalModelInput) => client.request(path, { method: 'POST', body, expectedStatus: 200, validate: isStatus }),
    test: () => action('test'),
    remove: () => action('remove'),
    /**
     * 读取主模型账户余额。refresh 为 true 时要求服务端直查并带 ?refresh=1，
     * 否则优先返回服务端缓存；缓存命中与直查共用同一响应契约。
     */
    balance: (refresh = false) => client.request(`${path}/balance${refresh ? '?refresh=1' : ''}`, {
      expectedStatus: 200,
      validate: isModelBalance,
      timeoutMs: BALANCE_TIMEOUT_MS,
    }),
  }
}
