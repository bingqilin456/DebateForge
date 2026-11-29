<script setup lang="ts">
import { HISTORY_PAGE_SIZE } from '../shared/limits'
import { computed, onUnmounted, ref, watch } from 'vue'
import { Alert } from '@arco-design/web-vue'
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

const props = withDefaults(defineProps<ProfileViewProps>(), { pageSize: HISTORY_PAGE_SIZE, disabled: false })
const emit = defineEmits<{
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
const displayInitial = computed(() => Array.from(currentAuth.value.state.user?.username ?? '弈')[0] ?? '弈')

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

watch([() => currentAuth.value, () => currentAuth.value.state.status, () => currentAuth.value.state.user?.id, () => props.pageSize], () => {
  version++
  history.value = emptyHistory(); page.value = 1
  loading.value = false; loaded.value = false; loadError.value = ''; selectedDebateId.value = ''
  void loadPage(1)
}, { immediate: true, flush: 'sync' })
watch(blocked, value => { if (!value && !loaded.value && !loading.value) void loadPage(1) })
onUnmounted(() => { disposed = true; version++ })
</script>

<template>
  <section class="profile-view" data-profile-view data-view="history" aria-label="个人中心">
    <header class="profile-heading">
      <div>
        <h2>个人中心与历史辩论档案</h2>
        <p>查看你的历史辩论档案，随时打开本人对局。ELO 成长轨迹与杯赛晋级进度待接入。</p>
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
      <section class="identity-layout" aria-label="身份与练习概览">
        <article class="identity-card profile-card">
          <div class="identity-header">
            <div class="identity-user">
              <div class="profile-avatar" aria-hidden="true">{{ displayInitial }}</div>
              <div class="identity-copy">
                <div class="identity-name">
                  <h3 id="profileDisplayName">{{ currentAuth.state.user?.username }}</h3>
                  <span class="rank-pill">段位待接入</span>
                </div>
                <p v-if="loaded && !loadError">本人历史 {{ history.total }} 场</p>
                <p v-else>历史记录仅本人可见</p>
              </div>
            </div>
            <button class="profile-button secondary-button edit-button" type="button" data-edit-profile disabled aria-label="改昵称/头像（编辑资料暂未接入）" title="编辑资料暂未接入">
              <svg class="profile-icon" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4" />
              </svg>
              <span>改昵称/头像</span><small>待接入</small>
            </button>
          </div>

          <dl class="metric-grid" aria-label="竞技指标">
            <div class="metric metric-elo"><dt>当前 ELO</dt><dd>待接入</dd></div>
            <div class="metric metric-win"><dt>历史胜率</dt><dd>待接入</dd></div>
            <div class="metric metric-stage"><dt>最高杯赛阶段</dt><dd>待接入</dd></div>
          </dl>

          <div class="weakness-card">
            <h4>常见薄弱点画像</h4>
            <p>薄弱点统计待接入</p>
          </div>
        </article>

        <article class="trend-card profile-card" aria-labelledby="profile-trend-title">
          <div class="trend-heading">
            <h3 id="profile-trend-title">ELO 思辨成长曲线</h3>
            <span>趋势待接入</span>
          </div>
          <div class="trend-placeholder" data-elo-trend-placeholder>当前暂无 ELO 成长数据</div>
        </article>
      </section>

      <details class="leaderboard-card profile-card" id="eloLeaderboardDetails" open>
        <summary>
          <div>
            <h3>
              <svg class="profile-icon crown-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294zM5 21h14" />
              </svg>
              全站 ELO 思辨排行榜 <span class="fold-hint">（点击可折叠/展开）</span>
            </h3>
            <p>按 ELO 积分排名，公开档案待接入</p>
          </div>
          <div class="leaderboard-actions">
            <span class="rank-pill">我的排名待接入</span>
            <ArenaIcon name="chevron-down" :size="16" class="details-chevron" />
          </div>
        </summary>
        <div class="leaderboard-body">
          <div id="eloLeaderboardList" class="leaderboard-list">
            <p class="profile-state leaderboard-placeholder" data-leaderboard-placeholder>排行榜暂未接入</p>
          </div>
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
                  <span class="status" :class="{ completed: debate.status === 'completed' }">{{ debate.status === 'completed' ? '已完成' : '进行中' }}</span>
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
                <button class="profile-button open-button" type="button" :data-profile-open="debate.id" :disabled="controlsDisabled" @click="selectDebate(debate.id, debate.mode === 'training_v2')">
                  {{ selectedDebateId === debate.id ? '正在打开…' : '查看会话' }}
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
.profile-view { display: grid; min-width: 0; gap: 20px; }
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
.identity-card { display: grid; align-content: start; gap: 16px; }
.identity-header { gap: 12px; }
.identity-user, .identity-name { display: flex; align-items: center; min-width: 0; gap: 14px; }
.identity-name { flex-wrap: wrap; gap: 2px 8px; }
.identity-copy { min-width: 0; }
.identity-copy h3 { font-size: 16px; line-height: 24px; overflow-wrap: anywhere; }
.identity-copy p, .leaderboard-card summary p { margin-top: 2px; color: var(--df-stone-500); font-size: 12px; line-height: 16px; }
.profile-avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 48px;
  height: 48px;
  border-radius: var(--df-radius-2xl);
  color: var(--df-surface);
  background: linear-gradient(to bottom right, var(--df-pro), var(--df-amber-600));
  box-shadow: var(--df-shadow-sm);
  font: 700 20px/28px var(--df-font-serif);
}
.rank-pill {
  flex: none;
  padding: 2px 8px;
  border: 1px solid var(--df-amber-200);
  border-radius: var(--df-radius-pill);
  color: var(--df-amber-800);
  background: var(--df-gold-light);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}
