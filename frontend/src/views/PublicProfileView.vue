<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getPublicActivity, getPublicProfile, type PublicActivity, type PublicProfile } from '../api/profile'
import type { ApiClient } from '../api/client'
import { listPublicReports, type PublicReportSummary } from '../api/publicReports'
import ProfileAvatar from '../components/ProfileAvatar.vue'
import ProfileStats from '../components/ProfileStats.vue'
import ActivityHeatmapCard from '../components/ActivityHeatmapCard.vue'
import ArenaIcon from '../components/debate/ArenaIcon.vue'

const props = defineProps<{ userId: string; client: ApiClient }>()
const profile = ref<PublicProfile>()
const activity = ref<PublicActivity>()
const reports = ref<Awaited<ReturnType<typeof listPublicReports>>>()
const failed = ref(false)
const activityFailed = ref(false)
const reportsFailed = ref(false)
const loadingReports = ref(false)

async function loadActivity() {
  activityFailed.value = false
  try { activity.value = await getPublicActivity(props.client, props.userId) }
  catch { activityFailed.value = true }
}

async function loadReports(page: number) {
  loadingReports.value = true
  reportsFailed.value = false
  try { reports.value = await listPublicReports({ ownerId: props.userId, page }) }
  catch { reportsFailed.value = true }
  finally { loadingReports.value = false }
}

function publishedAt(value: string) {
  return new Date(value).toLocaleDateString('zh-CN')
}

const difficultyLabels: Record<string, string> = { beginner: '入门', varsity: '校队', national: '国赛级' }
const outcomeLabels: Record<string, string> = { win: '胜', loss: '负', draw: '平' }

function difficultyLabel(item: PublicReportSummary) {
  return item.difficulty ? difficultyLabels[item.difficulty] ?? item.difficulty : '难度待补'
}

function stanceLabel(item: PublicReportSummary) {
  return item.user_stance === 'pro' ? '正方' : item.user_stance === 'con' ? '反方' : '持方待补'
}

function outcomeLabel(item: PublicReportSummary) {
  if (!item.outcome) return ''
  const score = item.user_total != null && item.assistant_total != null
    ? ` ${item.user_total} : ${item.assistant_total}` : ''
  return `${outcomeLabels[item.outcome] ?? item.outcome}${score}`
}

onMounted(async () => {
  try { profile.value = await getPublicProfile(props.client, props.userId) }
  catch { failed.value = true; return }
  void loadActivity()
  void loadReports(1)
})
</script>

