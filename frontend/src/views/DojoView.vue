<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import ArenaIcon from '../components/debate/ArenaIcon.vue'
import type { ApiClient } from '../api/client'
import { createDojoApi, type DojoFeedback, type DojoQuestion, type DojoRecord } from '../api/dojo'

const props = defineProps<{ client: ApiClient }>()
const emit = defineEmits<{ 'rating-changed': [] }>()
const api = createDojoApi(props.client)

type Technique = {
  stage: string
  name: string
  description: string
  example: string
}

const techniques: Technique[] = [
  {
    stage: '立论',
    name: '定义破局法（抢占判准高地）',
    description: '不要陷入对方设定的字面陷阱，通过提出更具解释力的操作性定义锁定战场。',
    example: '“对方把 X 狭义理解为 A，但在当代语境下，评判 X 的核心标准应是 B。基于 B 标准，我方提出两条立论……”',
  },
  {
    stage: '攻辩',
    name: '归谬反问三步法',
    description: '先顺着对方的逻辑前提推演，导出荒谬或自相矛盾的结论，迫使对方收缩战线。',
    example: '“按照对方辩友的逻辑，只要存在滥用风险就应当禁止普及——那么请教对方，互联网是否也应被禁止？如果不能，您的区分标准是什么？”',
  },
  {
    stage: '交锋',
    name: '让步反转（以退为进）',
    description: '大方承认对方的小前提以展现理性风度，再迅速指出该前提不足以推翻我方核心比较优势。',
    example: '“我方完全承认您提到的短期阵痛确实存在；但请评委注意，这个成本是可以通过制度迭代消解的，而对方方案带来的机会成本却是不可逆的。”',
  },
  {
    stage: '结辩',
    name: '战场收敛与价值升华',
    description: '四辩忌讳引入全新零散论点，应将全场提炼为 1–2 个根本分歧并完成价值定调。',
    example: '“剥离所有细枝末节，今天全场的分歧其实只剩一个问题：我们更信任 A，还是更恐惧 B？我方选择站在……”',
  },
]

const questions = ref<DojoQuestion[]>([])
const saved = ref<Record<string, DojoFeedback>>({})
const records = ref<DojoRecord[]>([])
const reviewMode = ref(false)
const questionIndex = ref(0)
const historyQuestion = ref<DojoQuestion>()
const historyFeedback = ref<DojoFeedback>()
const historySeenIds = ref<string[]>([])
type TechniqueCard = {
  id: string
  title: string
  guide: string
  quote: string
  reason: string
  source: 'ai' | 'history'
  createdAt: number
}
const techniqueStorageKey = 'siyige.dojo.techniques.v1'
const techniqueHistory = ref<TechniqueCard[]>([])
const quizNotice = ref('')
const techniqueNotice = ref('')
const loading = ref(false)
const loadError = ref(false)
const answering = ref(false)
const loadingHistory = ref(false)
const loadingTechnique = ref(false)
const questionSeconds = 30
const timeLeft = ref(questionSeconds)
const timerRunning = ref(false)
const sparklesId = useId()
const eloBurstVisible = ref(false)
const eloBurstDelta = ref(0)
const eloBurstKey = ref(0)
let eloBurstTimer: ReturnType<typeof setTimeout> | undefined
let timerId: ReturnType<typeof setInterval>
let active = true

const currentQuestion = computed(() => historyQuestion.value ?? questions.value[questionIndex.value])
const feedback = computed(() => historyQuestion.value ? historyFeedback.value : saved.value[currentQuestion.value?.id ?? ''])
const isCorrect = computed(() => feedback.value?.choice === feedback.value?.correct)
const feedbackTitle = computed(() => {
  const value = feedback.value
  if (!value) return ''
  if (value.choice !== value.correct) return '未命中，看看逻辑解析'
  if (value.elo_delta > 0) return '回答正确！+5 ELO'
  return '回答正确（复习模式 · 本题仅首次作答计分）'
})
const timerLabel = computed(() => {
  if (timerRunning.value) return '暂停'
  return timeLeft.value < questionSeconds ? '继续计时' : '开始计时'
})
const correctCount = computed(() => Object.values(saved.value).filter(item => item.choice === item.correct).length)
const allAnswered = computed(() => questions.value.length > 0 && Object.keys(saved.value).length >= questions.value.length)
const streak = computed(() => {
  let count = 0
  for (const question of [...questions.value].reverse()) {
    const item = saved.value[question.id]
    if (!item) continue
    if (item.choice !== item.correct) break
    count++
  }
  return count
})

type RecordFilter = 'all' | 'wrong' | 'mastered'
type DojoTab = 'techniques' | 'records'
const recordFilter = ref<RecordFilter>('all')
const revealedIds = ref<Set<string>>(new Set())
const activeTab = ref<DojoTab>('techniques')
const RECORDS_PAGE_SIZE = 5
const recordPage = ref(1)

/** 仅收录已作答的题：服务端 records + 本地内置题的 saved，未做题绝不出现。 */
const practiceRecords = computed<DojoRecord[]>(() => {
  const map = new Map<string, DojoRecord>()
  for (const record of records.value) map.set(record.question.id, record)
  for (const question of questions.value) {
    const item = saved.value[question.id]
    if (item) map.set(question.id, { question, feedback: item })
  }
  return [...map.values()]
})
const recordCounts = computed(() => {
  const all = practiceRecords.value
  const mastered = all.filter(record => record.feedback.choice === record.feedback.correct).length
  return { all: all.length, wrong: all.length - mastered, mastered }
})
const filteredRecords = computed(() => practiceRecords.value.filter(record => {
  const mastered = record.feedback.choice === record.feedback.correct
  return recordFilter.value === 'all' || (recordFilter.value === 'mastered' ? mastered : !mastered)
}))
const recordPageCount = computed(() => Math.max(1, Math.ceil(filteredRecords.value.length / RECORDS_PAGE_SIZE)))
const pagedRecords = computed(() => {
  const start = (recordPage.value - 1) * RECORDS_PAGE_SIZE
  return filteredRecords.value.slice(start, start + RECORDS_PAGE_SIZE)
})

function recordStatus(questionId: string): 'correct' | 'wrong' | 'todo' {
  const item = saved.value[questionId]
  if (!item) return 'todo'
  return item.choice === item.correct ? 'correct' : 'wrong'
}

