import type { ShowcaseData } from '../preview/showcase/showcaseDebate'
import type { SummaryStatus } from '../types/api'
import type { Verdict } from '../api/jury'
import type { ReportAnnotation } from '../components/debate/ReportAnnotationText.vue'
import { formatDebateCopy } from '../utils/debateCopy'

function formatSummary(summary: SummaryStatus, stance: 'pro' | 'con'): SummaryStatus {
  if (summary.status !== 'completed') return summary
  const copy = (value: string) => formatDebateCopy(value, stance)
  return {
    ...summary,
    content: {
      strengths: summary.content.strengths.map(item => ({ ...item, point: copy(item.point), reason: copy(item.reason) })),
      issues: summary.content.issues.map(item => ({ ...item, point: copy(item.point), reason: copy(item.reason) })),
      suggestions: summary.content.suggestions.map(item => ({
        ...item,
        action: copy(item.action),
        example: copy(item.example),
      })),
    },
  }
}

function formatVerdict(verdict: Verdict, stance: 'pro' | 'con'): Verdict {
  return {
    ...verdict,
    seats: verdict.seats.map(seat => ({
      ...seat,
      reason: seat.reason ? formatDebateCopy(seat.reason, stance) : seat.reason,
    })),
  }
}

function formatAnnotations(
  annotations: Record<string, ReportAnnotation[]>,
  stance: 'pro' | 'con',
): Record<string, ReportAnnotation[]> {
  return Object.fromEntries(Object.entries(annotations).map(([messageId, items]) => [
    messageId,
    items.map(item => ({
      ...item,
      reason: formatDebateCopy(item.reason, stance),
      improvement: formatDebateCopy(item.improvement, stance),
    })),
  ]))
}

/** 示例数据只清洗评语、摘要与批注诊断，不改写双方原始发言。 */
export function formatShowcaseData(source: ShowcaseData, stance: 'pro' | 'con'): ShowcaseData {
  return {
    ...source,
    detail: {
      ...source.detail,
      summary_status: formatSummary(source.detail.summary_status, stance),
    },
    summary: formatSummary(source.summary, stance),
    annotations: formatAnnotations(source.annotations, stance),
    verdict: formatVerdict(source.verdict, stance),
  }
}