<template>
  <section class="public-profile" aria-label="公开主页">
    <a class="back-button" href="#history"><span aria-hidden="true">←</span>返回个人中心</a>

    <template v-if="profile">
      <header class="profile-hero neon-card">
        <div class="hero-identity">
          <ProfileAvatar :profile="profile" size="large" class="hero-avatar" :seed="userId" />
          <div>
            <span class="public-badge"><ArenaIcon name="user-circle-2" :size="13" />公开主页</span>
            <h1>{{ profile.nickname }}</h1>
            <p>只展示本人主动公开的赛后复盘。</p>
          </div>
        </div>
        <ProfileStats :profile="profile" />
      </header>

      <ActivityHeatmapCard
        v-if="activity"
        :summary="activity.summary"
        :days="activity.days"
        public-only
        heading="公开辩手成就与全年活跃度"
      />
      <p v-else-if="activityFailed" class="activity-state">公开成就暂不可用。</p>

      <section class="reports-section neon-card" aria-labelledby="public-reports-heading">
        <div class="section-heading">
          <div>
            <h2 id="public-reports-heading"><ArenaIcon name="file-bar-chart-2" :size="16" />已公开复盘</h2>
            <p>点开任意一场，查看完整辩词、五维评分与批注诊断。</p>
          </div>
          <span v-if="reports" class="report-count">{{ reports.total }} 场公开</span>
        </div>

        <div v-if="loadingReports" class="state" role="status"><ArenaIcon name="refresh-cw" :size="16" />正在读取公开复盘…</div>
        <div v-else-if="reportsFailed" class="state is-error" role="alert">
          <span>公开复盘读取失败。</span>
          <button type="button" @click="loadReports(reports?.page ?? 1)">重试</button>
        </div>
        <template v-else-if="reports">
          <div v-if="reports.items.length" class="report-grid">
            <a v-for="report in reports.items" :key="report.id" class="report-card" :href="`#report=${report.id}`">
              <div class="report-mark"><ArenaIcon name="file-bar-chart-2" :size="16" /></div>
              <div class="report-copy">
                <div class="report-head">
                  <strong class="report-title">{{ report.title }}</strong>
                  <span class="report-difficulty">{{ difficultyLabel(report) }}</span>
                </div>
                <div class="report-tags">
                  <span v-if="report.user_stance" class="tag stance">持{{ stanceLabel(report) }}</span>
                  <span v-if="report.opponent_name" class="tag opponent">AI · {{ report.opponent_name }}</span>
                  <span v-if="report.outcome" class="tag outcome" :data-outcome="report.outcome">{{ outcomeLabel(report) }}</span>
                </div>
                <time class="report-time" :datetime="report.published_at">公开于 {{ publishedAt(report.published_at) }}</time>
              </div>
              <ArenaIcon name="arrow-right" :size="15" />
            </a>
          </div>
          <div v-else class="empty-state">
            <ArenaIcon name="book-open" :size="24" />
            <strong>暂无公开复盘</strong>
            <p>当这位辩手公开一场复盘后，会出现在这里。</p>
          </div>
          <nav v-if="reports.total > reports.page_size" class="pagination" aria-label="公开复盘分页">
            <button type="button" :disabled="reports.page <= 1" @click="loadReports(reports.page - 1)">上一页</button>
            <span>第 {{ reports.page }} 页</span>
            <button type="button" :disabled="reports.page * reports.page_size >= reports.total" @click="loadReports(reports.page + 1)">下一页</button>
          </nav>
        </template>
      </section>
    </template>

    <div v-else-if="failed" class="neon-card state is-error" role="alert"><ArenaIcon name="shield-alert" :size="18" />该公开主页无法访问。</div>
    <div v-else class="neon-card state" role="status"><ArenaIcon name="refresh-cw" :size="18" />正在读取公开主页…</div>
  </section>
</template>

