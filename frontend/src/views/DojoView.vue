<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId } from 'vue'
import ArenaIcon from '../components/debate/ArenaIcon.vue'
import type { ApiClient } from '../api/client'

defineProps<{ client?: ApiClient }>()

type DojoQuestion = {
  prompt: string
  quote: string
  hint: string
  options: string[]
  answer: number
  explanation: string
}

type Technique = {
  stage: string
  name: string
  description: string
  example: string
}

const questions: DojoQuestion[] = [
  {
    prompt: '找出这段发言中的主要逻辑漏洞。',
    quote: '“对方辩友说 AI 会削弱学生的独立思考能力，那按照你的逻辑，我们干脆把电脑、字典和图书馆全都烧掉，大家回到山洞里钻木取火好了！”',
    hint: '先检查对方是否把原本有限的主张扩大成一个更极端的版本。',
    options: [
      'A. 稻草人谬误（歪曲并极端化对方立场）',
      'B. 诉诸权威谬误',
      'C. 循环论证',
      'D. 幸存者偏差',
    ],
    answer: 0,
    explanation: '这段话把“AI 可能削弱独立思考”扩大成“所有工具都应被烧掉”，再攻击这个极端版本，属于稻草人谬误。',
  },
  {
    prompt: '下面的回应主要跳过了哪一步论证？',
    quote: '“这项规定去年实施后，成绩提高了，所以成绩提高一定是规定带来的。”',
    hint: '留意时间先后能否单独证明因果关系。',
    options: [
      'A. 诉诸无知',
      'B. 把相关关系当成因果关系',
      'C. 错误类比',
      'D. 诉诸情感',
    ],
    answer: 1,
    explanation: '成绩提高与规定实施同时出现，只能说明二者相关，不能排除其他变化带来的影响。',
  },
  {
    prompt: '这句反驳把讨论对象偷换成了什么？',
    quote: '“你主张应该减少无效会议，看来你就是反对团队协作。”',
    hint: '把原句拆成主张范围和被攻击的版本。',
    options: [
      'A. 偷换论题',
      'B. 循环论证',
      'C. 诉诸传统',
      'D. 滑坡谬误',
    ],
    answer: 0,
    explanation: '原主张只针对无效会议，回应却把它偷换成反对一切团队协作，讨论对象已经发生变化。',
  },
  {
    prompt: '哪一项最能指出这段论证的问题？',
    quote: '“这家店有一位优秀员工，所以这家店的每位员工都优秀。”',
    hint: '从个别成员推到整体时，需要额外证据支持。',
    options: [
      'A. 合成谬误',
      'B. 诉诸权威谬误',
      'C. 伪两难',
      'D. 人身攻击',
    ],
    answer: 0,
    explanation: '把一个成员的特征直接推广到整体，是从个别到整体的合成谬误。',
  },
  {
    prompt: '这段说法制造了哪一种不必要的选择？',
    quote: '“你要么完全接受这套方案，要么就是根本不关心结果。”',
    hint: '检查是否存在被省略的中间方案。',
    options: [
      'A. 伪两难',
      'B. 稻草人谬误',
      'C. 轻率概括',
      'D. 诉诸怜悯',
    ],
    answer: 0,
    explanation: '方案可以被部分接受、修改或继续比较，这句话把复杂选择压缩成两个极端选项，构成伪两难。',
  },
  {
    prompt: '回应中的证据为何不足以支持结论？',
    quote: '“我认识的三位同学都喜欢这款产品，所以全校学生肯定都会喜欢。”',
    hint: '样本数量和代表性是否足够支撑整体结论？',
    options: [
      'A. 轻率概括',
      'B. 循环论证',
      'C. 诉诸传统',
      'D. 关联谬误',
    ],
    answer: 0,
    explanation: '只有三个熟人样本，数量和抽样方式都不足以代表全校学生，因此结论属于轻率概括。',
  },
]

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

const questionIndex = ref(0)
const selectedOption = ref<number | null>(null)
const answered = ref(false)
const correctCount = ref(0)
const streak = ref(0)
const sessionReward = ref(0)
const questionSeconds = 30
const timeLeft = ref(questionSeconds)
const sparklesId = useId()
let timerId: ReturnType<typeof setInterval> | undefined