function questionNumber(questionId: string) {
  return questions.value.findIndex(question => question.id === questionId) + 1
}

function sourceLabel(question: DojoQuestion) {
  if (question.source === 'history') return '历史对局'
  if (question.source === 'ai') return 'AI 出题'
  return '内置题库'
}

function isRevealed(questionId: string) {
  return revealedIds.value.has(questionId)
}

function toggleReveal(questionId: string) {
  const next = new Set(revealedIds.value)
  if (next.has(questionId)) next.delete(questionId)
  else next.add(questionId)
  revealedIds.value = next
}

function selectRecordFilter(filter: RecordFilter) {
  recordFilter.value = filter
  recordPage.value = 1
}

function goRecordPage(page: number) {
  recordPage.value = Math.min(recordPageCount.value, Math.max(1, page))
}

function upsertRecord(question: DojoQuestion, item: DojoFeedback) {
  records.value = [{ question, feedback: item }, ...records.value.filter(record => record.question.id !== question.id)]
}

function goToQuestion(index: number) {
  if (index < 0 || index >= questions.value.length) return
  historyQuestion.value = undefined
  historyFeedback.value = undefined
  reviewMode.value = false
  questionIndex.value = index
  quizNotice.value = ''
  timeLeft.value = questionSeconds
  timerRunning.value = false
}

function previousQuestion() {
  if (historyQuestion.value) {
    goToQuestion(Math.max(0, questions.value.length - 1))
    return
  }
  goToQuestion(questionIndex.value - 1)
}

function nextQuestionNav() {
  goToQuestion(questionIndex.value + 1)
}

/** 去重练：复用练习区展示该题，但不带已答反馈，允许再次作答且不计分。 */
function retryRecord(record: DojoRecord) {
  historyQuestion.value = record.question
  historyFeedback.value = undefined
  reviewMode.value = true
  quizNotice.value = '复习模式：本题仅首次作答计分，本次重练不改变 ELO。'
  timeLeft.value = questionSeconds
  timerRunning.value = false
}

async function load() {
  loading.value = true
  loadError.value = false
  try {
    const data = await api.state()
    questions.value = data.questions
    saved.value = Object.fromEntries(data.feedback.map(item => [item.question_id, item]))
    records.value = data.records ?? []
    const next = data.questions.findIndex(question => !saved.value[question.id])
    questionIndex.value = next < 0 ? Math.max(0, data.questions.length - 1) : next
    timeLeft.value = questionSeconds
    timerRunning.value = false
  } catch {
    loadError.value = true
  } finally {
    loading.value = false
  }
}

async function selectOption(choice: number) {
  const question = currentQuestion.value
  if (!question || feedback.value || answering.value || loadingHistory.value) return
  timerRunning.value = false
  answering.value = true
  quizNotice.value = ''
  try {
    const result = await api.answer(question.id, choice)
    if (!active) return
    if (historyQuestion.value) historyFeedback.value = result
    else saved.value[question.id] = result
    upsertRecord(question, result)
    if (result.elo_delta > 0) {
      emit('rating-changed')
      eloBurstDelta.value = result.elo_delta
      eloBurstKey.value += 1
      eloBurstVisible.value = true
      if (eloBurstTimer) clearTimeout(eloBurstTimer)
      eloBurstTimer = setTimeout(() => { eloBurstVisible.value = false }, 1200)
    }
  } catch {
    quizNotice.value = '答案提交失败，请重试。'
  } finally {
    answering.value = false
  }
}

function nextQuestion() {
  if (historyQuestion.value) {
    goToQuestion(Math.min(questions.value.length - 1, Math.max(0, questionIndex.value)))
    return
  }
  if (questionIndex.value + 1 < questions.value.length) {
    goToQuestion(questionIndex.value + 1)
    return
  }
  const next = questions.value.findIndex(question => !saved.value[question.id])
  if (next >= 0) goToQuestion(next)
}

function restartRound() {
  saved.value = {}
  historyQuestion.value = undefined
  historyFeedback.value = undefined
  questionIndex.value = 0
  timeLeft.value = questionSeconds
  timerRunning.value = false
  quizNotice.value = '已重新开始一轮练习；历史得分与已答记录仍保留在服务端。'
}

async function loadHistoryQuestion() {
  loadingHistory.value = true
  quizNotice.value = ''
  try {
    // 后端单次最多接收 50 个排除 ID；道场证据池本身也以此为上限。
    const result = await api.history(historySeenIds.value.slice(0, 50))
    if (result.question) {
      historyQuestion.value = result.question
      historyFeedback.value = result.feedback
      if (!historySeenIds.value.includes(result.question.id)) {
        historySeenIds.value = [...historySeenIds.value, result.question.id]
      }
      timeLeft.value = questionSeconds
      timerRunning.value = false
      quizNotice.value = result.notice ?? ''
    } else if (historySeenIds.value.length) {
      historySeenIds.value = []
      quizNotice.value = `${result.notice ? `${result.notice} ` : ''}本轮历史题已全部看遍，出题范围已重置；再次点击即可从第一题重新轮换。`
    } else {
      quizNotice.value = result.notice ?? '暂无可用历史题目，请继续练习内置题。'
    }
  } catch {
    quizNotice.value = '历史出题失败，请重试或继续练习内置题。'
  } finally {
    loadingHistory.value = false
  }
}

function toggleTimer() {
  if (timerRunning.value) {
    timerRunning.value = false
    return
  }
  if (!currentQuestion.value || feedback.value) return
  if (timeLeft.value <= 0) timeLeft.value = questionSeconds
  timerRunning.value = true
}

function readTechniqueHistory() {
  if (typeof localStorage === 'undefined') return
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(techniqueStorageKey) ?? '[]')
    if (!Array.isArray(parsed)) return
    techniqueHistory.value = parsed.filter((item): item is TechniqueCard => {
      if (!item || typeof item !== 'object') return false
      const value = item as Record<string, unknown>
      return typeof value.id === 'string' && typeof value.title === 'string' && typeof value.guide === 'string'
        && typeof value.quote === 'string' && typeof value.reason === 'string'
        && (value.source === 'ai' || value.source === 'history') && typeof value.createdAt === 'number'
    }).slice(0, 20)
  } catch {
    techniqueHistory.value = []
  }
}

