<script setup lang="ts">
import { computed } from 'vue'
import type { DebateDetail, SummaryStatus } from '../../types/api'
import type { Verdict } from '../../api/jury'
import type { ReportAnnotation, ReportAnnotationCategory } from './ReportAnnotationText.vue'
import { createIssueCardPreviewMock } from '../../preview/issueCard/mockIssueCard'
import ReportView from '../../views/ReportView.vue'

const props = defineProps<{ canSwitch?: boolean }>()
const emit = defineEmits<{ 'switch-source': [] }>()
const { messages } = createIssueCardPreviewMock()

function range(content: string, quote: string) {
  const points = [...content]
  const needle = [...quote]
  let found = -1
  for (let index = 0; index + needle.length <= points.length; index++) {
    if (needle.every((char, offset) => points[index + offset] === char)) {
      if (found !== -1) return null
      found = index
    }
  }
  return found === -1 ? null : { start: found, end: found + needle.length }
}

const annotationFixtures: Array<{
  messageId: string
  category: ReportAnnotationCategory
  label: string
  quote: string
  reason: string
  improvement: string
}> = [
  {
    messageId: '101',
    category: 'strength',
    label: '论证有效',
    quote: '评价标准应当可检验',
    reason: '你先把公平问题转成双方都能核对的条件，避免停留在抽象立场。',
    improvement: '再补一句怎样算「通过检验」，让标准从一开始就能落地。',
  },
  {
    messageId: '103',
    category: 'evidence',
    label: '论据补强',
    quote: '抽样的范围可以先说明',
    reason: '你给出了可操作的补充方向，但还没有说明谁核定范围。',
    improvement: '加入一个具体抽样场景，并说明范围由双方如何确认。',
  },
  {
    messageId: '104',
    category: 'ai_weakness',
    label: '敌方破绽',
    quote: '可检验不等于可量化',
    reason: 'AI 把「可检验」偷换成了「可量化」，这一步假设没有被证明。',
    improvement: '直接追问：是否存在不量化但仍然可以检验的标准？',
  },
  {
    messageId: '105',
    category: 'fallacy',
    label: '我方漏洞',
    quote: '口径可以由双方在赛前约定',
    reason: '你把「可以约定」直接当成「一定约定成功」，中间少了兜底规则。',
    improvement: '补上约定失败时怎么办，例如由第三方按公开规则裁定。',
  },
  {
    messageId: '106',
    category: 'ai_threat',
    label: '敌方杀招',
    quote: '约定口径不等于约定权重',
    reason: 'AI 切开了口径与权重，提醒你：同一口径仍可能得出不同排序。',
    improvement: '在结辩前主动说明权重来源，并把争议收束到可比较的一两项。',
  },
]

const annotations = computed<Record<string, ReportAnnotation[]>>(() => {
  const grouped: Record<string, ReportAnnotation[]> = {}
  for (const fixture of annotationFixtures) {
    const message = messages.find(item => item.id === fixture.messageId)
    if (!message) continue
    const found = range(message.content, fixture.quote)
    const note: ReportAnnotation = {
      id: `showcase-${fixture.messageId}-${fixture.category}`,
      message_id: fixture.messageId,
      category: fixture.category,
      label: fixture.label,
      quote: fixture.quote,
      start_cp: found?.start ?? null,
      end_cp: found?.end ?? null,
      reason: fixture.reason,
      improvement: fixture.improvement,
    }
    grouped[fixture.messageId] = [...(grouped[fixture.messageId] ?? []), note]
  }
  return grouped
})

