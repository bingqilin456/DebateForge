<script setup lang="ts">
import { computed, onUnmounted, ref, useId, watch } from 'vue'
import { Alert, Modal } from '@arco-design/web-vue'
import { getLeaderboard, getOwnActivity, getProfile, saveProfile, type ProfileIdentity } from '../api/profile'
import ProfileAvatar from '../components/ProfileAvatar.vue'
import ActivityHeatmapCard from '../components/ActivityHeatmapCard.vue'
import ModelUsageCard from '../components/ModelUsageCard.vue'
import { authState, type AuthState } from '../auth/state'
import { listDebates } from '../api/debate'
import { ApiError } from '../api/client'
import { AI_STYLE_LABELS } from '../debate/styles'
import type { DebateListResult } from '../types/api'
import ArenaIcon from '../components/debate/ArenaIcon.vue'

export interface ProfileViewProps {
  auth?: AuthState
  pageSize?: number
  disabled?: boolean
}

const props = withDefaults(defineProps<ProfileViewProps>(), { pageSize: 10, disabled: false })
const emit = defineEmits<{
  'profile-updated': [profile: ProfileIdentity]
  'new-practice': []
  'select-debate': [debateId: string, training?: boolean]
  'open-topics': []
  'back-to-debate': []
}>()

const currentAuth = computed(() => props.auth ?? authState)
const authenticated = computed(() => currentAuth.value.state.status === 'authenticated' && !!currentAuth.value.state.user)
const blocked = computed(() => props.disabled || currentAuth.value.state.pending || !authenticated.value)
const navigationDisabled = computed(() => blocked.value || !!selectedDebateId.value)
const controlsDisabled = computed(() => blocked.value || loading.value || !!selectedDebateId.value)
const history = ref<DebateListResult>({ items: [], total: 0, page: 1, page_size: props.pageSize })
const page = ref(1)
const loading = ref(false)
const loaded = ref(false)
const loadError = ref('')
const selectedDebateId = ref('')
const pageCount = computed(() => Math.max(1, Math.ceil(history.value.total / history.value.page_size)))
const profile = ref<Awaited<ReturnType<typeof getProfile>>>()
const profileError = ref(false)
const activity = ref<Awaited<ReturnType<typeof getOwnActivity>>>()
const displayElo = ref(0)
const displayWinRate = ref(0)
let metricFrame = 0
const leaderboard = ref<Awaited<ReturnType<typeof getLeaderboard>>>()
const leaderboardOpen = ref(true)
const rankListOpen = ref(false)
const rankPage = ref(1)
const rankPages = computed(() => leaderboard.value ? Math.max(1, Math.ceil(leaderboard.value.total / leaderboard.value.page_size)) : 1)
const loadingRanks = ref(false)
const rankError = ref(false)
const myRank = ref<number>()
const findingRank = ref(false)
const rankLookupError = ref(false)
const draft = ref<ProfileIdentity>()
const saving = ref(false)
const readingImage = ref(false)
const editError = ref('')
const notice = ref('')
let imageRequest = 0
let accountVersion = 0

function animateMetrics(elo: number, winRate: number) {
  if (metricFrame) cancelAnimationFrame(metricFrame)
  const reduced = typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced || typeof window.requestAnimationFrame !== 'function') {
    displayElo.value = elo
    displayWinRate.value = winRate
    return
  }
  const fromElo = displayElo.value
  const fromWinRate = displayWinRate.value
  const started = performance.now()
  const step = (now: number) => {
    const progress = Math.min(1, (now - started) / 700)
    const eased = 1 - Math.pow(1 - progress, 3)
    displayElo.value = Math.round(fromElo + (elo - fromElo) * eased)
    displayWinRate.value = fromWinRate + (winRate - fromWinRate) * eased
    if (progress < 1) metricFrame = requestAnimationFrame(step)
    else {
      displayElo.value = elo
      displayWinRate.value = winRate
      metricFrame = 0
    }
  }
  metricFrame = requestAnimationFrame(step)
}

watch(profile, value => {
  if (value) animateMetrics(value.elo, value.win_rate)
  else {
    if (metricFrame) cancelAnimationFrame(metricFrame)
    metricFrame = 0
    displayElo.value = 0
    displayWinRate.value = 0
  }
}, { immediate: true })

async function loadProfile() {
  const request = accountVersion
  profileError.value = false
  try {
    const data = await getProfile(currentAuth.value.client)
    if (!disposed && request === accountVersion) profile.value = data
  } catch {
    if (!disposed && request === accountVersion) profileError.value = true
  }
}

// 成就与活跃度是增量能力：后端未就绪时静默跳过，不让个人中心整体报错。
async function loadActivity() {
  const request = accountVersion
  try {
    const data = await getOwnActivity(currentAuth.value.client)
    if (!disposed && request === accountVersion) activity.value = data
  } catch {
    if (!disposed && request === accountVersion) activity.value = undefined
  }
}

async function loadRanks(target: number) {
  if (loadingRanks.value || blocked.value) return
  const request = accountVersion
  loadingRanks.value = true
  rankError.value = false
  rankPage.value = target
  try {
    const data = await getLeaderboard(currentAuth.value.client, target)
    if (disposed || request !== accountVersion) return
    leaderboard.value = data
    const own = data.items.find(item => item.user_id === currentAuth.value.state.user?.id)
    if (own) myRank.value = own.rank
  } catch {
    if (!disposed && request === accountVersion) rankError.value = true
  } finally {
    if (!disposed && request === accountVersion) {
      loadingRanks.value = false
      if (leaderboardOpen.value && !rankError.value) void findMyRank()
    }
  }
}

async function findMyRank() {
  const userId = currentAuth.value.state.user?.id
  const client = currentAuth.value.client
  const request = accountVersion
  if (!userId || myRank.value || findingRank.value || !leaderboard.value) return
  findingRank.value = true
  rankLookupError.value = false
  try {
    const initial = leaderboard.value
    for (let target = 1; target <= Math.ceil(initial.total / initial.page_size); target++) {
      const data = target === initial.page ? initial : await getLeaderboard(client, target)
      if (disposed || request !== accountVersion || !leaderboardOpen.value || myRank.value) return
      const own = data.items.find(item => item.user_id === userId)
      if (own) {
        myRank.value = own.rank
        return
      }
    }
  } catch {
    if (!disposed && request === accountVersion) rankLookupError.value = true
  } finally {
    if (!disposed && request === accountVersion) findingRank.value = false
  }
}