function persistTechniqueHistory() {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(techniqueStorageKey, JSON.stringify(techniqueHistory.value.slice(0, 20)))
  } catch {
    // 本地存储不可用时仍保留当前会话内的历史总结。
  }
}

function techniqueSourceLabel(source: TechniqueCard['source']) {
  return source === 'ai' ? 'AI 提炼' : '历史分析'
}

function removeTechnique(id: string) {
  techniqueHistory.value = techniqueHistory.value.filter(item => item.id !== id)
  persistTechniqueHistory()
  techniqueNotice.value = '已删除这条薄弱技法总结。'
}

async function loadTechnique() {
  loadingTechnique.value = true
  techniqueNotice.value = ''
  try {
    const result = await api.techniques()
    if (result.title && result.guide && result.quote && result.reason) {
      const item: TechniqueCard = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: result.title,
        guide: result.guide,
        quote: result.quote,
        reason: result.reason,
        source: result.source === 'ai' ? 'ai' : 'history',
        createdAt: Date.now(),
      }
      techniqueHistory.value = [item, ...techniqueHistory.value].slice(0, 20)
      persistTechniqueHistory()
      techniqueNotice.value = result.notice ?? '已把这次总结追加到列表顶部，可展开历史条目对照。'
    } else {
      techniqueNotice.value = result.notice ?? '暂时没有可总结的本人历史例句，可以先查看基础技法。'
    }
  } catch {
    techniqueNotice.value = '薄弱技法读取失败，请重试。'
  } finally {
    loadingTechnique.value = false
  }
}

onMounted(() => {
  readTechniqueHistory()
  void load()
  timerId = setInterval(() => {
    if (!timerRunning.value || !currentQuestion.value || feedback.value || timeLeft.value <= 0) return
    timeLeft.value--
    if (timeLeft.value === 0) timerRunning.value = false
  }, 1000)
})
onUnmounted(() => {
  active = false
  clearInterval(timerId)
  if (eloBurstTimer) clearTimeout(eloBurstTimer)
})

watch(() => filteredRecords.value.length, () => {
  if (recordPage.value > recordPageCount.value) recordPage.value = recordPageCount.value
})

</script>

