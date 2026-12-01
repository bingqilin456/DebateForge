/** 把模型输出里生硬的英文角色名换成当前用户视角的中文持方。 */
export function formatDebateCopy(text: string, userStance: 'pro' | 'con'): string {
  if (!text) return ''
  const userLabel = userStance === 'pro' ? '正方' : '反方'
  const assistantLabel = userStance === 'pro' ? '反方' : '正方'
  return text.replace(/\b(user|assistant)\b/gi, word =>
    word.toLowerCase() === 'user' ? userLabel : assistantLabel,
  )
}
