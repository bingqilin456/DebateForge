import { describe, expect, it } from 'vitest'
import { parseInlineMarkdown, parseMarkdownBlocks } from './markdown'

describe('safe Markdown parser', () => {
  it('解析加粗、斜体与行内代码，未闭合标记保留原文', () => {
    expect(parseInlineMarkdown('先 **核对证据**，再 *限定范围*，最后看 `start_cp`。')).toEqual([
      { text: '先 ' },
      { text: '核对证据', bold: true },
      { text: '，再 ' },
      { text: '限定范围', italic: true },
      { text: '，最后看 ' },
      { text: 'start_cp', code: true },
      { text: '。' },
    ])
    expect(parseInlineMarkdown('未闭合 **加粗')).toEqual([{ text: '未闭合 **加粗' }])
  })

  it('行内代码内不再次解析 Markdown 标记', () => {
    expect(parseInlineMarkdown('`**原样**`')).toEqual([{ text: '**原样**', code: true }])
  })

  it('切分段落、无序列表与有序列表，并保留段内换行', () => {
    const blocks = parseMarkdownBlocks('第一行\n第二行\n\n- **亮点**：定义清楚\n- 证据可核验\n\n3. 先定义\n4. 再比较')
    expect(blocks).toEqual([
      { type: 'paragraph', lines: ['第一行', '第二行'] },
      { type: 'unordered-list', items: ['**亮点**：定义清楚', '证据可核验'] },
      { type: 'ordered-list', items: ['先定义', '再比较'], start: 3 },
    ])
  })

  it('不把乘号、负号或普通星号误判为列表', () => {
    expect(parseMarkdownBlocks('a * b\n- 不是列表')).toEqual([
      { type: 'paragraph', lines: ['a * b'] },
      { type: 'unordered-list', items: ['不是列表'] },
    ])
  })
})