<template>
  <section class="dojo-view" data-view="dojo" aria-label="思辨道场">
    <svg class="icon-defs" width="0" height="0" aria-hidden="true">
      <symbol :id="sparklesId" viewBox="0 0 24 24">
        <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0zM20 3v4m2-2h-4M4 17v2m1-1H3" />
      </symbol>
    </svg>
    <header class="page-head">
      <h1>思辨道场 · 逻辑排雷与技法库</h1>
      <p>每天 3 分钟碎片化微训练：识别辩论高频逻辑谬误，掌握即学即用的攻防句式。</p>
    </header>

    <div class="dojo-stack">
      <section class="dojo-card quiz-card" aria-labelledby="dojo-quiz-title">
        <div class="quiz-head">
          <div class="quiz-heading">
            <span class="quiz-icon">
              <svg class="dojo-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />
              </svg>
            </span>
            <div>
              <h2 id="dojo-quiz-title">30 秒逻辑排雷实战</h2>
              <p>找出下列辩词中暗藏的逻辑谬误</p>
            </div>
          </div>
          <div class="quiz-controls">
            <button class="ai-button history-button" type="button" :disabled="answering || loadingHistory" @click="loadHistoryQuestion">
              <svg class="dojo-icon" width="14" height="14" aria-hidden="true"><use :href="`#${sparklesId}`" /></svg>
              {{ loadingHistory ? '正在出题…' : 'AI 按历史对局出题' }}
            </button>
            <div class="quiz-stats">
              <span v-if="eloBurstVisible" :key="eloBurstKey" class="elo-burst" aria-hidden="true">+{{ eloBurstDelta }} ELO</span>
              <span class="progress-pill">进度 <span id="dojoProgress">{{ questions.length ? questionIndex + 1 : 0 }}/{{ questions.length }}</span></span>
              <span class="streak-pill">连胜 <span id="dojoStreak">{{ streak }}</span></span>
              <span class="timer" :class="{ urgent: timeLeft <= 5 }" role="timer" :aria-label="`剩余 ${timeLeft} 秒`">
                <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
                  <circle class="timer-track" cx="16" cy="16" r="14" />
                  <circle class="timer-arc" cx="16" cy="16" r="14" :pathLength="questionSeconds"
                    :stroke-dasharray="questionSeconds" :stroke-dashoffset="questionSeconds - timeLeft" transform="rotate(-90 16 16)" />
                </svg>
                <span aria-hidden="true">{{ timeLeft }}</span>
              </span>
              <button class="timer-toggle" type="button" :disabled="!currentQuestion || !!feedback" @click="toggleTimer">
                {{ timerLabel }}
              </button>
            </div>
          </div>
        </div>

        <nav class="question-nav" aria-label="题目切换">
          <button class="nav-step" type="button" :disabled="!questions.length || (questionIndex <= 0 && !historyQuestion)" @click="previousQuestion">上一题</button>
          <div class="quiz-dots" role="group" aria-label="题号导航">
            <button
              v-for="(question, index) in questions"
              :key="question.id"
              type="button"
              class="quiz-dot"
              :class="`is-${recordStatus(question.id)}`"
              :aria-current="!historyQuestion && questionIndex === index ? 'true' : undefined"
              :aria-label="`第 ${index + 1} 题 · ${recordStatus(question.id) === 'correct' ? '已答对' : recordStatus(question.id) === 'wrong' ? '已答错' : '未作答'}`"
              @click="goToQuestion(index)"
            >{{ index + 1 }}</button>
          </div>
          <button class="nav-step" type="button" :disabled="!questions.length || questionIndex >= questions.length - 1" @click="nextQuestionNav">下一题</button>
        </nav>

        <p v-if="quizNotice" class="quiz-notice" role="status">{{ quizNotice }}</p>
        <p v-if="loading" role="status">正在加载题库…</p>
        <div v-else-if="loadError" role="alert">
          题库读取失败。 <button class="primary-button" type="button" @click="load">重试</button>
        </div>
        <div v-else-if="currentQuestion" id="dojoQuizCard" class="quiz-body">
          <div class="quote">
            <div class="quote-meta">
              <span v-if="historyQuestion" class="history-source-badge">
                <template v-if="reviewMode">复习模式 · {{ sourceLabel(historyQuestion) }}</template>
                <template v-else>来源：<template v-if="historyQuestion.topic_title">《{{ historyQuestion.topic_title }}》</template><template v-else>{{ sourceLabel(historyQuestion) }}</template><template v-if="historyQuestion.round_no"> · 第 {{ historyQuestion.round_no }} 轮</template></template>
              </span>
              <span v-else>内置题库 · 辩词摘录</span>
              <span>内置题答对 {{ correctCount }}/{{ questions.length }}</span>
            </div>
            <p>{{ currentQuestion.quote }}</p>
          </div>
          <div class="options" role="group" :aria-label="currentQuestion.prompt || '找出辩词中的逻辑谬误'">
            <button v-for="(option, index) in currentQuestion.options" :key="index"
              class="option" type="button"
              :class="{ correct: feedback?.correct === index, incorrect: feedback?.choice === index && !isCorrect }"
              :disabled="!!feedback || answering || loadingHistory" :aria-pressed="feedback?.choice === index"
              @click="selectOption(index)">
              <span class="option-badge">{{ 'ABCD'[index] }}</span>
              <span class="option-text">{{ option }}</span>
            </button>
          </div>
          <div v-if="feedback" class="answer-feedback" :class="{ correct: isCorrect, incorrect: !isCorrect }">
            <div role="status">
              <strong>{{ feedbackTitle }}</strong>
              <p>{{ feedback.explanation }}</p>
            </div>
            <div v-if="!historyQuestion && allAnswered" class="feedback-actions finish-actions">
              <span>内置题已完成，答对 {{ correctCount }}/{{ questions.length }} 题。</span>
              <button class="primary-button" type="button" @click="restartRound">再练一轮</button>
            </div>
            <div v-else-if="!historyQuestion" class="feedback-actions">
              <button class="primary-button" type="button" @click="nextQuestion">下一题 →</button>
            </div>
          </div>
          <button v-if="historyQuestion" class="secondary-button" type="button" data-return-builtin :disabled="answering || loadingHistory" @click="nextQuestion">返回内置题</button>
        </div>
        <p v-else role="status">暂无可练习的内置题。</p>

      </section>

      <section class="dojo-card sink-card" aria-label="技法与题库沉淀区">
        <div class="sink-tabs" role="tablist" aria-label="道场沉淀内容">
          <button
            id="dojo-tab-techniques"
            type="button"
            role="tab"
            data-dojo-tab="techniques"
            aria-controls="dojo-panel-techniques"
            :aria-selected="activeTab === 'techniques'"
            :class="{ active: activeTab === 'techniques' }"
            @click="activeTab = 'techniques'"
          >
            <ArenaIcon name="book-open" :size="15" />
            核心技法库 · 历史实战联动
          </button>
          <button
            id="dojo-tab-records"
            type="button"
            role="tab"
            data-dojo-tab="records"
            aria-controls="dojo-panel-records"
            :aria-selected="activeTab === 'records'"
            :class="{ active: activeTab === 'records' }"
            @click="activeTab = 'records'"
          >
            <ArenaIcon name="history" :size="15" />
            已练习题库 · 答题记录 ({{ recordCounts.all }})
          </button>
        </div>

        <div
          v-show="activeTab === 'techniques'"
          id="dojo-panel-techniques"
          class="sink-panel techniques-panel"
          role="tabpanel"
          aria-labelledby="dojo-tab-techniques"
        >
          <div class="techniques-head">
            <div>
              <h2 id="techniques-title">核心技法库 · 历史实战联动</h2>
              <p id="technique-api-note">结合你的历史辩词查找薄弱技法</p>
            </div>
            <button class="ai-button playbook-button" type="button" :disabled="loadingTechnique" aria-describedby="technique-api-note" @click="loadTechnique">
              <svg class="dojo-icon" width="14" height="14" aria-hidden="true"><use :href="`#${sparklesId}`" /></svg>
              {{ loadingTechnique ? '正在总结…' : 'AI 总结我的薄弱技法' }}
            </button>
          </div>

          <p v-if="techniqueNotice" class="technique-notice" role="status">{{ techniqueNotice }}</p>
          <details class="weakness-panel" :open="techniqueHistory.length > 0">
            <summary>
              <span class="weakness-panel-title">
                <ArenaIcon name="sparkles" :size="14" />
                AI 薄弱技法历史总结
                <span class="weakness-count">{{ techniqueHistory.length }}</span>
              </span>
              <ArenaIcon name="chevron-down" :size="16" class="details-chevron" />
            </summary>
            <div class="weakness-list" aria-label="我的薄弱技法历史总结">
              <details v-for="(item, index) in techniqueHistory" :key="item.id" class="weakness-card" :open="index === 0">
                <summary>
                  <span class="weakness-heading">
                    <span class="weakness-source" :class="item.source">{{ techniqueSourceLabel(item.source) }}</span>
                    <strong>{{ item.title }}</strong>
                  </span>
                  <ArenaIcon name="chevron-down" :size="16" class="details-chevron" />
                </summary>
                <div class="weakness-body">
                  <section class="weakness-section quote-section">
                    <h4>我的历史原话</h4>
                    <blockquote>{{ item.quote }}</blockquote>
                  </section>
                  <div class="weakness-grid">
                    <section class="weakness-section">
                      <h4>问题诊断</h4>
                      <p>{{ item.reason }}</p>
                    </section>
                    <section class="weakness-section improvement">
                      <h4>实战改进技法</h4>
                      <p>{{ item.guide }}</p>
                    </section>
                  </div>
                  <div class="weakness-footer">
                    <span>{{ new Date(item.createdAt).toLocaleString() }}</span>
                    <button class="weakness-delete" type="button" @click="removeTechnique(item.id)">删除这条总结</button>
                  </div>
                </div>
              </details>
              <p v-if="!techniqueHistory.length" class="weakness-empty">点击「AI 总结我的薄弱技法」，新结果会保留在这里，可展开对照或单条删除。</p>
            </div>
          </details>

          <div id="playbookList" class="technique-grid">
            <article v-for="technique in techniques" :key="technique.name" class="technique-card">
              <span class="technique-stage">{{ technique.stage }}</span>
              <h3>{{ technique.name }}</h3>
              <p>{{ technique.description }}</p>
              <blockquote>{{ technique.example }}</blockquote>
            </article>
          </div>
        </div>

        <div
          v-show="activeTab === 'records'"
          id="dojo-panel-records"
          class="sink-panel records-panel"
          role="tabpanel"
          aria-labelledby="dojo-tab-records"
          data-dojo-records
        >
          <div class="records-head">
            <div>
              <h2 id="dojo-records-title">已练习题库 · 答题记录 ({{ recordCounts.all }})</h2>
              <p>只收录你已经做过的题（内置 + 历史对局），未练习的题不会显示答案。</p>
            </div>
            <div class="records-filters" role="group" aria-label="答题记录筛选">
              <button type="button" data-record-filter="all" :aria-pressed="recordFilter === 'all'" @click="selectRecordFilter('all')">全部 {{ recordCounts.all }}</button>
              <button type="button" data-record-filter="wrong" :aria-pressed="recordFilter === 'wrong'" @click="selectRecordFilter('wrong')">错题本 {{ recordCounts.wrong }}</button>
              <button type="button" data-record-filter="mastered" :aria-pressed="recordFilter === 'mastered'" @click="selectRecordFilter('mastered')">已掌握 {{ recordCounts.mastered }}</button>
            </div>
          </div>
          <p v-if="!practiceRecords.length" class="records-empty">还没有答题记录，先在上方排雷区作答吧。</p>
          <p v-else-if="!filteredRecords.length" class="records-empty">该分类下暂无记录。</p>
          <ul v-else class="record-list">
            <li v-for="record in pagedRecords" :key="record.question.id" class="record-item" :data-record-id="record.question.id">
              <div class="record-main">
                <div class="record-meta">
                  <span class="record-result" :class="record.feedback.choice === record.feedback.correct ? 'correct' : 'wrong'">
                    {{ record.feedback.choice === record.feedback.correct ? '上次答对' : '上次答错' }}
                  </span>
                  <span class="record-source">{{ sourceLabel(record.question) }}</span>
                  <span v-if="questionNumber(record.question.id)" class="record-number">第 {{ questionNumber(record.question.id) }} 题</span>
                  <span v-if="record.question.topic_title" class="record-topic">《{{ record.question.topic_title }}》<template v-if="record.question.round_no"> · 第 {{ record.question.round_no }} 轮</template></span>
                </div>
                <p class="record-quote">{{ record.question.quote }}</p>
                <div v-if="isRevealed(record.question.id)" class="record-answer">
                  <p><strong>正确答案：{{ 'ABCD'[record.feedback.correct] }} · {{ record.question.options[record.feedback.correct] }}</strong></p>
                  <p>{{ record.feedback.explanation }}</p>
                </div>
              </div>
              <div class="record-actions">
                <button type="button" class="record-toggle" :aria-expanded="isRevealed(record.question.id)" @click="toggleReveal(record.question.id)">
                  {{ isRevealed(record.question.id) ? '隐藏答案' : '显示答案与解析' }}
                </button>
                <button type="button" class="record-retry" :disabled="answering" @click="retryRecord(record)">去重练（不计分）</button>
              </div>
            </li>
          </ul>
          <nav v-if="recordPageCount > 1" class="record-pagination" aria-label="答题记录分页">
            <button type="button" :disabled="recordPage <= 1" @click="goRecordPage(recordPage - 1)">上一页</button>
            <button
              v-for="page in recordPageCount"
              :key="page"
              type="button"
              :class="{ active: page === recordPage }"
              :aria-current="page === recordPage ? 'page' : undefined"
              @click="goRecordPage(page)"
            >{{ page }}</button>
            <button type="button" :disabled="recordPage >= recordPageCount" @click="goRecordPage(recordPage + 1)">下一页</button>
            <span class="record-page-summary">第 {{ recordPage }} / {{ recordPageCount }} 页</span>
          </nav>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
