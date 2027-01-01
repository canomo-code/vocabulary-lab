import { setIcon, type TFile } from 'obsidian'

import { groupContexts, type Entry } from './entry-format'
const clean = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ')
const fold = (s: string) => clean(s).toLowerCase()
const labels = {
  word: '词头',
  extra: '自定义字段',
  zh: '中文释义',
  en: '英文释义',
  pos: '词性',
  example: '原文例句',
  meaning: '文中意思',
}
type Kind = keyof typeof labels
export const searchTarget = (kind: Kind, id: string) => kind + '-' + id
type Row = { kind: Kind; text: string; key: string; target: string; detail: string }
type Hit = { row: Row; index: number }
export type BookFailure = 'unreadable' | 'invalid' | 'forbidden' | 'missing'
export const failureText: Record<BookFailure, string> = {
  unreadable: '暂不可读',
  invalid: '格式异常',
  forbidden: '无权限',
  missing: '文件不存在或已变化',
}
export function searchRows(entry: Entry) {
  const rows: Row[] = []
  const add = (kind: Kind, value: string, id: string, detail: string) => {
    const text = clean(value)
    if (text) rows.push({ kind, text, key: text.toLowerCase(), target: searchTarget(kind, id), detail })
  }
  const bySense = groupContexts(entry)
  entry.senses.forEach((s, i) => {
    const sense = '义项 ' + (i + 1)
    add('zh', s.zh, s.id, sense)
    add('en', s.en, s.id, sense)
    add('pos', s.pos ?? '', s.id, sense)
    Object.entries(s.extra || {}).forEach(([name, value], i) =>
      add('extra', value, s.id + '-' + i, name + ' · ' + sense),
    )
    const contexts = bySense.get(s.id)
    contexts?.forEach((c, j) => {
        const label = sense + ' · 例句 ' + (j + 1)
        add('example', c.sentence, c.id, label)
        add('meaning', c.meaning, c.id, label)
      })
  })
  return rows
}
function snippet(el: HTMLElement, text: string, q: string, full = false) {
  const key = text.toLowerCase(),
    at = key.indexOf(q)
  if (at < 0) {
    el.setText(text)
    return
  }
  let start = full ? 0 : Math.max(0, at - 28)
  const end = full ? text.length : Math.min(text.length, start + Math.max(90, q.length + 40))
  if (start) el.appendText('…')
  while (start < end) {
    const i = key.indexOf(q, start)
    if (i < 0 || i + q.length > end) break
    el.appendText(text.slice(start, i))
    el.createEl('mark', { text: text.slice(i, i + q.length) })
    start = i + q.length
  }
  el.appendText(text.slice(start, end) + (end < text.length ? '…' : ''))
}

type Candidates = { q: string; scope: string; ready: boolean; words: Hit[]; body: Hit[] }

// Keep the original example markup and link handlers intact, even when a
// phrase spans the marked source word. Skip field labels and other senses.
function matchRange(hit: HTMLElement, query: string, offset?: number): Range | undefined {
  const value: Element | null = hit.matches('article') ? hit.querySelector('h1 > a')
    : hit.matches('.vl-field') ? hit.lastElementChild
    : hit.querySelector('blockquote > p') ?? hit
  if (!value) return
  const doc: Document = value.ownerDocument
  const walker = doc.createTreeWalker(value, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (offset !== undefined || !node.parentElement?.closest('strong, .vl-placed') || hit.matches('.vl-field'))
      nodes.push(node as Text)
  }
  const text = nodes.map(node => node.data).join('')
  let start = offset ?? text.toLowerCase().indexOf(query)
  if (offset !== undefined && text.slice(start, start + query.length) !== query) return
  if (start < 0) return
  let end = start + query.length
  const range = doc.createRange()
  for (const node of nodes) {
    if (start >= 0 && start < node.length) range.setStart(node, start)
    if (end <= node.length) {
      range.setEnd(node, end)
      return range
    }
    start -= node.length
    end -= node.length
  }
}

export function indicateMatch(hit: HTMLElement, query: string, offset?: number) {
  const win = hit.ownerDocument.defaultView
  const registry = win?.CSS.highlights
  const range = registry && win.Highlight && matchRange(hit, query, offset)
  const name = 'vl-book-match'
  if (range) {
    if (!registry.has(name)) registry.set(name, new win.Highlight())
    registry.get(name)!.add(range)
  } else hit.addClass('vl-found-field')
  hit.addClass('vl-found')
  const clear = () => {
    window.clearTimeout(timer)
    hit.removeClass('vl-found', 'vl-found-field')
    if (range) {
      const markers = registry.get(name)
      markers?.delete(range)
      if (!markers?.size) registry.delete(name)
    }
  }
  const timer = window.setTimeout(clear, 2000)
  return clear
}

