<script setup lang="ts">
import { USER_CONTENT_MAX_CHARS } from '../../shared/limits'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Button } from '@arco-design/web-vue'
import { AI_STYLE_LABELS } from '../../debate/styles'
import { hasNonWhitespace, isEntityId } from '../../api/debate'
import { createTrainingApi } from '../../api/training'
import { createIssueCardApi } from '../../api/issueCard'
import { createReviewApi } from '../../api/review'
import { createReviewState } from '../../debate/review'
import { locateQuoteText } from '../../shared/locateQuote'
import { createTrainingState, progressText, speakerLabel, stageLabel } from '../../debate/training'
import type { AuthState } from '../../auth/state'
import type { ReviewQuote } from '../../types/api'
import ArenaIcon from './ArenaIcon.vue'
import ArenaProgress from './ArenaProgress.vue'
import IssueCardPanel from './IssueCardPanel.vue'
import ReviewPanel from './ReviewPanel.vue'
import RepracticePanel from './RepracticePanel.vue'

// 产品 V2 训练赛工作台：阶段轨、权威进度、按发言步骤推进、自由辩结束与失败恢复。
// 阶段与回合一律来自服务端 progress，组件本身不推导。

const props = defineProps<{ auth: AuthState; route: string }>()
const emit = defineEmits<{
  'new-practice': []
  'open-history': []
}>()
const api = createTrainingApi(props.auth.client)
const panel = createTrainingState(api)
const issueApi = createIssueCardApi(props.auth.client)
const review = createReviewState(createReviewApi(props.auth.client))
const {
  detail, busy, uncertain, draft, notice, id, streamText, streaming, streamSpeaker,
  progress, steps, isFreeDebate, isClosed, failedAI, generating,
  canSubmit, canGenerate, canRetryAI, canEndFreeDebate, endBlocked,
} = panel
const {
  status: reviewStatus, loading: reviewLoading, busy: reviewBusy, notice: reviewNotice,
  unavailable: reviewUnavailable, canGenerate: canGenerateReview, canRetry: canRetryReview,
} = review
const input = ref('')
const feedRef = ref<HTMLElement | null>(null)
const repracticePanelRef = ref<InstanceType<typeof RepracticePanel> | null>(null)
const followFeed = ref(true)
const railTab = ref<'coach' | 'clash' | 'stream'>('stream')
const issueContents = computed(() => Object.fromEntries(steps.value.map(step => [step.id, step.content])))

const locked = computed(() => busy.value || props.auth.state.pending)
const count = computed(() => [...input.value].length)
const initialId = /^#training=([1-9]\d{0,19})$/.exec(props.route)?.[1]
const invalidRoute = Boolean(props.route && (!initialId || !isEntityId(initialId)))
let active = true

const stages = ['opening', 'rebuttal', 'free_debate', 'closing'] as const
const currentStageIndex = computed(() => (progress.value ? stages.indexOf(progress.value.stage as typeof stages[number]) : -1))

watch(id, value => {
  if (value && active) history.replaceState(null, '', `${location.pathname}${location.search}#training=${value}`)
})
watch(draft, value => {
  if (value) input.value = value
})
watch([id, isClosed], ([debateId, completed]) => {
  if (debateId && completed) void review.open(debateId)
})

async function submit() {
  if (locked.value) return
  await panel.submit(draft.value || input.value)
  if (!draft.value && !uncertain.value) input.value = ''
}
function newPractice() { emit('new-practice') }
function localTime(value: string) {
  return new Date(value).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
}
function stepTitle(step: { stage: string; speaker: string; free_debate_round: number; step_no: number }) {
  if (step.stage === 'free_debate' && step.free_debate_round > 0) {
    return `${stageLabel(step.stage)}第 ${step.free_debate_round} 回合 · ${speakerLabel(step.speaker)}`
  }
  return `${stageLabel(step.stage)} · ${speakerLabel(step.speaker)}（第 ${step.step_no} 步）`
}
function locate(messageId: string, start: number, end: number) {
  return locateQuoteText(feedRef.value, messageId, start, end)
}