:global(.main-content:has(> .dojo-view)) { padding: 16px; }
.dojo-view, .dojo-card, .quiz-body, .sink-panel, .technique-grid { display: grid; min-width: 0; }
.dojo-view { gap: 24px; font-variant-numeric: tabular-nums; }
.icon-defs { position: absolute; }
.dojo-icon {
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
h1, h2, h4, p, blockquote { margin: 0; }
.page-head h1 { color: var(--df-ink); font: 700 24px/32px var(--df-font-serif); }
.page-head p {
  margin-top: 4px;
  color: var(--df-stone-500);
  font-size: 14px;
  line-height: 20px;
}
.dojo-stack { display: grid; gap: 20px; width: 100%; }
.dojo-card {
  padding: 20px;
  border: 1px solid var(--df-card-border);
  border-radius: var(--df-card-radius);
  background: var(--df-card-bg);
  box-shadow: var(--df-card-shadow);
}
.quiz-card { width: 100%; margin-inline: auto; }
.sink-card {
  display: grid;
  gap: 0;
  overflow: hidden;
  padding: 0;
  background: linear-gradient(180deg, color-mix(in srgb, var(--df-paper) 90%, #fff) 0%, var(--df-paper) 100%);
}
.sink-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 12px 14px 0;
  border-bottom: 1px solid var(--df-inset-border);
  background: color-mix(in srgb, var(--df-surface) 72%, transparent);
}
.sink-tabs button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-bottom: 0;
  border-radius: 12px 12px 0 0;
  color: var(--df-stone-600);
  background: transparent;
  font: 600 13px/1.4 var(--df-font-body);
}
.sink-tabs button:hover { color: var(--df-ink); background: color-mix(in srgb, var(--df-surface) 72%, transparent); }
.sink-tabs button.active { border-color: var(--df-inset-border); color: var(--df-ink); background: var(--df-paper); box-shadow: 0 -1px 0 var(--df-card-bg) inset; }
.sink-panel { display: grid; gap: 14px; min-width: 0; padding: 18px; }
.quiz-card, .quiz-body { gap: 16px; }
.quiz-head, .quiz-heading, .quiz-controls, .quiz-stats, .techniques-head { display: flex; align-items: center; gap: 8px; }
.quiz-stats { position: relative; }
.elo-burst {
  position: absolute;
  left: 2px;
  top: -18px;
  z-index: 2;
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--df-jade);
  background: var(--df-jade-light);
  font: 700 11px/16px var(--df-font-mono);
  pointer-events: none;
  animation: elo-float 1.2s cubic-bezier(.2, .7, .3, 1) forwards;
}
@keyframes elo-float {
  0% { opacity: 0; transform: translateY(8px) scale(.88); }
  22% { opacity: 1; transform: translateY(0) scale(1); }
  100% { opacity: 0; transform: translateY(-26px) scale(1.04); }
}
.quiz-head { justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid var(--df-stone-100); }
.quiz-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 12px;
  color: var(--df-pro);
  background: var(--df-pro-light);
}
.quiz-heading h2, .techniques-head h2 { color: var(--df-ink); font: 700 15px/1.45 var(--df-font-body); }
.quiz-heading p, .techniques-head p { margin-top: 2px; color: var(--df-stone-500); font-size: 13px; line-height: 1.55; }
.quiz-controls {
  flex-wrap: wrap;
  justify-content: flex-end;
  min-width: 0;
  font-size: 12px;
  line-height: 1.5;
  font-weight: 600;
}
.ai-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 30px;
  padding: 5px 11px;
  border: 1px solid;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.4;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.ai-button:disabled { cursor: not-allowed; opacity: .55; }