async function toggleRanks(event: Event) {
  leaderboardOpen.value = (event.currentTarget as HTMLDetailsElement).open
  if (!leaderboardOpen.value || blocked.value) return
  if (!leaderboard.value) await loadRanks(rankPage.value)
  else void findMyRank()
}

const chartGradientId = useId()
const CHART = { left: 52, right: 456, top: 16, bottom: 150 }
const points = computed(() => {
  const history = profile.value?.elo_history ?? []
  if (!history.length) return []
  const lowest = Math.min(...history.map(event => event.elo))
  const highest = Math.max(...history.map(event => event.elo))
  const spread = Math.max(highest - lowest, 1)
  return history.map((event, i) => ({
    x: CHART.left + i / Math.max(history.length - 1, 1) * (CHART.right - CHART.left),
    y: highest === lowest ? (CHART.top + CHART.bottom) / 2
      : CHART.bottom - (event.elo - lowest) / spread * (CHART.bottom - CHART.top),
    elo: event.elo,
    timestamp: event.created_at,
  }))
})
// 三点及以上用 Catmull-Rom 转三次贝塞尔，得到平滑但不过冲的成长曲线。
function smoothTrend(values: { x: number; y: number }[]) {
  if (!values.length) return ''
  if (values.length < 3) return `M ${values.map(point => `${point.x},${point.y}`).join(' L ')}`
  let path = `M ${values[0]!.x},${values[0]!.y}`
  for (let i = 0; i < values.length - 1; i += 1) {
    const p0 = values[i - 1] ?? values[i]!
    const p1 = values[i]!
    const p2 = values[i + 1]!
    const p3 = values[i + 2] ?? p2
    const c1x = p1.x + (p2.x - p0.x) / 6
    const c1y = p1.y + (p2.y - p0.y) / 6
    const c2x = p2.x - (p3.x - p1.x) / 6
    const c2y = p2.y - (p3.y - p1.y) / 6
    path += ` C ${c1x},${c1y} ${c2x},${c2y} ${p2.x},${p2.y}`
  }
  return path
}
const trendPath = computed(() => smoothTrend(points.value))
const areaPath = computed(() => {
  const values = points.value
  if (!values.length) return ''
  return `${trendPath.value} L ${values.at(-1)!.x},${CHART.bottom} L ${values[0]!.x},${CHART.bottom} Z`
})
const hoverIndex = ref<number | null>(null)
const hoverPoint = computed(() => hoverIndex.value === null ? null : points.value[hoverIndex.value] ?? null)
const hoverDelta = computed(() => {
  const index = hoverIndex.value
  if (index === null || index < 1) return 0
  return (points.value[index]?.elo ?? 0) - (points.value[index - 1]?.elo ?? 0)
})
const TOOLTIP = { width: 150, height: 54 }
const tooltipBox = computed(() => {
  const point = hoverPoint.value
  if (!point) return null
  const x = Math.min(Math.max(point.x - TOOLTIP.width / 2, 4), 480 - TOOLTIP.width - 4)
  const y = point.y - TOOLTIP.height - 12 < 2 ? point.y + 16 : point.y - TOOLTIP.height - 12
  return { x, y, anchorX: point.x, anchorY: point.y }
})
function dateLabel(utc: string) {
  return new Date(utc).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}
const chartTicks = computed(() => {
  const history = profile.value?.elo_history ?? []
  if (!history.length) return []
  const values = history.map(event => event.elo)
  const highest = Math.max(...values)
  const lowest = Math.min(...values)
  if (highest === lowest) return [{ y: (CHART.top + CHART.bottom) / 2, value: highest }]
  return [
    { y: CHART.top, value: highest },
    { y: (CHART.top + CHART.bottom) / 2, value: Math.round((highest + lowest) / 2) },
    { y: CHART.bottom, value: lowest },
  ]
})

function beginEdit() {
  if (!profile.value || blocked.value) return
  const { nickname, avatar_kind, avatar_seal, avatar_image } = profile.value
  draft.value = { nickname, avatar_kind, avatar_seal, avatar_image }
  editError.value = notice.value = ''
}
function cancelEdit() {
  imageRequest++
  readingImage.value = false
  draft.value = undefined
  editError.value = ''
}
function chooseSeal(seal: string) {
  if (!draft.value) return
  imageRequest++
  readingImage.value = false
  editError.value = ''
  draft.value = { nickname: draft.value.nickname, avatar_kind: 'seal', avatar_seal: seal, avatar_image: '' }
}
function customSeal(event: Event) {
  const value = (event.target as HTMLInputElement).value
  if (!draft.value) return
  chooseSeal([...value][0] ?? '')
}
async function chooseImage(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || !draft.value) return
  input.value = ''
  editError.value = ''
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    editError.value = '请选择不超过 5 MB 的 JPG、PNG 或 WebP 图片。'
    return
  }
  draft.value = { nickname: draft.value.nickname, avatar_kind: 'image', avatar_seal: '', avatar_image: '' }
  const version = ++imageRequest
  readingImage.value = true
  try {
    const bitmap = await createImageBitmap(file)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 128
      const context = canvas.getContext('2d')
      if (!context) throw new Error('canvas unavailable')
      const side = Math.min(bitmap.width, bitmap.height)
      context.fillStyle = '#fff'
      context.fillRect(0, 0, 128, 128)
      context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 128, 128)
      const image = canvas.toDataURL('image/jpeg', 0.75)
      if (draft.value && imageRequest === version) draft.value.avatar_image = image
    } finally { bitmap.close() }
  } catch {
    if (imageRequest === version) editError.value = '图片读取失败，请换一张再试。'
  } finally {
    if (imageRequest === version) readingImage.value = false
  }
}
async function submit() {
  if (!draft.value || !profile.value || saving.value || readingImage.value) return
  if (draft.value.avatar_kind === 'image' && !draft.value.avatar_image) {
    editError.value = '请先选择一张头像图片。'
    return
  }
  const request = accountVersion
  saving.value = true
  editError.value = ''
  try {
    const identity = await saveProfile(currentAuth.value.client, draft.value)
    if (disposed || request !== accountVersion) return
    profile.value = { ...profile.value, ...identity }
    emit('profile-updated', profile.value)
    cancelEdit()
    notice.value = '资料已保存。'
    if (leaderboardOpen.value) void loadRanks(rankPage.value)
  } catch {
    if (!disposed && request === accountVersion) editError.value = '资料未保存，请检查昵称和头像后重试。'
  } finally {
    if (!disposed && request === accountVersion) saving.value = false
  }
}

