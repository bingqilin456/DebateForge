import { isRecord, type ApiClient } from './client'

export interface ProfileIdentity {
  nickname: string
  avatar_kind: 'seal' | 'image'
  avatar_seal: string
  avatar_image: string
}

export interface PublicProfile extends ProfileIdentity {
  elo: number
  rank_label: string
  win_rate: number
  cup_stage: string
}

interface OwnProfile extends PublicProfile {
  games: number
  wins: number
  elo_history: { elo: number; created_at: string }[]
  vulnerabilities: { label: string; count: number }[]
}

/** 辩手成就五项：累计辩词、单场最高分、完赛场次与最长/当前连续打卡。 */
export interface ActivitySummary {
  /** 累计辩词字数（只统计本人发言）。 */
  total_chars: number
  /** 单场最高分；尚无完赛纪录时服务端返回 0。 */
  best_score: number
  /** 完赛场次。 */
  completed_debates: number
  /** 最长连续打卡天数。 */
  longest_streak: number
  /** 当前连续打卡天数。 */
  current_streak: number
  /** 近 365 天有活跃记录的天数。 */
  active_days: number
}

export type ActivityLevel = 0 | 1 | 2 | 3 | 4

/** 单个自然日的活跃度；日期按 Asia/Shanghai 自然日聚合。 */
export interface ActivityDay {
  /** YYYY-MM-DD */
  date: string
  /** 当日开赛的辩论场次。 */
  debates: number
  /** 当日完成的辩论轮次。 */
  rounds: number
  /** 当日完成的思辨道场题数。 */
  dojo_count: number
  /** 当日本人产出的辩词字数。 */
  chars: number
  /** 服务端按当日训练量计算的 0～4 级热力。 */
  level: ActivityLevel
  /** 当日消耗的 Token；仅本人视角返回。 */
  tokens?: number
}

/** 本人每日活跃度始终带 Token，公开主页则绝不返回该字段。 */
export interface OwnActivityDay extends ActivityDay {
  tokens: number
}

export type UsageScene = 'debate' | 'annotation' | 'verdict' | 'summary' | 'arena_assist' | 'dojo' | 'repractice'

/** 用量账本里的一项场景统计。 */
export interface UsageSceneItem {
  scene: UsageScene
  /** 展示用中文短名，例如「对辩交锋」。 */
  label: string
  calls: number
  input_tokens: number
  output_tokens: number
  /** 估算花费，单位人民币。 */
  estimated_cost_cny: number
}

export interface OwnActivitySummary extends ActivitySummary {
  total_tokens: number
  estimated_cost_cny: number
}

/** 公开主页可读取的成就与活跃度；不含 Token 与花费。 */
export interface PublicActivity {
  summary: ActivitySummary
  days: ActivityDay[]
}

/** 个人中心的成就、活跃度与按场景拆分的本地用量账本。 */
export interface OwnActivity {
  summary: OwnActivitySummary
  days: OwnActivityDay[]
  usage_by_scene: UsageSceneItem[]
}

interface Leaderboard {
  items: (PublicProfile & { user_id: string; rank: number })[]
  page: number
  page_size: number
  total: number
}

function isIdentity(value: unknown): value is ProfileIdentity {
  return isRecord(value) && typeof value.nickname === 'string'
    && typeof value.avatar_seal === 'string' && typeof value.avatar_image === 'string'
    && (value.avatar_kind === 'seal' ? !value.avatar_image
      : value.avatar_kind === 'image' && /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(value.avatar_image))
}

function isProfile(value: unknown): value is PublicProfile {
  return isRecord(value) && typeof value.rank_label === 'string' && Number.isSafeInteger(value.elo)
    && typeof value.win_rate === 'number' && value.win_rate >= 0 && value.win_rate <= 100
    && typeof value.cup_stage === 'string' && isIdentity(value)
}

function isOwnProfile(value: unknown): value is OwnProfile {
  return isRecord(value) && Number.isSafeInteger(value.games) && Number.isSafeInteger(value.wins)
    && Array.isArray(value.elo_history) && Array.isArray(value.vulnerabilities)
    && value.elo_history.every(item => isRecord(item) && Number.isSafeInteger(item.elo) && typeof item.created_at === 'string')
    && value.vulnerabilities.every(item => isRecord(item) && typeof item.label === 'string' && Number.isSafeInteger(item.count))
    && isProfile(value)
}

