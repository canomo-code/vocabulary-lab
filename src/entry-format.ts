import { filename, validLabel } from './core'

export type Sense = {
  extra?: Record<string, string>
  id: string
  pos: string
  en: string
  zh: string
}
export type Context = {
  collectedAt?: number
  id: string
  senseId: string
  word: string
  sentence: string
  meaning: string
  path: string
  block: string
  stamp: string
}
export type Entry = {
  version: 1 | 2 | 3
  entryId?: string
  collectedAt: number
  lemma: string
  senses: Sense[]
  contexts: Context[]
  path: string
}
export function groupContexts(e: Entry) {
  const bySense = new Map<string, Entry['contexts']>()
  for (const context of e.contexts) {
    const group = bySense.get(context.senseId)
    if (group) group.push(context)
    else bySense.set(context.senseId, [context])
  }
  return bySense
}

export type Job = {
  id: string
  path: string
  row: number
  col: number
  line: string
  word: string
  sentence: string
  stamp: string
  lemma: string
  pos: string
  en: string
  zh: string
  meaning: string
  senseId: string
  extra?: Record<string, string>
  update?: boolean
  prior?: { meaning: string; sentence: string }
}

export function requireOk(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}
export const single = (s: string) => s.replace(/[\r\n\t]+/g, ' ').trim()
const safe = (s: string) =>
  single(s).replace(/[<>[\]]/g, (x) => ({ '<': '＜', '>': '＞', '[': '［', ']': '］' })[x]!)
