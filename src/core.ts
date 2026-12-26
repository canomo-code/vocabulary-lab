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
  button: 'bottom' | 'float' | 'off'
}
export function valid(c: Config, exists: (p: string) => boolean) {
  const safe = (p: string) =>
    typeof p === 'string' &&
    p.length > 0 &&
    p
      .split('/')
      .every((x) => !!x && x.trim() === x && !x.startsWith('.') && !/[\\:*?"<>|#^[\]]/.test(x)) &&
    exists(p)
  return (
    safe(c.folder) &&
    Array.isArray(c.sources) &&
    c.sources.length > 0 &&
    c.sources.every((s) => safe(s) && s !== c.folder && !s.startsWith(c.folder + '/'))
  )
}
export function allowed(c: Config, p: string, exists: (p: string) => boolean) {
  return (
    valid(c, exists) &&
    /\.md$/.test(p) &&
    !/(^|\/)\.{1,2}\/|\\|\/\//.test(p) &&
    !p.startsWith(c.folder + '/') &&
    !/(?:^|\/)(?:Backup\/|00_Vocabulary\.md$|VOC-[^/]+\.md$)/i.test(p) &&
    c.sources.some(
      (s) => p.startsWith(s + '/') && (c.recursive || !p.slice(s.length + 1).includes('/')),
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
export function projection(line: string) {
  // Protect link destinations and labels from capture, while preserving
  // visible labels and original offsets for the surrounding prose.
  const links = new Map<number, { length: number; label: string }>()
  line = line
    .replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/, '')
    .replace(/(?<!\\)\\$/, '')
    .replace(
      /(?<!!)(?:\[\[([^[\]|]+)(?:\|([^[\]|]+))?\]\]|\[([^[\]]+)\]\([^()\n]+\))/g,
      (token, target, alias, label, offset) => {
        links.set(offset, { length: token.length, label: label ?? alias ?? target })
        return ' '.repeat(token.length)
      },
    )
  if (/^\s*(?:[>|#]|[-*+] |\d+\. | {4})|[|[\]<>~\\]|!\(|\*\*\*|__|&\w+;/.test(line)) return
  const map: number[] = []
  let visible = ''
  const append = (i: number) => {
    const link = links.get(i)
    if (link) {
      visible += link.label
      for (let j = 0; j < link.label.length; j++) map.push(-1)
      return i + link.length
    }
    visible += line[i]
    map.push(i)
    return i + 1
  }
  for (let i = 0; i < line.length; ) {
    if (links.has(i)) {
      i = append(i)
      continue
    }
    const token = line.slice(i).match(/^(\x60\d{1,2}:\d\d(?::\d\d)?\x60|\*\*[^*]+\*\*|\*[^*]+\*)/)
    if (token) {
      const t = token[0],
        k = t.startsWith('**') ? 2 : 1
      for (let j = i + k; j < i + t.length - k; ) j = append(j)
      i += t.length
    } else {
      if (line[i] === '*' || line[i] === '\x60') return
      i = append(i)
    }
  }
  return { visible, map }
}
// Obsidian renders a paragraph as one DOM range, including line feeds after
// <br>. Convert its UTF-16 offset before comparing a single Markdown line.
function readingPosition(lines: string[], row: number, column: number, rendered: string) {
  const parts = rendered.split('\n')
  const before = rendered.slice(0, column)
  const delta = before.split('\n').length - 1
  const text = parts[delta]
  if (row < 0) {
    // Already-rendered views can predate plugin registration. Never guess
    // between identical occurrences when the section callback is unavailable.
    for (let i = 0; i + parts.length <= lines.length; i++) {
      if (!parts.every((part, j) => projection(lines[i + j])?.visible.trim() === part.trim()))
        continue
      if (row >= 0) return
      row = i
    }
    if (row < 0) return
  }
  return { row: row + delta, column: column - before.lastIndexOf('\n') - 1, text }
}

export function locate(src: string, row: number, column: number, raw: string, rendered?: string) {
  if (rendered === undefined) {
    const pair = raw.match(/^(\*\*|\*)([^*]+)\1$/)
    if (pair) {
      column += pair[1].length
      raw = pair[2]
    }
  }
  const lines = src.split(/\r?\n/)
  if (rendered !== undefined) {
    const pos = readingPosition(lines, row, column, rendered)
    if (!pos) return
    row = pos.row
    column = pos.column
    rendered = pos.text
  }
  const line = lines[row],
    word = raw.trim()
  if (!line || !/[a-zA-Z]/.test(word) || /[\r\n]/.test(raw) || !/^[-\p{L}\p{M}\d’' ]+$/u.test(word))
    return
  const m = projection(line)
  if (!m) return
  const start = column + raw.length - raw.trimStart().length
  let col = start
  if (rendered !== undefined) {
    // Continuation indentation is omitted by the Markdown renderer.
    const displayed = rendered.replace(/[ \t]+\^src-[a-z0-9]+[ \t]+$/, '')
    if (m.visible.trim() !== displayed.trim()) return
    const indent = (s: string) => s.length - s.trimStart().length
    col = m.map[start + indent(m.visible) - indent(displayed)]
  }
  if (col < 0 || col == null || line.slice(col, col + word.length) !== word || !m.map.includes(col))
    return
  let fenced = false
  for (let i = 0; i < row; i++) if (/^\s*(\x60{3,}|~~~)/.test(lines[i])) fenced = !fenced
  if (fenced || (lines[0] === '---' && lines.slice(1, row + 1).indexOf('---') < 0)) return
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
  const off = m.map.indexOf(col),
    sentence = m.visible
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
