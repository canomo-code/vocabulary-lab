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
  const original = line
  line = line
    .replace(/ +\^[A-Za-z0-9-]+$/, '')
    .replace(/\[\[[^[\]|]+#\^ctx-[a-z0-9-]+\|[^[\]|]+\]\]/gi, (m) => ' '.repeat(m.length))
  if (/^\s*(?:[>|#]|[-*+] |\d+\. | {4})|[|[\]<>~\\]|!\(|\*\*\*|__|&\w+;/.test(line)) return
  const map: number[] = []
  let visible = ''
  for (let i = 0; i < line.length; ) {
    if (original.startsWith('[[', i)) {
      const end = original.indexOf(']]', i),
        label = original.indexOf('|', i) + 1
      if (end < 0 || !label) return
      for (let k = label; k < end; k++) {
        visible += original[k]
        map.push(-1)
      }
      i = end + 2
      continue
    }
    const token = line.slice(i).match(/^(\x60\d{1,2}:\d\d(?::\d\d)?\x60|\*\*[^*]+\*\*|\*[^*]+\*)/)
    if (token) {
      const t = token[0],
        k = t.startsWith('**') ? 2 : 1
      for (let j = k; j < t.length - k; j++) {
        visible += t[j]
        map.push(i + j)
      }
      i += t.length
    } else {
      if (line[i] === '*' || line[i] === '\x60') return
      visible += line[i]
      map.push(i++)
    }
  }
  return { visible, map }
}
export function locate(src: string, row: number, column: number, raw: string, rendered?: string) {
  if (rendered === undefined) {
    const pair = raw.match(/^(\*\*|\*)([^*]+)\1$/)
    if (pair) {
      column += pair[1].length
      raw = pair[2]
    }
  }
  const lines = src.split(/\r?\n/),
    line = lines[row],
    word = raw.trim()
  if (!line || !/[a-zA-Z]/.test(word) || /[\r\n]/.test(raw) || !/^[-\p{L}\p{M}\d’' ]+$/u.test(word))
    return
  const m = projection(line)
  if (!m) return
  const start = column + raw.length - raw.trimStart().length
  let col = start
  if (rendered !== undefined) {
    if (m.visible.trimEnd() !== rendered.trimEnd()) return
    col = m.map[start]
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
