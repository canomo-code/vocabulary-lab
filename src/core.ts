export const validLabel = (name: string) =>
  /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ()（）·_-]{0,31}$/u.test(name) &&
  ![
    '词性',
    '英文释义',
    'english definition',
    '中文释义',
    '原文例句',
    '原词',
    '文中意思',
    '返回原文',
    'constructor',
    'prototype',
    'tostring',
    'hasownproperty',
  ].includes(name.toLowerCase())
export type Config = {
  fields?: string[]
  mobileTap?: boolean
  quickFields?: string[]
  sources: string[]
  bookFolder?: string
  folder: string
  recursive: boolean
  button: 'float' | 'paragraph'
  showMenu?: boolean
}
function safeFolder(p: string, exists: (p: string) => boolean) {
  return (
    typeof p === 'string' &&
    p.length > 0 &&
    p
      .split('/')
      .every((x) => !!x && x.trim() === x && !x.startsWith('.') && !/[\\:*?"<>|#^[\]]/.test(x)) &&
    exists(p)
  )
}
export function hasSource(c: Config, exists: (p: string) => boolean) {
  return Array.isArray(c.sources) && c.sources.some(s => safeFolder(s, exists))
}
export function valid(c: Config, exists: (p: string) => boolean) {
  return (
    safeFolder(c.folder, exists) &&
    Array.isArray(c.sources) &&
    c.sources.length > 0 &&
    c.sources.every((s) => safeFolder(s, exists) && s !== c.folder && !s.startsWith(c.folder + '/'))
  )
}
export function allowed(c: Config, p: string, exists: (p: string) => boolean) {
  return valid(c, exists) && selectable(c, p, exists)
}
// Selection is read-only. Keep allowed() stricter for every store operation.
export function selectable(c: Config, p: string, exists: (p: string) => boolean) {
  return (
    Array.isArray(c.sources) &&
    typeof c.folder === 'string' &&
    /\.md$/.test(p) &&
    !/(^|\/)\.{1,2}\/|\\|\/\//.test(p) &&
    !p.startsWith(c.folder + '/') &&
    !/(?:^|\/)(?:Backup\/|00_Vocabulary\.md$|VOC-[^/]+\.md$)/i.test(p) &&
    c.sources.some(
      (s) =>
        p.startsWith(s + '/') &&
        safeFolder(s, exists) &&
        (c.recursive || !p.slice(s.length + 1).includes('/')),
    )
  )
}
export function filename(word: string, files: string[]) {
  const stem = word.trim().normalize('NFC').replace(/\s+/g, ' ')
  if (
    !stem ||
    /[\\/:*?"<>|#^[\]]|[. ]$/.test(stem) ||
    Array.from(stem).some((c) => c.charCodeAt(0) < 32) ||
    /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem) ||
    stem.length > 96
  )
    return '非法名称'
  const name = 'VOC-' + stem + '.md'
  return files.some((f) => f.normalize('NFC').toLowerCase() === name.toLowerCase())
    ? '同名冲突'
    : name
}
type Projection = { visible: string; map: number[] }
const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  copy: '©',
  reg: '®',
  deg: '°',
  times: '×',
  plusmn: '±',
  micro: 'µ',
}
function entityText(name: string) {
  if (!name.startsWith('#'))
    return Object.prototype.hasOwnProperty.call(entities, name) ? entities[name] : undefined
  const n = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
  if (n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)) return String.fromCodePoint(n)
}

