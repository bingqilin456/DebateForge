<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Button, Modal } from '@arco-design/web-vue'
import { authState, type AuthState } from './auth/state'
import LoginForm from './components/auth/LoginForm.vue'
import RegisterForm from './components/auth/RegisterForm.vue'
import TrainingPanel from './components/debate/TrainingPanel.vue'
import FirstTurnPanel from './components/debate/FirstTurnPanel.vue'
import ModelSettings from './views/ModelSettings.vue'
import { arenaSoundEnabled, playArenaSound, toggleArenaSound } from './debate/arenaSound'
import { createPersonalModelApi } from './api/personalModel'
import type { PersonalModelStatus } from './types/api'
import { getCupStatus, type CupStatus } from './api/cup'
import { feedback } from './debate/firstTurn'
import type { Debate } from './types/api'
import TopicsView from './views/TopicsView.vue'
import DojoView from './views/DojoView.vue'
import ProfileView from './views/ProfileView.vue'
import ReportPage from './views/ReportPage.vue'
import PublicProfileView from './views/PublicProfileView.vue'
import PublicReportView from './components/debate/PublicReportView.vue'
import ProfileAvatar from './components/ProfileAvatar.vue'
import { getPublicProfile, type ProfileIdentity } from './api/profile'
import ArenaIcon from './components/debate/ArenaIcon.vue'
import { useTheme, type ThemeMode } from './composables/useTheme'

function isDebateRoute(hash: string) {
  return /^#(?:debate|training)=/.test(hash)
}

type View = 'debate' | 'topics' | 'review' | 'dojo' | 'history' | 'public-profile' | 'public-report'
const navigation = [
  { view: 'debate', label: '竞技场', icon: 'swords' },
  { view: 'topics', label: '辩题与杯赛', icon: 'compass' },
  { view: 'review', label: '深度复盘', icon: 'file-bar-chart-2' },
  { view: 'dojo', label: '思辨道场', icon: 'book-open' },
  { view: 'history', label: '个人中心', icon: 'user-circle-2' },
] as const

function viewFromHash(hash: string): View {
  if (hash === '#topics') return 'topics'
  if (hash === '#history') return 'history'
  if (hash === '#review' || hash.startsWith('#review=')) return 'review'
  if (hash === '#dojo') return 'dojo'
  if (hash.startsWith('#profile=')) return 'public-profile'
  if (hash.startsWith('#report=')) return 'public-report'
  return hash ? 'debate' : 'topics'
}

const props = defineProps<{ auth?: AuthState }>()
const auth = props.auth ?? authState
const mode = ref<'login' | 'register'>('login')
const restoring = ref(false)
const message = ref('')
const route = ref(location.hash)
const currentView = ref<View>(viewFromHash(location.hash))
const lastDebateRoute = ref(isDebateRoute(location.hash) ? location.hash : '')
const lastReviewRoute = ref(location.hash === '#review' || location.hash.startsWith('#review=') ? location.hash : '')
const panelVersion = ref(0)
const creating = ref(false)
const creationUncertain = ref(false)
const menuOpen = ref(false)
const settingsOpen = ref(false)
const cup = ref<CupStatus>()
const identity = ref<ProfileIdentity>()
const modelStatus = ref<PersonalModelStatus>()
const modelApi = createPersonalModelApi(auth.client)
const { mode: themeMode, setMode: setThemeMode } = useTheme()
const themeOptions: Array<{ value: ThemeMode; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '白天模式' },
  { value: 'dark', label: '夜晚模式' },
]
const accountInitial = computed(() => auth.state.user?.username.slice(0, 1).toUpperCase() ?? '我')
let modelRequest = 0

async function refreshModel() {
  const request = ++modelRequest
  if (auth.state.status !== 'authenticated') return
  try {
    const status = await modelApi.get()
    if (active && request === modelRequest) modelStatus.value = status
  } catch { /* 个人模型配置读取失败时仍可打开设置。 */ }
}

function updateModel(status: PersonalModelStatus) {
  modelRequest++
  modelStatus.value = status
}