export const fold = (s: string) => s.normalize('NFC').toLowerCase()
export const legal = (p: string) =>
  !!p && !/[\\#^|[\]\r\n<>]/.test(p) && p.split('/').every((s) => s && s !== '.' && s !== '..')
export const damaged = '词条格式或标识有变化，已停止自动编辑'
export const conflict = '同名文件不是受管词条，请更换原形或保存目录'
const ctxPattern = () =>
  /^<!-- voc-context ([a-z0-9]+) ([a-z0-9]+)(?: ([0-9T:.Z-]+))? -->\r?\n\*\*原词\*\* (.*)\r?\n\r?\n> (.*)\r?\n\r?\n\*\*文中意思\*\* (.*?) \^ctx-\1\r?\n\r?\n\[\[([^#\r\n]+)#\^([a-zA-Z0-9-]+)\|返回原文\]\] *(.*)\r?\n<!-- \/voc-context -->/gm
export const FORMAT_VERSION = 3

function instant(text: string) {
  const value = Date.parse(text)
  return Number.isFinite(value) && new Date(value).toISOString() === text ? value : NaN
}

// Sorting only needs the front matter and the first two body lines.
export function entryHeader(body: string) {
  const front = /^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?---[ \t]*\r?\n/.exec(body)?.[0] || ''
  const header = /^\s*<!-- vocabulary-lab ([123]) ([a-z0-9T:Z.-]+) -->\r?\n# (.+)\r?\n/.exec(
    body.slice(front.length),
  )
  if (!header) return
  const version = Number(header[1]) as Entry['version']
  const lemma = header[3]
  if (version === FORMAT_VERSION) {
    const dates = Array.from(front.matchAll(/^首次收录时间:[ \t]*(.*)$/gm))
    const entryId = header[2]
    if (dates.length !== 1 || !/^[a-z0-9]+$/.test(entryId)) return
    const raw = dates[0][1].trim()
    const collectedAt = instant(/^(["']).*\1$/.test(raw) ? raw.slice(1, -1) : raw)
    if (!Number.isFinite(collectedAt)) return
    return { version, entryId, lemma, collectedAt }
  }
  const property = /^首次收录时间:[ \t]*["']?([\dT:Z.+ -]+)["']?[ \t]*$/m.exec(front)
  const date = property ? Date.parse(property[1]) : NaN
  const original = Date.parse(header[2])
  const collectedAt =
    Number.isFinite(date) && Math.floor(date / 1000) !== Math.floor(original / 1000)
      ? date
      : original
  if (Number.isFinite(collectedAt)) return { version, lemma, collectedAt }
}
export function addDateProperty(body: string) {
  if (!body.startsWith('<!-- vocabulary-lab ')) return body
  const info = entryHeader(body)
  if (!info || !Number.isFinite(info.collectedAt)) return body
  const newline = body.includes('\r\n') ? '\r\n' : '\n'
  return [
    '---',
    '首次收录时间: ' +
      localDateText(info.collectedAt).replace(' ', 'T') +
      ':' +
      String(new Date(info.collectedAt).getSeconds()).padStart(2, '0'),
    '---',
    body,
  ].join(newline)
}
export function localDateText(value: number) {
  const date = new Date(value)
  const pad = (part: number) => String(part).padStart(2, '0')
  return (
    date.getFullYear() +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    ' ' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  )
}
export function parse(body: string, path: string): Entry {
  const title = entryHeader(body)
  requireOk(title, conflict)
  const lemma = title.lemma
  requireOk(fold(filename(lemma, [])) === fold(path.split('/').pop()!), conflict)
  const senses: Sense[] = [],
    contexts: Context[] = []
  const senseIds = new Set<string>(),
    contextIds = new Set<string>()
  // An editable sense consists of a heading and independent labelled paragraphs.
  // Read legacy notes without rewriting their duplicated Chinese gloss.
  for (const m of body.matchAll(
    /^<!-- voc-sense ([a-z0-9]+) -->[ \t]*\r?\n([\s\S]*?)^<!-- \/voc-sense \1 -->/gm,
  )) {
    const [, id, section] = m
    requireOk(!senseIds.has(id) && section.includes('<!-- voc-context '), damaged)
    senseIds.add(id)
    const intro = section.slice(0, section.indexOf('<!-- voc-context '))
    const heading = /^##[ \t]+(.+)$/m.exec(intro)
    requireOk(heading, damaged)
    const values = new Map<string, string>()
    for (const row of intro.matchAll(/^\*\*([^*\r\n]+)\*\*[ \t]*(.*)$/gm)) {
      const key = row[1].trim()
      if (!['词性', '中文释义', 'English Definition'].includes(key) && !validLabel(key)) continue
      requireOk(!values.has(key), damaged)
      values.set(key, row[2].trim())
    }
    requireOk(values.has('词性') && values.has('English Definition'), damaged)
    const zh = values.get('中文释义') ?? (heading[1].trim() === '待补充' ? '' : heading[1].trim())
    const pos = values.get('词性')!,
      en = values.get('English Definition')!
    for (const key of ['词性', '中文释义', 'English Definition']) values.delete(key)
    senses.push({ id, pos, en, zh, extra: Object.fromEntries(values) })
    const count = contexts.length
    for (const c of section.matchAll(ctxPattern())) {
      requireOk(!contextIds.has(c[1]) && c[2] === id && legal(c[7]), damaged)
      contextIds.add(c[1])
      const collectedAt = instant(c[3] || '')
      requireOk(title.version === FORMAT_VERSION ? Number.isFinite(collectedAt) : !c[3], damaged)
      contexts.push({
        id: c[1],
        senseId: id,
        ...(c[3] ? { collectedAt } : {}),
        word: c[4],
        sentence: c[5],
        meaning: c[6],
        path: c[7] + '.md',
        block: c[8],
        stamp: c[9],
      })
    }
    requireOk(contexts.length > count, damaged)
  }
  // Unmatched, nested or stray managed markers must never be silently dropped.
  const markers = body.match(/<!-- \/?voc-(?:sense|context)\b/g)
  requireOk(senses.length && markers?.length === 2 * (senses.length + contexts.length), damaged)
  return { ...title, senses, contexts, path }
}
function formatContext(j: Job, block: string, sid: string, time: string) {
  return [
    '<!-- voc-context ' + j.id + ' ' + sid + time + ' -->',
    '**原词** ' + j.word,
    '',
    '> ' + safe(j.sentence),
    '',
    '**文中意思** ' + safe(j.meaning) + ' ^ctx-' + j.id,
    '',
    '[[' + j.path.slice(0, -3) + '#^' + block + '|返回原文]] ' + safe(j.stamp),
    '<!-- /voc-context -->',
  ].join('\n')
}
export function expectedBinding(target: string, before: Entry | null, j: Job, block: string) {
  const previous = before?.contexts.find(c => c.id === j.id)
  requireOk(!previous || !j.senseId || j.senseId === previous.senseId, '语境义项不一致')
  return {
    target, version: before?.version ?? FORMAT_VERSION,
    entryId: before ? before.entryId : j.id,
    context: { id: j.id, path: j.path, block, word: j.word,
      senseId: previous?.senseId || j.senseId || j.id },
  }
}

export function checkBinding(entry: Entry, expected: ReturnType<typeof expectedBinding>) {
  requireOk(entry.path === expected.target, '词条路径不一致')
  requireOk(entry.version === expected.version, '词条版本不一致')
  if (entry.version === 3)
    requireOk(expected.entryId && entry.entryId === expected.entryId, '词条标识不一致')
  const matches = entry.contexts.filter(c => c.id === expected.context.id)
  requireOk(matches.length === 1, '语境缺失或重复')
  for (const key of ['path', 'block', 'word', 'senseId'] as const)
    requireOk(matches[0][key] === expected.context[key], '语境字段不一致：' + key)
  requireOk(entry.senses.some(s => s.id === expected.context.senseId), '语境义项缺失')
}

export function changeEntry(body: string, entry: Entry | null, j: Job, block: string) {
  const prev = entry?.contexts.find((c) => c.id === j.id)
  if (prev) {
    requireOk(
      prev.block === block && prev.word === j.word && prev.path === j.path,
      '记录标识冲突，请重新选择',
    )
    requireOk(!j.senseId || j.senseId === prev.senseId, '语境义项不一致')
    if (!j.update) {
      requireOk(
        prev.meaning === safe(j.meaning) && prev.sentence === safe(j.sentence),
        '该语境已保存，请使用原内容完成重试',
      )
      return body
    }
    if (j.prior)
      requireOk(
        (prev.meaning === j.prior.meaning && prev.sentence === j.prior.sentence) ||
          (prev.meaning === safe(j.meaning) && prev.sentence === safe(j.sentence)),
        '这条语境已被改动，请重新打开后核对',
      )
    // Only touch the two fields explicitly confirmed in the edit form.
    return body.replace(ctxPattern(), (all, id) =>
      id !== j.id
        ? all
        : all
            .replace(/^> .*/m, () => '> ' + safe(j.sentence))
            .replace(/^\*\*文中意思\*\* .*(?= \^ctx-)/m, () => '**文中意思** ' + safe(j.meaning)),
    )
  }
  requireOk(!j.update, '语境已移除，请刷新后再试')
  const sid = j.senseId || j.id
  const now = new Date().toISOString()
  const nl = body.includes('\r\n') ? '\r\n' : '\n'
  const time = !entry || entry.version === FORMAT_VERSION ? ' ' + now : ''
  const context = formatContext(j, block, sid, time)
  const end = '<!-- /voc-sense ' + sid + ' -->'
  if (j.senseId) {
    requireOk(
      entry?.senses.some((s) => s.id === sid),
      '义项已变化，请重新选择',
    )
    return body.replace(end, () => context.replace(/\n/g, nl) + nl + nl + end)
  }
  const header =
    body ||
    '---\n首次收录时间: ' +
      now +
      '\n---\n<!-- vocabulary-lab ' +
      FORMAT_VERSION +
      ' ' +
      j.id +
      ' -->\n# ' +
      j.lemma +
      '\n'
  return (
    header +
    nl +
    nl +
    [
      '<!-- voc-sense ' + sid + ' -->',
      '## ' + (safe(j.zh) || '待补充'),
      '',
      '**词性** ' + safe(j.pos),
      '',
      '**English Definition** ' + safe(j.en),
      '',
      ...Object.entries(j.extra || {}).flatMap(([name, value]) => {
        requireOk(validLabel(name) && typeof value === 'string', '释义字段名称或内容无效')
        return ['**' + name + '** ' + safe(value), '']
      }),
      context,
      '',
      end,
      '',
    ]
      .join('\n')
      .replace(/\n/g, nl)
  )
}

// Patch only fields edited on the card. Keep comments, block IDs and unrelated Markdown verbatim.
export function editFields(body: string, before: Entry, draft: Entry) {
  const expected = structuredClone(before)
  for (const [i, old] of before.senses.entries()) {
    const s = draft.senses[i],
      target = expected.senses[i]
    requireOk(s?.id === old.id, damaged)
    if (JSON.stringify(old) === JSON.stringify(s)) continue
    const start = body.indexOf('<!-- voc-sense ' + old.id + ' -->')
    const end = body.indexOf('<!-- voc-context ', start)
    requireOk(start >= 0 && end > start, damaged)
    let intro = body.slice(start, end)
    const fields = new Map<string, string>()
    for (const key of ['pos', 'en', 'zh'] as const) {
      if (old[key] === s[key]) continue
      const value = (target[key] = safe(s[key]))
      if (key === 'zh') {
        requireOk(value !== '待补充', '中文释义留空即可表示待补充')
        const legacy = /^\*\*中文释义\*\*/m.test(intro)
        if (legacy) fields.set('中文释义', value)
        intro = intro.replace(/^##[ \t]+(.+)$/m, (line, title: string) =>
          legacy && title.trim() !== (old.zh || '待补充') ? line : '## ' + (value || '待补充'),
        )
      } else fields.set(key === 'pos' ? '词性' : 'English Definition', value)
    }
    for (const [name, text] of Object.entries(s.extra ?? {})) {
      if (text === old.extra?.[name]) continue
      requireOk(validLabel(name), damaged)
      const value = safe(text)
      if (!value && !Object.prototype.hasOwnProperty.call(old.extra ?? {}, name)) continue
      target.extra![name] = value
      fields.set(name, value)
    }
    intro = intro.replace(/^\*\*([^*\r\n]+)\*\*[ \t]*.*$/gm, (line, label: string) => {
      const name = label.trim()
      if (!fields.has(name)) return line
      const value = fields.get(name)
      fields.delete(name)
      return '**' + label + '** ' + value
    })
    const nl = intro.includes('\r\n') ? '\r\n' : '\n'
    for (const [name, value] of fields) intro += '**' + name + '** ' + value + nl + nl
    body = body.slice(0, start) + intro + body.slice(end)
  }
  const byId = new Map(before.contexts.map((c, i) => [c.id, i]))
  body = body.replace(ctxPattern(), (block, id: string) => {
    const i = byId.get(id)!
    const old = before.contexts[i],
      c = draft.contexts[i],
      target = expected.contexts[i]
    requireOk(c?.id === id, damaged)
    if (old.sentence !== c.sentence) {
      target.sentence = safe(c.sentence)
      block = block.replace(/^> .*/m, () => '> ' + target.sentence)
    }
    if (old.meaning !== c.meaning) {
      target.meaning = safe(c.meaning)
      block = block.replace(
        /^\*\*文中意思\*\* .*(?= \^ctx-)/m,
        () => '**文中意思** ' + target.meaning,
      )
    }
    return block
  })
  requireOk(JSON.stringify(parse(body, before.path)) === JSON.stringify(expected), damaged)
  return body
}

export function removeContext(body: string, current: Entry, c: Context) {
  const id = c.id
  let next: string
  const shared = current.contexts.some((x) => x.id !== id && x.senseId === c.senseId)
  if (shared) next = body.replace(ctxPattern(), (all, key) => (key === id ? '' : all))
  else {
    const start = body.indexOf('<!-- voc-sense ' + c.senseId + ' -->')
    const end = '<!-- /voc-sense ' + c.senseId + ' -->'
    const stop = body.indexOf(end, start)
    requireOk(start >= 0 && stop > start, damaged)
    // Keep custom fields, secondary headings and annotations outside the managed sense.
    const lines = body.slice(start, stop).split('<!-- voc-context ')
    requireOk(lines.length === 2, damaged)
    const intro = lines[0]
      .replace(/^<!-- voc-sense .*$/m, '')
      .replace(/^##[ \t]+.*$/m, '')
      .replace(/^\*\*(词性|中文释义|English Definition)\*\*.*$/gm, '')
      .trim()
    const tail = ('<!-- voc-context ' + lines[1]).replace(ctxPattern(), '').trim()
    const newline = body.includes('\r\n') ? '\r\n' : '\n'
    const notes = [intro, tail].filter(Boolean).join(newline + newline)
    next = body.slice(0, start) + notes + body.slice(stop + end.length)
  }
  requireOk(parse(next, current.path).contexts.length === current.contexts.length - 1, damaged)
  return next
}