function isLeaderboard(value: unknown): value is Leaderboard {
  return isRecord(value) && Number.isSafeInteger(value.page) && value.page_size === 10 && Number.isSafeInteger(value.total)
    && Array.isArray(value.items) && value.items.every(item => isRecord(item) && typeof item.user_id === 'string'
      && /^[1-9][0-9]*$/.test(item.user_id) && Number.isSafeInteger(item.rank) && isProfile(item))
}

// 一年 365 天，留出闰年与跨年余量；超出即视为异常响应，避免把超大数组塞进渲染。
const MAX_ACTIVITY_DAYS = 400
const USAGE_SCENES: readonly UsageScene[] = [
  'debate', 'annotation', 'verdict', 'summary', 'arena_assist', 'dojo', 'repractice',
]

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

// 日期必须是真实存在的 UTC 日：拒绝 2026-02-30 与带时区偏移的写法。
function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value
}

function isActivitySummary(value: unknown): value is ActivitySummary {
  return isRecord(value) && isCount(value.total_chars)
    && typeof value.best_score === 'number' && Number.isFinite(value.best_score)
    && value.best_score >= 0 && value.best_score <= 100
    && isCount(value.completed_debates) && isCount(value.longest_streak)
    && isCount(value.current_streak) && isCount(value.active_days)
}

function isActivityDay(value: unknown, privateView: boolean): value is ActivityDay {
  return isRecord(value) && isDateKey(value.date)
    && isCount(value.debates) && isCount(value.rounds) && isCount(value.dojo_count) && isCount(value.chars)
    && typeof value.level === 'number' && Number.isSafeInteger(value.level) && value.level >= 0 && value.level <= 4
    && (privateView ? isCount(value.tokens) : value.tokens === undefined)
}

export function isPublicActivity(value: unknown): value is PublicActivity {
  if (!isRecord(value) || !isActivitySummary(value.summary) || !Array.isArray(value.days)
    || value.days.length > MAX_ACTIVITY_DAYS || !value.days.every(day => isActivityDay(day, false))) return false
  return !('usage_by_scene' in value)
    && !('total_tokens' in value.summary) && !('estimated_cost_cny' in value.summary)
}

function isUsageSceneItem(value: unknown): value is UsageSceneItem {
  return isRecord(value) && typeof value.scene === 'string'
    && USAGE_SCENES.includes(value.scene as UsageScene)
    && typeof value.label === 'string' && value.label.trim().length > 0 && value.label.length <= 40
    && isCount(value.calls) && isCount(value.input_tokens) && isCount(value.output_tokens)
    && isAmount(value.estimated_cost_cny)
}

function isOwnActivitySummary(value: unknown): value is OwnActivitySummary {
  return isActivitySummary(value) && 'total_tokens' in value && isCount(value.total_tokens)
    && 'estimated_cost_cny' in value && isAmount(value.estimated_cost_cny)
}

export function isOwnActivity(value: unknown): value is OwnActivity {
  return isRecord(value) && isOwnActivitySummary(value.summary)
    && Array.isArray(value.days) && value.days.length <= MAX_ACTIVITY_DAYS
    && value.days.every(day => isActivityDay(day, true))
    && Array.isArray(value.usage_by_scene) && value.usage_by_scene.length <= 24
    && value.usage_by_scene.every(isUsageSceneItem)
}

export function getProfile(client: ApiClient) {
  return client.request('/api/v1/profile', { expectedStatus: 200, validate: isOwnProfile })
}

export function saveProfile(client: ApiClient, body: ProfileIdentity) {
  return client.request('/api/v1/profile', { method: 'POST', body, expectedStatus: 200, validate: isIdentity })
}

export function getLeaderboard(client: ApiClient, page: number) {
  return client.request(`/api/v1/leaderboard?page=${page}`, { expectedStatus: 200, validate: isLeaderboard })
}

export function getPublicProfile(client: ApiClient, userId: string) {
  return client.request(`/api/v1/public/profiles/${encodeURIComponent(userId)}`, {
    authenticated: false, expectedStatus: 200, validate: isProfile,
  })
}

export function getOwnActivity(client: ApiClient) {
  return client.request('/api/v1/profile/activity', { expectedStatus: 200, validate: isOwnActivity })
}

export function getPublicActivity(client: ApiClient, userId: string) {
  return client.request(`/api/v1/public/profiles/${encodeURIComponent(userId)}/activity`, {
    authenticated: false, expectedStatus: 200, validate: isPublicActivity,
  })
}