const currentQuestion = computed(() => questions[questionIndex.value]!)
const isCorrect = computed(() => selectedOption.value === currentQuestion.value.answer)
const allAnswered = computed(() => questionIndex.value >= questions.length - 1 && answered.value)

function resetTimer() {
  timeLeft.value = questionSeconds
}

function selectOption(index: number) {
  if (answered.value) return
  selectedOption.value = index
  answered.value = true
  if (index === currentQuestion.value.answer) {
    correctCount.value += 1
    streak.value += 1
    sessionReward.value += 5
  } else {
    streak.value = 0
  }
}

function nextQuestion() {
  if (!answered.value || allAnswered.value) return
  questionIndex.value += 1
  selectedOption.value = null
  answered.value = false
  resetTimer()
}

onMounted(() => {
  timerId = setInterval(() => {
    if (timeLeft.value > 0) timeLeft.value -= 1
  }, 1000)
})

onUnmounted(() => {
  if (timerId) clearInterval(timerId)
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

    <div class="dojo-layout">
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
            <button class="ai-button history-button" type="button" disabled>
              <svg class="dojo-icon" width="14" height="14" aria-hidden="true"><use :href="`#${sparklesId}`" /></svg>
              AI 按历史对局出题 <small>待接入</small>
            </button>
            <div class="quiz-stats">
              <span class="progress-pill">进度 <span id="dojoProgress">{{ questionIndex + 1 }}/{{ questions.length }}</span></span>
              <span class="streak-pill">连胜 <span id="dojoStreak">{{ streak }}</span></span>
              <span class="timer" :class="{ urgent: timeLeft <= 5 }" role="timer" :aria-label="`剩余 ${timeLeft} 秒`">
                <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
                  <circle class="timer-track" cx="16" cy="16" r="14" />
                  <circle class="timer-arc" cx="16" cy="16" r="14" :pathLength="questionSeconds"
                    :stroke-dasharray="questionSeconds" :stroke-dashoffset="questionSeconds - timeLeft" transform="rotate(-90 16 16)" />
                </svg>
                <span aria-hidden="true">{{ timeLeft }}</span>
              </span>
            </div>
          </div>
        </div>

        <div id="dojoQuizCard" class="quiz-body">
          <div class="quote" :title="currentQuestion.hint">
            <div class="quote-meta">
              <span>内置题库 · 辩词摘录</span>
              <span>答对 {{ correctCount }}/{{ questions.length }} · 本地奖励 +{{ sessionReward }}</span>
            </div>
            <p>{{ currentQuestion.quote }}</p>
          </div>

          <div class="options" role="group" :aria-label="currentQuestion.prompt" :aria-description="currentQuestion.hint">
            <button
              v-for="(option, index) in currentQuestion.options"
              :key="option"
              class="option"
              :class="{
                correct: answered && index === currentQuestion.answer,
                incorrect: answered && index === selectedOption && index !== currentQuestion.answer,
              }"
              type="button"
              :disabled="answered"
              :aria-pressed="selectedOption === index"
              @click="selectOption(index)"
            >
              {{ option }}
            </button>
          </div>

          <div v-if="answered" class="answer-feedback" :class="{ correct: isCorrect, incorrect: !isCorrect }">
            <div role="status">
              <strong>{{ isCorrect ? '回答正确！+5 本地奖励' : '未命中，看看逻辑解析：' }}</strong>
              <p>{{ currentQuestion.explanation }}</p>
              <p v-if="allAnswered">本轮练习完成。答对 {{ correctCount }}/{{ questions.length }} 题，累计本地奖励 +{{ sessionReward }}。</p>
            </div>
            <div v-if="!allAnswered" class="feedback-actions">
              <button class="primary-button" type="button" @click="nextQuestion">下一题 →</button>
            </div>
          </div>
        </div>
      </section>

      <section class="dojo-card techniques-card" aria-labelledby="techniques-title">
        <div class="techniques-head">
          <div>
            <h2 id="techniques-title">
              <svg class="dojo-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
              </svg>
              核心技法库 · 历史实战联动
            </h2>
            <p id="technique-api-note">历史辩词与 AI 技法总结待接入</p>
          </div>
          <button class="ai-button playbook-button" type="button" disabled aria-describedby="technique-api-note">
            <svg class="dojo-icon" width="14" height="14" aria-hidden="true"><use :href="`#${sparklesId}`" /></svg>
            AI 总结我的薄弱技法
          </button>
        </div>

        <div id="playbookList" class="technique-list">
          <details v-for="(technique, index) in techniques" :key="technique.name" class="technique" :open="index === 0">
            <summary>
              <span class="technique-label"><span class="technique-stage">{{ technique.stage }}</span>{{ technique.name }}</span>
              <ArenaIcon name="chevron-down" :size="16" class="details-chevron" />
            </summary>
            <div class="technique-body">
              <p>{{ technique.description }}</p>
              <blockquote>{{ technique.example }}</blockquote>
            </div>
          </details>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
:global(.main-content:has(> .dojo-view)) { padding: 16px; }
.dojo-view, .dojo-card, .quiz-body, .technique-list { display: grid; min-width: 0; }
.dojo-view { gap: 24px; }
.icon-defs { position: absolute; }
.dojo-icon {
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
h1, h2, p, blockquote { margin: 0; }
.page-head h1 { color: var(--df-ink); font: 700 24px/32px var(--df-font-serif); }
.page-head p {
  margin-top: 4px;
  color: var(--df-stone-500);
  font-size: 14px;
  line-height: 20px;
}
.dojo-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}
.dojo-card {
  padding: 20px;
  border: 1px solid var(--df-stone-200);
  border-radius: 16px;
  background: var(--df-surface);
  box-shadow: var(--df-shadow-sm);
}
.quiz-card, .quiz-body { gap: 16px; }
.quiz-head, .quiz-heading, .quiz-controls, .quiz-stats, .techniques-head { display: flex; align-items: center; gap: 8px; }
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
.quiz-heading h2, .techniques-head h2 { color: var(--df-ink); font: 700 14px/20px var(--df-font-body); }
.quiz-heading p, .techniques-head p { color: var(--df-stone-500); font-size: 12px; line-height: 16px; }
.quiz-controls {
  flex-wrap: wrap;
  font-size: 12px;
  line-height: 16px;
  font-weight: 600;
}
.ai-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 1px solid;
  border-radius: 8px;
  font-size: 12px;
  line-height: 16px;
  font-weight: 600;
  white-space: nowrap;
  cursor: not-allowed;
}
.ai-button small { font-size: 10px; font-weight: 400; }
.history-button { color: var(--df-pro); background: var(--df-pro-light); border-color: var(--df-red-200); }
.progress-pill, .streak-pill { padding: 4px 10px; border-radius: 8px; white-space: nowrap; }
.progress-pill { color: var(--df-stone-700); background: var(--df-stone-100); }
.streak-pill { color: var(--df-jade); background: var(--df-jade-light); }
.timer {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  color: var(--df-pro);
  font: 600 11px/1 var(--df-font-mono);
}
.timer > * { grid-area: 1 / 1; }
.timer circle { fill: none; stroke-width: 2; }
.timer-track { stroke: var(--df-red-200); }
.timer-arc { stroke: currentColor; }
.timer.urgent { background: var(--df-pro-light); border-radius: 50%; }
.quote {
  padding: 16px;
  border: 1px solid var(--df-stone-200);
  border-radius: 12px;
  background: var(--df-paper);
}
.quote-meta {
  display: flex;
  justify-content: space-between;
  gap: 2px 8px;
  flex-wrap: wrap;
  margin-bottom: 6px;
  color: var(--df-stone-500);
  font-size: 11px;
  line-height: 1.5;
  font-weight: 600;
}
.quote p { color: var(--df-ink); font: 400 16px/1.625 var(--df-font-serif); }
.options { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.option {
  padding: 12px 14px;
  border: 1px solid var(--df-stone-200);
  border-radius: 12px;
  color: var(--df-ink);
  background: var(--df-surface);
  font-size: 12px;
  line-height: 16px;
  text-align: left;
  transition: border-color .15s, background-color .15s, color .15s;
}
.option:enabled:hover { border-color: var(--df-ink); }
.option:disabled { cursor: default; }
.option:disabled:not(.correct, .incorrect) { border-color: var(--df-stone-100); color: var(--df-stone-400); background: var(--df-stone-50); }
.option.correct {
  border-color: var(--df-jade);
  color: var(--df-jade);
  background: var(--df-jade-light);
  font-weight: 600;
}
.option.incorrect { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.answer-feedback {
  padding: 14px;
  border: 1px solid var(--df-teal-200);
  border-radius: 12px;
  color: var(--df-teal-900);
  background: var(--df-jade-light);
  font-size: 12px;
  line-height: 1.625;
}
.answer-feedback.incorrect { border-color: var(--df-red-200); color: var(--df-red-900); background: var(--df-pro-light); }
.answer-feedback p, .feedback-actions { margin-top: 8px; }
.feedback-actions { padding-top: 4px; }
.primary-button {
  padding: 6px 16px;
  border: 0;
  border-radius: 8px;
  color: var(--df-surface);
  background: var(--df-ink);
  font-weight: 600;
  line-height: 16px;
}
.primary-button:hover { background: var(--df-stone-800); }
.techniques-card { gap: 14px; }
.techniques-head { flex-wrap: wrap; justify-content: space-between; }
.techniques-head h2 { display: flex; align-items: center; gap: 6px; }
.techniques-head h2 .dojo-icon { color: var(--df-con); }
.techniques-head p { margin-top: 2px; font-size: 11px; line-height: 1.5; }
.playbook-button {
  padding-block: 6px;
  color: var(--df-con);
  background: var(--df-con-light);
  border-color: var(--df-blue-200);
}
.technique-list { gap: 10px; }
.technique {
  border: 1px solid var(--df-stone-200);
  border-radius: 12px;
  background: color-mix(in srgb, var(--df-paper) 50%, transparent);
  transition: background-color .15s;
}
.technique[open] { background: var(--df-surface); }
.technique summary, .technique-label { display: flex; align-items: center; gap: 8px; }
.technique summary {
  justify-content: space-between;
  padding: 12px 14px;
  color: var(--df-ink);
  font-size: 12px;
  line-height: 16px;
  font-weight: 700;
  cursor: pointer;
  list-style: none;
}
.technique summary::-webkit-details-marker { display: none; }
.details-chevron { color: var(--df-stone-400); transition: transform .15s; }
.technique[open] .details-chevron { transform: rotate(180deg); }
.technique-stage {
  flex: none;
  padding: 2px 8px;
  border-radius: 4px;
  color: var(--df-con);
  background: var(--df-con-light);
  font-size: 10px;
  line-height: 15px;
  font-weight: 600;
}
.technique-body {
  display: grid;
  gap: 8px;
  padding: 4px 14px 14px;
  border-top: 1px solid var(--df-stone-100);
  color: var(--df-stone-600);
  font-size: 12px;
  line-height: 1.625;
}
.technique blockquote {
  padding: 10px;
  border: 1px solid color-mix(in srgb, var(--df-stone-200) 80%, transparent);
  border-radius: 8px;
  color: var(--df-ink);
  background: var(--df-stone-50);
  font-family: var(--df-font-serif);
}

@media (min-width: 640px) {
  :global(.main-content:has(> .dojo-view)) { padding: 24px; }
  .options { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .option { font-size: 14px; line-height: 20px; }
}
@media (min-width: 1024px) {
  .dojo-layout { grid-template-columns: repeat(12, minmax(0, 1fr)); }
  .quiz-card { grid-column: span 7; }
  .techniques-card { grid-column: span 5; }
}
@media (max-width: 639px) {
  .quiz-icon { width: 24px; }
  .quiz-controls { display: grid; flex: none; justify-items: end; }
  .quiz-stats { gap: 4px; }
  .progress-pill, .streak-pill { padding-inline: 6px; }
}
@media (max-width: 374px) {
  .quiz-head { align-items: flex-start; flex-direction: column; }
  .quiz-controls { display: flex; }
}
</style>