<style scoped>
.public-profile { display: grid; gap: 16px; margin: 4px auto 42px; font-family: var(--df-font-body); font-variant-numeric: tabular-nums; }
.back-button { display: inline-flex; align-items: center; gap: 7px; justify-self: start; min-height: 34px; padding: 7px 12px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-lg); color: var(--df-stone-600); background: var(--df-surface); font-size: 12px; font-weight: 600; text-decoration: none; box-shadow: var(--df-shadow-sm); }
.back-button:hover { color: var(--df-ink); background: var(--df-stone-50); }
.neon-card { min-width: 0; padding: 20px; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); background: var(--df-card-bg); box-shadow: var(--df-card-shadow); }
.profile-hero { display: grid; gap: 20px; background: var(--df-card-bg); }
.hero-identity { display: flex; align-items: center; gap: 15px; min-width: 0; }
.hero-avatar { width: 68px; height: 68px; border-radius: var(--df-card-radius); background: linear-gradient(to bottom right, var(--df-pro), var(--df-amber-600)); box-shadow: var(--df-shadow-sm); font-size: 30px; }
.hero-identity > div { min-width: 0; }
.public-badge { display: inline-flex; align-items: center; gap: 5px; color: var(--df-gold); font-size: 12px; font-weight: 600; }
.hero-identity h1 { margin: 5px 0 4px; color: var(--df-ink); font: 700 clamp(24px, 3vw, 32px)/1.3 var(--df-font-serif); overflow-wrap: anywhere; }
.hero-identity p { margin: 0; color: var(--df-stone-500); font-size: 13px; line-height: 1.6; }
.profile-hero :deep(.profile-stats) { margin-top: 0; }
.profile-hero :deep(.profile-stats div) { padding: 12px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); box-shadow: none; }
.profile-hero :deep(dt) { color: var(--df-stone-500); font-size: 12px; }
.profile-hero :deep(dd) { margin-top: 4px; color: var(--df-ink); font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; }
.activity-state { margin: -4px 2px 0; color: var(--df-stone-400); font-size: 12px; line-height: 1.5; }
.reports-section { display: grid; gap: 15px; }
.section-heading { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding-bottom: 13px; border-bottom: 1px solid var(--df-stone-100); }
.section-heading h2 { display: inline-flex; align-items: center; gap: 7px; margin: 0; color: var(--df-ink); font-size: 16px; font-weight: 700; }
.section-heading p { margin: 4px 0 0; color: var(--df-stone-500); font-size: 12px; line-height: 1.6; }
.report-count { padding: 3px 10px; border-radius: var(--df-radius-pill); color: var(--df-amber-800); background: var(--df-gold-light); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }
.report-grid { display: grid; gap: 9px; }
.report-card { display: flex; align-items: flex-start; gap: 12px; min-width: 0; padding: 13px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); color: var(--df-ink); background: var(--df-inset-bg); box-shadow: none; text-decoration: none; transition: background-color .15s, border-color .15s, box-shadow .15s; }
.report-card:hover { border-color: var(--df-amber-200); background: var(--df-card-bg); }
.report-card:hover { box-shadow: var(--df-shadow-sm); }
.report-mark { display: grid; place-items: center; flex: none; width: 38px; height: 38px; border-radius: var(--df-radius-lg); color: var(--df-pro); background: var(--df-pro-light); }
.report-copy { display: grid; flex: 1; gap: 6px; min-width: 0; }
.report-head { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 6px; }
.report-title { color: var(--df-ink); font: 700 14px/1.55 var(--df-font-serif); overflow-wrap: anywhere; }
.report-difficulty { flex: none; padding: 1px 8px; border: 1px solid var(--df-blue-200); border-radius: 999px; color: var(--df-con); background: var(--df-con-light); font-size: 11px; font-weight: 600; line-height: 17px; }
.report-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.tag { padding: 1px 8px; border-radius: var(--df-radius-md); font-size: 11px; font-weight: 600; line-height: 17px; }
.tag.stance { color: var(--df-pro); background: var(--df-pro-light); }
.tag.opponent { border: 1px solid var(--df-stone-200); color: var(--df-stone-600); background: var(--df-inset-bg); }
.tag.outcome { border: 1px solid var(--df-stone-200); color: var(--df-stone-600); background: var(--df-inset-bg); font-variant-numeric: tabular-nums; }
.tag.outcome[data-outcome='win'] { border-color: var(--df-teal-200); color: var(--df-jade); background: var(--df-jade-light); }
.tag.outcome[data-outcome='loss'] { border-color: var(--df-red-200); color: var(--df-pro); background: var(--df-pro-light); }
.tag.outcome[data-outcome='draw'] { border-color: var(--df-amber-200); color: var(--df-amber-800); background: var(--df-gold-light); }
.report-time { color: var(--df-stone-400); font-size: 11px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.report-card > .arena-icon { flex: none; color: var(--df-stone-400); }
.state { display: flex; align-items: center; gap: 8px; padding: 20px; color: var(--df-stone-500); font-size: 13px; }
.state.is-error { border-color: var(--df-red-200); color: var(--df-red-700); background: var(--df-pro-light); }
.state button { padding: 4px 8px; border: 1px solid currentColor; border-radius: 7px; color: inherit; background: transparent; font-size: 11px; }
.empty-state { display: grid; justify-items: center; gap: 6px; padding: 28px 14px; border: 1px dashed var(--df-stone-200); border-radius: var(--df-radius-xl); color: var(--df-stone-400); text-align: center; }
.empty-state strong { color: var(--df-stone-700); font-size: 13px; }
.empty-state p { margin: 0; font-size: 12px; line-height: 1.6; }
.pagination { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 10px; border-top: 1px solid var(--df-stone-100); }
.pagination span { color: var(--df-stone-500); font-size: 12px; font-variant-numeric: tabular-nums; }
.pagination button { min-height: 32px; padding: 6px 12px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-lg); color: var(--df-stone-600); background: var(--df-surface); font-size: 12px; font-weight: 600; }
.pagination button:disabled { opacity: .4; }
@media (min-width: 768px) {
  .report-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (min-width: 1024px) {
  .profile-hero { grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); align-items: center; }
}
</style>