function locateIssue(key: string) {
  const [messageId, start, end] = key.split('|')
  locate(messageId ?? '', Number(start), Number(end))
}

function canRepractice(quote: ReviewQuote | null) {
  return Boolean(quote?.resolved && steps.value.some(step => step.id === quote.message_id && step.speaker === 'user'))
}

function prepareRepractice(improvement: string, quote: ReviewQuote | null) {
  if (!quote || !canRepractice(quote) || quote.start_cp === null || quote.end_cp === null) return
  const located = locate(quote.message_id, quote.start_cp, quote.end_cp)
  if (!located || located.quote !== quote.quote) return
  void repracticePanelRef.value?.prepare({
    message_id: quote.message_id,
    start_cp: quote.start_cp,
    end_cp: quote.end_cp,
    quote: quote.quote,
    goal: improvement,
  })
}
function feedAtBottom(element: HTMLElement) {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= 64
}
function handleFeedScroll(event: Event) {
  followFeed.value = feedAtBottom(event.currentTarget as HTMLElement)
}
async function scrollFeedToBottom() {
  await nextTick()
  if (feedRef.value) feedRef.value.scrollTop = feedRef.value.scrollHeight
  followFeed.value = true
}
async function keepFeedPosition() {
  const element = feedRef.value
  if (!element || (!followFeed.value && !feedAtBottom(element))) return
  await scrollFeedToBottom()
}
watch([() => steps.value.length, streamText], () => { void keepFeedPosition() })

onMounted(() => {
  if (initialId && !invalidRoute) void panel.open(initialId)
})
onUnmounted(() => {
  active = false
  panel.dispose()
  review.dispose()
})
</script>