let version = 0
let disposed = false
function emptyHistory(): DebateListResult {
  return { items: [], total: 0, page: 1, page_size: props.pageSize }
}
function current(request: number) { return !disposed && request === version }
function localTime(utc: string) { return new Date(utc).toLocaleString('zh-CN', { hour12: false }) }
function modeLabel(mode: DebateListResult['items'][number]['mode']) {
  if (mode === 'training_v2') return '完整训练赛'
  if (mode === 'quick_3') return '快速三轮练习'
  return '四轮轻量练习'
}

async function loadPage(target = page.value) {
  if (controlsDisabled.value) return
  const request = ++version
  loading.value = true
  loaded.value = false
  loadError.value = ''
  page.value = target
  history.value = { ...history.value, items: [] }
  try {
    let data = await listDebates(target, props.pageSize, currentAuth.value.client)
    if (!current(request)) return
    const lastPage = Math.max(1, Math.ceil(data.total / data.page_size))
    if (target > lastPage) {
      page.value = lastPage
      data = await listDebates(lastPage, props.pageSize, currentAuth.value.client)
      if (!current(request)) return
    }
    history.value = data
    page.value = data.page
  } catch (error) {
    if (!current(request)) return
    loadError.value = error instanceof ApiError ? error.message : '历史加载失败，请手动重试。'
  } finally {
    if (current(request)) { loading.value = false; loaded.value = true }
  }
}
function previousPage() { if (page.value > 1) void loadPage(page.value - 1) }
function nextPage() { if (page.value < pageCount.value && !loadError.value) void loadPage(page.value + 1) }
function selectDebate(id: string, training = false) {
  if (controlsDisabled.value) return
  selectedDebateId.value = id
  emit('select-debate', id, training ? true : undefined)
}
function startPractice() { if (!navigationDisabled.value) emit('new-practice') }

watch([currentAuth, authenticated, () => currentAuth.value.state.user?.id], () => {
  accountVersion++
  profile.value = undefined
  profileError.value = false
  activity.value = undefined
  leaderboard.value = undefined
  rankPage.value = 1
  myRank.value = undefined
  rankError.value = rankLookupError.value = loadingRanks.value = findingRank.value = false
  saving.value = false
  notice.value = ''
  cancelEdit()
  if (authenticated.value) {
    void loadProfile()
    void loadActivity()
    if (leaderboardOpen.value) void loadRanks(rankPage.value)
  }
}, { immediate: true })

watch([() => currentAuth.value, () => currentAuth.value.state.status, () => currentAuth.value.state.user?.id, () => props.pageSize], () => {
  version++
  history.value = emptyHistory(); page.value = 1
  loading.value = false; loaded.value = false; loadError.value = ''; selectedDebateId.value = ''
  void loadPage(1)
}, { immediate: true, flush: 'sync' })
watch(blocked, value => { if (!value && !loaded.value && !loading.value) void loadPage(1) })
onUnmounted(() => {
  disposed = true
  version++
  if (metricFrame) cancelAnimationFrame(metricFrame)
})
</script>

