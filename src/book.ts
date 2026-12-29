import { groupContexts } from './entry-format'
import { bookNavigation } from './book-navigation'
import { layoutFields, senseHosts } from './field-layout'
import { bookSearch, indicateMatch, searchRows } from './book-search'
import { MarkdownView, Notice, Platform, TFile, TFolder, type WorkspaceLeaf } from 'obsidian'
import type Lab from './main'
import { valid } from './core'
import { entryHeader, localDateText, type Entry } from './store'

type Segment = { start: number; end: number; height: number; estimated?: boolean }
type Page = {
  files?: TFile[]
  prepare?: (file: TFile) => ((entry: Entry) => void) | undefined
  chunks: Segment[]
  chrome?: ResizeObserver
  showNavigation?: () => void
  window?: IntersectionObserver
  path: string
  root: HTMLElement
  observer?: IntersectionObserver
  count: number
}
export class Book {
  pages = new Map<MarkdownView, Page>()
  positions = new Map<string, { top: number; folder: string; chunks: Segment[] }>()
  dates = new WeakMap<TFile, number>()
  parsed = new WeakMap<TFile, Entry>()
  fields = new WeakMap<TFile, ReturnType<typeof searchRows>>()
  private revisions = new WeakMap<TFile, number>()
  private reading = new WeakMap<TFile, Promise<Entry | null>>()
  private ribbon: HTMLElement
  timer = 0
  constructor(private l: Lab) {
    const { workspace: w, vault: v } = l.app
    const schedule = () => {
      window.clearTimeout(this.timer)
      this.timer = window.setTimeout(() => this.sync(), 50)
    }
    l.registerEvent(
      w.on('file-open', (file) => {
        schedule()
        if (file?.name === '00_Vocabulary.md')
          queueMicrotask(() => {
            if (l.enabled) this.sync()
          })
      }),
    )
    l.registerEvent(w.on('layout-change', schedule))
    l.registerEvent(w.on('active-leaf-change', schedule))
    const changed = (f: { path: string }, old = '') => {
      if (f instanceof TFile) this.invalidate(f)
      const affectsFolder = (path: string) => !!path && (l.cfg.folder === path || l.cfg.folder.startsWith(path + '/'))
      if (l.appearance.managed(f.path) || l.appearance.managed(old) ||
        affectsFolder(f.path) || affectsFolder(old)) this.refresh()
      else schedule()
    }
    l.registerEvent(v.on('create', (f) => changed(f)))
    l.registerEvent(v.on('delete', (f) => changed(f)))
    l.registerEvent(v.on('rename', changed))
    l.registerEvent(
      v.on('modify', (f) => {
        if (!(f instanceof TFile)) return
        this.invalidate(f)
        if (l.appearance.managed(f.path) && this.pages.size) void this.patch(f)
      }),
    )
    l.register(() => {
      window.clearTimeout(this.timer)
      for (const view of this.pages.keys()) this.close(view)
    })
    this.ribbon = l.addRibbonIcon('book-open', '打开词汇书', () => void this.open())
    this.ribbon.hidden = !l.hasSource()
    l.addCommand({
      id: 'open-book',
      name: '打开词汇书',
      checkCallback: (checking) => {
        if (!l.hasSource()) return false
        if (!checking) void this.open()
        return true
      },
    })
    l.addCommand({
      id: 'write-book-index',
      name: '更新词汇书 Markdown 目录',
      checkCallback: (checking) => {
        const view = l.current()
        const page = view && this.pages.get(view)
        if (
          !page?.files?.length ||
          !view?.file ||
          view.getMode() !== 'preview' ||
          page.path !== view.file.path
        )
          return false
        if (!checking) void this.writeIndex(view, page)
        return true
      },
    })
    w.onLayoutReady(() => {
      if (l.enabled) schedule()
    })
  }
  private invalidate(file: TFile) {
    this.revisions.set(file, (this.revisions.get(file) ?? 0) + 1)
    this.reading.delete(file)
    this.dates.delete(file)
    this.parsed.delete(file)
    this.fields.delete(file)
  }
  private loadEntry(file: TFile) {
    const pending = this.reading.get(file)
    if (pending) return pending
    const job = this.l.flow.store.read(file.path, true).catch(() => null).finally(() => {
      if (this.reading.get(file) === job) this.reading.delete(file)
    })
    this.reading.set(file, job)
    return job
  }
  private async patch(file: TFile) {
    const path = file.path
    const revision = this.revisions.get(file)
    const valid = () => this.l.enabled && this.revisions.get(file) === revision
    try {
      const updates = Array.from(this.pages.values(), page => page.prepare?.(file))
      if (updates.some(update => !update)) return this.refresh()
      const entry = await this.loadEntry(file)
      if (!valid()) return
      if (!entry || entry.path !== path || file.path !== path ||
          this.l.app.vault.getAbstractFileByPath(path) !== file ||
          !this.l.appearance.managed(path)) return this.refresh()
      this.dates.set(file, entry.collectedAt)
      this.fields.set(file, searchRows(entry))
      for (const update of updates) update?.(entry)
    } catch {
      if (valid()) this.refresh()
    }
  }
  private bookPaths() {
    const { cfg, dir } = this.l
    if (!valid(cfg, dir)) return []
    const folders = cfg.bookFolder ? [cfg.bookFolder] : cfg.sources
    return folders
      .filter(
        (p) =>
          typeof p === 'string' &&
          !p.split('/').some((x) => !x || x.startsWith('.') || x.includes('\\')) &&
          dir(p),
      )
      .map((p) => p + '/00_Vocabulary.md')
  }
  destination() {
    const { app } = this.l
    const paths = this.bookPaths()
    if (!paths.length) return
    const file = paths.map((p) => app.vault.getFileByPath(p)).find(Boolean)
    return { file, path: file?.path ?? paths[0] }
  }
  private opening = false
  async open(target?: WorkspaceLeaf) {
    if (this.opening || !this.l.hasSource()) return false
    const dest = this.destination()
    if (!dest) {
      new Notice('请在 Vocabulary Lab 设置中检查文稿、词条和词汇书目录')
      return false
    }
    this.opening = true
    try {
      const { vault, workspace } = this.l.app
      const file = dest.file ?? (await vault.create(dest.path, '# 词汇书\n'))
      if (!this.l.enabled || this.destination()?.path !== file.path) return false
      // Commands can originate in a sidebar, an empty tab or an editor.
      // Reuse a book in the main workspace without navigating a pinned note.
      const main = target ?? workspace.getMostRecentLeaf(workspace.rootSplit)
      const existing = workspace
        .getLeavesOfType('markdown')
        .find(
          (leaf) =>
            leaf.getRoot() === workspace.rootSplit && leaf.getViewState().state?.file === file.path,
        )
      if (Platform.isMobile) {
        workspace.leftSplit.collapse()
        workspace.rightSplit.collapse()
        if (activeDocument !== workspace.containerEl.ownerDocument && activeDocument.body.hasClass('is-sidebar-web-view'))
          window.dispatchEvent(new Event('focus'))
      }
      const leaf =
        existing ?? (main && !main.getViewState().pinned ? main : workspace.getLeaf(!!main))
      if (!existing || existing.getViewState().state?.mode !== 'preview')
        await leaf.openFile(file, { state: { mode: 'preview' } })
      await workspace.revealLeaf(leaf)
      workspace.setActiveLeaf(leaf, { focus: true })
      if (this.l.enabled) this.sync()
      return true
    } catch {
      new Notice('无法打开词汇书，请检查目录权限和同名文件：' + dest.path)
      return false
    } finally {
      this.opening = false
    }
  }
  private async writeIndex(view: MarkdownView, page: Page) {
    const file = view.file,
      files = page.files,
      l = this.l
    if (!file || !files?.length) return
    const begin = '<!-- vl-index -->',
      end = '<!-- /vl-index -->'
    try {
      if (
        l.app.workspace
          .getLeavesOfType('markdown')
          .some(
            (leaf) =>
              leaf.view instanceof MarkdownView &&
              leaf.view.file === file &&
              leaf.view.getMode() === 'source',
          )
      )
        throw Error('请先保存并关闭目录的编辑窗口')
      const links = files.map((f) => {
        if (!l.appearance.managed(f.path) || /[#^|[\]\r\n]/.test(f.path))
          throw Error('词条目录已变化或路径无效')
        return '- [[' + f.path.slice(0, -3) + '|' + f.basename.slice(4) + ']]'
      })
      await l.app.vault.process(file, (text) => {
        if (
          !l.enabled ||
          this.pages.get(view) !== page ||
          view.file !== file ||
          page.path !== file.path ||
          !this.bookPaths().includes(file.path)
        )
          throw Error('词汇书已切换')
        const eol = text.includes('\r\n') ? '\r\n' : '\n'
        const chunk = [begin, ...links, end].join(eol)
        if (!text.includes(begin) && !text.includes(end))
          return text + (text ? eol + eol : '') + chunk + eol
        const parts = text.split(begin),
          rest = parts[1]?.split(end)
        if (
          parts.length !== 2 ||
          rest?.length !== 2 ||
          parts[0].includes(end) ||
          !rest[0].split(/\r?\n/).every((line) => !line.trim() || /^- \[\[[^[\]]+\]\]$/.test(line))
        )
          throw Error('目录标记内存在手写内容，已停止更新')
        return parts[0] + chunk + rest[1]
      })
      new Notice('已更新 ' + links.length + ' 个词条链接', 1400)
    } catch (e) {
      new Notice(e instanceof Error ? e.message : '目录更新失败')
    }
  }
  close(v: MarkdownView) {
    const page = this.pages.get(v)
    if (!page) return
    page.showNavigation?.()
    page.chrome?.disconnect()
    page.window?.disconnect()
    if (page.chunks.length) {
      for (const box of page.root.querySelectorAll<HTMLElement>('[data-segment]')) {
        if (!box.childElementCount) continue
        const h = box.getBoundingClientRect().height
        if (h) page.chunks[Number(box.dataset.segment)].height = h
      }
      this.positions.set(page.path, {
        top: page.root.scrollTop,
        chunks: page.chunks,
        folder: page.root.dataset.folder!,
      })
    }
    page.observer?.disconnect()
    page.root.remove()
    v.contentEl.removeClass('vl-reading-book')
    v.containerEl.removeClass('vl-book-leaf')
    this.pages.delete(v)
  }
  refresh() {
    for (const v of this.pages.keys()) this.close(v)
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.sync(), 90)
  }
  restyle() {
    for (const { root } of this.pages.values())
      for (const el of root.querySelectorAll<HTMLElement>('article')) {
        el.toggleClass('vl-entry', this.l.appearance.look.style !== 'plain')
        this.l.appearance.apply(el)
      }
  }
  private setReading(v: MarkdownView) {
    const reading = v.getMode() === 'preview'
    v.contentEl.toggleClass('vl-reading-book', reading)
    v.containerEl.toggleClass('vl-book-leaf', reading)
  }
  sync() {
    const l = this.l
    this.ribbon.hidden = !l.hasSource()
    const live = new Set<MarkdownView>()
    for (const leaf of l.app.workspace.getLeavesOfType('markdown')) {
      const v = leaf.view
      if (
        !(v instanceof MarkdownView) ||
        !v.file ||
        !valid(l.cfg, l.dir) ||
        !this.bookPaths().includes(v.file.path)
      )
        continue
      const path = v.file.path
      live.add(v)
      if (this.pages.get(v)?.path !== path) {
        this.close(v)
        const root = v.contentEl.createDiv('vl-book')
        root.dataset.folder = l.cfg.folder
        const page: Page = { path, root, count: 0, chunks: [] }
        this.pages.set(v, page)
        if (Platform.isMobile) {
          const header = v.containerEl.querySelector<HTMLElement>('.view-header')
          if (header) {
            // Older shells reserve space above the pane. Only subtract overlap.
            const measure = () => {
              if (!root.isConnected || !v.contentEl.clientHeight) return
              // A retracted header is translated off screen, not resized.
              if (root.ownerDocument.body.classList.contains('is-hidden-nav')) return
              const bar = header.getBoundingClientRect()
              if (!bar.height) return root.style.removeProperty('--vl-header-overlap')
              const overlap = Math.max(0, bar.bottom - v.contentEl.getBoundingClientRect().top)
              root.style.setProperty('--vl-header-overlap', overlap + 'px')
            }
            page.chrome = new ResizeObserver(measure)
            page.chrome.observe(header)
            page.chrome.observe(v.contentEl)
            measure()
          }
        }
        if (v.getMode() !== 'preview') {
          const state = leaf.getViewState()
          void leaf.setViewState({ ...state, state: { ...state.state, mode: 'preview' } })
        }
        // A fully cached load can restore scrollTop synchronously. Show the
        // scroll container before measuring it, even on that fast path.
        this.setReading(v)
        void this.load(v, page)
        continue
      }
      this.setReading(v)
      if (v !== l.current() || v.getMode() !== 'preview') this.pages.get(v)?.showNavigation?.()
    }
    for (const view of this.pages.keys()) if (!live.has(view)) this.close(view)
  }
  async load(v: MarkdownView, page: Page) {
    const { l } = this,
      { root, path } = page
    const current = () => this.pages.get(v) === page && v.file?.path === path && l.enabled
    const folder = l.app.vault.getAbstractFileByPath(l.cfg.folder)
    if (!(folder instanceof TFolder)) return
    const wrap = root.createDiv('vl-pages')
    const toolbar = wrap.createDiv('vl-book-tools')
    const head = toolbar.createDiv('vl-book-head')
    head.createEl('h1', { text: '词汇书' })
    root.setAttribute('aria-label', '词汇书')
    root.setAttribute('role', 'region')
    const total = head.createSpan({ cls: 'vl-book-total' })
    // Only reveal on a short reverse scroll. Layout compensation and search
    // jumps update the reference position without changing the reading direction.
    let reference = 0
    let visible = true
    const navigation = Platform.isMobile ? bookNavigation(l.app, root.ownerDocument.body) : null
    const reveal = (show: boolean) => {
      if (show) navigation?.(true)
      else if (navigation && current() && l.current() === v && v.getMode() === 'preview')
        navigation(false)
      if (visible === show) return
      visible = show
      toolbar.toggleClass('is-retracted', !show)
    }
    if (navigation) page.showNavigation = () => reveal(true)
    const rememberPosition = () => {
      reference = Math.max(0, root.scrollTop)
    }
    const progress = head.createSpan({ text: '正在整理词条…' })
    const entries = wrap.createDiv()
    const more = wrap.createEl('button', { cls: 'vl-more', text: '加载更多' })
    more.disabled = true
    more.hidden = true
    const files = folder.children.filter(
      (f): f is TFile => f instanceof TFile && l.appearance.managed(f.path),
    )
    // Only first-save timestamps participate in ordering. Limit concurrent cold reads.
    type Stamp = [number, number, number]
    const missing = files.filter((f) => !this.dates.has(f))
    let dirty = false
    if (missing.length) {
      const saved = new Map<string, Stamp>()
      const cache: unknown = l.app.loadLocalStorage('vl-book-times')
      if (Array.isArray(cache))
        for (const row of cache) {
          if (
            Array.isArray(row) &&
            typeof row[0] === 'string' &&
            Array.isArray(row[1]) &&
            row[1].length === 3 &&
            row[1].every(Number.isFinite)
          )
            saved.set(row[0], row[1] as Stamp)
        }
      const pending = missing.filter((f) => {
        const memo = saved.get(f.path)
        if (
          this.revisions.has(f) ||
          !memo ||
          memo[0] !== f.stat.mtime ||
          memo[1] !== f.stat.size ||
          !Number.isFinite(memo[2])
        )
          return true
        this.dates.set(f, memo[2])
        return false
      })
      dirty = pending.length > 0 || saved.size !== files.length
      let next = 0,
        completed = files.length - pending.length,
        last = performance.now()
      const scan = async () => {
        while (current() && next < pending.length) {
          const f = pending[next++]
          if (!l.appearance.managed(f.path)) continue
          const revision = this.revisions.get(f)
          const body = await l.app.vault.cachedRead(f).catch(() => '')
          if (!current() || revision !== this.revisions.get(f)) return
          const header = entryHeader(body)
          if (header) this.dates.set(f, header.collectedAt)
          completed++
          if (completed % 16 === 0 && performance.now() - last > 60) {
            progress.setText('整理词条 ' + completed + ' / ' + files.length)
            last = performance.now()
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(16, pending.length) }, scan))
      if (!current()) return
    }
    const sorted = files
      .filter((f) => Number.isFinite(this.dates.get(f)))
      .sort((a, b) => this.dates.get(a)! - this.dates.get(b)! || a.path.localeCompare(b.path))
    if (dirty)
      try {
        l.app.saveLocalStorage(
          'vl-book-times',
          sorted.map((f) => [f.path, [f.stat.mtime, f.stat.size, this.dates.get(f)]]),
        )
      } catch {
        /* A full cache must not prevent reading. */
      }
    page.files = sorted
    total.setText('已收录 ' + sorted.length + ' 词')
    if (!sorted.length)
      entries.createEl('p', {
        cls: 'vl-empty',
        text: '还没有可展示的词条。在文稿中选词并确认收录后，词条会出现在这里。',
      })
    let busy = false
    const failed = new Set<number>()
    const large = sorted.length > 36
    // Limit layout work per scroll batch on phones. Sparse jumps keep coarse spacers.
    const scrollBatch = Platform.isMobile ? 6 : 10
    // Share concurrent reads without retaining search-only entries in the display cache.
    const stamps = sorted.map(file => this.dates.get(file))
    const indices = new Map(sorted.map((file, index) => [file, index]))
    const read = async (i: number) => {
      const file = sorted[i]
      if (!current() || !file || !l.appearance.managed(file.path)) return null
      const existing = this.parsed.get(file)
      if (existing) return existing
      const revision = this.revisions.get(file)
      const entry = await this.loadEntry(file)
      if (revision !== this.revisions.get(file)) return null
      if (entry && current()) this.parsed.set(file, entry)
      return entry
    }
    let sparse = false
    const status = () => {
      const loaded = !sparse && page.count < sorted.length ? '已加载 ' + page.count : ''
      const message = [loaded, failed.size ? failed.size + ' 条格式异常' : '']
        .filter(Boolean)
        .join(' · ')
      if (progress.textContent !== message) progress.setText(message)
      const hide = page.count >= sorted.length
      if (more.hidden !== hide) more.hidden = hide
    }
    status()
    const mounted = new WeakMap<HTMLElement, object>()
    const inflight = new WeakMap<HTMLElement, Promise<void>>()
    const mount = (box: HTMLElement, seg: Segment) => {
      const existing = inflight.get(box)
      if (existing) return existing
      const work = render(box, seg).finally(() => inflight.delete(box))
      inflight.set(box, work)
      return work
    }
    const render = async (box: HTMLElement, seg: Segment) => {
      if (mounted.has(box) || !current()) return
      const token = {}
      mounted.set(box, token)
      const group = sorted.slice(seg.start, seg.end)
      let rows: (Entry | null)[]
      // A segment may be waiting on a slow neighbour when another row changes.
      for (;;) {
        const versions = group.map(file => this.revisions.get(file))
        rows = await Promise.all(group.map((_, j) => read(seg.start + j)))
        if (!current() || mounted.get(box) !== token) return
        if (group.every((file, i) => versions[i] === this.revisions.get(file))) break
      }
      const frag = createDiv()
      rows.forEach((entry, j) => {
        const index = seg.start + j
        if (entry) {
          failed.delete(index)
          this.article(frag, entry, path, index)
          ;(frag.lastElementChild as HTMLElement).dataset.wordIndex = String(index)
        } else failed.add(index)
      })
      const oldHeight = seg.height
      const above =
        oldHeight &&
        box.getBoundingClientRect().bottom <=
          root.getBoundingClientRect().top + toolbar.offsetHeight + 4
      box.replaceChildren(...Array.from(frag.children))
      box.style.removeProperty('height')
      seg.estimated = false
      if (above) {
        root.scrollTop += box.getBoundingClientRect().height - oldHeight
        rememberPosition()
      }
      status()
    }
    // Keep measured space in the scroll track, but release off-screen article trees.
    page.window = new IntersectionObserver(
      (items) => {
        if (!current() || !root.clientHeight) return
        for (const item of items) {
          const box = item.target as HTMLElement,
            seg = page.chunks[Number(box.dataset.segment)]
          if (item.isIntersecting) void mount(box, seg)
          else if (box.childElementCount && item.boundingClientRect.height) {
            seg.height = item.boundingClientRect.height
            box.setCssStyles({ height: seg.height + 'px' })
            mounted.delete(box)
            box.empty()
          }
        }
      },
      { root, rootMargin: '1800px 0px' },
    )
    const add = (seg: Segment) => {
      const box = entries.createDiv()
      box.dataset.segment = String(page.chunks.length)
      page.chunks.push(seg)
      page.count = seg.end
      if (seg.estimated) sparse = true
      if (seg.height) box.setCssStyles({ height: seg.height + 'px' })
      if (large) page.window!.observe(box)
      return box
    }
    const batch = async () => {
      if (busy || !current() || page.count >= sorted.length) return
      busy = true
      more.disabled = true
      page.observer?.unobserve(more)
      const seg = {
        start: page.count,
        end: Math.min(page.count + (large && page.count ? scrollBatch : 3), sorted.length),
        height: 0,
      }
      await mount(add(seg), seg)
      if (!current()) return
      more.disabled = false
      busy = false
      if (!more.hidden) page.observer?.observe(more)
    }
    more.onclick = () => void batch()
    let request = 0
    let clearMatch: (() => void) | undefined
    const { bar, update } = bookSearch(
      wrap,
      sorted,
      current,
      async (file) => {
        if (!current() || !l.appearance.managed(file.path)) return null
        const memo = this.fields.get(file)
        if (memo) return memo
        const revision = this.revisions.get(file)
        const entry = this.parsed.get(file) ?? (await this.loadEntry(file))
        if (!entry || !current() || revision !== this.revisions.get(file)) return null
        const fields = searchRows(entry)
        this.fields.set(file, fields)
        return fields
      },
      async (index, target, query) => {
        const ticket = ++request
        const live = () => current() && ticket === request
        if (!live()) return
        // Skip unloaded ranges with cheap, measured-on-demand spacers.
        while (busy && live())
          await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()))
        if (!live()) return
        page.observer?.unobserve(more)
        const estimate = Math.max(240, entries.clientHeight / Math.max(1, page.count)) || 400
        while (page.count <= index) {
          const start = page.count,
            end = Math.min(sorted.length, start + (large ? 10 : 3))
          const seg = { start, end, height: large ? (end - start) * estimate : 0, estimated: large }
          const box = add(seg)
          if (!large) await mount(box, seg)
          if (!live()) return
        }
        const at = page.chunks.findIndex((seg) => seg.start <= index && seg.end > index)
        const box = entries.children[at] as HTMLElement
        await mount(box, page.chunks[at])
        if (!live()) return
        status()
        const article = box.querySelector<HTMLElement>('[data-word-index="' + index + '"]')
        const hit = target
          ? article?.querySelector<HTMLElement>(
              '[data-vl-target="' + target + '"],[data-vl-aliases~="' + target + '"]',
            )
          : article
        if (hit) {
          const context = target
            ? Math.min(
                root.clientHeight * 0.32,
                Math.max(0, hit.getBoundingClientRect().top - article!.getBoundingClientRect().top),
              )
            : 0
          reveal(true)
          const top = toolbar.offsetHeight + 2 + context
          root.scrollTop += hit.getBoundingClientRect().top - root.getBoundingClientRect().top - top
          rememberPosition()
          clearMatch?.()
          clearMatch = indicateMatch(hit, query)
        } else new Notice('该词条格式异常，无法定位')
        if (!more.hidden) page.observer?.observe(more)
      },
    )
    page.prepare = file => {
      const index = indices.get(file)
      if (index === undefined || !current() || folder.path !== l.cfg.folder) return
      update(index)
      return entry => {
        if (!current()) return
        if (entry.collectedAt !== stamps[index]) return this.refresh()
        update(index, this.fields.get(file))
        const old = entries.querySelector<HTMLElement>('[data-word-index="' + index + '"]')
        if (!old) {
          if (failed.has(index)) this.refresh()
          return
        }
        const box = old.parentElement!
        const segment = page.chunks[Number(box.dataset.segment)]
        const frag = createDiv()
        this.article(frag, entry, path, index)
        const article = frag.firstElementChild as HTMLElement
        article.dataset.wordIndex = String(index)
        const before = old.getBoundingClientRect()
        const above = before.bottom <= root.getBoundingClientRect().top + toolbar.offsetHeight + 4
        const top = root.scrollTop
        old.replaceWith(article)
        this.parsed.set(file, entry)
        segment.height = box.getBoundingClientRect().height || segment.height
        if (above) {
          root.scrollTop = top + article.getBoundingClientRect().height - before.height
          rememberPosition()
        }
      }
    }
    toolbar.append(bar)
    const results = bar.querySelector<HTMLElement>('.vl-matches')!
    bar.addEventListener('focusin', () => {
      clearMatch?.()
      clearMatch = undefined
      reveal(true)
    })
    root.addEventListener(
      'scroll',
      () => {
        const top = Math.max(0, root.scrollTop)
        if (top <= 1 || !results.hidden || bar.matches(':focus-within'))
          reveal(true)
        else if (Math.abs(top - reference) < 6) return
        else if (top < reference) reveal(true)
        else if (top >= toolbar.offsetHeight) reveal(false)
        reference = top
      },
      { passive: true },
    )
    const pos = this.positions.get(path)
    if (
      large &&
      // At the top, render the first batch directly instead of waiting for
      // IntersectionObserver to repopulate every previously visible segment.
      pos?.folder === folder.path &&
      pos.top > 0 &&
      pos.chunks.every((c) => c.height > 0 && c.end <= sorted.length)
    ) {
      for (const seg of pos.chunks) add({ ...seg })
      status()
      root.scrollTop = pos.top
      more.disabled = false
    } else {
      await batch()
      if (!current()) return
      if (!large && pos?.folder === folder.path) {
        const end = pos.chunks[pos.chunks.length - 1]?.end || 0
        while (current() && page.count < Math.min(end, sorted.length)) await batch()
      }
      if (!current()) return
      root.scrollTop = pos?.folder === folder.path ? pos.top : 0
      status()
    }
    rememberPosition()
    page.observer = new IntersectionObserver(
      ([item]) => {
        if (item.isIntersecting && !busy && !more.hidden) void batch()
      },
      { root, rootMargin: large && !Platform.isMobile ? '0px 0px 900px' : '0px 0px 180px' },
    )
    if (!more.hidden) page.observer.observe(more)
  }
  article(parent: HTMLElement, e: Entry, host: string, index: number) {
    const { l } = this
    const el = parent.createEl('article', {
      cls: l.appearance.look.style === 'plain' ? '' : 'vl-entry',
    })
    l.appearance.apply(el)
    const meta = el.createDiv('vl-collected')
    meta.createSpan({
      text: String(index + 1).padStart(2, '0'),
      attr: { 'aria-label': '第 ' + (index + 1) + ' 词' },
    })
    meta.createEl('time', {
      text: localDateText(e.collectedAt),
      attr: { datetime: new Date(e.collectedAt).toISOString(), title: '首次收录时间' },
    })
    const h = el.createDiv('el-h1').createEl('h1')
    h.createEl('a', { text: e.lemma, href: '#' }).onclick = (ev) => {
      ev.preventDefault()
      if (l.appearance.managed(e.path)) void l.app.workspace.openLinkText(e.path, host, false)
    }
    l.flow.editButton(h, e)
    const field = (key: string, label: string, value: string) => {
      const line = el.createDiv()
      line.dataset.vl = key
      const p = line.createEl('p')
      if (label) p.createEl('strong', { text: label })
      p.appendText(' ' + value)
      return p
    }
    const hosts = e.senses.some((s) => s.extra && Object.keys(s.extra).length)
      ? new Map<string, ReturnType<typeof senseHosts>>()
      : null
    const bySense = groupContexts(e)
    for (const s of e.senses) {
      el.createDiv('el-h2').createEl('h2', { text: s.zh || '待补充' }).dataset.vlTarget =
        'zh-' + s.id
      const pos = field('pos', '词性', s.pos)
      const en = field('en', 'English Definition', s.en)
      en.dataset.vlTarget = 'en-' + s.id
      let last = en.parentElement!
      for (const c of bySense.get(s.id) ?? []) {
        field('word', '原词', c.word)
        const example = el.createDiv()
        example.dataset.vl = 'example'
        example.dataset.vlTarget = 'example-' + c.id
        const p = example.createEl('blockquote').createEl('p')
        const mark = (i: number) => {
          if (i < 0 || !c.word) return p.setText(c.sentence)
          p.setText(c.sentence.slice(0, i))
          p.createEl('mark', { cls: 'vl-hit', text: c.word })
          p.appendText(c.sentence.slice(i + c.word.length))
        }
        const i = c.sentence.indexOf(c.word)
        if (i === c.sentence.lastIndexOf(c.word)) mark(i)
        else {
          p.setText(c.sentence)
          void l.appearance.occurrence(c, c.sentence).then(mark)
        }
        field('context', '文中意思', c.meaning).dataset.vlTarget = 'meaning-' + c.id
        const src = field('source', '', '')
        const file = c.path.slice(0, -3)
        src.parentElement!.dataset.vlSource = file.split('/').pop()
        const a = src.createEl('a', { text: '返回原文', href: '#', attr: { title: c.path } })
        a.dataset.ctx = c.id
        a.onclick = (ev) => {
          ev.preventDefault()
          void l.flow.back(e.path, file, c.block, c.id, host)
        }
        src.appendText(' ' + c.stamp)
        last = src.parentElement!
      }
      hosts?.set(s.id, senseHosts(pos, en, last))
    }
    if (hosts) layoutFields(e.senses, h, hosts)
  }
}
