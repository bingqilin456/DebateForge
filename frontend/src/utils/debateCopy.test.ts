import { describe, expect, it } from 'vitest'
import { formatDebateCopy } from './debateCopy'

describe('formatDebateCopy', () => {
  it('按用户持方替换独立的 user / assistant', () => {
    expect(formatDebateCopy('user 立论更稳，assistant 的反问也有效。', 'pro')).toBe('正方 立论更稳，反方 的反问也有效。')
    expect(formatDebateCopy('user 防守更完整，assistant 进攻更快。', 'con')).toBe('反方 防守更完整，正方 进攻更快。')
  })

  it('兼容大小写，但不误伤 user_stance、username 等单词内部内容', () => {
    const text = 'User 与 Assistant；user_stance、username、assistant_role 保持原样。'
    expect(formatDebateCopy(text, 'pro')).toBe('正方 与 反方；user_stance、username、assistant_role 保持原样。')
  })

  it('空文本与中文相邻角色名都安全处理', () => {
    expect(formatDebateCopy('', 'pro')).toBe('')
    expect(formatDebateCopy('评委认为user更扎实，assistant需补证。', 'pro')).toBe('评委认为正方更扎实，反方需补证。')
  })
})