<template>
  <section class="profile-view" data-profile-view data-view="history" aria-label="个人中心">
    <header class="profile-heading">
      <div>
        <h2>个人中心与历史辩论档案</h2>
        <p>查看 ELO 成长轨迹、杯赛晋级进度与历史对局。</p>
      </div>
      <button class="profile-button start-button" type="button" data-profile-start data-nav-debate :disabled="navigationDisabled" @click="startPractice">
        <svg class="profile-icon" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
          <polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5" />
          <polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5" />
          <path d="m13 19 6-6m-3 3 4 4m-1 1 2-2M5 14l4 4m-2-1-3 3m-1-1 2 2" />
        </svg>
        开启新一轮对局
      </button>
    </header>

    <p v-if="!authenticated" class="profile-state" role="status">请先登录，再查看个人中心。</p>
    <template v-else>
      <section v-if="profile" class="identity-layout" aria-label="身份与练习概览">
        <article class="identity-card profile-card">
          <div class="identity-header">
            <div class="identity-user">
              <ProfileAvatar :profile="profile" class="identity-portrait" :seed="currentAuth.state.user?.id" />
              <div class="identity-copy">
                <div class="identity-name">
                  <h3 id="profileDisplayName">{{ profile.nickname }}</h3>
                  <span class="rank-pill">{{ profile.rank_label }}</span>
                </div>
                <p v-if="loaded && !loadError">本人历史 {{ history.total }} 场</p>
                <p v-else>历史记录仅本人可见</p>
              </div>
            </div>
            <button class="profile-button secondary-button edit-button" type="button" data-edit-profile :disabled="blocked" @click="beginEdit">
              <svg class="profile-icon" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4" />
              </svg>
              <span>改昵称/头像</span>
            </button>
          </div>

          <dl class="metric-grid" aria-label="竞技指标">
            <div class="metric metric-elo"><dt>当前 ELO</dt><dd>{{ displayElo }}</dd></div>
            <div class="metric metric-win"><dt>历史胜率</dt><dd>{{ displayWinRate.toFixed(1) }}%</dd></div>
            <div class="metric metric-stage"><dt>最高杯赛阶段</dt><dd>{{ profile.cup_stage }}</dd></div>
          </dl>

          <div class="weakness-card">
            <h4>常见薄弱点画像</h4>
            <ul v-if="profile.vulnerabilities.length" class="weakness-tags">
              <li v-for="item in profile.vulnerabilities" :key="item.label" class="rank-pill">{{ item.label }} · {{ item.count }} 次</li>
            </ul>
            <p v-else>暂无可统计的个人批注。</p>
          </div>
        </article>

        <article class="trend-card profile-card" aria-labelledby="profile-trend-title">
          <div class="trend-heading">
            <h3 id="profile-trend-title">ELO 思辨成长曲线</h3>
          </div>
          <figure v-if="points.length" class="elo-chart">
            <svg viewBox="0 0 480 180" role="img" :aria-label="`ELO 从 ${points[0]?.elo} 变为 ${points.at(-1)?.elo}`">
              <defs>
                <linearGradient :id="chartGradientId" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#0f766e" stop-opacity=".22" />
                  <stop offset="100%" stop-color="#0f766e" stop-opacity="0" />
                </linearGradient>
              </defs>
              <line v-for="tick in chartTicks" :key="tick.y" x1="52" :y1="tick.y" x2="456" :y2="tick.y" class="chart-lines" />
              <text v-for="tick in chartTicks" :key="`label-${tick.y}`" x="44" :y="tick.y" class="chart-axis-label" text-anchor="end" dominant-baseline="middle">{{ tick.value }}</text>
              <text x="52" y="172" class="chart-axis-label" text-anchor="start">起点</text>
              <text x="456" y="172" class="chart-axis-label" text-anchor="end">现在</text>
              <line v-if="hoverPoint" class="chart-guide" :x1="hoverPoint.x" :y1="hoverPoint.y" :x2="hoverPoint.x" :y2="CHART.bottom" />
              <path :d="areaPath" class="chart-area" :fill="`url(#${chartGradientId})`" />
              <path :d="trendPath" class="chart-trend" pathLength="1" />
              <circle
                v-for="(point, index) in points"
                :key="point.x"
                :cx="point.x"
                :cy="point.y"
                r="3"
                class="chart-point"
                :class="{ 'is-active': hoverIndex === index }"
                :style="{ animationDelay: `${index * 60}ms` }"
                tabindex="0"
                role="img"
                :aria-label="`${dateLabel(point.timestamp)} ELO ${point.elo}`"
                @mouseenter="hoverIndex = index"
                @mouseleave="hoverIndex = null"
                @focus="hoverIndex = index"
                @blur="hoverIndex = null"
              />
              <g v-if="tooltipBox && hoverPoint" class="chart-tooltip" :transform="`translate(${tooltipBox.x},${tooltipBox.y})`" aria-hidden="true">
                <rect :width="TOOLTIP.width" :height="TOOLTIP.height" rx="8" />
                <text x="12" y="21" class="tooltip-date">{{ dateLabel(hoverPoint.timestamp) }}</text>
                <text x="12" y="42" class="tooltip-value">
                  ELO {{ hoverPoint.elo }}<tspan v-if="hoverDelta" class="tooltip-delta" :class="{ down: hoverDelta < 0 }">{{ hoverDelta > 0 ? ` +${hoverDelta}` : ` ${hoverDelta}` }}</tspan>
                </text>
              </g>
            </svg>
            <figcaption>起始 {{ points[0]?.elo }} → 当前 {{ points.at(-1)?.elo }}</figcaption>
          </figure>

          <div v-else class="trend-placeholder" data-elo-trend-placeholder>当前暂无 ELO 成长数据</div>
        </article>
      </section>

      <div class="profile-data-layer">
        <ActivityHeatmapCard
          v-if="profile && activity"
          :summary="activity.summary"
          :days="activity.days"
          :usage="activity.usage_by_scene"
        />
        <ModelUsageCard
          v-if="profile"
          :client="currentAuth.client"
          :activity="activity ?? null"
        />
      </div>

      <p v-if="!profile && profileError" class="profile-state" role="alert">个人资料读取失败。 <button class="profile-button secondary-button" type="button" @click="loadProfile">重试</button></p>
      <p v-if="!profile && !profileError" class="profile-state" role="status">正在读取个人资料…</p>
      <p v-if="notice" role="status">{{ notice }}</p>
      <Modal :visible="!!draft" title="修改个人昵称与头像" modal-class="neon-profile-modal" :footer="false" :closable="!saving"
        :mask-closable="false" :esc-to-close="!saving" width="min(440px, calc(100vw - 32px))" @cancel="cancelEdit">
      <form v-if="draft" id="profile-edit-form" class="profile-form" @submit.prevent="submit">
        <label class="profile-field">个人昵称
          <input v-model.trim="draft.nickname" maxlength="24" required :disabled="saving" placeholder="输入你的辩手昵称" />
        </label>
        <div class="seal-field">
          <span class="field-label">选择印章文字头像</span>
          <div class="seal-choices" role="group" aria-label="印章文字头像">
            <button
              v-for="seal in ['辩', '思', '弈', '言', '理', '明', '锋', '策']"
              :key="seal"
              type="button"
              class="seal-choice"
              :class="{ selected: draft.avatar_kind === 'seal' && draft.avatar_seal === seal }"
              :disabled="saving"
              :aria-pressed="draft.avatar_kind === 'seal' && draft.avatar_seal === seal"
              @click="chooseSeal(seal)"
            >{{ seal }}</button>
            <input
              class="seal-custom"
              :value="draft.avatar_kind === 'seal' ? draft.avatar_seal : ''"
              maxlength="1"
              :disabled="saving"
              aria-label="自定义印章文字（1 字）"
              placeholder="自定"
              @input="customSeal"
            />
          </div>
        </div>
        <div class="avatar-upload">
          <span class="field-label">或上传本地图片头像</span>
          <label class="upload-button">
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
            </svg>
            {{ readingImage ? '正在读取…' : '选择本地图片' }}
            <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="saving || readingImage" @change="chooseImage" />
          </label>
        </div>
        <div v-if="draft.avatar_kind === 'seal' || draft.avatar_image" class="avatar-preview">
          <ProfileAvatar :profile="draft" class="preview-portrait" :seed="currentAuth.state.user?.id" />
          <span>{{ draft.avatar_kind === 'seal' ? `印章头像「${draft.avatar_seal || '未选'}」` : '本地图片头像预览' }}</span>
        </div>
        <p v-if="editError" class="form-error" role="alert">{{ editError }}</p>
        <div class="profile-controls">
          <button class="profile-button" type="button" :disabled="saving" @click="cancelEdit">取消</button>
          <button class="profile-button start-button save-button" type="submit" :disabled="saving || readingImage || (draft.avatar_kind === 'seal' && [...draft.avatar_seal.trim()].length !== 1) || (draft.avatar_kind === 'image' && !draft.avatar_image)">{{ saving ? '保存中…' : '保存资料' }}</button>
        </div>
      </form>
      </Modal>

      <details class="leaderboard-card profile-card" id="eloLeaderboardDetails" :class="{ 'is-list-open': rankListOpen }" :open="leaderboardOpen" @toggle="toggleRanks">
        <summary>
          <div>
            <h3>
              <svg class="profile-icon crown-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294zM5 21h14" />
              </svg>
              全站 ELO 思辨排行榜 <span class="fold-hint">（默认收起榜单，保留我的排名）</span>
            </h3>
            <p>按 ELO 积分排名<template v-if="leaderboard"> · 共 {{ leaderboard.total }} 位辩手</template></p>
          </div>
          <div class="leaderboard-actions">
            <span class="rank-pill my-rank-pill">我的排名 {{ myRank ? '#' + myRank : findingRank ? '查询中…' : '—' }}</span>
            <button type="button" class="profile-button secondary-button rank-toggle" :aria-expanded="rankListOpen" @click.prevent.stop="rankListOpen = !rankListOpen">
              {{ rankListOpen ? '收起榜单' : '展开完整榜单' }}
            </button>
            <ArenaIcon name="chevron-down" :size="16" class="details-chevron" />
          </div>
        </summary>
        <div v-show="rankListOpen" class="leaderboard-body">
          <div id="eloLeaderboardList" class="leaderboard-list">
            <p v-if="loadingRanks" role="status">正在读取排行榜…</p>
            <p v-else-if="rankError" role="alert">排行榜读取失败。 <button class="profile-button secondary-button" type="button" @click="loadRanks(rankPage)">重试</button></p>
            <template v-else-if="leaderboard">
              <article v-for="ranked in leaderboard.items" :key="ranked.user_id" class="rank-entry"
                :class="{ own: ranked.user_id === currentAuth.state.user?.id, podium: ranked.rank <= 3 }">
                <span class="rank-slot">
                  <span v-if="ranked.rank <= 3" class="rank-medal" :class="`rank-${ranked.rank}`" :aria-label="`第 ${ranked.rank} 名`">{{ ranked.rank }}</span>
                  <strong v-else class="rank-number">#{{ ranked.rank }}</strong>
                </span>
                <ProfileAvatar :profile="ranked" size="rank" :seed="ranked.user_id" />
                <div class="rank-identity">
                  <a :href="`#profile=${ranked.user_id}`">{{ ranked.nickname }}</a>
                  <small>{{ ranked.elo }} ELO · 胜率 {{ ranked.win_rate.toFixed(1) }}%</small>
                </div>
                <a class="profile-button secondary-button" :href="`#profile=${ranked.user_id}`" :aria-label="`查看主页 · ${ranked.nickname}`">查看主页</a>
              </article>
              <p v-if="!leaderboard.items.length" class="profile-state">本页暂无辩手。</p>
            </template>
          </div>
          <nav v-if="leaderboard" class="pagination" aria-label="排行榜分页">
            <span>第 {{ rankPage }} / {{ rankPages }} 页</span>
            <div class="pagination-actions">
              <button class="profile-button secondary-button" type="button" :disabled="loadingRanks || rankPage <= 1" @click="loadRanks(rankPage - 1)">上一页</button>
              <button class="profile-button secondary-button" type="button" :disabled="loadingRanks || rankError || rankPage >= rankPages" @click="loadRanks(rankPage + 1)">下一页</button>
            </div>
          </nav>
          <button v-if="rankLookupError && !myRank" class="profile-button secondary-button" type="button" @click="findMyRank">重试查询我的排名</button>
        </div>
      </details>

      <section class="history-card profile-card" aria-labelledby="profile-history-title" :aria-busy="loading">
        <span class="sr-only">本人历史会话</span>
        <div class="history-heading">
          <h3 id="profile-history-title">
            <svg class="profile-icon history-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2" />
            </svg>
            历史辩论记录
            <span v-if="loaded && !loadError" class="history-count">（{{ history.total }} 场）</span>
          </h3>
          <div class="history-tools">
            <span>每页 {{ props.pageSize }} 条</span>
            <button class="profile-button secondary-button" type="button" :disabled="controlsDisabled" @click="loadPage()">
              <ArenaIcon :name="loadError ? 'rotate-ccw' : 'refresh-cw'" :size="14" />
              {{ loading ? '加载中…' : loadError ? '重试加载历史' : '刷新历史' }}
            </button>
          </div>
        </div>
        <p v-if="loading" class="profile-state" role="status">正在加载历史，第 {{ page }} 页…</p>
        <Alert v-if="loadError" type="error" :title="loadError" role="alert" />
        <template v-if="loaded && !loadError && !loading">
          <p v-if="!history.items.length" class="profile-state" role="status">{{ history.total ? '本页暂无会话，请刷新或返回上一页。' : '暂无历史会话，前往辩题列表开始一次练习吧。' }}</p>
          <ul v-else class="profile-history-list" id="matchHistoryList">
            <li v-for="debate in history.items" :key="debate.id" :data-profile-history-id="debate.id" :data-history-id="debate.id" :data-mode="debate.mode">
              <div class="record-copy">
                <div class="record-meta">
                  <span class="status" :class="{ completed: debate.status === 'completed', failed: debate.review_status === 'failed' }">{{ debate.review_status === 'failed' ? '已完赛 · 复盘失败' : debate.status === 'completed' ? '已完赛' : '未完赛' }}</span>
                  <span class="mode-label">{{ modeLabel(debate.mode) }}</span>
                  <time :datetime="debate.updated_at">{{ localTime(debate.updated_at) }}</time>
                  <span>我方{{ debate.user_stance === 'pro' ? '正方' : '反方' }} · AI {{ debate.ai_stance === 'pro' ? '正方' : '反方' }} · {{ AI_STYLE_LABELS[debate.ai_style] }}</span>
                </div>
                <h4>{{ debate.topic.title }}</h4>
              </div>
              <div class="record-actions">
                <div class="record-rounds">
                  <strong>{{ debate.completed_rounds }} / {{ debate.total_rounds }}</strong>
                  <span>{{ debate.mode === 'training_v2' ? '自由辩回合' : '完成轮数' }}</span>
                </div>
                <a v-if="debate.status === 'completed' && !controlsDisabled" class="profile-button open-button" :href="'#review=' + debate.id">{{ debate.review_status === 'failed' ? '查看复盘状态' : '查看复盘' }}</a>
                <button v-else class="profile-button open-button" type="button" :data-profile-open="debate.id" :disabled="controlsDisabled" @click="selectDebate(debate.id, debate.mode === 'training_v2')">
                  {{ selectedDebateId === debate.id ? '正在打开…' : debate.status === 'completed' ? '查看复盘' : '返回竞技场' }}
                </button>
              </div>
            </li>
          </ul>
        </template>
        <nav class="pagination" id="historyPager" aria-label="个人历史分页">
          <span aria-live="polite"><template v-if="loaded && !loadError">共 {{ history.total }} 条记录 · </template>第 {{ page }}<template v-if="loaded && !loadError"> / {{ pageCount }}</template> 页</span>
          <div class="pagination-actions">
            <button class="profile-button secondary-button page-button" type="button" :disabled="controlsDisabled || page <= 1" @click="previousPage">上一页</button>
            <button class="profile-button secondary-button page-button" type="button" :disabled="controlsDisabled || !loaded || !!loadError || page >= pageCount" @click="nextPage">下一页</button>
          </div>
        </nav>
      </section>
    </template>
  </section>