const summary: SummaryStatus = {
  status: 'completed',
  attempt_version: 1,
  schema_version: 1,
  content: {
    strengths: [
      { round_no: 1, point: '把公平转成可检验条件', reason: '首轮就建立了双方可以共同核对的标准。' },
      { round_no: 4, point: '结辩收束清楚', reason: '最后把争议收回到权重来源和验证时点。' },
    ],
    issues: [
      { round_no: 3, point: '约定可行性缺少兜底', reason: '从「可以约定」跳到「必然约定成功」，中间少了失败处理。' },
      { round_no: 2, point: '抽样范围说明偏泛', reason: '提出了方向，但没有给核定主体和具体场景。' },
    ],
    suggestions: [
      { round_no: 3, action: '提前补兜底规则', example: '约定失败时，由双方共同认可的公开规则裁定。' },
      { round_no: 4, action: '主动回应权重差异', example: '说明权重从哪里来，并只保留最关键的一两项分歧。' },
    ],
  },
}

const verdict: Verdict = {
  status: 'completed',
  elo_delta: 24,
  score: {
    user: [88, 82, 91, 89, 86],
    assistant: [89, 86, 82, 80, 78],
    user_total: 87.2,
    assistant_total: 83,
    outcome: 'win',
    source: 'ai',
  },
  seats: [
    {
      id: 'showcase-seat-1',
      judge_id: 'showcase-logic',
      judge_name: '逻辑主审',
      model_id: 'demo-logic',
      model_alias: '演示裁判',
      status: 'completed',
      source: 'local',
      user: [90, 82, 92, 88, 84],
      assistant: [88, 85, 83, 80, 78],
      reason: '我方在立论阶段先定义了「可检验」的门槛，攻辩时又持续围绕同一门槛回应，论证线更连贯。',
    },
    {
      id: 'showcase-seat-2',
      judge_id: 'showcase-evidence',
      judge_name: '证据裁判',
      model_id: 'demo-evidence',
      model_alias: '演示裁判',
      status: 'completed',
      source: 'local',
      user: [82, 78, 85, 83, 80],
      assistant: [88, 86, 84, 82, 80],
      reason: 'AI 在证据使用上更具体，但我方对抽样范围和成本的追问更贴近本场核心争点。',
    },
    {
      id: 'showcase-seat-3',
      judge_id: 'showcase-value',
      judge_name: '价值裁判',
      model_id: 'demo-value',
      model_alias: '演示裁判',
      status: 'completed',
      source: 'local',
      user: [89, 84, 93, 92, 90],
      assistant: [88, 84, 82, 81, 80],
      reason: '结辩把公平从抽象口号拉回到可操作的验证程序，价值落点清楚，也保留了对方合理担忧。',
    },
  ],
}

const turns = [0, 1, 2, 3].map(index => {
  const pair = messages.slice(index * 2, index * 2 + 2)
  return {
    id: `showcase-turn-${index + 1}`,
    round_no: index + 1,
    client_request_id: `00000000-0000-4000-8000-00000000000${index + 1}`,
    status: 'completed' as const,
    attempt_version: 1,
    error_code: null,
    messages: pair.map(message => ({ ...message, created_at: `2026-11-20T0${index + 1}:00:00Z` })),
  }
})

const detail: DebateDetail = {
  debate: {
    id: 'showcase',
    topic: { id: null, title: '如何判断一项评价标准公平？', description: '示例辩题' },
    user_stance: 'pro',
    ai_stance: 'con',
    mode: 'standard_4',
    ai_style: 'logical',
    total_rounds: 4,
    status: 'completed',
    completed_rounds: 4,
    created_at: '2026-11-20T00:00:00Z',
    updated_at: '2026-11-20T04:00:00Z',
  },
  turns,
  summary_status: summary,
}

function switchSource() {
  if (props.canSwitch !== false) emit('switch-source')
}
</script>

<template>
  <section class="showcase" aria-label="完整复盘示例">
    <ReportView
      :detail="detail"
      :summary="summary"
      :annotations="annotations"
      :verdict="verdict"
      :preview-verdict="verdict"
      source="showcase"
      preview
      :can-switch="canSwitch !== false"
      @switch-source="switchSource"
    />
  </section>
</template>

<style scoped>
.showcase { display: block; min-width: 0; }
</style>
