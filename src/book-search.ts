import { setIcon, type TFile } from 'obsidian'

import { groupContexts, type Entry } from './entry-format'
const clean = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ')
const fold = (s: string) => clean(s).toLowerCase()
const labels = {
  word: '词头',
  extra: '自定义字段',
  zh: '中文释义',
  en: '英文释义',
  example: '原文例句',
  meaning: '文中意思',
}
type Kind = keyof typeof labels
type Row = { kind: Kind; text: string; key: string; target: string; detail: string }
type Hit = { row: Row; index: number }
export function searchRows(entry: Entry) {
  const rows: Row[] = []
  const add = (kind: Kind, value: string, id: string, detail: string) => {
    const text = clean(value)
    if (text) rows.push({ kind, text, key: text.toLowerCase(), target: kind + '-' + id, detail })
  }
  const bySense = groupContexts(entry)
  entry.senses.forEach((s, i) => {
    const sense = '义项 ' + (i + 1)
    add('zh', s.zh, s.id, sense)
    add('en', s.en, s.id, sense)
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
function matchRange(hit: HTMLElement, query: string) {
  const value = hit.matches('article') ? hit.querySelector('h1 > a')
    : hit.matches('.vl-field') ? hit.lastElementChild
    : hit.querySelector('blockquote > p') ?? hit
  if (!value) return
  const doc = value.ownerDocument
  const walker = doc.createTreeWalker(value, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement?.closest('strong, .vl-placed') || hit.matches('.vl-field'))
      nodes.push(node as Text)
  }
  const text = nodes.map(node => node.data).join('')
  let start = text.toLowerCase().indexOf(query)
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

export function indicateMatch(hit: HTMLElement, query: string) {
  const win = hit.ownerDocument.defaultView
  const registry = win?.CSS.highlights
  const range = registry && win.Highlight && matchRange(hit, query)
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
  readRows: (file: TFile) => Promise<Row[] | null>,
  locate: (index: number, target: string, query: string) => Promise<void>,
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
  const words: Hit[] = files.map((file, index) => {
    const text = clean(file.basename.slice(4))
    return { index, row: { text, key: text.toLowerCase(), target: '', kind: 'word', detail: '' } }
  })
  let restore: Hit | undefined
  let previous: Candidates | undefined
  let matches: Hit[] = [],
    active = 0,
    ready = false,
    building = false,

    query = ''
  const failed = new Set<number>()
  const revisions = new Map<number, number>()
  const rows: Hit[][] = []
  async function build() {
    if (building || ready) return
    building = true
    let last = performance.now()
    for (let start = 0; start < files.length; start += 16) {
      if (!current()) return
      await Promise.all(
        files.slice(start, start + 16).map(async (file, j) => {
          const index = start + j
          if (rows[index]) return
          const revision = revisions.get(index)
          const fields = await readRows(file)
          if (!current() || revision !== revisions.get(index)) return
          if (!fields) failed.add(index)
          rows[index] = fields?.map(row => ({ row, index })) || []
        }),
      )
      if (performance.now() - last > 5) {
        const status = menu.querySelector<HTMLElement>('[role=status]')
        if (!menu.hidden && scope.value !== 'word' && status)
          status.setText(
            '正在索引正文 ' + Math.min(start + 16, files.length) + ' / ' + files.length,
          )
        // Yield to input without waiting for a display frame on newer WebViews.
        const scheduler = (window as Window & { scheduler?: { yield?: () => Promise<void> } }).scheduler
        if (scheduler?.yield) await scheduler.yield()
        else await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()))
        last = performance.now()
      }
    }
    if (!current()) return
    ready = true
    if (!menu.hidden && scope.value !== 'word') search(true)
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
  const choose = (i: number) => {
    const item = matches[i]
    if (!item) return
    reset()
    void locate(item.index, item.row.target, query)
  }
  function draw() {
    const fragment = menu.ownerDocument.createDocumentFragment()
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
    const list = fragment.createDiv('vl-find-list')
    matches.slice(start, start + size).forEach(({ row: item, index }, j) => {
      const i = start + j
      const b = list.createEl('button', { cls: 'vl-match', attr: { 'data-index': String(index) } })
      b.dataset.target = item.target
      b.dataset.kind = item.kind
      const line = b.createSpan({ cls: 'vl-result-title' })
      const name = line.createSpan()
      if (item.kind === 'word') snippet(name, item.text, query, true)
      else name.setText(words[index].row.text)
      line.createEl('small', {
        text:
          item.kind === 'word'
            ? '第 ' + (index + 1) + ' 词'
            : item.kind === 'extra'
              ? item.detail
              : labels[item.kind] + ' · ' + item.detail,
      })
      if (item.kind !== 'word') snippet(b.createSpan({ cls: 'vl-snippet' }), item.text, query)
      b.toggleClass('is-active', active === i)
      b.onclick = () => choose(i)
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
  const update = (index: number, fields?: Row[]) => {
    previous = undefined
    if (!building && !ready) return
    revisions.set(index, (revisions.get(index) ?? 0) + 1)
    failed.delete(index)
    rows[index] = fields?.map(row => ({ row, index })) ?? []
    if (ready && !menu.hidden && scope.value !== 'word') {
      if (!fields && matches[active]?.index === index) restore ??= matches[active]
      if (fields && restore?.index === index) {
        const target = restore
        restore = undefined
        search(true, target)
      } else search(true)
    }
  }
  return { bar, update }
}