.edit-button small { color: var(--df-stone-500); font-size: 10px; font-weight: 400; }
.metric-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.metric {
  display: flex;
  flex-direction: column-reverse;
  justify-content: center;
  min-width: 0;
  padding: 12px;
  border: 1px solid color-mix(in srgb, var(--df-stone-200) 80%, transparent);
  border-radius: var(--df-radius-xl);
  text-align: center;
}
.metric dt { color: var(--df-stone-600); font-size: 11px; line-height: 1.5; }
.metric dd { font-size: 18px; font-weight: 700; line-height: 28px; }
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
  border-radius: var(--df-radius-xl);
  background: var(--df-stone-50);
}
.weakness-card h4 { font-size: 12px; font-weight: 600; line-height: 16px; }
.weakness-card p { color: var(--df-stone-500); font-size: 11px; line-height: 1.5; }
.trend-heading { flex-wrap: wrap; margin-bottom: 8px; }
.trend-heading span, .history-count, .history-tools { color: var(--df-stone-500); font-size: 12px; line-height: 16px; font-weight: 400; }
.trend-placeholder { display: grid; place-items: center; height: 224px; color: var(--df-stone-500); font-size: 12px; line-height: 16px; text-align: center; }
.leaderboard-card { padding: 0; overflow: hidden; }
.leaderboard-card summary { flex-wrap: wrap; padding: 16px 20px; cursor: pointer; list-style: none; transition: background-color .15s; }
.leaderboard-card summary::-webkit-details-marker { display: none; }
.leaderboard-card summary:hover { background: color-mix(in srgb, var(--df-stone-50) 70%, transparent); }
.leaderboard-card summary:focus-visible { outline: 2px solid var(--df-pro); outline-offset: -2px; }
.leaderboard-card h3, .history-heading h3 { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.crown-icon { color: var(--df-gold); }
.fold-hint { color: var(--df-stone-500); font-size: 11px; font-weight: 400; }
.leaderboard-actions, .history-tools, .pagination-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.leaderboard-actions .rank-pill { border: 0; padding: 4px 10px; }
.details-chevron { color: var(--df-stone-400); transition: transform .15s; }
.leaderboard-card[open] .details-chevron { transform: rotate(180deg); }
.leaderboard-body { padding: 8px 20px 20px; border-top: 1px solid var(--df-stone-100); }
.leaderboard-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.profile-state { color: var(--df-stone-500); font-size: 12px; line-height: 20px; overflow-wrap: anywhere; }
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
.record-copy h4 { margin-top: 4px; color: var(--df-ink); font: 700 14px/20px var(--df-font-serif); overflow-wrap: anywhere; }
.record-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; color: var(--df-stone-500); font-size: 11px; line-height: 1.5; }
.record-meta time { color: var(--df-stone-400); }
.status, .mode-label { padding: 2px 8px; border-radius: var(--df-radius-pill); }
.status { color: var(--df-pro); background: var(--df-pro-light); font-weight: 600; }
.status.completed { color: var(--df-jade); background: var(--df-jade-light); }
.mode-label { color: var(--df-amber-800); background: var(--df-gold-light); font-weight: 500; }
.record-actions { display: flex; flex: none; align-items: center; gap: 12px; }
.record-rounds { display: grid; text-align: right; }
.record-rounds strong { color: var(--df-ink); font: 700 14px/20px var(--df-font-mono); }
.record-rounds span { color: var(--df-stone-500); font-size: 11px; line-height: 1.5; font-weight: 600; }
.open-button { padding: 6px 12px; border: 0; background: var(--df-ink); color: var(--df-surface); font-weight: 600; }
.open-button:enabled:hover { background: var(--df-stone-800); }
.pagination { flex-wrap: wrap; padding-top: 8px; border-top: 1px solid var(--df-stone-100); color: var(--df-stone-500); font-size: 12px; line-height: 16px; }
.pagination-actions { gap: 6px; }
.page-button { padding-block: 4px; font-weight: 400; }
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
</style>