.ai-button small { font-size: 11px; font-weight: 400; }
.history-button { color: var(--df-pro); background: var(--df-pro-light); border-color: var(--df-red-200); }
.progress-pill, .streak-pill { padding: 5px 10px; border-radius: var(--df-radius-lg); white-space: nowrap; font-variant-numeric: tabular-nums; }
.progress-pill { color: var(--df-stone-700); background: var(--df-stone-100); }
.streak-pill { color: var(--df-jade); background: var(--df-jade-light); }
.timer {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  color: var(--df-pro);
  font: 700 12px/1 var(--df-font-mono);
  font-variant-numeric: tabular-nums;
}
.timer > * { grid-area: 1 / 1; }
.timer circle { fill: none; stroke-width: 2; }
.timer-track { stroke: var(--df-red-200); }
.timer-arc { stroke: currentColor; transition: stroke-dashoffset .35s linear, stroke .3s ease; }
.timer.urgent { background: var(--df-pro-light); border-radius: 50%; }
.timer.urgent .timer-arc { stroke: var(--df-pro); animation: timer-pulse .9s ease-in-out infinite; }
@keyframes timer-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
.timer-toggle {
  min-height: 30px;
  padding: 5px 11px;
  border: 1px solid var(--df-stone-200);
  border-radius: 8px;
  color: var(--df-ink);
  background: var(--df-surface);
  font: 600 12px/1.4 var(--df-font-body);
  white-space: nowrap;
  cursor: pointer;
}
.timer-toggle:enabled:hover { border-color: var(--df-pro); color: var(--df-pro); }
.timer-toggle:disabled { cursor: not-allowed; opacity: .5; }
.quote {
  padding: 16px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-inset-radius);
  background: var(--df-inset-bg);
}
.quote-meta {
  display: flex;
  justify-content: space-between;
  gap: 2px 8px;
  flex-wrap: wrap;
  margin-bottom: 6px;
  color: var(--df-stone-500);
  font-size: 12px;
  line-height: 1.5;
  font-weight: 600;
}
.history-source-badge { padding: 2px 8px; border: 1px solid var(--df-amber-200); border-radius: 999px; color: var(--df-amber-800); background: var(--df-gold-light); }
.quote p { color: var(--df-ink); font: 400 16px/1.625 var(--df-font-serif); }
.quiz-notice { padding: 10px 12px; border: 1px solid var(--df-amber-200); border-radius: var(--df-inset-radius); color: var(--df-amber-900); background: var(--df-gold-light); font-size: 12px; line-height: 1.6; }
.question-nav { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.nav-step { min-height: 30px; padding: 6px 13px; border: 1px solid var(--df-stone-200); border-radius: 999px; color: var(--df-stone-700); background: var(--df-surface); font: 600 12px/1.4 var(--df-font-body); }
.nav-step:enabled:hover { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.nav-step:disabled { opacity: .4; cursor: not-allowed; }
.quiz-dots { display: flex; flex-wrap: wrap; gap: 6px; }
.quiz-dot { display: grid; place-items: center; width: 28px; height: 28px; border: 1px solid var(--df-stone-200); border-radius: 50%; color: var(--df-stone-500); background: var(--df-surface); font: 700 12px/1 var(--df-font-mono); font-variant-numeric: tabular-nums; transition: transform .12s, border-color .12s, background-color .12s; }
.quiz-dot:hover { transform: translateY(-1px); }
.quiz-dot:hover { border-color: var(--df-ink); color: var(--df-ink); }
.quiz-dot.is-correct { border-color: var(--df-teal-200); color: var(--df-jade); background: var(--df-jade-light); }
.quiz-dot.is-wrong { border-color: var(--df-red-200); color: var(--df-pro); background: var(--df-pro-light); }
.quiz-dot[aria-current='true'] { border-color: var(--df-ink); color: var(--df-ink); box-shadow: 0 0 0 2px var(--df-ink); }
.secondary-button { display: inline-flex; align-items: center; justify-content: center; justify-self: start; min-height: 33px; padding: 6px 15px; border: 1px solid var(--df-stone-200); border-radius: 999px; color: var(--df-stone-700); background: var(--df-surface); font: 600 12px/1.4 var(--df-font-body); }
.secondary-button:enabled:hover { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.secondary-button:disabled { opacity: .5; }
.records-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px; padding-bottom: 12px; border-bottom: 1px solid var(--df-stone-100); }
.records-head h2 { color: var(--df-ink); font: 700 15px/1.45 var(--df-font-body); }
.records-head p { margin-top: 3px; color: var(--df-stone-500); font-size: 12px; line-height: 1.55; }
.records-filters { display: inline-flex; flex-wrap: wrap; gap: 4px; padding: 3px; border: 1px solid var(--df-inset-border); border-radius: 999px; background: var(--df-inset-bg); }
.records-filters button { min-height: 28px; padding: 5px 11px; border: 0; border-radius: 999px; color: var(--df-stone-600); background: transparent; font: 600 12px/1.5 var(--df-font-body); font-variant-numeric: tabular-nums; }
.records-filters button[aria-pressed='true'] { color: var(--df-ink); background: var(--df-surface); box-shadow: var(--df-shadow-sm); }
.records-empty { margin: 0; padding: 15px; border: 1px dashed var(--df-stone-200); border-radius: var(--df-inset-radius); color: var(--df-stone-500); background: color-mix(in srgb, var(--df-paper) 55%, transparent); font-size: 13px; line-height: 1.7; }
.record-list { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
.record-item { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 13px 14px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.record-main { display: grid; flex: 1; gap: 6px; min-width: 0; }
.record-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; color: var(--df-stone-500); font-size: 11px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.record-result { padding: 1px 8px; border-radius: 999px; font-weight: 700; line-height: 16px; }
.record-result.correct { color: var(--df-jade); background: var(--df-jade-light); }
.record-result.wrong { color: var(--df-pro); background: var(--df-pro-light); }
.record-source { padding: 1px 7px; border: 1px solid var(--df-amber-200); border-radius: 999px; color: var(--df-amber-800); background: var(--df-gold-light); font-weight: 600; line-height: 16px; }
.record-quote { color: var(--df-ink); font: 400 14px/1.7 var(--df-font-serif); overflow-wrap: anywhere; }
.record-answer { display: grid; gap: 5px; padding: 10px 12px; border: 1px solid var(--df-teal-200); border-radius: var(--df-inset-radius); color: var(--df-teal-900); background: var(--df-jade-light); font-size: 12px; line-height: 1.7; }
.record-answer p { margin: 0; }
.record-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.record-toggle, .record-retry { min-height: 31px; padding: 6px 13px; border-radius: 999px; font: 600 12px/1.4 var(--df-font-body); white-space: nowrap; }
.record-toggle { border: 1px solid var(--df-stone-200); color: var(--df-stone-700); background: var(--df-surface); }
.record-toggle:hover { border-color: var(--df-ink); color: var(--df-ink); }
.record-retry { border: 1px solid var(--df-red-200); color: var(--df-pro); background: var(--df-surface); }
.record-retry:enabled:hover { background: var(--df-pro-light); }
.record-retry:disabled { opacity: .5; }
.record-pagination { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; padding-top: 12px; border-top: 1px solid var(--df-stone-100); }
.record-pagination button {
  min-width: 30px;
  height: 30px;
  padding: 0 9px;
  border: 1px solid var(--df-stone-200);
  border-radius: 9px;
  color: var(--df-stone-600);
  background: var(--df-surface);
  font: 600 12px/1 var(--df-font-body);
  font-variant-numeric: tabular-nums;
  transition: background-color .15s, color .15s, border-color .15s;
}
.record-pagination button:hover:not(:disabled) { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.record-pagination button.active { border-color: var(--df-ink); color: var(--df-surface); background: var(--df-ink); }
.record-pagination button:disabled { cursor: not-allowed; opacity: .4; }
.record-page-summary { margin-left: auto; color: var(--df-stone-400); font: 600 11px/1.4 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.options { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.option {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-height: 52px;
  padding: 13px 14px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-inset-radius);
  color: var(--df-ink);
  background: var(--df-surface);
  font-size: 13px;
  line-height: 1.6;
  text-align: left;
  overflow-wrap: anywhere;
  transition: border-color .15s, background-color .15s, color .15s, transform .15s, box-shadow .15s;
}
.option:enabled:hover { border-color: var(--df-stone-300); background: var(--df-stone-50); box-shadow: var(--df-shadow-sm); transform: translateY(-1px); }
.option:enabled:active { transform: translateY(0); box-shadow: none; }
.option:disabled { cursor: default; }
.option:disabled:not(.correct, .incorrect) { border-color: var(--df-stone-100); color: var(--df-stone-400); background: var(--df-stone-50); }
.option.correct {
  border-color: var(--df-jade);
  color: var(--df-jade);
  background: var(--df-jade-light);
  font-weight: 600;
}
.option.incorrect { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.option-badge { display: grid; place-items: center; flex: none; width: 26px; height: 26px; border-radius: 50%; color: var(--df-stone-600); background: var(--df-stone-100); font: 700 12px/1 var(--df-font-mono); }
.option-text { flex: 1; min-width: 0; }
.option.correct .option-badge { color: white; background: var(--df-jade); }
.option.incorrect .option-badge { color: white; background: var(--df-pro); }
.option:disabled:not(.correct, .incorrect) .option-badge { color: var(--df-stone-400); background: var(--df-stone-100); }
.answer-feedback {
  padding: 14px;
  border: 1px solid var(--df-teal-200);
  border-radius: var(--df-inset-radius);
  color: var(--df-teal-900);
  background: var(--df-jade-light);
  font-size: 13px;
  line-height: 1.625;
}
.answer-feedback.incorrect { border-color: var(--df-red-200); color: var(--df-red-900); background: var(--df-pro-light); }
.answer-feedback p, .feedback-actions { margin-top: 8px; }
.feedback-actions { padding-top: 4px; }
.finish-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.finish-actions > span { flex-basis: 100%; color: var(--df-stone-600); font-size: 12px; }
.finish-actions .ai-button { cursor: pointer; }
.primary-button {
  min-height: 34px;
  padding: 7px 17px;
  border: 1px solid var(--df-pro);
  border-radius: var(--df-radius-lg);
  color: var(--df-surface);
  background: var(--df-pro);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.4;
}
.primary-button:hover { border-color: var(--df-red-700); background: var(--df-red-700); }
.techniques-panel { align-content: start; }
.techniques-head { flex-wrap: wrap; justify-content: space-between; }
.techniques-head h2 { display: flex; align-items: center; gap: 6px; }
.techniques-head h2 .dojo-icon { color: var(--df-con); }
.techniques-head p { margin-top: 2px; font-size: 12px; line-height: 1.55; }
.technique-notice { padding: 10px 12px; border: 1px solid var(--df-blue-200); border-radius: var(--df-inset-radius); color: var(--df-con); background: var(--df-con-light); font-size: 12px; line-height: 1.6; }
.playbook-button {
  padding-block: 6px;
  color: var(--df-con);
  background: var(--df-con-light);
  border-color: var(--df-blue-200);
}
.weakness-panel { overflow: hidden; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-surface); }
.weakness-panel > summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  color: var(--df-ink);
  font: 700 13px/1.5 var(--df-font-body);
  cursor: pointer;
  list-style: none;
}
.weakness-panel > summary::-webkit-details-marker { display: none; }
.weakness-panel[open] > summary { border-bottom: 1px solid var(--df-stone-100); }
.weakness-panel[open] > summary .details-chevron { transform: rotate(180deg); }
.weakness-panel-title { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.weakness-panel-title .arena-icon { color: var(--df-gold); }
.weakness-count { display: inline-grid; place-items: center; min-width: 22px; height: 20px; padding: 0 7px; border-radius: 999px; color: var(--df-stone-500); background: var(--df-stone-100); font: 700 11px/1 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.weakness-list { display: grid; gap: 10px; padding: 12px; background: color-mix(in srgb, var(--df-paper) 52%, transparent); }
.weakness-card {
  overflow: hidden;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-inset-radius);
  background: var(--df-surface);
}
.weakness-card summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  cursor: pointer;
  list-style: none;
}
.weakness-card summary::-webkit-details-marker { display: none; }
.weakness-card[open] summary { border-bottom: 1px solid var(--df-stone-100); }
.weakness-card[open] .details-chevron { transform: rotate(180deg); }
.weakness-heading { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--df-ink); font-size: 14px; line-height: 1.5; }
.weakness-heading strong { overflow-wrap: anywhere; }
.weakness-source {
  flex: none;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  line-height: 16px;
}
.weakness-source.ai { color: var(--df-pro); background: var(--df-pro-light); }
.weakness-source.history { color: var(--df-amber-800); background: var(--df-gold-light); }
.weakness-body { display: grid; gap: 12px; padding: 15px; }
.weakness-section { display: grid; gap: 6px; min-width: 0; }
.weakness-section h4 { color: var(--df-stone-500); font-size: 12px; font-weight: 700; letter-spacing: .04em; }
.weakness-section p { color: var(--df-stone-700); font-size: 13px; line-height: 1.7; overflow-wrap: anywhere; }
.quote-section blockquote {
  padding: 10px 12px;
  border-left: 4px solid var(--df-pro);
  border-radius: 0 8px 8px 0;
  color: var(--df-ink);
  background: var(--df-paper);
  font: 400 14px/1.7 var(--df-font-serif);
  overflow-wrap: anywhere;
}
.weakness-grid { display: grid; gap: 10px; }
.weakness-grid > .weakness-section {
  padding: 10px 12px;
  border: 1px solid var(--df-stone-100);
  border-radius: 10px;
  background: color-mix(in srgb, var(--df-paper) 60%, transparent);
}
.improvement h4 { color: var(--df-jade); }
.weakness-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  color: var(--df-stone-400);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.weakness-delete {
  padding: 2px 0;
  border: 0;
  color: var(--df-pro);
  background: transparent;
  font: 600 11px/1.5 var(--df-font-body);
  cursor: pointer;
}
.weakness-delete:hover { text-decoration: underline; }
.weakness-empty {
  padding: 15px;
  border: 1px dashed var(--df-stone-200);
  border-radius: var(--df-inset-radius);
  color: var(--df-stone-500);
  background: color-mix(in srgb, var(--df-paper) 55%, transparent);
  font-size: 13px;
  line-height: 1.7;
}
.technique-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; align-items: stretch; }
.technique-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 15px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-inset-radius);
  background: var(--df-inset-bg);
  transition: border-color .15s, background-color .15s, box-shadow .15s, transform .15s;
}
.technique-card:hover { border-color: var(--df-stone-300); background: var(--df-surface); box-shadow: var(--df-shadow-sm); transform: translateY(-1px); }
.details-chevron { color: var(--df-stone-400); transition: transform .15s; }
.technique-card h3 { margin: 0; color: var(--df-ink); font: 700 14px/1.5 var(--df-font-body); overflow-wrap: anywhere; }
.technique-stage {
  align-self: flex-start;
  padding: 2px 8px;
  border-radius: 4px;
  color: var(--df-con);
  background: var(--df-con-light);
  font-size: 11px;
  line-height: 16px;
  font-weight: 600;
}
.technique-card p { margin: 0; color: var(--df-stone-600); font-size: 13px; line-height: 1.7; }
.technique-card blockquote {
  margin-top: auto;
  padding: 11px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-radius-lg);
  color: var(--df-ink);
  background: var(--df-paper);
  font-size: 13px;
  line-height: 1.7;
  font-family: var(--df-font-serif);
}