</template>

<style scoped>
:global(.main-content:has(> .profile-view)) { padding: 16px; }
.profile-view { display: grid; min-width: 0; gap: 20px; font-variant-numeric: tabular-nums; }
.profile-view :is(h2, h3, h4, p, dl, dd) { margin: 0; }
.profile-view h3 { color: var(--df-ink); font-size: 14px; line-height: 20px; font-weight: 700; }
.profile-heading, .identity-header, .trend-heading, .leaderboard-card summary, .history-heading, .pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.profile-heading { flex-direction: column; align-items: flex-start; gap: 12px; }
.profile-heading h2 { color: var(--df-ink); font: 700 24px/32px var(--df-font-serif); }
.profile-heading p { margin-top: 4px; color: var(--df-stone-500); font-size: 14px; line-height: 20px; }
.profile-icon { flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.profile-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  gap: 4px;
  border: 1px solid transparent;
  border-radius: var(--df-radius-lg);
  background: var(--df-surface);
  color: var(--df-ink);
  font-size: 12px;
  line-height: 16px;
  white-space: nowrap;
  transition: background-color .15s, border-color .15s;
}
.start-button {
  gap: 6px;
  padding: 8px 16px;
  border: 0;
  border-radius: var(--df-radius-xl);
  color: var(--df-surface);
  background: var(--df-pro);
  box-shadow: var(--df-shadow-sm);
  font-weight: 600;
}
.start-button:enabled:hover { background: var(--df-red-700); }
.start-button:disabled, .open-button:disabled { opacity: .55; }
.secondary-button { padding: 6px 10px; border-color: var(--df-stone-200); color: var(--df-stone-700); font-weight: 500; }
.secondary-button:enabled:hover { background: var(--df-stone-50); }
.profile-card {
  min-width: 0;
  padding: 20px;
  border: 1px solid var(--df-stone-200);
  border-radius: var(--df-radius-2xl);
  background: var(--df-surface);
  box-shadow: var(--df-shadow-sm);
}
.identity-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.profile-data-layer { display: grid; gap: 16px; }
.identity-card { display: grid; align-content: start; gap: 16px; background: linear-gradient(165deg, var(--df-card-bg) 0%, color-mix(in srgb, var(--df-jade-light) 34%, var(--df-card-bg)) 100%); }
.identity-header { gap: 12px; }
.identity-user, .identity-name { display: flex; align-items: center; min-width: 0; gap: 14px; }
.identity-name { flex-wrap: wrap; gap: 3px 9px; }
.profile-view .identity-portrait {
  width: 54px;
  height: 54px;
  border-radius: var(--df-radius-2xl);
  box-shadow: var(--df-shadow-sm);
  font: 700 22px/30px var(--df-font-serif);
}
.identity-copy { min-width: 0; }
.identity-copy h3 { font-size: 20px; line-height: 28px; overflow-wrap: anywhere; }
.identity-copy p, .leaderboard-card summary p { margin-top: 2px; color: var(--df-stone-500); font-size: 12px; line-height: 16px; }
.rank-pill {
  flex: none;
  padding: 2px 8px;
  border: 1px solid var(--df-amber-200);
  border-radius: var(--df-radius-pill);
  color: var(--df-amber-800);
  background: var(--df-gold-light);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}
