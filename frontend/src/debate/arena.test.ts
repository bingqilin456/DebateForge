import { expect, test } from 'vitest'
import { isArenaWorkspace, localFramework, localFrameworks, sampleArguments } from './arena'

test('接受服务端已经完整提交的一轮，拒绝错误来源和超范围气势', () => {
  const round = {
    round_no: 1, pro_percent: 65, source: 'local',
    user_message_id: '94', assistant_message_id: '95', user_point: '先约定标准', assistant_point: '补充成本',
  }
  expect(isArenaWorkspace({ rounds: [round], hints: [{ round_no: 2, text: '准备反例', source: 'ai' }] })).toBe(true)
  expect(isArenaWorkspace({ rounds: [{ ...round, pro_percent: 150 }], hints: [] })).toBe(false)
  expect(isArenaWorkspace({ rounds: [{ ...round, source: 'unknown' }], hints: [] })).toBe(false)
  expect(isArenaWorkspace({ practice: true, rounds: [{ ...round, graph_source: 'ai' }], hints: [] })).toBe(true)
  expect(isArenaWorkspace({ rounds: [{ ...round, graph_source: 'unknown' }], hints: [] })).toBe(false)
})

test('四轮预设辩词篇幅达标且高分稿与漏洞稿完全不同', () => {
  expect(sampleArguments.strong).toHaveLength(4)
  expect(sampleArguments.flawed).toHaveLength(4)
  for (const text of sampleArguments.strong) {
    expect([...text].length).toBeGreaterThanOrEqual(350)
    expect([...text].length).toBeLessThanOrEqual(500)
  }
  for (const text of sampleArguments.flawed) {
    expect([...text].length).toBeGreaterThanOrEqual(300)
    expect([...text].length).toBeLessThanOrEqual(450)
  }
  sampleArguments.strong.forEach((text, index) => {
    expect(text).not.toBe(sampleArguments.flawed[index])
  })
})

test('框架按轮次提供不同结构，且保留可填空部分', () => {
  expect(new Set(localFrameworks).size).toBe(4)
  expect(localFramework).toBe(localFrameworks[0])
  for (const framework of localFrameworks) {
    expect(framework.match(/\[.+?\]/g)?.length ?? 0).toBeGreaterThanOrEqual(3)
  }
})