// Keep unranked candidates in file order. A longer prefix can change a word's rank.
export function filterHits(words: Hit[], rows: Hit[][], q: string, scope: string, ready: boolean,
  previous?: Candidates) {
  const prior = previous && previous.scope === scope && previous.ready === ready &&
    q.startsWith(previous.q) ? previous : undefined
  const candidates: Candidates = { q, scope, ready, words: [], body: [] }
  const exact: Hit[] = [], prefix: Hit[] = [], part: Hit[] = []
  if (scope === 'all' || scope === 'word') {
    for (const hit of prior?.words ?? words) {
      const key = hit.row.key
      if (key === q) exact.push(hit)
      else if (key.startsWith(q)) prefix.push(hit)
      else if (key.includes(q)) part.push(hit)
      else continue
      candidates.words.push(hit)
    }
  }
  if (ready && scope !== 'word') {
    if (prior) {
      for (const hit of prior.body)
        if (hit.row.key.includes(q)) candidates.body.push(hit)
    } else {
      for (const group of rows)
        for (const hit of group)
          if ((scope === 'all' || scope === hit.row.kind) && hit.row.key.includes(q))
            candidates.body.push(hit)
    }
  }
  return { candidates, matches: exact.concat(prefix, part, candidates.body) }
}

export function bookSearch(
  wrap: HTMLElement,
  files: TFile[],
  current: () => boolean,
  readRows: (file: TFile, retry: boolean) => Promise<Row[] | BookFailure | null>,
  locate: (index: number, target: string, query: string) => Promise<void>,
  failures?: { change: (file: TFile, reason?: BookFailure) => void; open: (file: TFile) => void },
) {
  const bar = wrap.createDiv('vl-find')
  const icon = bar.createSpan()
  setIcon(icon, 'search')
  const input = bar.createEl('input', {
    type: 'search',
    placeholder: '搜索全部词条',
    attr: {
      'aria-label': '搜索全部词条',
      autocomplete: 'off',
      spellcheck: 'false',
      enterkeyhint: 'search',
    },
  })
  const scope = bar.createEl('select', { cls: 'vl-scope', attr: { 'aria-label': '搜索范围' } })
  scope.createEl('option', { value: 'all', text: '全部' })
  for (const [value, text] of Object.entries(labels)) scope.createEl('option', { text, value })
  const close = bar.createEl('button', { attr: { 'aria-label': '清空搜索' } })
  setIcon(close, 'x')
  const menu = bar.createDiv('vl-matches')
  menu.hidden = close.hidden = true
  type Slot = {
    file: TFile
    word: Hit
    body: Hit[]
    revision: number
    state: 'unread' | 'success' | 'failed' | 'updating'
  }
  const byId: Slot[] = []
  const slotFor = (file: TFile): Slot => {
    const text = clean(file.basename.slice(4))
    const slot: Slot = { file, word: { index: byId.length, row: { text, key: text.toLowerCase(), target: '', kind: 'word', detail: '' } },
      body: [], revision: 0, state: 'unread' }
    byId.push(slot)
    return slot
  }
  // A recovered header can insert a file before existing results. Hit IDs and
  // in-flight revisions remain tied to the file while the displayed order changes.
  const slots = files.map(slotFor)
  const words = slots.map(slot => slot.word), rows = slots.map(slot => slot.body)
  let restore: Hit | undefined
  let previous: Candidates | undefined
  let matches: Hit[] = [],
    active = 0,
    ready = false,
    building = false,

    query = ''
  const failed = new Map<Slot, BookFailure>()
  const setRows = (slot: Slot, fields?: Row[] | BookFailure) => {
    slot.body.length = 0
    previous = undefined
    if (typeof fields === 'string') {
      slot.state = 'failed'
      failed.set(slot, fields)
      failures?.change(slot.file, fields)
    } else {
      slot.state = fields ? 'success' : 'updating'
      failed.delete(slot)
      failures?.change(slot.file)
      for (const row of fields ?? []) slot.body.push({ row, index: slot.word.index })
    }
  }
  async function build(retry?: Slot[]) {
    if (building || ready !== !!retry || !current()) return
    const batch = retry ?? slots.slice()
    building = true
    let last = performance.now()
    try {
      for (let start = 0; start < batch.length; start += 16) {
        if (!current()) return
        await Promise.all(batch.slice(start, start + 16).map(async slot => {
          if (slot.state !== (retry ? 'failed' : 'unread')) return
          const revision = slot.revision
          let fields: Row[] | BookFailure | null
          try {
            fields = await readRows(slot.file, !!retry)
          } catch {
            fields = 'unreadable'
          }
          if (!current() || revision !== slot.revision) return
          setRows(slot, fields ?? 'unreadable')
        }))
        if (!current()) return
        if (performance.now() - last > 5) {
          const status = menu.querySelector<HTMLElement>('[role=status]')
          if (!menu.hidden && scope.value !== 'word' && status)
            status.setText('正在索引正文 ' + Math.min(start + 16, batch.length) + ' / ' + batch.length)
          const scheduler = (window as Window & { scheduler?: { yield?: () => Promise<void> } }).scheduler
          if (scheduler?.yield) await scheduler.yield()
          else await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()))
          last = performance.now()
        }
      }
    } catch {
      // A failed scheduling step must leave the unvisited rows retryable.
      if (current()) for (const slot of batch) {
        if (slot.state !== 'unread') continue
        setRows(slot, 'unreadable')
      }
    } finally {
      building = false
      if (current()) {
        ready = true
        if (!menu.hidden && scope.value !== 'word') search(true)
      }
    }
  }
  const size = 8
  const hide = () => {
    menu.hidden = true
    wrap.removeClass('vl-search-open')
    input.setAttribute('aria-expanded', 'false')
  }
  // Leaving search preserves the query. Only Escape, clear and a confirmed
  // match reset it. Ignore scrolling inside results and layout-driven scrolls.
  const dismiss = () => {
    if (!menu.hidden) hide()
    const focused = bar.ownerDocument.activeElement
    if (focused && bar.contains(focused)) (focused as HTMLElement).blur()
  }
  const reset = () => {
    dismiss()
    previous = undefined
    matches = []
    input.value = ''
    close.hidden = true
  }
  let drawing = 0
  const choose = (i: number, version = drawing) => {
    if (!current() || menu.hidden || version !== drawing) return
    const item = matches[i]
    if (!item) return
    reset()
    void locate(slots.indexOf(byId[item.index]), item.row.target, query)
  }
  function draw() {
    const version = ++drawing
    const fragment = menu.ownerDocument.adoptNode(createFragment())
    menu.hidden = false
    wrap.addClass('vl-search-open')
    input.setAttribute('aria-expanded', 'true')
    const start = Math.floor(active / size) * size
    const top = fragment.createDiv('vl-find-top')
    top.createSpan({
      text:
        (!ready && scope.value !== 'word'
          ? '正在索引正文…'
          : matches.length
            ? '共 ' + matches.length + ' 项'
            : '未找到匹配内容') +
        (failed.size && scope.value !== 'word' ? ' · ' + failed.size + ' 条无法读取' : ''),
      attr: { role: 'status' },
    })
    if (ready && failed.size && scope.value !== 'word') {
      const retry = top.createEl('button', { text: '重试未索引项' })
      retry.disabled = building
      retry.onclick = () => {
        if (!current() || building || menu.hidden || version !== drawing) return
        retry.disabled = true
        void build([...failed.keys()])
      }
    }
    if (matches.length > size) {
      for (const d of [-1, 1]) {
        const btn = top.createEl('button', { attr: { 'aria-label': d < 0 ? '上一页' : '下一页' } })
        setIcon(btn, d < 0 ? 'chevron-left' : 'chevron-right')
        btn.disabled = d < 0 ? start === 0 : start + size >= matches.length
        btn.onclick = () => {
          restore = undefined
          active = start + d * size
          draw()
        }
      }
    }
    if (ready && failed.size && scope.value !== 'word') {
      const open = menu.querySelector<HTMLDetailsElement>('.vl-index-failures')?.open
      const details = fragment.createEl('details', { cls: 'vl-index-failures' })
      details.open = !!open
      details.createEl('summary', { text: '未索引项 ' + failed.size })
      const failuresList = details.createDiv('vl-index-failure-list')
      for (const [slot, reason] of failed) {
        const name = slot.file.path ?? slot.file.basename
        const item = failuresList.createDiv('vl-index-failure')
        item.dataset.path = name
        item.createDiv({ text: failureText[reason] + '：' + name })
        const retry = item.createEl('button', { cls: 'vl-index-retry', text: '重试', attr: { 'aria-label': '重试 ' + name } })
        retry.disabled = building
        retry.onclick = () => {
          if (!current() || building || menu.hidden || version !== drawing) return
          retry.disabled = true
          return build([slot])
        }
        if (failures) item.createEl('button', { text: '打开原笔记' }).onclick = () => {
          if (current() && !menu.hidden && version === drawing && failed.has(slot)) failures.open(slot.file)
        }
      }
    }
    const list = fragment.createDiv('vl-find-list')
    matches.slice(start, start + size).forEach(({ row: item, index }, j) => {
      const i = start + j
      const slot = byId[index], rank = slots.indexOf(slot)
      const b = list.createEl('button', { cls: 'vl-match', attr: { 'data-index': String(rank) } })
      b.dataset.target = item.target
      b.dataset.kind = item.kind
      const line = b.createSpan({ cls: 'vl-result-title' })
      const name = line.createSpan()
      if (item.kind === 'word') snippet(name, item.text, query, true)
      else name.setText(slot.word.row.text)
      line.createEl('small', {
        text:
          item.kind === 'word'
            ? '第 ' + (rank + 1) + ' 词'
            : item.kind === 'extra'
              ? item.detail
              : labels[item.kind] + ' · ' + item.detail,
      })
      if (item.kind !== 'word') snippet(b.createSpan({ cls: 'vl-snippet' }), item.text, query)
      b.toggleClass('is-active', active === i)
      b.onclick = () => choose(i, version)
    })
    menu.replaceChildren(fragment)
    if (active === start) return
    const selected = list.querySelector<HTMLElement>('.is-active')
    if (selected)
      list.scrollTop = Math.max(0, selected.offsetTop + selected.offsetHeight - list.clientHeight)
  }
  const search = (keep = false, target?: Hit) => {
    if (!keep) restore = undefined
    const q = fold(input.value)
    close.hidden = !input.value
    if (!q) {
      previous = undefined
      matches = []
      hide()
      return
    }
    query = q
    const selected = target ?? (keep && matches[active])
    const result = filterHits(words, rows, q, scope.value, ready, previous)
    previous = result.candidates
    matches = result.matches
    active = selected ? Math.max(0, matches.findIndex(h => h.index === selected.index &&
      h.row.target === selected.row.target)) : 0
    if (scope.value !== 'word' && !ready) void build()
    draw()
  }
  input.oninput = () => search()
  input.onfocus = () => {
    if (menu.hidden) search()
  }
  input.onclick = () => {
    if (menu.hidden) search()
  }
  scope.onchange = () => search()
  close.onclick = reset
  bar.onpointerdown = (e) => {
    if ((e.target as Element).closest('button') && e.pointerType === 'mouse') e.preventDefault()
  }
  bar.addEventListener('focusout', (e) => {
    if (e.relatedTarget && !bar.contains(e.relatedTarget as Node)) hide()
  })
  const root = wrap.parentElement!
  root.addEventListener(
    'pointerdown',
    (e) => {
      if (!bar.contains(e.target as Node)) dismiss()
    },
    true,
  )
  root.addEventListener(
    'wheel',
    (e) => {
      if (e.deltaY && !e.ctrlKey && !menu.contains(e.target as Node)) dismiss()
    },
    { passive: true },
  )
  root.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length === 1 && !menu.contains(e.target as Node)) dismiss()
    },
    { passive: true },
  )
  bar.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.preventDefault()
      reset()
      return
    }
    if (menu.hidden || e.target !== input) return
    if (e.key === 'Enter') {
      e.preventDefault()
      choose(active)
    } else if (matches.length && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      restore = undefined
      const previous = active
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
      if (Math.floor(previous / size) !== Math.floor(active / size)) draw()
      else {
        const list = menu.querySelector<HTMLElement>('.vl-find-list')!
        const selected = list.children[active % size] as HTMLElement
        list.children[previous % size].removeClass('is-active')
        selected.addClass('is-active')
        const top = selected.getBoundingClientRect().top - list.getBoundingClientRect().top
        if (top < 0) list.scrollTop += top
        else if (top + selected.offsetHeight > list.clientHeight)
          list.scrollTop += top + selected.offsetHeight - list.clientHeight
      }
    }
  }
  const update = (rank: number, fields?: Row[] | BookFailure) => {
    if (!current()) return
    const slot = slots[rank], index = slot.word.index
    slot.revision++
    setRows(slot, fields)
    if (ready && !menu.hidden && scope.value !== 'word') {
      if (!fields && matches[active]?.index === index) restore ??= matches[active]
      if (fields && restore?.index === index) {
        const target = restore
        restore = undefined
        search(true, target)
      } else search(true)
    }
  }
  const insert = (rank: number, file: TFile, fields: Row[] | BookFailure) => {
    if (!current()) return
    const slot = slotFor(file)
    slots.splice(rank, 0, slot)
    words.splice(rank, 0, slot.word)
    rows.splice(rank, 0, slot.body)
    setRows(slot, fields)
    if (!menu.hidden) search(true)
  }
  return { bar, update, insert }
}
