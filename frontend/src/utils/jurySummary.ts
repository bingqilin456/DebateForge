export type JudgeHighlightTone = 'pro' | 'con' | 'clash'

export interface JudgeHighlight {
  key: JudgeHighlightTone
  label: string
  text: string
}

export interface ParsedJudgeCommentary {
  verdict: string
  highlights: JudgeHighlight[]
  fullText: string
  hasDetail: boolean
}

const VERDICT_RE = /(?:综合|总体|整体|综上|最终|判定|判正方|判反方|判我方|判\s*AI|更胜一筹|略优|略胜|胜出|占优|平局)/
const SUBJECT_SHIFT_RE = /^(?:正方|反方|我方|AI\s*对手|AI|双方|综合|总体|整体|综上|最终)/
const CLASH_RE = /(?:双方|核心争点|争点|交锋|核心争议|争议|前提|边界|判准|追问|分歧|价值层面)/

function splitClauses(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim()
  if (!normalized) return []
  const sentences = normalized
    .split(/(?<=[。！？!?])\s*/)
    .map(part => part.trim())
    .filter(Boolean)

  const clauses: string[] = []
  for (const sentence of sentences) {
    const pieces = sentence.split(/(?<=[；;])\s*/)
    let current = ''
    for (const piece of pieces) {
      const trimmed = piece.trim()
      if (!trimmed) continue
      if (current && SUBJECT_SHIFT_RE.test(trimmed)) {
        clauses.push(current)
        current = trimmed
      } else {
        current = current ? `${current}${trimmed}` : trimmed
      }
    }
    if (current) clauses.push(current)
  }
  return clauses
}

function compactText(text: string, maxChars: number): { value: string; truncated: boolean } {
  const cleaned = text.replace(/[；;]+$/, '。').trim()
  const points = [...cleaned]
  if (points.length <= maxChars) return { value: cleaned, truncated: false }
  return { value: `${points.slice(0, maxChars).join('')}…`, truncated: true }
}

/**
 * 将裁判连续长评语按语义整理为「最终判断 + 关键要点（正方 / 反方 / 核心争点）」，
 * 仅做只读切分与摘要，不改写原意；完整原文始终保留给展开详情。
 */
export function parseJudgeCommentary(reason: string): ParsedJudgeCommentary {
  const fullText = reason.trim()
  if (!fullText) {
    return { verdict: '', highlights: [], fullText: '', hasDetail: false }
  }

  const clauses = splitClauses(fullText)
  if (clauses.length <= 1) {
    const brief = compactText(fullText, 72)
    return {
      verdict: brief.value,
      highlights: [],
      fullText,
      hasDetail: brief.truncated,
    }
  }

  // 优先从末尾定位“最终判断”句；未命中时以末句作为结论。
  let verdictIndex = -1
  for (let i = clauses.length - 1; i >= 0; i--) {
    if (VERDICT_RE.test(clauses[i]!)) {
      verdictIndex = i
      break
    }
  }
  if (verdictIndex === -1) verdictIndex = clauses.length - 1

  const rawVerdict = clauses[verdictIndex]!
  const remaining = clauses.filter((_, index) => index !== verdictIndex)

  let proClause = ''
  let conClause = ''
  let clashClause = ''

  for (const clause of remaining) {
    if (!clashClause && /^双方/.test(clause)) {
      clashClause = clause
      continue
    }
    if (!proClause && (/^(?:正方|我方)/.test(clause) || (clause.includes('正方') && !/^反方/.test(clause)))) {
      proClause = clause
      continue
    }
    if (!conClause && (/^(?:反方|AI)/.test(clause) || (clause.includes('反方') && !/^正方/.test(clause)))) {
      conClause = clause
      continue
    }
    if (!clashClause && CLASH_RE.test(clause)) {
      clashClause = clause
    }
  }

  const highlights: JudgeHighlight[] = []
  let anyTruncated = false
  let usedCount = 1 // verdict clause

  const pushHighlight = (key: JudgeHighlightTone, label: string, clause: string) => {
    if (!clause) return
    const brief = compactText(clause, 58)
    if (brief.truncated) anyTruncated = true
    usedCount++
    highlights.push({ key, label, text: brief.value })
  }

  pushHighlight('pro', '正方要点', proClause)
  pushHighlight('con', '反方要点', conClause)
  pushHighlight('clash', '核心争点', clashClause)

  const verdictBrief = compactText(rawVerdict, 68)
  if (verdictBrief.truncated) anyTruncated = true

  return {
    verdict: verdictBrief.value,
    highlights,
    fullText,
    hasDetail: anyTruncated || usedCount < clauses.length || [...fullText].length > 80,
  }
}