@media (min-width: 640px) {
  :global(.main-content:has(> .dojo-view)) { padding: 24px; }
  .options { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .option { font-size: 14px; line-height: 20px; }
}
@media (min-width: 1024px) {
  .sink-panel { padding: 20px; }
  .technique-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 639px) {
  .quiz-head { flex-direction: column; align-items: stretch; }
  .quiz-icon { width: 24px; }
  .quiz-controls { display: flex; flex: none; flex-wrap: wrap; justify-content: flex-start; }
  .quiz-stats { flex-wrap: wrap; gap: 5px; }
  .progress-pill, .streak-pill { padding-inline: 6px; }
  .sink-tabs { flex-direction: column; gap: 4px; padding: 10px 10px 0; }
  .sink-tabs button { width: 100%; border-radius: 10px 10px 0 0; }
  .sink-panel { padding: 14px; }
  .record-item { padding: 12px; }
  .record-actions { width: 100%; }
  .record-toggle, .record-retry { flex: 1 1 auto; justify-content: center; }
}
@media (max-width: 374px) {
  .quiz-head { align-items: flex-start; flex-direction: column; }
  .quiz-controls { display: flex; }
}
@media (prefers-reduced-motion: reduce) {
  .elo-burst, .timer.urgent .timer-arc { animation: none; }
  .timer-arc { transition: none; }
  .option, .technique-card, .quiz-dot { transition: none; }
  .option:enabled:hover, .technique-card:hover, .quiz-dot:hover { transform: none; }
}

/* 暗夜模式：分页与题号激活态使用炭墨，避免近白块。 */
:global(:root[data-theme='dark']) .record-pagination button.active {
  border-color: #5a534d;
  color: var(--df-ink);
  background: #2c2925;
}
:global(:root[data-theme='dark']) .quiz-dot[aria-current='true'] {
  border-color: var(--df-ink);
  color: var(--df-ink);
  background: #2c2925;
  box-shadow: 0 0 0 1px #5a534d;
}
</style>
