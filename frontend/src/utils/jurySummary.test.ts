import { describe, expect, it } from 'vitest'
import { parseJudgeCommentary } from './jurySummary'

describe('parseJudgeCommentary', () => {
  it('把连续评审正文拆为最终判断、正方要点、反方要点与核心争点，并保留完整原文', () => {
    const raw = '正方立论以信息不完全拆解反方前提，确立先广后专判准。反方修补立场为可检验的主攻方向，但回避多早标准。双方论据均以经验举例为主，核心争点聚焦在试错成本与机会成本的权衡。综合判正方略优。'
    const parsed = parseJudgeCommentary(raw)

    expect(parsed.verdict).toBe('综合判正方略优。')
    expect(parsed.highlights.map(item => item.key)).toEqual(['pro', 'con', 'clash'])
    expect(parsed.highlights[0]?.label).toBe('正方要点')
    expect(parsed.highlights[0]?.text).toContain('正方立论')
    expect(parsed.highlights[1]?.label).toBe('反方要点')
    expect(parsed.highlights[1]?.text).toContain('反方修补立场')
    expect(parsed.highlights[2]?.label).toBe('核心争点')
    expect(parsed.highlights[2]?.text).toContain('双方论据')
    expect(parsed.fullText).toBe(raw)
    expect(parsed.hasDetail).toBe(true)
  })

  it('在分号切换主语时也能识别正反方要点与最终判断', () => {
    const raw = '正方以先广后专为轴追问多早算早，核心攻防命中要害；反方提出门槛效应有力，但误读正方探索为浅尝辄止。正方在前提拆解与反击精准度上更胜一筹。'
    const parsed = parseJudgeCommentary(raw)

    expect(parsed.verdict).toBe('正方在前提拆解与反击精准度上更胜一筹。')
    expect(parsed.highlights.map(item => item.key)).toEqual(['pro', 'con'])
  })

  it('极短单句评语直接作为结论展示，不强行生成冗余展开按钮', () => {
    const parsed = parseJudgeCommentary('本地演示评语：我方立论结构清晰。')
    expect(parsed.verdict).toBe('本地演示评语：我方立论结构清晰。')
    expect(parsed.highlights).toEqual([])
    expect(parsed.hasDetail).toBe(false)
  })
})