// Keep DOM UTF-16 offsets. Only literal prose may become a Markdown link.
// Parse link labels with the same inline rules, but never expose their offsets.
function inline(text: string, label = false): Projection | string {
  const map: number[] = []
  let visible = ''
  const protectedText = (value: string) => {
    visible += value
    for (let j = 0; j < value.length; j++) map.push(-1)
  }
  const stack: string[] = []
  for (let i = 0; i < text.length; ) {
    const c = text[i]
    if (c === '[' && !label) {
      const rest = text.slice(i)
      const wiki = rest.match(/^\[\[([^[\]|]+)(?:\|([^[\]|]+))?\]\]/)
      if (wiki) {
        protectedText(wiki[2] ?? wiki[1])
        i += wiki[0].length
        continue
      }
      const link = rest.match(/^\[([^[\]]+)\]\((?:[^()\\\n]|\\.|\([^()\n]*\))+\)/)
      if (!link) return '链接或方括号语法无法解析。请检查链接是否完整，或将正文单独放一段。'
      const content = inline(link[1], true)
      if (typeof content === 'string') return '链接文字中的格式无法解析。请简化链接文字后重试。'
      protectedText(content.visible)
      i += link[0].length
      continue
    }
    if (c === '\x60') {
      const code = text.slice(i).match(/^(\x60+)([^\x60]+)\1(?!\x60)/)
      if (!code) return '行内代码的反引号未配对或格式不支持。请检查这一行的反引号。'
      protectedText(code[2].replace(/^ (.*\S.*) $/, '$1'))
      i += code[0].length
      continue
    }
    if (c === '&') {
      const entity = text.slice(i).match(/^&(#(?:x[\da-f]+|\d+)|[a-z][a-z0-9]*);/i)
      if (entity) {
        const value = entityText(entity[1])
        if (!value) return '无法还原这一行的 HTML 实体。请将实体替换为对应字符后重试。'
        protectedText(value)
        i += entity[0].length
        continue
      }
    }
    if (c === '\\' && /[!-/:-@[-\x60{-~]/.test(text[i + 1] ?? '')) {
      protectedText(text[i + 1])
      i += 2
      continue
    }
    if (c === '*' || c === '_' || text.startsWith('~~', i) || text.startsWith('==', i)) {
      let end = i + 1
      while (text[end] === c) end++
      const prev = text[i - 1] ?? ' ',
        next = text[end] ?? ' '
      const middle = c === '_' && /[\p{L}\d]/u.test(prev) && /[\p{L}\d]/u.test(next)
      if (!middle && !(/\s/.test(prev) && /\s/.test(next))) {
        let count = end - i
        if (count > (c === '*' || c === '_' ? 3 : 2))
          return '连续格式标记过多。请简化这一行的强调或高亮格式。'
        while (count && stack[stack.length - 1] === c && !/\s/.test(prev)) {
          stack.pop()
          count--
        }
        if (count && /\s/.test(next))
          return '这一行的强调、高亮或删除线标记未配对。请检查格式标记。'
        for (let j = 0; j < count; j++) stack.push(c)
        i = end
        continue
      }
      visible += text.slice(i, end)
      while (i < end) map.push(i++)
      continue
    }
    if (text.startsWith('![', i)) return '这一行含图片或嵌入内容。请把图片或嵌入内容与正文分段。'
    if ('<>'.includes(c))
      return '这一行含尖括号，无法确认 HTML 或自动链接的显示范围。请将相关内容与正文分段。'
    if ('|[]\\'.includes(c))
      return '这一行含未识别的表格、链接或转义标记。请检查竖线、方括号和反斜杠。'
    visible += c
    map.push(i++)
  }
  if (stack.length) return '这一行的强调、高亮或删除线标记未配对。请检查格式标记。'
  return { visible, map }
}
function projectLine(line: string): Projection | string {
  if (/^(?: {4}|\t)/.test(line)) return '行首有四个空格或制表符，可能是缩进代码。请检查缩进。'
  if (/^\s*>/.test(line)) return '选区在引用块中。请改选引用块外的正文。'
  if (/^\s*#/.test(line)) return '行首有标题或标签标记。请在普通正文段落中选词。'
  if (/^\s*\|/.test(line)) return '行首有表格竖线。请在表格外的正文中选词。'
  if (/^\s*(?:[-*+]\s|\d+[.)]\s)/.test(line)) return '选区在列表项中。请在列表外的正文中选词。'
  const body = line.replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/, '')
  // Only a single trailing backslash marks a hard break.
  return inline(body.endsWith('\\') && !body.endsWith('\\\\') ? body.slice(0, -1) : body)
}
export function projection(line: string) {
  const result = projectLine(line)
  return typeof result === 'string' ? undefined : result
}
function displayedLine(line: string) {
  return line.replace(/[ \t]+\^src-[a-z0-9]+[ \t]+$/, '')
}
function readingPosition(lines: string[], row: number, column: number, rendered: string) {
  const parts = rendered.split('\n').map(displayedLine)
  const before = rendered.slice(0, column)
  const delta = before.split('\n').length - 1
  if (row < 0) {
    // Older previews sometimes have no source section. Never choose the first duplicate.
    for (let i = 0; i + parts.length <= lines.length; i++) {
      if (!parts.every((part, j) => projection(lines[i + j])?.visible.trim() === part.trim()))
        continue
      if (row >= 0)
        return '阅读视图没有提供行号，且有多段相同正文。请切到编辑模式，在目标段落重新选词。'
      row = i
    }
    if (row < 0)
      return '阅读视图没有提供行号，也找不到与显示文字一致的段落。请重新打开笔记或切到编辑模式选词。'
  }
  return {
    row: row + delta,
    column: column - before.lastIndexOf('\n') - 1,
    text: parts[delta],
  }
}

export function locate(src: string, row: number, column: number, raw: string, rendered?: string) {
  const result = locateSelection(src, row, column, raw, rendered)
  return typeof result === 'string' ? undefined : result
}

// Stop at the matching delimiter. With crossed or unfinished markers the rest
// of the document is uncertain, even if the selection itself looks like prose.
function commentEnd(text: string, from: number, opener: string) {
  const close = opener === '%%' ? '%%' : '-->'
  const end = text.indexOf(close, from)
  if (end < 0) return text.length
  const inner = text.slice(from, end)
  if (opener === '<!--') {
    if (inner.includes('<!--') || (inner.match(/%%/g) ?? []).length % 2) return text.length
  } else {
    let html = false
    for (const [tag] of inner.matchAll(/<!--|-->/g)) {
      if (html && tag === '<!--') return text.length
      html = tag === '<!--'
    }
    if (html) return text.length
  }
  return end + close.length
}

// Request-only projection. The original hit remains the draft and save coordinate system.
export function excerptSource(text: string, hit: NonNullable<ReturnType<typeof locate>>) {
  let body = 0
  if (/^\uFEFF?---[ \t]*(?:\r?\n|$)/.test(text)) {
    const end = /\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text)
    if (!end) return
    body = end.index + end[0].length
  }
  if (!body && !/%%|<!--/.test(text)) return { document: text, ...hit }

  // Advance over the actual line endings, including both code units of CRLF.
  let lineStart = 0
  for (let row = 0; row < hit.row; row++) lineStart = text.indexOf('\n', lineStart) + 1
  const start = lineStart + hit.col
  if (start < body) return
  // One whitespace marker per run keeps a masked line prefix from looking like
  // four-space code indentation. All remaining UTF-16 columns are ordinary spaces.
  const mask = (span: string) =>
    span.replace(/[^\r\n]+/g, (run) => '\u00a0' + ' '.repeat(run.length - 1))
  const parts = [mask(text.slice(0, body))]
  const opening = /%%|<!--/g
  let cursor = body
  opening.lastIndex = body
  for (let match; (match = opening.exec(text)); ) {
    const until = commentEnd(text, opening.lastIndex, match[0])
    if (start < until && start + hit.word.length > match.index) return
    parts.push(text.slice(cursor, match.index), mask(text.slice(match.index, until)))
    cursor = opening.lastIndex = until
  }
  parts.push(text.slice(cursor))
  const document = parts.join('')
  const clean = locate(document, hit.row, hit.col, hit.word)
  if (!clean || clean.row !== hit.row || clean.col !== hit.col || clean.word !== hit.word) return
  const compact = (s: string) =>
    s.replace(/[ \t\u00a0]+/g, (gap) => (gap.includes('\u00a0') ? ' ' : gap)).trim()
  return {
    document: compact(document),
    word: clean.word,
    sentence: compact(clean.sentence),
    context: compact(clean.context),
  }
}

export function locateSelection(
  src: string,
  row: number,
  column: number,
  raw: string,
  rendered?: string,
) {
  if (/[\r\n]/.test(raw)) return '选区跨越多行。请只选同一行内的英文单词或短语。'
  if (rendered === undefined) {
    const pair = raw.match(/^(\*{1,3}|_{1,3}|==|~~)([^*_=~]+)\1$/)
    if (pair) {
      column += pair[1].length
      raw = pair[2]
    }
  }
  const word = raw.trim()
  if (!/[a-zA-Z]/.test(word)) return '选区没有英文字母。请选英文单词或短语。'
  if (!/^[-\p{L}\p{M}\d’' ]+$/u.test(word))
    return '选区含标点、特殊空格或格式标记。请只选词语本身，可保留连字符和撇号。'
  const lines = src.split(/\r?\n/)
  if (rendered !== undefined) {
    const pos = readingPosition(lines, row, column, rendered)
    if (typeof pos === 'string') return pos
    row = pos.row
    column = pos.column
    rendered = pos.text
  }
  const line = lines[row]
  if (!line) return '选区所在行已为空或不存在。请刷新笔记后重新选词。'
  const at = '第' + (row + 1) + '行：'
  let fenced = false
  for (let i = 0; i < row; i++) if (/^\s*(\x60{3,}|~~~)/.test(lines[i])) fenced = !fenced
  if (fenced || /^\s*(\x60{3,}|~~~)/.test(line))
    return at + '选区在代码块中。请在代码块外的正文选词。'
  if (lines[0] === '---' && !lines.slice(1, row).includes('---'))
    return at + '选区位于笔记属性区。请在属性区下方的正文选词。'
  const m = projectLine(line)
  if (typeof m === 'string') return at + m
  const start = column + raw.length - raw.trimStart().length
  let col = start
  if (rendered !== undefined) {
    const expected = m.visible.trim(),
      actual = rendered.trim()
    if (expected !== actual) {
      let diff = 0
      while (expected[diff] === actual[diff]) diff++
      const hint =
        line.includes('](') || line.includes('[[')
          ? '请检查链接文字和格式，或切到编辑模式选词。'
          : '请刷新笔记，或切到编辑模式选词。'
      const position = Array.from(actual.slice(0, diff)).length + 1
      return at + '阅读视图与解析出的正文从第' + position + '个字符起不一致。' + hint
    }
    const indent = (s: string) => s.length - s.trimStart().length
    col = m.map[start + indent(m.visible) - indent(rendered)]
  }
  const off = m.map.indexOf(col)
  if (
    col === -1 ||
    (rendered === undefined && off < 0 && line.slice(col, col + word.length) === word)
  )
    return at + '选区在链接、行内代码或其他受保护的标记内。请改选标记外的正文。'
  if (col == null || off < 0) return at + '选区位置已超出当前正文。请重新选词。'
  for (let j = 0; j < word.length; j++)
    if (m.map[off + j] !== col + j)
      return at + '选区跨越链接、代码或格式边界。请只选同一格式内的连续文字。'
  if (line.slice(col, col + word.length) !== word)
    return at + '所选文字与原文对应位置不一致。请刷新笔记后重新选词。'
  const stamp = /^\s*\x60?\d{1,2}:\d\d(?::\d\d)?\x60?(?:\s|$)/
  let a = row,
    b = row
  while (a > 0 && !stamp.test(lines[a]) && lines[a - 1].trim() && !/^#/.test(lines[a - 1])) a--
  while (
    b + 1 < lines.length &&
    lines[b + 1].trim() &&
    !stamp.test(lines[b + 1]) &&
    !/^#/.test(lines[b + 1])
  )
    b++
  const breaks = [0]
  for (const x of m.visible.matchAll(/[.!?]+[”"')]*\s+/g)) {
    const end = x.index + x[0].length
    if (!/\b(?:Dr|Mr|Mrs|Ms|Prof|e\.g|i\.e)\.\s+$/i.test(m.visible.slice(0, end))) breaks.push(end)
  }
  const sentence = m.visible
    .slice(
      breaks.filter((i) => i <= off).pop(),
      breaks.find((i) => i > off),
    )
    .trim()
    .replace(/^\d{1,2}:\d\d(?::\d\d)?\s+/, '')
  return {
    row,
    col,
    word,
    line,
    sentence,
    stamp: lines[a].match(/^\s*\x60?(\d{1,2}:\d\d(?::\d\d)?)/)?.[1] || '',
    context: lines
      .slice(a, b + 1)
      .map((l) => projection(l)?.visible || '')
      .join('\n'),
  }
}
