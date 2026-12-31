import { conflict, damaged, groupContexts, legal, parse } from './entry-format'
import { bookNavigation } from './book-navigation'
import { layoutFields, senseHosts } from './field-layout'
import { bookSearch, failureText, indicateMatch, searchRows, searchTarget, type BookFailure } from './book-search'
import { MarkdownView, Modal, Notice, Platform, TFile, TFolder, type WorkspaceLeaf } from 'obsidian'
import type Lab from './main'
import { valid } from './core'
import { entryHeader, localDateText, type Entry } from './store'

type Segment = { start: number; end: number; height: number; estimated?: boolean }
type Candidate = {
  path: string
  revision?: number
  mtime: number
  size: number
  state: 'pending' | 'invalid' | 'valid'
  failure?: BookFailure
}
type FailureStage = 'header' | 'body' | 'index'
type EntryRead = Entry | BookFailure
function readFailure(error: unknown): BookFailure {
  const value = error as { code?: string; name?: string; message?: string } | null
  const message = typeof error === 'string' ? error : value?.message ?? ''
  if (value?.code === 'EACCES' || value?.code === 'EPERM' ||
      value?.name === 'SecurityError' || value?.name === 'NotAllowedError' ||
      /\b(?:EACCES|EPERM|(?:permission|access) denied)\b/i.test(message) || message === '词条不在指定目录' ||
      message === '词条目录无效') return 'forbidden'
  if (message === conflict || message === damaged) return 'invalid'
  if (value?.code === 'ENOENT' || message === '词条文件或目录已变化' ||
      message === '词条目录不存在') return 'missing'
  return 'unreadable'
}
type Scan = {
  note: TFile
  folder: TFolder
  path: string
  generation: number
  candidates: Map<TFile, Candidate>
  ready: boolean
  changing: Set<TFile>
  reason: HTMLElement
}
type Page = {
  scan?: Scan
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
  private generation = 0
  private identities = new Map<string, TFile>()
  private revisions = new WeakMap<TFile, number>()
  private reading = new WeakMap<TFile, Promise<EntryRead>>()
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
      if (Array.from(this.pages.values()).some(p => p.scan?.note === f || p.path === f.path))
        return this.refresh()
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
          !page?.files?.length || !this.ready(page) ||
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
  private fileFailure(file: TFile, path: string): BookFailure | undefined {
    if (!this.l.appearance.managed(path) || !legal(path)) return 'forbidden'
    if (file.path !== path || this.l.app.vault.getAbstractFileByPath(path) !== file) return 'missing'
  }
  private async openNote(file: TFile, path: string, current: () => boolean, newLeaf = true) {
    if (!current()) return
    const failure = this.fileFailure(file, path)
    if (failure) {
      new Notice(failureText[failure])
      return
    }
    try {
      const leaf = this.l.app.workspace.getLeaf(newLeaf)
      const changed = this.fileFailure(file, path)
      if (!current()) return
      if (changed) new Notice(failureText[changed])
      else await leaf.openFile(file)
    } catch (error) {
      new Notice(failureText[readFailure(error)])
    }
  }
  private loadEntry(file: TFile): Promise<EntryRead> {
    const path = file.path
    const failure = this.fileFailure(file, path)
    if (failure) return Promise.resolve(failure)
    const pending = this.reading.get(file)
    if (pending) return pending
    const job = this.l.flow.store.read(path, true).then(entry =>
      this.fileFailure(file, path) ?? (entry?.path === path ? entry : 'missing'),
      error => this.fileFailure(file, path) ?? readFailure(error)).finally(() => {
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
      if (typeof entry === 'string' || entry.path !== path || file.path !== path ||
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
  private ready(page: Page) {
    return page.scan?.ready && !page.scan.changing.size
  }
  private snapshot(f: TFile): Candidate {
    return { path: f.path, revision: this.revisions.get(f), mtime: f.stat.mtime, size: f.stat.size, state: 'pending' }
  }
  private matches(f: TFile, c: Candidate) {
    return f.path === c.path && this.revisions.get(f) === c.revision &&
      f.stat.mtime === c.mtime && f.stat.size === c.size &&
      this.l.app.vault.getAbstractFileByPath(c.path) === f && this.l.appearance.managed(c.path)
  }
  private intact(scan: Scan) {
    const { folder, candidates, path } = scan
    if (path !== this.l.cfg.folder || folder.path !== path ||
        this.l.app.vault.getAbstractFileByPath(path) !== folder) return false
    let count = 0
    for (const f of folder.children) {
      if (!(f instanceof TFile) || !this.l.appearance.managed(f.path)) continue
      const c = candidates.get(f)
      if (!c || !this.matches(f, c)) return false
      count++
    }
    return count === candidates.size
  }
  private checkIndex(view: MarkdownView, page: Page, generation: number) {
    const { l } = this, scan = page.scan
    if (!scan || !l.enabled || l.current() !== view || this.pages.get(view) !== page ||
        !this.ready(page) || scan.generation !== generation || view.getMode() !== 'preview' ||
        view.file !== scan.note || scan.note.path !== page.path ||
        l.app.vault.getAbstractFileByPath(page.path) !== scan.note ||
        !this.bookPaths().includes(page.path) || !this.intact(scan))
      throw Error('词汇书已变化或整理未完成，请重试整理')
    if (l.app.workspace.getLeavesOfType('markdown').some(({ view: other }) =>
      other instanceof MarkdownView && other.file?.path === page.path && other.getMode() === 'source'))
      throw Error('请先保存并关闭目录的编辑窗口')
  }
  private async writeIndex(view: MarkdownView, page: Page) {
    const file = view.file,
      files = page.files,
      l = this.l
    if (!file || !files?.length) return
    const begin = '<!-- vl-index -->',
      end = '<!-- /vl-index -->'
    try {
      const generation = page.scan?.generation ?? -1
      this.checkIndex(view, page, generation)
      const links = files.map((f) => {
        if (!l.appearance.managed(f.path) || /[#^|[\]\r\n]/.test(f.path))
          throw Error('词条目录已变化或路径无效')
        return '- [[' + f.path.slice(0, -3) + '|' + f.basename.slice(4) + ']]'
      })
      const split = (text: string) => {
        if (!text.includes(begin) && !text.includes(end))
          return { raw: null, lines: [], before: text, after: '' }
        const parts = text.split(begin), rest = parts[1]?.split(end)
        if (parts.length !== 2 || rest?.length !== 2 || parts[0].includes(end))
          throw Error('目录标记异常，已停止更新')
        const lines = rest[0].split(/\r?\n/).filter(line => line.trim())
        if (!lines.every(line => /^- \[\[[^[\]]+\]\]$/.test(line)))
          throw Error('目录标记内存在手写内容，已停止更新')
        return { raw: begin + rest[0] + end, lines, before: parts[0], after: rest[1] }
      }
      const preview = split(await l.app.vault.read(file))
      this.checkIndex(view, page, generation)
      const difference = (from: string[], against: string[]) => {
        const counts = new Map<string, number>()
        for (const line of against) counts.set(line, (counts.get(line) ?? 0) + 1)
        return from.filter(line => {
          const n = counts.get(line)
          if (!n) return true
          counts.set(line, n - 1)
          return false
        })
      }
      const removed = difference(preview.lines, links)
      if (removed.length) {
        if (page.scan && Array.from(page.scan.candidates.values()).some(c => c.state === 'invalid'))
          page.scan.reason.setText('格式异常，待移除：' + removed.join('、'))
        const confirmed = await new Promise<boolean>(resolve => {
          const dialog = new Modal(l.app)
          dialog.setTitle('更新词汇书目录')
          const show = (name: string, rows: string[]) => {
            dialog.contentEl.createEl('h4', { text: name + ' ' + rows.length + ' 项' })
            for (const text of rows) dialog.contentEl.createEl('div', { text })
          }
          show('移除', removed)
          show('新增', difference(links, preview.lines))
          let accepted = false
          dialog.onClose = () => resolve(accepted)
          dialog.contentEl.createEl('button', { text: '取消' }).onclick = () => dialog.close()
          dialog.contentEl.createEl('button', { text: '确认更新', cls: 'mod-warning' }).onclick = () => {
            accepted = true
            dialog.close()
          }
          dialog.open()
        })
        if (!confirmed) return
        this.checkIndex(view, page, generation)
      }
      await l.app.vault.process(file, (text) => {
        this.checkIndex(view, page, generation)
        const latest = split(text)
        if (latest.raw !== preview.raw) throw Error('目录段已变化，请重新预览')
        const eol = text.includes('\r\n') ? '\r\n' : '\n'
        const chunk = [begin, ...links, end].join(eol)
        return latest.raw === null ? text + (text ? eol + eol : '') + chunk + eol :
          latest.before + chunk + latest.after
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
      const previous = this.pages.get(v)
      if (!previous || previous.path !== path || previous.scan?.note !== v.file ||
          previous.scan.path !== l.cfg.folder || previous.scan.folder !== l.app.vault.getAbstractFileByPath(l.cfg.folder)) {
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
    if (!(folder instanceof TFolder) || !v.file) return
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
    const state: Scan = {
      note: v.file, folder, path: folder.path, generation: ++this.generation,
      candidates: new Map(),
      ready: false, changing: new Set(), reason: toolbar.createDiv(),
    }
    page.scan = state
    state.reason.setText('整理完成前无法更新目录')
    const liveScan = () => current() && page.scan === state && v.file === state.note &&
      l.app.vault.getAbstractFileByPath(path) === state.note &&
      folder.path === l.cfg.folder && l.app.vault.getAbstractFileByPath(state.path) === folder
    const readHeader = async (f: TFile, c: Candidate): Promise<{ body: string; stamp: number } | BookFailure> => {
      const failure = this.fileFailure(f, c.path)
      if (failure) return failure
      try {
        const body = await l.app.vault.cachedRead(f)
        const header = entryHeader(body)
        return header && Number.isFinite(header.collectedAt) ? { body, stamp: header.collectedAt } : 'invalid'
      } catch (error) {
        return this.fileFailure(f, c.path) ?? readFailure(error)
      }
    }
    const previous = this.identities
    this.identities = new Map()
    for (const f of files) {
      const old = previous.get(f.path)
      if (old && old !== f) this.invalidate(f)
      this.identities.set(f.path, f)
      state.candidates.set(f, this.snapshot(f))
    }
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
          const c = state.candidates.get(f)!
          const result = await readHeader(f, c)
          if (!current() || page.scan !== state || !this.matches(f, c) ||
              folder.path !== l.cfg.folder || l.app.vault.getAbstractFileByPath(state.path) !== folder) return
          if (typeof result !== 'string') this.dates.set(f, result.stamp)
          else {
            c.failure = result
            if (result === 'invalid') c.state = 'invalid'
          }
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
    if (!current() || page.scan !== state) return
    if (v.file !== state.note || !this.intact(state)) return this.refresh()
    for (const [f, c] of state.candidates) {
      if (Number.isFinite(this.dates.get(f))) {
        c.state = 'valid'
        c.failure = undefined
      }
    }
    const sorted = files
      .filter((f) => Number.isFinite(this.dates.get(f)))
      .sort((a, b) => this.dates.get(a)! - this.dates.get(b)! || a.path.localeCompare(b.path))
    const saveDates = () => {
      try {
        l.app.saveLocalStorage(
          'vl-book-times',
          sorted.map((f) => [f.path, [f.stat.mtime, f.stat.size, this.dates.get(f)]]),
        )
      } catch {
        /* A full cache must not prevent reading. */
      }
    }
    if (dirty) saveDates()
    page.files = sorted
    const rejected = () => [...state.candidates].filter(([, c]) => c.state !== 'valid')
    const retryAll = rejected().length ? toolbar.createEl('button', { text: '重试整理' }) : undefined
    if (retryAll) retryAll.onclick = async () => {
      if (!liveScan() || retryAll.disabled) return
      retryAll.disabled = true
      try {
        for (const [file] of rejected()) if (liveScan()) await retryItem(file)
      } finally {
        retryAll.disabled = false
      }
    }
    const updateReady = () => {
      const pending = rejected().filter(([, c]) => c.state === 'pending').length
      total.setText('已收录 ' + sorted.length + ' 词')
      state.ready = !pending && sorted.length > 0
      state.reason.setText(state.changing.size ? '词条变更中，暂不能更新目录' :
        pending ? '未确认 ' + pending + ' 项，暂不能更新目录' :
        !sorted.length ? '没有有效词条，无法更新目录' : '')
      if (retryAll) retryAll.hidden = !rejected().length
    }
    updateReady()
    if (!files.length)
      entries.createEl('p', {
        cls: 'vl-empty',
        text: '还没有可展示的词条。在文稿中选词并确认收录后，词条会出现在这里。',
      })
    let busy = false
    const failed = new Map<TFile, BookFailure>()
    let large = sorted.length > 36
    // Limit layout work per scroll batch on phones. Sparse jumps keep coarse spacers.
    const scrollBatch = Platform.isMobile ? 6 : 10
    // Share concurrent reads without retaining search-only entries in the display cache.
    const stamps = new Map(sorted.map(file => [file, this.dates.get(file)]))
    const indices = new Map(sorted.map((file, index) => [file, index]))
    const read = async (i: number): Promise<EntryRead> => {
      const file = sorted[i]
      if (!current() || !file) return 'missing'
      const c = state.candidates.get(file)!
      const failure = this.fileFailure(file, c.path)
      if (failure) return failure
      const existing = this.parsed.get(file)
      if (existing) return existing
      const revision = this.revisions.get(file)
      const entry = await this.loadEntry(file)
      if (revision !== this.revisions.get(file)) return 'missing'
      if (typeof entry !== 'string' && current()) this.parsed.set(file, entry)
      return entry
    }
    type FailureItem = {
      stages: Map<FailureStage, BookFailure>
      row: HTMLElement
      description: HTMLElement
      retry: HTMLButtonElement
    }
    const failureList = toolbar.createEl('details', { cls: 'vl-book-failures' })
    failureList.hidden = true
    const failureCount = failureList.createEl('summary')
    const failureRows = failureList.createDiv('vl-book-failure-list')
    const issues = new Map<TFile, FailureItem>()
    let sparse = false
    const status = () => {
      const loaded = !sparse && page.count < sorted.length ? '已加载 ' + page.count : ''
      const message = [loaded, issues.size ? issues.size + ' 条无法读取或解析' : '']
        .filter(Boolean)
        .join(' · ')
      if (progress.textContent !== message) progress.setText(message)
      const hide = page.count >= sorted.length
      if (more.hidden !== hide) more.hidden = hide
    }
    const stageText: Record<FailureStage, string> = { header: '整理', body: '正文', index: '搜索索引' }
    const setIssue = (file: TFile, stage: FailureStage, reason?: BookFailure) => {
      let item = issues.get(file)
      if (item && item.stages.get(stage) === reason) return
      if (!item) {
        if (!reason) return
        const name = state.candidates.get(file)!.path
        const row = failureRows.createDiv('vl-book-failure')
        row.dataset.path = name
        const description = row.createDiv('vl-book-failure-description')
        const retry = row.createEl('button', { cls: 'vl-book-retry', text: '重试', attr: { 'aria-label': '重试 ' + name } })
        retry.onclick = () => retryItem(file)
        row.createEl('button', { cls: 'vl-book-open-failed', text: '打开原笔记' }).onclick = () => {
          if (!issues.has(file) || !current()) return
          return this.openNote(file, name, current)
        }
        item = { stages: new Map(), row, description, retry }
        issues.set(file, item)
      }
      if (reason) item.stages.set(stage, reason)
      else item.stages.delete(stage)
      if (item.stages.size) item.description.setText(
        [...item.stages].map(([kind, why]) => stageText[kind] + ' ' + failureText[why]).join(' · ') +
        '：' + state.candidates.get(file)!.path)
      else {
        item.row.remove()
        issues.delete(file)
      }
      failureList.hidden = !issues.size
      failureCount.setText('失败清单 ' + issues.size + ' 项')
      status()
    }
    const setBodyFailure = (file: TFile, reason?: BookFailure) => {
      if (reason) failed.set(file, reason)
      else failed.delete(file)
      setIssue(file, 'body', reason)
    }
    for (const [file, c] of rejected()) setIssue(file, 'header', c.failure ?? 'unreadable')
    status()
    const mounted = new WeakMap<HTMLElement, object>()
    const inflight = new Map<HTMLElement, Promise<void>>()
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
      let rows: EntryRead[]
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
        if (typeof entry !== 'string') {
          setBodyFailure(group[j])
          this.article(frag, entry, path, index, group[j])
          ;(frag.lastElementChild as HTMLElement).dataset.wordIndex = String(index)
        } else setBodyFailure(group[j], entry)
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
    const articleAt = (box: HTMLElement, index: number) =>
      box.querySelector<HTMLElement>('[data-word-index="' + index + '"]')
    const insertArticle = (box: HTMLElement, seg: Segment, index: number, entry: Entry) => {
      const existing = articleAt(box, index)
      if (existing) return existing
      const fragment = createDiv()
      this.article(fragment, entry, path, index, sorted[index])
      const node = fragment.firstElementChild as HTMLElement
      node.dataset.wordIndex = String(index)
      const before = box.getBoundingClientRect()
      const above = before.bottom <= root.getBoundingClientRect().top + toolbar.offsetHeight + 4
      const next = Array.from(box.children).find(child =>
        Number((child as HTMLElement).dataset.wordIndex) > index)
      box.insertBefore(node, next ?? null)
      const height = box.getBoundingClientRect().height
      seg.height = height
      if (above) {
        root.scrollTop += height - before.height
        rememberPosition()
      }
      return node
    }
    const recoverBody = async (file: TFile, entry: Entry, snapshot: Candidate) => {
      if (!current() || !this.matches(file, snapshot)) return
      const index = indices.get(file)!
      this.parsed.set(file, entry)
      const at = page.chunks.findIndex(seg => seg.start <= index && seg.end > index)
      if (at !== -1) {
        const box = entries.children[at] as HTMLElement
        const work = inflight.get(box)
        if (work) await work
        if (!current() || !this.matches(file, snapshot)) return
        // A recycled segment needs only the recovered cached entry on its next mount.
        const rank = indices.get(file)!
        if (mounted.has(box)) insertArticle(box, page.chunks[at], rank, entry)
      }
      setBodyFailure(file)
    }
    let request = 0
    let clearMatch: (() => void) | undefined
    const { bar, update, insert } = bookSearch(
      wrap,
      sorted,
      current,
      async (file, retry) => {
        if (!current()) return 'missing'
        const c = state.candidates.get(file)!
        const failure = this.fileFailure(file, c.path)
        if (failure) return failure
        const memo = this.fields.get(file)
        if (memo && !(retry && failed.has(file))) return memo
        const snapshot = this.snapshot(file)
        const entry = this.parsed.get(file) ?? (await this.loadEntry(file))
        if (!current() || !this.matches(file, snapshot)) return 'missing'
        if (typeof entry === 'string') {
          if (retry && failed.has(file)) setBodyFailure(file, entry)
          return entry
        }
        const fields = searchRows(entry)
        this.fields.set(file, fields)
        if (retry && failed.has(file)) await recoverBody(file, entry, snapshot)
        return fields
      },
      async (index, target, query) => {
        const ticket = ++request
        const file = sorted[index], snapshot = this.snapshot(file)
        const live = () => current() && ticket === request && this.matches(file, snapshot)
        if (!live()) return
        try {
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
          const job = mount(box, page.chunks[at])
          const token = mounted.get(box)
          const attached = () => live() && token && mounted.get(box) === token &&
            entries.children[at] === box && box.parentElement === entries
          await job
          if (!attached()) return
          status()
          const find = () => articleAt(box, index)
          let article = find()
          if (!article && failed.has(file)) {
            const entry = await read(index)
            if (!attached()) return
            article = find()
            if (!article && typeof entry !== 'string' && entry.path === snapshot.path) {
              article = insertArticle(box, page.chunks[at], index, entry)
              setBodyFailure(file)
            }
            if (!article) {
              if (typeof entry === 'string') setBodyFailure(file, entry)
              const message = root.ownerDocument.createDocumentFragment()
              message.createSpan({ text: '无法读取或解析' })
              message.createEl('button', { text: '打开原笔记' }).onclick = () => {
                if (!current() || ticket !== request) return
                const failure = this.fileFailure(file, snapshot.path)
                if (!failure && !this.matches(file, snapshot)) new Notice(failureText.missing)
                else void this.openNote(file, snapshot.path, current)
              }
              new Notice(message, 8000)
              return
            }
          }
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
          } else new Notice('目标字段已变化，请重新搜索')
        } finally {
          if (current() && ticket === request && !more.hidden) page.observer?.observe(more)
        }
      },
      {
        change: (file, reason) => setIssue(file, 'index', reason),
        open: file => {
          const c = state.candidates.get(file)
          if (c) void this.openNote(file, c.path, current)
        },
      },
    )
    const targetFailure = (file: TFile, snapshot: Candidate): BookFailure | undefined =>
      this.fileFailure(file, snapshot.path) ?? (!liveScan() || !this.matches(file, snapshot) ? 'missing' : undefined)
    const retryHeader = async (file: TFile, c: Candidate) => {
      const result = await readHeader(file, c)
      if (!current() || targetFailure(file, c)) return
      if (typeof result === 'string') {
        c.state = result === 'invalid' ? 'invalid' : 'pending'
        c.failure = result
        setIssue(file, 'header', result)
        return
      }
      // The cached header read already supplied the body. Respect open editor
      // buffers through Store.read, otherwise parse those same bytes once.
      let entry: EntryRead
      try {
        const editing = l.app.workspace.getLeavesOfType('markdown').some(({ view }) =>
          view instanceof MarkdownView && view.file?.path === c.path && view.getMode() === 'source')
        entry = editing ? await this.loadEntry(file) : parse(result.body, c.path)
      } catch (error) {
        entry = readFailure(error)
      }
      // Existing segments can be waiting for other reads. Let them attach before
      // adjusting their ranges, so an old range cannot replace the inserted row.
      while (inflight.size && liveScan()) await Promise.all(inflight.values())
      if (!current() || targetFailure(file, c)) return
      const rank = sorted.findIndex(other => result.stamp < stamps.get(other)! ||
        (result.stamp === stamps.get(other) && file.path.localeCompare(other.path) < 0))
      const index = rank < 0 ? sorted.length : rank
      let at = page.chunks.findIndex(seg => index < seg.end)
      if (at < 0 && page.count === sorted.length && page.chunks.length) at = page.chunks.length - 1
      ++request
      this.dates.set(file, result.stamp)
      stamps.set(file, result.stamp)
      c.state = 'valid'
      c.failure = undefined
      sorted.splice(index, 0, file)
      for (let i = index; i < sorted.length; i++) indices.set(sorted[i], i)
      const fields = typeof entry === 'string' ? entry : searchRows(entry)
      if (typeof entry !== 'string' && typeof fields !== 'string') {
        this.parsed.set(file, entry)
        this.fields.set(file, fields)
      }
      if (at >= 0) {
        for (let i = at; i < page.chunks.length; i++) {
          if (i > at) page.chunks[i].start++
          page.chunks[i].end++
        }
        page.count++
        for (const box of Array.from(entries.children).slice(at)) {
          for (const node of Array.from(box.children) as HTMLElement[]) {
            const previous = Number(node.dataset.wordIndex)
            if (!(previous >= index)) continue
            node.dataset.wordIndex = String(previous + 1)
            const ordinal = node.querySelector<HTMLElement>('.vl-collected > span')
            ordinal?.setText(String(previous + 2).padStart(2, '0'))
            ordinal?.setAttribute('aria-label', '第 ' + (previous + 2) + ' 词')
          }
        }
        const box = entries.children[at] as HTMLElement
        const seg = page.chunks[at]
        if (typeof entry !== 'string') {
          if (mounted.has(box)) insertArticle(box, seg, index, entry)
          else if (seg.height) {
            const before = box.getBoundingClientRect(), oldHeight = seg.height
            seg.height += oldHeight / (seg.end - seg.start - 1)
            box.setCssStyles({ height: seg.height + 'px' })
            if (before.bottom <= root.getBoundingClientRect().top + toolbar.offsetHeight + 4) {
              root.scrollTop += seg.height - oldHeight
              rememberPosition()
            }
          }
        }
      } else if (!page.count && sorted.length === 1) {
        const seg = { start: 0, end: 1, height: 0 }
        const box = add(seg)
        mounted.set(box, {})
        if (typeof entry !== 'string') insertArticle(box, seg, index, entry)
      }
      if (!large && sorted.length > 36) {
        large = true
        for (const box of Array.from(entries.children)) page.window!.observe(box)
      }
      setIssue(file, 'header')
      if (typeof entry === 'string') setBodyFailure(file, entry)
      insert(index, file, fields)
      saveDates()
      status()
      if (!more.hidden && !busy) {
        more.disabled = false
        page.observer?.observe(more)
      }
    }
    const retryItem = async (file: TFile) => {
      const item = issues.get(file), c = state.candidates.get(file)
      if (!current() || !item || !c || item.retry.disabled) return
      const blocked = (reason: BookFailure) => {
        for (const stage of item.stages.keys()) setIssue(file, stage, reason)
        new Notice(failureText[reason])
      }
      const initialFailure = targetFailure(file, c)
      if (initialFailure) return blocked(initialFailure)
      item.retry.disabled = true
      const header = item.stages.has('header')
      if (header) {
        state.changing.add(file)
        state.generation = ++this.generation
        updateReady()
      }
      try {
        if (header) {
          await retryHeader(file, c)
          const failure = targetFailure(file, c)
          if (current() && failure) blocked(failure)
          return
        }
        const entry = this.parsed.get(file) ?? await this.loadEntry(file)
        if (!current()) return
        const failure = targetFailure(file, c)
        if (failure) return blocked(failure)
        if (typeof entry === 'string') {
          if (item.stages.has('body')) setBodyFailure(file, entry)
          if (item.stages.has('index')) update(indices.get(file)!, entry)
          return
        }
        const fields = searchRows(entry)
        this.fields.set(file, fields)
        if (item.stages.has('body')) await recoverBody(file, entry, c)
        if (current() && !targetFailure(file, c)) update(indices.get(file)!, fields)
      } catch (error) {
        if (current()) blocked(readFailure(error))
      } finally {
        if (header && current()) {
          state.changing.delete(file)
          updateReady()
        }
        item.retry.disabled = false
      }
    }
    page.prepare = file => {
      const index = indices.get(file)
      if (index === undefined || !current() || folder.path !== l.cfg.folder) return
      if (!state.ready || !state.candidates.has(file)) return
      state.changing.add(file)
      state.generation = ++this.generation
      state.reason.setText('词条变更中，暂不能更新目录')
      const next = this.snapshot(file)
      update(index)
      return entry => {
        if (!current()) return
        if (entry.collectedAt !== stamps.get(file) || !this.matches(file, next) ||
            next.path !== state.candidates.get(file)?.path) return this.refresh()
        next.state = 'valid'
        state.candidates.set(file, next)
        state.changing.delete(file)
        updateReady()
        const rank = indices.get(file)!
        update(rank, this.fields.get(file))
        const old = entries.querySelector<HTMLElement>('[data-word-index="' + rank + '"]')
        if (!old) {
          if (failed.has(file)) this.refresh()
          return
        }
        const box = old.parentElement!
        const segment = page.chunks[Number(box.dataset.segment)]
        const frag = createDiv()
        this.article(frag, entry, path, rank, file)
        const article = frag.firstElementChild as HTMLElement
        article.dataset.wordIndex = String(rank)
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
  article(parent: HTMLElement, e: Entry, host: string, index: number, note: TFile) {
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
      void this.openNote(note, e.path, () => l.enabled, false)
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
      const pos = field('pos', '词性', s.pos ?? '')
      pos.dataset.vlTarget = searchTarget('pos', s.id)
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