<template>
  <section v-if="invalidRoute" class="card">
    <h2>会话地址无效</h2>
    <Button @click="newPractice">返回选题</Button>
  </section>
  <template v-else>
    <p v-if="notice" class="panel-notice" role="status" aria-live="polite">{{ notice }}</p>
    <section v-if="!id" class="card">
      <h2>开始一场完整训练赛</h2>
      <p>请前往辩题列表选择辩题、立场与流派，再选择「完整训练赛」创建。</p>
      <div class="heading-actions">
        <Button type="primary" :disabled="locked" @click="newPractice">开始新的训练赛</Button>
        <Button data-open-history :disabled="locked" @click="emit('open-history')">查看历史会话</Button>
      </div>
    </section>

    <section v-else class="arena-shell card" :aria-busy="busy" aria-label="训练赛面板">
      <header class="arena-score-card" data-arena-score-card>
        <div class="debate-heading">
          <div>
            <div v-if="detail" class="meta-tags">
              <span class="meta-tag">完整训练赛</span>
              <span class="meta-tag">{{ isClosed ? '已完成' : '进行中' }}</span>
              <span class="meta-tag" :class="detail.debate.user_stance">我方：{{ detail.debate.user_stance === 'pro' ? '正方' : '反方' }}</span>
              <span class="meta-tag" :class="detail.debate.ai_stance" :data-ai-style="detail.debate.ai_style">AI {{ detail.debate.ai_stance === 'pro' ? '正方' : '反方' }}：{{ AI_STYLE_LABELS[detail.debate.ai_style] }}</span>
            </div>
            <h2>{{ detail?.debate.topic.title ?? '正在读取会话' }}</h2>
          </div>
          <div class="heading-actions">
            <div class="unavailable-tool" title="计时功能未接入">
              <ArenaIcon name="timer" :size="16" />
              <span class="timer-display" aria-label="计时功能未接入">--:--</span>
              <button type="button" disabled aria-label="计时功能未接入"><ArenaIcon name="play" :size="14" /></button>
              <button type="button" disabled aria-label="重置计时功能未接入"><ArenaIcon name="rotate-ccw" :size="14" /></button>
            </div>
            <Button :disabled="locked" @click="panel.refresh"><ArenaIcon name="refresh-cw" :size="14" />查询状态</Button>
            <Button :disabled="locked" @click="newPractice"><ArenaIcon name="shuffle" :size="14" />开始新的训练赛</Button>
          </div>
        </div>
        <div class="score-card-lower">
          <div class="stage-track-wrap">
            <ol v-if="progress" id="roundStepper" class="stage-track" data-stage-track aria-label="训练赛阶段轨">
              <template v-for="(stageName, index) in stages" :key="stageName">
                <li v-if="index > 0" class="stage-separator" aria-hidden="true">›</li>
                <li
                  :class="['stage-item', { done: index < currentStageIndex || (isClosed && index === currentStageIndex), current: !isClosed && index === currentStageIndex }]"
                  :data-stage="stageName"
                >
                  <span class="stage-dot">{{ index < currentStageIndex || (isClosed && index === currentStageIndex) ? '✓' : index + 1 }}</span>
                  <span class="stage-name">{{ stageLabel(stageName) }}</span>
                </li>
              </template>
            </ol>
          </div>
          <div class="score-summary">
            <div class="momentum-head"><span>正方气势</span><span title="实时说服力博弈">气势数据待接入</span><span>反方气势</span></div>
            <div class="momentum-empty" aria-label="气势数据当前接口未接入"><span></span><span></span></div>
          </div>
        </div>
      </header>

      <div class="arena-grid" data-arena-grid>
        <main class="arena-main">
          <div class="arena-statusbar">
            <div>
              <span class="status-dot" :class="{ live: streaming, done: isClosed }"></span>
              <span>{{ streaming ? '正在接收回复' : isClosed ? '本场已完成' : progress ? progressText(progress) : '正在读取阶段' }}</span>
            </div>
            <div class="annotation-legend" aria-label="批注图例">
              <span><i class="annotation-swatch strength"></i>我方亮点</span>
              <span><i class="annotation-swatch fallacy"></i>我方漏洞</span>
              <span><i class="annotation-swatch evidence"></i>论据补强</span>
              <span><i class="annotation-swatch weakness"></i>敌方破绽</span>
              <span><i class="annotation-swatch threat"></i>敌方杀招</span>
            </div>
          </div>

          <div class="feed-wrap">
            <div id="debateFeed" ref="feedRef" class="speech-feed" @scroll="handleFeedScroll">
              <div class="step-list">
                <article
                  v-for="step in steps"
                  :key="step.id"
                  :class="['step-block', 'message', step.speaker]"
                  :data-step-no="step.step_no"
                  :data-speaker="step.speaker"
                  :data-message-id="step.id"
                >
                  <div class="message-heading">
                    <div><span class="message-label">{{ speakerLabel(step.speaker) }}</span><span class="message-stage">{{ stepTitle(step) }}</span></div>
                    <time :datetime="step.created_at">{{ localTime(step.created_at) }}</time>
                  </div>
                  <p class="step-content" data-message-content tabindex="-1">{{ step.content }}</p>
                </article>
                <p v-if="!steps.length && !streaming" class="feed-empty">尚未产生正式发言。AI 先发言时由服务端生成第一条。</p>
              </div>

              <section v-if="streaming" class="stream-preview" data-stream-preview aria-label="实时回复预览" :aria-busy="streaming">
                <h3>{{ streamSpeaker === 'assistant' ? 'AI 正在回复' : '正在接收回复' }}</h3>
                <p class="muted">以下为临时片段，尚未确认保存；提交确认后才计入正式步骤与回合数。</p>
                  <p class="stream-text" data-stream-text aria-live="polite">{{ streamText || '正在等待首个回复片段…' }}</p>
                <Button data-stop-stream :disabled="props.auth.state.pending" @click="panel.cancelStream">停止等待并查询</Button>
                <p class="muted">断线或停止等待后先查询已保存状态，不自动重新生成。</p>
              </section>
            </div>
            <button v-if="!followFeed" type="button" class="jump-latest" data-jump-latest @click="scrollFeedToBottom"><ArenaIcon name="arrow-down" :size="14" />回到底部</button>
          </div>

          <div v-if="canGenerate || generating" class="ai-action" data-ai-action>
            <Button type="primary" :disabled="locked || uncertain || !canGenerate" :loading="busy" data-generate-ai @click="panel.generate()">
              {{ generating ? 'AI 正在生成…' : '让 AI 回复本步' }}
            </Button>
            <p class="muted">AI 步骤由服务端生成；流式输出确认提交成功后才会写入正式发言。</p>
          </div>

          <div v-if="failedAI" class="ai-failed" role="alert" data-ai-failed>
            <p>
              第 {{ failedAI.step_no }} 步 AI 回复失败（错误码：{{ failedAI.error_code ?? '未知' }} · 当前版本 v{{ failedAI.attempt_version }}）。
              失败步骤不占编号、不计入正式发言。
            </p>
            <Button type="primary" data-retry-ai :disabled="locked || uncertain || !canRetryAI" :loading="busy" @click="panel.retryAI">
              重试第 {{ failedAI.step_no }} 步（v{{ failedAI.attempt_version }}）
            </Button>
          </div>

          <form v-if="detail && canSubmit" class="debate-composer" data-training-step @submit.prevent="submit">
            <div class="composer-tools" aria-label="原型辅助工具展示">
              <span class="tool-label">队友/辅助：</span>
              <button type="button" class="composer-tool tool-ai" disabled title="功能未接入"><ArenaIcon name="users" :size="12" />AI 队友代打本轮 <small>AI</small></button>
              <button type="button" class="composer-tool tool-framework" disabled title="功能未接入"><ArenaIcon name="layout-template" :size="12" />三段论框架 <small>AI</small></button>
              <span class="tool-divider" aria-hidden="true">|</span>
              <button type="button" class="composer-tool tool-strong" disabled title="功能未接入"><ArenaIcon name="sparkles" :size="12" />预设高分辩词</button>
              <button type="button" class="composer-tool tool-flawed" disabled title="功能未接入"><ArenaIcon name="bug" :size="12" />预设漏洞辩词（测排雷）</button>
            </div>
            <label for="training-content">{{ progress?.stage === 'free_debate' ? `自由辩第 ${(progress?.free_debate_rounds ?? 0) + 1} 回合你的发言` : `${stageLabel(progress?.stage ?? 'opening')}你的发言` }}</label>
            <div class="composer-row">
              <div class="composer-input">
                <div class="textarea-wrap">
                  <textarea
                    id="training-content"
                    v-model="input"
                    name="content"
                    rows="3"
                    placeholder="输入你的本轮辩词…"
                    :readonly="Boolean(draft)"
                    :disabled="locked || uncertain"
                    aria-describedby="training-content-help"
                  />
                  <div class="textarea-footer">
                    <button type="button" class="voice-input-placeholder" disabled title="语音输入未接入"><ArenaIcon name="mic" :size="12" />语音输入</button>
                    <span class="char-count">{{ count }} 字</span>
                  </div>
                </div>
                <p id="training-content-help" class="sr-only">{{ count }} / {{ USER_CONTENT_MAX_CHARS }} 个 Unicode 字符。</p>
              </div>
              <Button
                type="primary"
                html-type="submit"
                :class="{ 'send-normal': !draft }"
                :disabled="locked || uncertain || !canSubmit || !hasNonWhitespace(input) || count > USER_CONTENT_MAX_CHARS"
                :loading="busy"
              >
                <ArenaIcon name="send" :size="16" />
                {{ busy ? '正在处理…' : draft ? '重新发送原请求' : '发送本步发言' }}
              </Button>
            </div>
          </form>

          <section v-if="detail && isFreeDebate" class="end-free-debate" data-end-free-debate>
            <Button
              type="primary"
              data-end-free
              :disabled="locked || uncertain || !canEndFreeDebate"
              :loading="busy"
              @click="panel.endFreeDebate"
            >
              {{ failedAI ? '放弃本次 AI 回复并进入结辩' : '进入结辩' }}
            </Button>
            <p v-if="!canEndFreeDebate" class="muted" data-end-blocked>{{ endBlocked }}</p>
            <p v-else class="muted">{{ failedAI ? '本次失败会保留在记录里。' : '你可以继续自由辩，也可以现在进入结辩。' }}</p>
          </section>
        </main>

        <aside class="arena-rail" data-arena-rail aria-label="训练赛侧栏">
          <div class="rail-tabs" role="tablist" aria-label="训练赛工具">
            <button type="button" role="tab" :aria-selected="railTab === 'coach'" @click="railTab = 'coach'"><ArenaIcon name="bot" :size="14" />AI 教练</button>
            <button type="button" role="tab" :aria-selected="railTab === 'clash'" @click="railTab = 'clash'"><ArenaIcon name="branch" :size="14" />交锋图谱</button>
            <button type="button" role="tab" :aria-selected="railTab === 'stream'" @click="railTab = 'stream'"><ArenaIcon name="activity" :size="14" />AI 进度</button>
          </div>
          <div v-if="railTab === 'coach'" id="rail-coach" class="rail-content" role="tabpanel">
            <div class="coach-annotation-placeholder">
              <div><strong><ArenaIcon name="highlighter" :size="14" />行内精准批注</strong><span>0 条批注</span></div>
              <p>训练赛批注待接入。每个步骤以服务端确认后的正式记录为准。</p>
            </div>
            <IssueCardPanel
              v-if="detail"
              :key="id"
              training
              :debate-id="id"
              :api="issueApi"
              :contents="issueContents"
              :disabled="locked"
              @locate="locateIssue"
            />
            <details class="tactical-hints">
              <summary><strong><ArenaIcon name="lightbulb" :size="14" />本轮攻防锦囊</strong><span><small>待接入</small><ArenaIcon name="chevron-down" :size="14" /></span></summary>
              <p class="muted">按当前阶段和发言方继续。</p>
            </details>
            <div class="coach-index-placeholder"><strong>本场批注索引</strong><span>暂无批注记录</span></div>
          </div>
          <div v-else-if="railTab === 'clash'" id="rail-clash" class="rail-content" role="tabpanel">
            <p class="clash-intro">实时提取双方核心交锋点（Clash Points），追踪每个争议战场的主导权变化。</p>
            <div class="clash-empty">
              <div><strong>交锋焦点</strong><span>待接入</span></div>
              <p class="pro"><strong>正</strong>暂无正方交锋数据</p>
              <p class="con"><strong>反</strong>暂无反方交锋数据</p>
            </div>
          </div>
          <div v-else-if="railTab === 'stream'" id="rail-stream" class="rail-content" role="tabpanel">
            <ArenaProgress>
              {{ progress ? progressText(progress) : '正在读取阶段' }}<br />
              已提交 {{ progress?.committed_steps ?? 0 }} 步，共 {{ progress?.total_steps ?? 0 }} 步。
            </ArenaProgress>
          </div>
        </aside>
      </div>
      <section v-if="detail && isClosed" class="training-review">
        <p v-if="reviewNotice" class="notice-inline" role="status">{{ reviewNotice }}</p>
        <ReviewPanel
          v-if="!reviewUnavailable"
          :review="reviewStatus"
          :busy="locked || reviewBusy"
          :loading="reviewLoading"
          :can-generate="canGenerateReview && !locked && !uncertain"
          :can-retry="canRetryReview && !locked && !uncertain"
          :locate="locate"
          :repractice="prepareRepractice"
          :can-repractice="canRepractice"
          @generate="review.generate"
          @retry="review.retry"
          @refresh="review.refresh()"
        />
        <RepracticePanel
          v-if="!reviewUnavailable"
          :key="id"
          ref="repracticePanelRef"
          :client="auth.client"
          :debate-id="id"
        />
      </section>
      <div class="training-actions">
        <Button :disabled="locked" @click="panel.refresh">查询状态</Button>
        <Button data-open-history :disabled="locked" @click="emit('open-history')">{{ isClosed ? '返回历史会话' : '保存并退出' }}</Button>
        <Button :disabled="locked" @click="newPractice">开始新的训练赛</Button>
      </div>
    </section>
  </template>
</template>

<style scoped src="./arena.css"></style>