function showExample() {
  if (creating.value) return
  playArenaSound()
  navigate('#review')
  menuOpen.value = false
}
let cupRequest = 0
let active = true

async function refreshCup() {
  const uid = auth.state.user?.id
  if (!uid || auth.state.status !== 'authenticated') return
  const request = ++cupRequest
  try {
    const data = await getCupStatus(auth.client)
    if (active && request === cupRequest && auth.state.user?.id === uid) cup.value = data
  } catch { /* 杯赛积分读取失败时，用户仍可开始普通练习。 */ }
}

watch(() => auth.state.user?.id, () => {
  modelStatus.value = undefined
  void refreshModel()
  cup.value = undefined
  identity.value = undefined
  void refreshCup()
  const uid = auth.state.user?.id
  if (uid) {
    void getPublicProfile(auth.client, uid).then(profile => {
      if (active && !identity.value && auth.state.user?.id === uid) identity.value = profile
    }).catch(() => { /* 资料不可用时保留登录名与导航。 */ })
  }
})

function routeChanged() {
  if (creating.value) {
    history.replaceState(null, '', `${location.pathname}${location.search}#topics`)
    return
  }
  const hash = location.hash
  if (isDebateRoute(hash)) lastDebateRoute.value = hash
  if (hash.startsWith('#review=')) lastReviewRoute.value = hash
  route.value = hash
  currentView.value = viewFromHash(hash)
  menuOpen.value = false
}

function navigate(hash: string) {
  const next = `${location.pathname}${location.search}${hash}`
  if (`${location.pathname}${location.search}${location.hash}` !== next) history.pushState(null, '', next)
  route.value = hash
  currentView.value = viewFromHash(hash)
  if (hash.startsWith('#review=')) lastReviewRoute.value = hash
  if (isDebateRoute(hash)) lastDebateRoute.value = hash
}

function switchView(view: View) {
  if (creating.value) return
  playArenaSound()
  if (isDebateRoute(location.hash)) {
    lastDebateRoute.value = location.hash
  }
  const nextHash = view === 'debate'
    ? lastDebateRoute.value || '#arena'
    : view === 'review'
      ? lastReviewRoute.value || '#review'
      : `#${view}`
  navigate(nextHash)
  menuOpen.value = false
}

function openDebate(debateOrId: string | Debate, training = false) {
  const debateId = typeof debateOrId === 'string' ? debateOrId : debateOrId.id
  const trainingRoute = typeof debateOrId === 'string' ? training : debateOrId.mode === 'training_v2'
  const nextHash = `#${trainingRoute ? 'training' : 'debate'}=${debateId}`
  lastDebateRoute.value = nextHash
  lastReviewRoute.value = `#review=${debateId}`
  navigate(nextHash)
  panelVersion.value++
}

function newPractice() {
  switchView('topics')
}

watch(() => [auth.state.status, auth.state.user?.id] as const, ([status, id], [previous, previousId]) => {
  // 认证成功会先卸载表单，再轮到其完成事件；由共享状态清除旧失效提示。
  if (status === 'authenticated' && previous !== 'authenticated') message.value = ''
  if (previous === 'authenticated' && (status !== 'authenticated' || id !== previousId)) {
    creating.value = false; creationUncertain.value = false
    settingsOpen.value = false
    // 同一用户重新登录时仍可从地址恢复当前会话。
    lastDebateRoute.value = isDebateRoute(location.hash) ? location.hash : ''
    route.value = location.hash
    currentView.value = viewFromHash(location.hash)
    menuOpen.value = false
    mode.value = 'login'
    message.value = status === 'anonymous' ? '登录已结束，请重新登录。' : ''
  }
})
async function restore() {
  if (restoring.value || auth.state.pending) return
  // 创建会话或视图切换使用 replaceState，不触发 hashchange；重新挂载前同步当前地址。
  routeChanged()
  restoring.value = true
  message.value = ''
  try { await auth.restore() } catch (error) { if (active) message.value = feedback(error) }
  finally { if (active) restoring.value = false }
}
async function logout() {
  if (auth.state.pending || restoring.value) return
  message.value = ''
  try { await auth.logout() }
  catch (error) { if (active) message.value = `${feedback(error)} 退出结果尚未确认，可以恢复登录状态核实。` }
}
onMounted(() => { window.addEventListener('hashchange', routeChanged); void restore() })
onUnmounted(() => { active = false; window.removeEventListener('hashchange', routeChanged) })
</script>