.edit-button small { color: var(--df-stone-500); font-size: 11px; font-weight: 400; }
.metric-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.metric {
  display: flex;
  flex-direction: column-reverse;
  justify-content: center;
  min-width: 0;
  padding: 12px;
  border: 1px solid color-mix(in srgb, var(--df-stone-200) 80%, transparent);
  border-radius: var(--df-inset-radius);
  text-align: center;
}
.metric dt { color: var(--df-stone-600); font-size: 12px; line-height: 1.5; }
.metric dd { font-size: 20px; font-weight: 700; line-height: 28px; font-variant-numeric: tabular-nums; }
.metric-elo { background: var(--df-paper); }
.metric-elo dt { color: var(--df-stone-500); }
.metric-win { color: var(--df-jade); border-color: color-mix(in srgb, var(--df-teal-200) 60%, transparent); background: color-mix(in srgb, var(--df-jade-light) 70%, transparent); }
.metric-stage { color: var(--df-amber-900); border-color: color-mix(in srgb, var(--df-amber-200) 60%, transparent); background: color-mix(in srgb, var(--df-gold-light) 70%, transparent); }
.metric-stage dd { padding-top: 4px; font-size: 14px; line-height: 20px; }
.metric-stage dt { margin-top: 2px; }
.weakness-card {
  display: grid;
  gap: 6px;
  padding: 12px;
  border: 1px solid color-mix(in srgb, var(--df-stone-200) 80%, transparent);
  border-radius: var(--df-inset-radius);
  background: var(--df-stone-50);
}
.weakness-card h4 { font-size: 13px; font-weight: 600; line-height: 18px; }
.weakness-card p { color: var(--df-stone-500); font-size: 12px; line-height: 1.55; }
.trend-heading { flex-wrap: wrap; margin-bottom: 8px; }
.trend-heading h3, .leaderboard-card h3, .history-heading h3 { font-size: 15px; }
.trend-heading span, .history-count, .history-tools { color: var(--df-stone-500); font-size: 12px; line-height: 16px; font-weight: 400; }
.trend-placeholder { display: grid; place-items: center; height: 224px; color: var(--df-stone-500); font-size: 12px; line-height: 16px; text-align: center; }
.leaderboard-card { padding: 0; overflow: hidden; }
.leaderboard-card summary { flex-wrap: wrap; padding: 16px 20px; cursor: pointer; list-style: none; transition: background-color .15s; }
.leaderboard-card summary::-webkit-details-marker { display: none; }
.leaderboard-card summary:hover { background: color-mix(in srgb, var(--df-stone-50) 70%, transparent); }
.leaderboard-card summary:focus-visible { outline: 2px solid var(--df-pro); outline-offset: -2px; }
.leaderboard-card h3, .history-heading h3 { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.crown-icon { color: var(--df-gold); }
.fold-hint { color: var(--df-stone-500); font-size: 12px; font-weight: 400; }
.leaderboard-actions, .history-tools, .pagination-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.leaderboard-actions .rank-pill { border: 0; padding: 5px 11px; }
.my-rank-pill { color: var(--df-jade); background: var(--df-jade-light); border: 1px solid var(--df-teal-200); font-variant-numeric: tabular-nums; }
.rank-toggle { min-height: 30px; padding: 5px 11px; font-size: 12px; }
.details-chevron { color: var(--df-stone-400); transition: transform .15s; }
.leaderboard-card.is-list-open .details-chevron { transform: rotate(180deg); }
.leaderboard-body { padding: 12px 20px 20px; border-top: 1px solid var(--df-stone-100); }
.leaderboard-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.profile-state { color: var(--df-stone-500); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.leaderboard-placeholder { grid-column: 1 / -1; padding: 12px 0 0; }
.history-card { display: grid; gap: 14px; }
.history-heading { flex-wrap: wrap; padding-bottom: 12px; border-bottom: 1px solid var(--df-stone-100); }
.history-icon { color: var(--df-pro); }
.history-count { color: var(--df-stone-400); }
.profile-history-list { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
.profile-history-list li {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--df-stone-200);
  border-radius: var(--df-radius-xl);
  background: color-mix(in srgb, var(--df-paper) 50%, transparent);
  transition: background-color .15s;
}
.profile-history-list li:hover { background: var(--df-surface); }
.record-copy { min-width: 0; }
.record-copy h4 { margin-top: 5px; color: var(--df-ink); font: 700 15px/1.5 var(--df-font-serif); overflow-wrap: anywhere; }
.record-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; color: var(--df-stone-500); font-size: 12px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.record-meta time { color: var(--df-stone-400); }
.status, .mode-label { padding: 2px 8px; border-radius: var(--df-radius-pill); }
.status { color: var(--df-pro); background: var(--df-pro-light); font-weight: 600; }
.status.completed { color: var(--df-jade); background: var(--df-jade-light); }
.mode-label { color: var(--df-amber-800); background: var(--df-gold-light); font-weight: 500; }
.record-actions { display: flex; flex: none; align-items: center; gap: 12px; }
.record-rounds { display: flex; min-width: 96px; min-height: 34px; flex-direction: column; justify-content: center; text-align: right; }
.record-rounds strong { color: var(--df-ink); font: 700 15px/20px var(--df-font-mono); font-variant-numeric: tabular-nums; }
.record-rounds span { color: var(--df-stone-500); font-size: 12px; line-height: 1.5; font-weight: 600; }
.open-button { display: inline-flex; align-items: center; justify-content: center; min-width: 96px; height: 34px; padding: 0 12px; border: 1px solid var(--df-red-200); border-radius: var(--df-radius-lg); color: var(--df-pro); background: var(--df-pro-light); font-weight: 600; text-decoration: none; }
.open-button:enabled:hover, a.open-button:hover { border-color: var(--df-red-400); color: var(--df-red-700); background: var(--df-red-100); }
.open-button:disabled { color: var(--df-stone-500); border-color: var(--df-stone-200); background: var(--df-stone-50); }
.pagination { flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--df-stone-100); color: var(--df-stone-500); font-size: 12px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.pagination-actions { gap: 6px; }
.page-button { min-height: 32px; padding-block: 5px; font-weight: 500; }
.page-button:disabled { opacity: .4; }

@media (min-width: 640px) {
  :global(.main-content:has(> .profile-view)) { padding: 24px; }
  .profile-heading { flex-direction: row; align-items: flex-end; }
  .profile-history-list li { flex-direction: row; align-items: center; }
}
@media (min-width: 768px) {
  .leaderboard-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (min-width: 1024px) {
  .identity-layout { grid-template-columns: repeat(12, minmax(0, 1fr)); }
  .identity-card { grid-column: span 5; }
  .trend-card { grid-column: span 7; }
}
@media (max-width: 639px) {
  .edit-button { display: inline-grid; grid-template-columns: auto auto; row-gap: 0; }
  .edit-button small { grid-column: 1 / -1; line-height: 12px; }
}
@media (max-width: 374px) {
  .identity-header { flex-wrap: wrap; }
}
.weakness-tags { display: flex; flex-wrap: wrap; gap: 6px; padding: 0; margin: 0; list-style: none; }
.elo-chart { margin: 16px 0 0; text-align: center; color: var(--df-stone-600); }
.elo-chart svg { display: block; width: 100%; height: 205px; overflow: visible; }
.chart-lines { stroke: var(--df-stone-200); stroke-width: 1; stroke-dasharray: 3 5; }
.chart-axis-label { fill: var(--df-stone-400); font: 500 11px var(--df-font-mono); font-variant-numeric: tabular-nums; }
.chart-area { stroke: none; animation: chart-area-in .9s ease-out both; }
.chart-trend {
  fill: none;
  stroke: var(--df-jade);
  stroke-width: 2.5;
  stroke-linejoin: round;
  stroke-linecap: round;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: chart-trend-draw .9s cubic-bezier(.4, 0, .2, 1) both;
}
.chart-point {
  fill: var(--df-surface);
  stroke: var(--df-jade);
  stroke-width: 2;
  cursor: pointer;
  transform-box: fill-box;
  transform-origin: center;
  animation: chart-point-in .45s ease-out both;
  transition: transform .15s ease, stroke-width .15s ease, filter .15s ease;
}
.chart-point.is-active { transform: scale(1.45); stroke-width: 3; filter: drop-shadow(0 0 7px rgb(15 118 110 / .55)); }
.chart-point:focus-visible { outline: none; filter: drop-shadow(0 0 7px rgb(15 118 110 / .55)); }
.chart-guide { stroke: var(--df-stone-300); stroke-width: 1; stroke-dasharray: 3 4; }
.chart-tooltip { pointer-events: none; }
.chart-tooltip rect { fill: var(--df-surface); stroke: var(--df-stone-200); filter: drop-shadow(0 8px 18px rgb(58 42 30 / .18)); }
.tooltip-date { fill: var(--df-stone-500); font: 500 11px var(--df-font-mono); font-variant-numeric: tabular-nums; }
.tooltip-value { fill: var(--df-ink); font: 700 14px var(--df-font-mono); font-variant-numeric: tabular-nums; }
.tooltip-delta { fill: var(--df-jade); font-size: 11px; font-weight: 600; }
.tooltip-delta.down { fill: var(--df-pro); }
@keyframes chart-trend-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes chart-area-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes chart-point-in { from { opacity: 0; transform: scale(.2); } to { opacity: 1; transform: scale(1); } }
.elo-chart figcaption { margin-top: 6px; color: var(--df-stone-500); font-size: 12px; font-variant-numeric: tabular-nums; }
.rank-entry { display: flex; flex-wrap: wrap; align-items: center; gap: 9px; min-width: 0; padding: 11px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); transition: border-color .15s, background-color .15s, box-shadow .15s; }
.rank-entry.podium { background: linear-gradient(to right, color-mix(in srgb, var(--df-gold-light) 55%, var(--df-surface)), var(--df-surface)); }
.rank-entry.own { border-color: var(--df-amber-500); background: var(--df-gold-light); box-shadow: 0 0 0 1px rgb(214 168 88 / .35); }
.rank-slot { display: grid; flex: none; place-items: center; width: 34px; }
.rank-number { color: var(--df-stone-500); font: 700 12px/1 var(--df-font-mono); }
.rank-medal { display: grid; flex: none; place-items: center; width: 26px; height: 26px; border-radius: 999px; color: white; font: 700 12px/1 var(--df-font-mono); box-shadow: inset 0 1px 0 rgb(255 255 255 / .35); }
.rank-1 { background: linear-gradient(135deg, #d4a72c, #b48a3e); }
.rank-2 { background: linear-gradient(135deg, #b8bcc2, #8f959d); }
.rank-3 { background: linear-gradient(135deg, #c98a55, #a9663a); }
.rank-identity { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.rank-identity small { display: block; margin-top: 2px; color: var(--df-stone-600); font-size: 12px; font-variant-numeric: tabular-nums; }
.rank-entry a, .record-actions a { text-decoration: none; }
.profile-view a { color: var(--df-ink); }
.profile-view a:hover { color: var(--df-pro); }
.profile-view a.profile-button:hover { color: var(--df-pro); border-color: var(--df-pro); background: var(--df-pro-light); }
.profile-form { display: grid; gap: 12px; color: var(--df-ink); }
.profile-field { display: grid; gap: 5px; color: var(--df-stone-700); font-size: 12px; font-weight: 600; }
.profile-field input { min-width: 0; padding: 9px 12px; border: 1px solid var(--df-stone-300); border-radius: 10px; background: var(--df-surface); color: var(--df-ink); font: 400 13px/1.5 var(--df-font-body); }
.profile-field input:focus { outline: 0; border-color: var(--df-pro); box-shadow: 0 0 0 3px rgb(201 59 43 / .12); }
.seal-field, .avatar-upload { display: grid; gap: 6px; }
.field-label { color: var(--df-stone-700); font-size: 12px; font-weight: 600; }
.seal-choices { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.seal-choice { display: grid; place-items: center; width: 36px; height: 36px; border: 1px solid var(--df-stone-200); border-radius: 9px; color: var(--df-stone-700); background: var(--df-paper); font: 700 17px/1 var(--df-font-serif); }
.seal-choice:hover:not(:disabled) { border-color: var(--df-pro); color: var(--df-pro); }
.seal-choice.selected { border-color: var(--df-pro); color: white; background: var(--df-pro); box-shadow: 0 0 0 3px var(--df-pro-light); }
.seal-custom { width: 54px; height: 36px; padding: 0 4px; border: 1px dashed var(--df-stone-300); border-radius: 9px; background: var(--df-surface); color: var(--df-ink); text-align: center; font: 700 16px/1 var(--df-font-serif); }
.seal-custom:focus { outline: 0; border-color: var(--df-pro); box-shadow: 0 0 0 3px rgb(201 59 43 / .12); }
.upload-button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; width: fit-content; padding: 8px 12px; border: 1px solid var(--df-stone-300); border-radius: 10px; color: var(--df-stone-700); background: var(--df-stone-50); font: 600 12px/16px var(--df-font-body); cursor: pointer; }
.upload-button:hover { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.upload-button svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.upload-button input { position: absolute; width: 1px; height: 1px; overflow: hidden; opacity: 0; }
.avatar-preview { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); color: var(--df-stone-500); background: var(--df-inset-bg); font-size: 12px; }
.preview-portrait { width: 42px !important; height: 42px !important; border-radius: 12px !important; font-size: 20px !important; }
.form-error { margin: 0; padding: 8px 10px; border-radius: 8px; color: var(--df-pro); background: var(--df-pro-light); font-size: 12px; }
.profile-controls { display: flex; justify-content: flex-end; gap: 8px; padding-top: 12px; border-top: 1px solid var(--df-stone-100); }
.save-button { background: var(--df-pro); }
.save-button:enabled:hover { background: var(--df-red-700); }
:global(.neon-profile-modal .arco-modal) { border-radius: 16px; border: 1px solid var(--df-stone-200); box-shadow: var(--df-shadow-xl); }
:global(.neon-profile-modal .arco-modal-header) { padding: 18px 20px 10px; border-bottom: 1px solid var(--df-stone-100); }
:global(.neon-profile-modal .arco-modal-content) { padding: 14px 20px 20px; }
.status.failed { color: var(--df-amber-900); background: var(--df-gold-light); }
@media (prefers-reduced-motion: reduce) {
  .chart-trend, .chart-area, .chart-point { animation: none; }
  .chart-trend { stroke-dashoffset: 0; }
  .chart-point { transition: none; }
}
</style>
