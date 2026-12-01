/**
 * A deliberately small Markdown subset for debate text and coach hints.
 *
 * The parser only returns data. It never emits HTML, so callers can render the
 * result with Vue text interpolation and avoid v-html entirely.
 */

export interface MarkdownInlineToken {
  text: string
  bold?: boolean
  italic?: boolean
  code?: boolean
}

export type MarkdownBlock =
  | { type: 'paragraph'; lines: string[] }
  | { type: 'unordered-list'; items: string[] }
  | { type: 'ordered-list'; items: string[]; start: number }

interface InlineStyle {
  bold?: boolean
  italic?: boolean
  code?: boolean
}

function sameStyle(left: MarkdownInlineToken, right: MarkdownInlineToken) {
  return Boolean(left.bold) === Boolean(right.bold)
    && Boolean(left.italic) === Boolean(right.italic)
    && Boolean(left.code) === Boolean(right.code)
}

function plainToken(text: string, style: InlineStyle): MarkdownInlineToken {
  return {
    text,
    ...(style.bold ? { bold: true } : {}),
    ...(style.italic ? { italic: true } : {}),
    ...(style.code ? { code: true } : {}),
  }
}

/**
 * Parse inline **bold**, *italic* and `code`.
 *
 * Unmatched markers are kept as literal text. Text inside backticks is never
 * interpreted again, so `**literal**` stays literal inside inline code.
 */
export function parseInlineMarkdown(source: string): MarkdownInlineToken[] {
  const tokens: MarkdownInlineToken[] = []

  function push(text: string, style: InlineStyle) {
    if (!text) return
    const token = plainToken(text, style)
    const previous = tokens.at(-1)
    if (previous && sameStyle(previous, token)) {
      previous.text += token.text
      return
    }
    tokens.push(token)
  }

  function scan(text: string, style: InlineStyle) {
    if (!text) return
    if (style.code) {
      push(text, style)
      return
    }
    let cursor = 0
    let literal = ''
    const flush = () => {
      if (literal) {
        push(literal, style)
        literal = ''
      }
    }
    while (cursor < text.length) {
      if (text[cursor] === '`') {
        const end = text.indexOf('`', cursor + 1)
        if (end > cursor + 1) {
          flush()
          scan(text.slice(cursor + 1, end), { ...style, code: true })
          cursor = end + 1
          continue
        }
      }
      if (text.startsWith('**', cursor)) {
        const end = text.indexOf('**', cursor + 2)
        if (end > cursor + 2) {
          flush()
          scan(text.slice(cursor + 2, end), { ...style, bold: true })
          cursor = end + 2
          continue
        }
      }
      if (text[cursor] === '*') {
        const end = text.indexOf('*', cursor + 1)
        if (end > cursor + 1) {
          flush()
          scan(text.slice(cursor + 1, end), { ...style, italic: true })
          cursor = end + 1
          continue
        }
      }
      literal += text[cursor]
      cursor++
    }
    flush()
  }

  scan(source.replace(/\r\n?/g, '\n'), {})
  return tokens
}

/**
 * Split Markdown into paragraphs and simple ordered/unordered lists.
 *
 * Consecutive non-empty lines stay in one paragraph; their newlines are kept so
 * streaming replies and line-broken debate text render exactly as written.
 */
export function parseMarkdownBlocks(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []
  let paragraph: string[] = []
  let list: { type: 'unordered-list' | 'ordered-list'; items: string[]; start: number } | null = null

  const flushParagraph = () => {
    if (!paragraph.length) return
    blocks.push({ type: 'paragraph', lines: [...paragraph] })
    paragraph = []
  }
  const flushList = () => {
    if (!list) return
    blocks.push(list.type === 'ordered-list'
      ? { type: 'ordered-list', items: [...list.items], start: list.start }
      : { type: 'unordered-list', items: [...list.items] })
    list = null
  }
  const flush = () => {
    flushParagraph()
    flushList()
  }

  for (const line of lines) {
    if (!line.trim()) {
      flush()
      continue
    }
    const unordered = /^\s{0,3}[-*+]\s+(.+)$/.exec(line)
    const ordered = /^\s{0,3}(\d+)[.)]\s+(.+)$/.exec(line)
    if (unordered) {
      flushParagraph()
      if (list?.type !== 'unordered-list') {
        flushList()
        list = { type: 'unordered-list', items: [], start: 1 }
      }
      list.items.push(unordered[1]!)
      continue
    }
    if (ordered) {
      flushParagraph()
      if (list?.type !== 'ordered-list') {
        flushList()
        list = { type: 'ordered-list', items: [], start: Number(ordered[1]) }
      }
      list.items.push(ordered[2]!)
      continue
    }
    if (list && /^\s{2,}\S/.test(line)) {
      list.items[list.items.length - 1] = `${list.items.at(-1)}\n${line.trim()}`
      continue
    }
    flushList()
    paragraph.push(line)
  }
  flush()
  return blocks
}