<template>
  <div class="page">
    <header class="masthead" :class="{ 'is-lobby': currentView === 'topics' && auth.state.status === 'authenticated' }" @keydown.esc="menuOpen = false">
      <div class="masthead-inner">
      <a class="brand" href="#topics" @click.prevent="switchView('topics')">
        <span class="brand-seal" aria-hidden="true">弈</span>
        <span class="brand-title">
          <span>思弈阁 <span class="brand-edition">DebateForge</span></span>
          <small>AI 辩论训练与逻辑复盘平台</small>
        </span>
      </a>
      <nav
        v-if="auth.state.status === 'authenticated'"
        id="neon-navigation"
        class="view-nav"
        :class="{ 'is-open': menuOpen }"
        aria-label="主视图导航"
        data-view-nav
      >
        <button
          v-for="item in navigation"
          :key="item.view"
          type="button"
          :data-view-tab="item.view"
          :aria-current="currentView === item.view ? 'page' : undefined"
          :disabled="auth.state.pending || restoring || creating"
          @click="switchView(item.view)"
        ><ArenaIcon :name="item.icon" :size="14" />{{ item.label }}</button>
        <button v-if="currentView !== 'review'" type="button" class="mobile-showcase-button" :disabled="creating" @click="showExample">看完整复盘示例</button>
      </nav>
      <div class="masthead-actions">
        <div class="theme-switch" role="group" aria-label="主题模式" data-theme-switch>
          <button
            v-for="option in themeOptions"
            :key="option.value"
            type="button"
            :data-theme-mode="option.value"
            :aria-label="option.label"
            :title="option.label"
            :aria-pressed="themeMode === option.value"
            @click="setThemeMode(option.value)"
          >
            <svg v-if="option.value === 'system'" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" />
            </svg>
            <svg v-else-if="option.value === 'light'" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41" />
            </svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 7 7 0 1 0 20.5 14.2Z" />
            </svg>
            <span class="sr-only">{{ option.label }}</span>
          </button>
        </div>
        <div v-if="auth.state.status === 'authenticated'" class="account-capsule">
          <a v-if="identity" class="account-identity" href="#history" title="打开个人中心" @click.prevent="switchView('history')">
            <ProfileAvatar :profile="identity" size="small" :seed="auth.state.user?.id" /><span>{{ identity.nickname }}</span>
          </a>
          <span v-else class="account-identity">
            <span class="account-seal" aria-hidden="true">{{ accountInitial }}</span>
            <span>{{ auth.state.user?.username }}</span>
          </span>
          <span v-if="cup" class="elo-badge" aria-label="当前 ELO">ELO {{ cup.elo }}</span>
          <button class="account-logout" type="button" aria-label="退出登录" title="退出登录" :disabled="auth.state.pending || restoring || creating" @click="logout">退出</button>
        </div>
        <Button class="sound-button" :aria-label="arenaSoundEnabled ? '音效开' : '音效关'" :aria-pressed="arenaSoundEnabled" @click="toggleArenaSound">
          <ArenaIcon :name="arenaSoundEnabled ? 'volume-2' : 'volume-x'" :size="16" />
        </Button>
        <Button v-if="auth.state.status === 'authenticated'" class="model-button" :disabled="creating" @click="settingsOpen = true"><span class="model-dot" :class="{ configured: modelStatus?.configured }" aria-hidden="true"></span>{{ modelStatus?.configured ? modelStatus.alias || '已接入真实模型' : '接入真实模型' }}</Button>
        <Button
          v-if="currentView !== 'review'"
          class="showcase-button"
          :class="{ 'is-quiet': auth.state.status === 'authenticated' }"
          :disabled="creating"
          @click="showExample"
        >看完整复盘示例</Button>
        <Button
          v-if="auth.state.status === 'authenticated'"
          class="menu-toggle"
          aria-label="菜单"
          aria-controls="neon-navigation"
          :aria-expanded="menuOpen"
          :disabled="creating"
          @click="menuOpen = !menuOpen"
        ><ArenaIcon name="menu" :size="16" /></Button>
      </div>
      </div>
    </header>
    <main :class="{
      'wide-main': auth.state.status === 'authenticated' || ['review', 'public-profile', 'public-report'].includes(currentView),
      'guest-main': auth.state.status === 'anonymous' && !['review', 'public-profile', 'public-report'].includes(currentView),
    }">
      <div v-if="currentView !== 'review' && currentView !== 'public-profile' && currentView !== 'public-report' && auth.state.status !== 'authenticated'" class="intro">
        <h1>辩论训练</h1>
        <p>选择一个辩题，从第一轮表达开始练习。</p>
      </div>
      <p v-if="message" class="page-feedback" role="alert">{{ message }}</p>
      <section v-if="currentView === 'review'" :aria-label="auth.state.status === 'authenticated' ? '深度复盘' : '示例复盘'">
        <ReportPage :auth="auth" :route="route" @rating-changed="refreshCup" />
      </section>
      <PublicProfileView v-else-if="currentView === 'public-profile'" :key="route" :user-id="route.slice('#profile='.length)" :client="auth.client" />
      <PublicReportView v-else-if="currentView === 'public-report'" :key="route" :share-id="route.slice('#report='.length)" @close="switchView('topics')" />
      <section v-else-if="restoring || auth.state.status === 'unknown'" class="card" :aria-busy="restoring" aria-live="polite">
        <h2>{{ restoring ? '正在恢复登录状态…' : '登录状态尚未确认' }}</h2>
        <p>请先确认登录状态，再继续练习。</p>
        <Button :disabled="restoring" @click="restore">恢复登录状态</Button>
      </section>
      <template v-else-if="auth.state.status === 'anonymous'">
        <LoginForm v-if="mode === 'login'" :auth="auth" @show-register="mode = 'register'; message = ''" @authenticated="message = ''" />
        <RegisterForm v-else :auth="auth" @show-login="mode = 'login'; message = ''" />
      </template>
      <template v-else>
        <Button v-if="message" class="restore-button" :disabled="auth.state.pending" @click="restore">恢复登录状态</Button>
        <DojoView v-if="currentView === 'dojo'" :key="`dojo:${auth.state.user?.id}`" :client="auth.client" @rating-changed="refreshCup" />
        <!-- 结果不明时保留创建面板，切页不能重置提交锁；成功后正常卸载。 -->
        <TopicsView
          v-if="currentView === 'topics' || creating || creationUncertain"
          v-show="currentView === 'topics'"
          :key="`topics:${auth.state.user?.id}`"
          :auth="auth"
          :cup="cup"
          :disabled="auth.state.pending || restoring || creating"
          @creating="creating = $event"
          @uncertain="creationUncertain = $event"
          @created="openDebate"
          @open-history="switchView('history')"
          @back-to-debate="switchView(lastDebateRoute ? 'debate' : 'topics')"
        />
        <ProfileView
          v-if="currentView === 'history'"
          :key="`profile:${auth.state.user?.id}`"
          :auth="auth"
          :disabled="auth.state.pending || restoring || creating"
          @new-practice="newPractice"
          @select-debate="openDebate"
          @profile-updated="identity = $event"
          @open-topics="switchView('topics')"
          @back-to-debate="switchView(lastDebateRoute ? 'debate' : 'topics')"
        />
      </template>
      <div v-if="auth.state.status === 'authenticated' && !restoring && (currentView === 'debate' || (route === '#review' && lastDebateRoute))"
        v-show="currentView === 'debate'" class="arena-route">
        <TrainingPanel
          v-if="lastDebateRoute.startsWith('#training=')"
          :key="`${auth.state.user?.id}:${lastDebateRoute}:${panelVersion}`"
          :auth="auth"
          :route="lastDebateRoute"
          @new-practice="newPractice"
          @open-history="switchView('history')"
        />
        <FirstTurnPanel
          v-else
          :key="`${auth.state.user?.id}:${lastDebateRoute}:${panelVersion}`"
          :auth="auth"
          :model-status="modelStatus"
          :route="lastDebateRoute || (route === '#arena' ? '' : route)"
          @restarted="openDebate"
          @restart-pending="creating = $event"
          @new-practice="newPractice"
          @open-history="switchView('history')"
        />
      </div>
      <footer class="scope-note">
        <ArenaIcon name="shield-alert" :size="14" />
        <span>AI 生成内容仅供练习参考，请勿输入个人敏感信息。支持四轮标准赛制文字辩论与结构化复盘总结。</span>
      </footer>
    </main>
    <Modal v-if="settingsOpen" :visible="true" title="接入真实模型" modal-class="neon-model-dialog" :footer="false" width="min(640px, calc(100vw - 24px))" @cancel="settingsOpen = false">
      <ModelSettings :client="auth.client" @status-change="updateModel" />
    </Modal>
  </div>
</template>

<style>
:root { font-family: var(--df-font-body); font-synthesis: none; }
* { box-sizing: border-box; }
body { margin: 0; min-width: 320px; color: var(--app-text); background: var(--app-background); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
.page { min-height: 100vh; }
.masthead { background: color-mix(in srgb, var(--df-surface) 90%, transparent); backdrop-filter: blur(12px); border-bottom: 1px solid var(--df-control-border); position: sticky; top: 0; z-index: 20; }
.masthead-inner { width: min(1280px, calc(100% - 32px)); min-height: 56px; margin: auto; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.masthead-actions, .account { display: flex; align-items: center; gap: 6px; min-width: 0; }
.masthead-actions { margin-inline-start: auto; }
.theme-switch { display: inline-flex; gap: 1px; padding: 3px; border: 1px solid var(--df-control-border); border-radius: 999px; background: var(--df-control-bg); }
.theme-switch button { display: grid; place-items: center; width: 27px; height: 25px; padding: 0; border: 0; border-radius: 999px; color: var(--df-control-text); background: transparent; transition: color .15s, background-color .15s; }
.theme-switch button:hover { color: var(--df-ink); background: color-mix(in srgb, var(--df-surface) 62%, transparent); }
.theme-switch button svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.theme-switch button[aria-pressed='true'] { color: var(--df-ink); background: var(--df-surface); box-shadow: var(--df-control-shadow); }
.account-capsule { display: flex; align-items: center; gap: 5px; min-width: 0; padding: 3px 4px 3px 5px; border: 1px solid var(--df-control-border); border-radius: 999px; background: var(--df-stone-50); }
.account-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 12ch; font-size: 12px; }
.account-identity { display: inline-flex; gap: 6px; align-items: center; color: var(--df-ink); text-decoration: none; min-width: 0; padding: 2px 4px 2px 2px; border-radius: 999px; }
.account-identity:hover { background: var(--df-stone-100); }
.account-identity > span:last-child { max-width: 12ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.account-seal { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: #fff; background: var(--df-pro); font: 700 13px var(--df-font-serif); }
.account-capsule .elo-badge { color: var(--df-amber-900); background: var(--df-gold-light); border: 1px solid var(--df-amber-200); border-radius: 999px; padding: 3px 8px; white-space: nowrap; font-size: 11px; font-weight: 650; letter-spacing: .01em; }
.account-logout { min-height: 26px; padding: 3px 8px; border: 0; border-left: 1px solid var(--df-control-border); border-radius: 0 999px 999px 0; color: var(--df-control-text); background: transparent; font-size: 11px; font-weight: 600; }
.account-logout:hover:not(:disabled) { color: var(--df-pro); background: var(--df-pro-light); }
.account-logout:disabled { opacity: .45; }
.brand { display: inline-flex; align-items: center; gap: 10px; color: var(--df-ink); text-decoration: none; flex-shrink: 0; }
.brand-seal { display: grid; place-items: center; border-radius: 8px; width: 32px; height: 32px; background: var(--df-pro); color: white; font: 700 16px var(--app-serif); box-shadow: var(--df-brand-shadow); }
.brand-title { font: 700 16px/1.2 var(--app-serif); letter-spacing: .02em; }
.brand-edition { display: inline-block; padding: 2px 6px; border: 1px solid var(--df-stone-200); border-radius: 4px; color: var(--df-stone-600); background: var(--df-stone-100); font: 500 11px var(--df-font-body); vertical-align: middle; }
.brand-title small { display: block; margin-top: 3px; color: var(--df-stone-500); font: 11px var(--df-font-body); }
.masthead-actions .arco-btn { min-height: 32px; height: auto; padding: 5px 9px; border-radius: 8px; font-size: 12px; font-weight: 600; white-space: nowrap; }
.masthead-actions .sound-button { color: var(--df-stone-600); background: transparent; font-size: 16px; }
.masthead-actions .model-button { border: 1px solid var(--df-card-border); background: var(--df-surface); color: var(--df-stone-700); }
.arena-route { min-width: 0; }
.model-dot { display: inline-block; width: 7px; height: 7px; margin-inline-end: 6px; border-radius: 50%; background: #eab308; }
.model-dot.configured { background: #22c55e; }
.view-nav .mobile-showcase-button { display: none; }
.masthead-actions .showcase-button { border-color: var(--df-ink); color: var(--df-surface); background: var(--df-ink); }
.masthead-actions .showcase-button.is-quiet { border: 1px solid var(--df-stone-300); color: var(--df-stone-700); background: var(--df-inset-bg); box-shadow: none; font-weight: 600; }
.masthead-actions .showcase-button.is-quiet:hover:not([disabled]) { border-color: var(--df-stone-400); color: var(--df-ink); background: var(--df-surface); }
.masthead-actions .arco-btn:not([disabled]):hover { filter: brightness(.94); }
.masthead-actions .arco-btn.is-quiet:not([disabled]):hover { filter: none; }
.page > main { width: min(880px, calc(100% - 32px)); margin: 28px auto 48px; }
.page > main.wide-main { width: min(1280px, calc(100% - 32px)); margin-top: 24px; }
.page > main.guest-main { width: min(440px, calc(100% - 32px)); margin-top: clamp(24px, 8vh, 80px); }
.guest-main .intro { text-align: center; margin-bottom: 22px; }
.neon-model-dialog {
  max-height: calc(100vh - 24px);
  max-height: calc(100dvh - 24px);
  overflow: hidden auto;
  overscroll-behavior: contain;
  border: 1px solid var(--df-card-border);
  border-radius: var(--app-radius-panel);
  box-shadow: 0 16px 48px #29252430;
}
.neon-model-dialog .arco-modal-header { position: sticky; top: 0; z-index: 2; background: var(--df-surface); }
/* Arco 锁滚动时写入打开瞬间的 body 像素宽度，保留随视口变化的宽度。 */
body:has(.neon-model-dialog) { width: auto !important; }
.showcase-actions { margin-bottom: 12px; }
.intro { margin-bottom: 32px; }
h1 { margin: 12px 0; font: 700 clamp(26px, 4vw, 36px)/1.4 var(--app-serif); }
h2 { margin-top: 0; font-size: 21px; }
p { line-height: 1.8; }
.intro > p:last-child, .scope-note { color: var(--app-text-muted); }
.card { padding: 28px; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); background: var(--df-card-bg); box-shadow: var(--df-card-shadow); margin-bottom: 24px; }
.page-feedback { color: var(--app-error-text); padding: 12px 16px; background: var(--app-error-bg); border-radius: var(--app-radius-control); overflow-wrap: anywhere; }
.scope-note { display: flex; align-items: flex-start; gap: 7px; margin-top: 26px; padding: 14px 16px; border-top: 1px solid var(--df-stone-200); color: var(--df-stone-500); font-size: 12px; line-height: 1.7; }
.scope-note .arena-icon { flex: none; margin-top: 2px; color: var(--df-gold); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
.restore-button { margin-bottom: 16px; }
.view-nav { display: flex; gap: 2px; padding: 4px; border: 1px solid var(--df-control-border); border-radius: 12px; background: var(--df-control-bg); }
.view-nav button { display: flex; align-items: center; gap: 5px; padding: 6px 9px; min-height: 32px; border: 0; border-radius: 8px; color: var(--df-stone-600); background: transparent; white-space: nowrap; font-size: 13px; transition: color .15s, background-color .15s; }
.view-nav button:hover:not([disabled]) { color: var(--df-ink); background: color-mix(in srgb, var(--df-surface) 55%, transparent); }
.view-nav button svg { font-size: 14px; }
.view-nav button[aria-current='page'] { color: var(--df-ink); background: var(--df-surface); font-weight: 700; box-shadow: var(--df-control-shadow); }
.masthead-actions .menu-toggle { display: none; }
button, select, textarea { font: inherit; }
.arco-btn, select { min-height: 44px; }
button, select { cursor: pointer; }
button:disabled, select:disabled, textarea:disabled { cursor: not-allowed; }
button:focus-visible, select:focus-visible, textarea:focus-visible, a:focus-visible { outline: 3px solid var(--app-accent); outline-offset: 3px; }
/* 1024–1366 笔记本屏：收紧次要副标与控件内距，优先保住昵称与导航的完整可读。 */
@media (1024px <= width < 1367px) {
  .masthead-inner { gap: 8px; }
  .brand-title small { display: none; }
  .masthead-actions { gap: 4px; }
  .masthead-actions .arco-btn { padding-inline: 8px; }
  .masthead-actions .showcase-button { font-size: 11px; }
  .account-capsule .elo-badge { padding-inline: 6px; }
  .account-logout { padding-inline: 6px; }
}
/* 1024–1199 顶栏仍折成两行，昵称让位给导航与操作；更宽的笔记本恢复完整昵称。 */
@media (1024px <= width < 1200px) {
  .account-identity > span:last-child, .account-name { max-width: 8ch; }
}
@media (1200px <= width < 1367px) {
  .view-nav { padding: 3px; }
  .view-nav button { gap: 4px; padding: 6px 7px; font-size: 12px; }
}
@media (max-width: 1199px) {
  .masthead-inner { flex-wrap: wrap; gap: 8px; padding-block: 7px; }
  .masthead-actions .menu-toggle { display: inline-flex; font-size: 18px; min-width: 40px; min-height: 40px; }
  .view-nav { display: none; order: 5; width: 100%; }
  .view-nav.is-open { display: grid; }
  .view-nav button { min-height: 44px; padding-inline: 12px; text-align: left; }
}
@media (768px <= width < 1200px) {
  .masthead.is-lobby .view-nav { display: flex; order: 0; width: auto; }
  .masthead.is-lobby .menu-toggle { display: none; }
  .masthead.is-lobby .view-nav button { min-height: 32px; padding-inline: 5px; font-size: 12px; }
  .masthead.is-lobby .brand-title small, .masthead.is-lobby .brand-edition,
  .masthead.is-lobby .account-identity > span:last-child, .masthead.is-lobby .account-name { display: none; }
}
@media (768px <= width < 1000px) {
  .masthead.is-lobby .view-nav { order: 5; margin-inline: auto; }
}
@media (max-width: 600px) {
  .masthead-inner { width: calc(100% - 24px); }
  .brand-title small, .brand-edition { display: none; }
  .masthead-actions { flex-wrap: wrap; justify-content: flex-end; }
  .masthead-actions .arco-btn { min-height: 38px; }
  .masthead-actions:has(.menu-toggle) .showcase-button { display: none; }
  .view-nav .mobile-showcase-button { display: inline-flex; }
  .account-identity > span:last-child, .account-name { display: none; }
  .account-capsule { order: 1; }
  .page > main { margin: 22px auto; }
  .page > main.wide-main { width: calc(100% - 24px); margin-top: 16px; }
  .card { padding: 18px 15px; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; } }
</style>
