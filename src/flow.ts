import { groupContexts } from './entry-format'
import { isElement, isNode, shell } from './layout'
import { basketIcon } from './basket-icon'
import { basketMode, basketTarget, floatBasket } from './mobile-basket'
import { quickKeys, renderQuick } from './quick-fields'
import { positionCard } from './card-position'
import { bindForm } from './form-ui'
import { buildEntryEditor } from './entry-editor'
import { cardFieldSettings, renderCardFields, type CardFields } from './card-fields'
import { presetFor } from './presets'
import { setIcon, App, Modal, Notice, Platform, MarkdownView, Setting } from 'obsidian'
import { indicateMatch } from './book-search'
import { Store, Job, Entry, SaveFailure, draftHit, type Receipt } from './store'
import {
  Service,
  resetSuggestions,
  suggest,
  endpoint,
  secret,
  sourceRanges,
  prepareExcerpt,
  preferenceLimit,
  suggestionTimeout,
  explanationStyles,
  explanationStyle,
} from './ai'
import { filename, locate, projection } from './core'
import type Lab from './main'

type Draft = Job & {
  folder: string
  context: string
  phrase: string
  status: string
  original: string
  edited: boolean
  originCol: number
  lookupKeys?: string[]
  partial?: boolean
  receipt?: Receipt
  stage?: 'draft' | 'prepared' | SaveFailure['stage']
  originalPath?: string
}
type BasketState = {
  selection?: Set<Draft>
  batch?: string
  progress?: HTMLButtonElement
}
function record(x: unknown): x is Record<string, unknown> {
  if (!x || typeof x !== 'object') return false
  const proto: unknown = Object.getPrototypeOf(x)
  return proto === Object.prototype || proto === null
}
function loadService(raw: unknown): Service {
  const data = record(raw) ? raw : {}
  const url = raw == null ? 'https://api.deepseek.com' : typeof data.url === 'string' ? data.url : ''
  const model = raw == null ? 'deepseek-flash' : typeof data.model === 'string' ? data.model : ''
  let enabled = false
  try {
    if (data.enabled === true && model.trim() && endpoint(url)) enabled = true
  } catch { /* Retain the address for manual correction. */ }
  return {
    enabled, url, model,
    range: typeof data.range === 'string' && Object.prototype.hasOwnProperty.call(sourceRanges, data.range)
      ? data.range as Service['range'] : 'paragraph',
    style: explanationStyle(typeof data.style === 'string' ? data.style : undefined),
    preference: typeof data.preference === 'string' ? data.preference : undefined,
  }
}
const indexValue = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0
const draftPath = (v: unknown) => typeof v === 'string' && !/[\\\r\n]/.test(v) &&
  v.split('/').every(part => part && part !== '.' && part !== '..')
function loadDraft(x: unknown): Draft | undefined {
  if (!record(x) || typeof x.id !== 'string' || !/^[a-z0-9]+$/.test(x.id) ||
      typeof x.word !== 'string' || !x.word.trim() || !draftPath(x.path) ||
      !String(x.path).endsWith('.md') || (x.folder !== '' && !draftPath(x.folder)) ||
      !indexValue(x.row) || !indexValue(x.col) ||
      ['line','sentence','stamp','lemma','pos','zh','en','meaning','senseId'].some(k => typeof x[k] !== 'string') ||
      ['original','phrase','context','status','originalPath'].some(k => k in x && typeof x[k] !== 'string') ||
      ['partial','update','edited'].some(k => k in x && typeof x[k] !== 'boolean') ||
      ('originCol' in x && !indexValue(x.originCol)) ||
      ('extra' in x && (!record(x.extra) || Object.values(x.extra).some(v => typeof v !== 'string'))) ||
      ('lookupKeys' in x && (!Array.isArray(x.lookupKeys) || x.lookupKeys.some(k => typeof k !== 'string'))) ||
      ('prior' in x && (!record(x.prior) || typeof x.prior.meaning !== 'string' || typeof x.prior.sentence !== 'string')) ||
      ('stage' in x && (typeof x.stage !== 'string' ||
        !['draft','prepared','beforeWrite','targetUnknown','targetVerified','sourceUnknown'].includes(x.stage)))) return
  const r = x.receipt
  if ('receipt' in x && (!record(r) || !draftPath(r.target) || ![1,2,3].some(v => v === r.version) ||
      typeof r.block !== 'string' || typeof r.senseId !== 'string' ||
      ('entryId' in r && typeof r.entryId !== 'string'))) return
  const d = { ...x } as Draft
  if ((d.original && d.original !== d.word && d.originCol === undefined) ||
      (!d.original && d.originCol !== undefined && d.originCol !== d.col) ||
      (d.update && !d.prior)) d.partial = true
  d.original ??= d.word
  d.originCol ??= d.col
  d.status ??= '草稿'
  d.phrase ??= ''
  d.context ??= d.sentence
  return d
}
const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
const key = 'vocabulary-lab-drafts-v1'
const forms = new Map([
  ['went', 'go'],
  ['wiped', 'wipe'],
  ['wiped out', 'wipe out'],
  ['running', 'run'],
  ['companies', 'company'],
])
const root = (s: string) => forms.get(s.toLowerCase()) || s.toLowerCase()
const message = (e: unknown) => (e instanceof Error ? e.message : '操作失败')
const btn = (el: HTMLElement, t: string, fn: () => void | Promise<void>, cls = '') => {
  const b = el.createEl('button', { text: t, cls })
  b.onclick = () => {
    void Promise.resolve(fn()).catch((e) => new Notice(message(e)))
  }
  return b
}
type SelectionSource = {
  view: MarkdownView
  file: NonNullable<MarkdownView['file']>
  path: string
  mode: string
  text: string
}

export function needsReview(error: unknown) {
  return error instanceof SaveFailure && error.stage !== 'beforeWrite'
}

function captureLookup(app: App, store: Store) {
  const { vault, workspace } = app
  const pending = new Map<string, {
    file: object
    directory: object
    mtime: number
    size: number
    task: ReturnType<Store['lookup']>
  }>()
  const clear = () => pending.clear()
  const refs = [vault.on('modify', clear), vault.on('rename', clear),
    vault.on('delete', clear), vault.on('create', clear)]
  return {
    close() {
      clear()
      for (const ref of refs) vault.offref(ref)
    },
    lookup(lemma: string, folder: string) {
      // Leave case resolution, conflicts and live editor buffers to Store.
      const name = filename(lemma, [])
      const directory = vault.getFolderByPath(folder)
      const file = name.endsWith('.md') ? vault.getFileByPath(folder + '/' + name) : null
      if (!directory || !file || file.parent !== directory ||
          workspace.getLeavesOfType('markdown').some(({view}) =>
            view instanceof MarkdownView && view.file === file && view.getMode() === 'source')) {
        pending.delete(lemma)
        return store.lookup(lemma)
      }
      const { mtime, size } = file.stat
      const prior = pending.get(lemma)
      if (prior && prior.file === file && prior.directory === directory &&
          prior.mtime === mtime && prior.size === size) return prior.task
      const task = store.lookup(lemma).finally(() => {
        if (pending.get(lemma)?.task === task) pending.delete(lemma)
      })
      pending.set(lemma, { file, directory, mtime, size, task })
      return task
    },
  }
}

export class Flow {
  store: Store
  app: App
  cardFields: CardFields
  service: Service
  drafts: Draft[] = []
  private legacy = new WeakSet<Draft>()
  running = new Map<string, AbortController>()
  menu?: HTMLElement
  badge?: HTMLElement
  private removeFloat?: () => void
  active?: Modal
  private resultNotice?: { hide: () => void }
  private entryEditor?: Modal
  private confirmation?: Modal
  constructor(public l: Lab) {
    this.app = l.app
    this.cardFields = (this.app.loadLocalStorage('vl-card-fields') as CardFields | null) || {}
    this.service = loadService(this.app.loadLocalStorage('vocabulary-service'))
    this.store = new Store(
      this.app,
      (p) => this.inScope(p),
      () => this.l.cfg.folder,
    )
    const vault = this.app.vault
    l.registerEvent(vault.on('create', (f) => this.store.invalidateNames(f.path)))
    l.registerEvent(vault.on('delete', (f) => this.store.invalidateNames(f.path)))
    l.registerEvent(
      vault.on('rename', (f, old) => {
        this.store.invalidateNames(old)
        this.store.invalidateNames(f.path)
      }),
    )
    l.register(() => this.store.invalidateNames())
    const drafts: unknown = this.app.loadLocalStorage(key)
    this.drafts = []
    if (Array.isArray(drafts)) {
      const ids = new Set<string>(), duplicates = new Set<string>()
      for (const x of drafts) if (record(x) && typeof x.id === 'string') {
        if (ids.has(x.id)) duplicates.add(x.id)
        ids.add(x.id)
      }
      this.slots = drafts.map((raw: unknown) => {
        const d = loadDraft(raw)
        if (!d || duplicates.has(d.id)) return { raw }
        this.drafts.push(d)
        return { id: d.id }
      })
      if (this.drafts.length !== drafts.length) new Notice('异常草稿已原样保留，仅显示可用项。')
    } else if (drafts != null) {
      this.blocked = true
      new Notice('本机草稿格式异常，已保留原值，请先恢复草稿数据。')
    }
    for (const draft of this.drafts) {
      if (draft.receipt || (draft.stage && draft.stage !== 'draft')) draft.partial = true
      if (!draft.stage && !draft.partial) this.legacy.add(draft)
    }
    this.bindDrafts()
    for (const d of this.drafts) if (d.status === '分析中') d.status = '已中断，可重试'
    this.l.addCommand({
      id: 'manage-entry',
      name: '编辑当前词条',
      checkCallback: (checking) => {
        const path = this.l.current()?.file?.path
        if (!path || !this.l.appearance?.managed(path)) return false
        if (!checking)
          void this.store
            .read(path)
            .then((entry) => {
              if (entry && this.l.enabled) this.editEntry(entry)
            })
            .catch((e) => new Notice(message(e)))
        return true
      },
    })
    this.l.addCommand({
      id: 'queue',
      name: '词篓与草稿',
      checkCallback: (c) => {
        if (!this.l.ok(this.l.current())) return false
        if (!c) this.list()
        return true
      },
    })
    this.l.registerEvent(
      this.app.workspace.on('active-leaf-change', () => {
        this.hide()
        this.badges()
      }),
    )
    this.l.registerEvent(
      this.app.workspace.on('file-open', () => {
        this.hide()
        this.badges()
      }),
    )
    {
      const observer = new MutationObserver(this.scheduleBadges)
      observer.observe(this.app.workspace.containerEl.ownerDocument.body, {
        attributes: true,
        attributeFilter: ['class', 'style'],
      })
      this.l.register(() => observer.disconnect())
      this.l.registerDomEvent(window, 'resize', this.scheduleBadges)
    }
    this.l.register(() => {
      if (this.badgeFrame !== undefined) window.cancelAnimationFrame(this.badgeFrame)
      this.sizeObserver?.disconnect()
      this.removeFloat?.()
      this.stop()
      this.badge?.remove()
      this.hide()
      this.confirmation?.close()
      this.entryEditor?.close()
      this.resultNotice?.hide()
      this.closeActive()
    })
    this.l.registerEvent(this.app.workspace.on('layout-change', this.scheduleBadges))
    this.bindLinks()
    this.badges()
  }
  inScope(p: string) {
    return this.l.enabled && this.l.permitted(p)
  }
  usable(d: Draft) {
    return d.folder === ''
      ? this.l.enabled && this.l.selectable(d.path)
      : this.inScope(d.path) && this.l.cfg.folder === d.folder
  }
  // Bind local drafts once. Later folder changes must never redirect them.
  bindDrafts() {
    let changed = false
    for (const d of this.drafts) {
      if (d.partial || d.folder !== '' || !this.l.permitted(d.path)) continue
      d.folder = this.l.cfg.folder
      changed = true
    }
    if (changed) this.persist()
  }
  private serviceRevision = 0
  stop() {
    this.cancelBack?.()
    this.serviceRevision++
    resetSuggestions(this.app)
    if (this.lookupController) this.hide()
    for (const d of this.drafts) if (this.running.has(d.id)) {
      d.status = '已中断，可重试'
      this.refreshBasket?.(d.id)
    }
    for (const x of this.running.values()) x.abort()
    this.running.clear()
  }
  saveService() {
    this.stop()
    this.app.saveLocalStorage('vocabulary-service', this.service)
  }
  private refreshBasket?: (id?: string) => void
  private blocked = false
  private slots: Array<{ raw: unknown } | { id: string }> = []
  private writeDrafts(drafts: Draft[]) {
    if (this.blocked) throw Error('请先恢复本机草稿数据')
    const pending = new Map(drafts.map(d => [d.id, d]))
    const values: unknown[] = []
    for (const slot of this.slots ?? []) {
      if ('raw' in slot) values.push(slot.raw)
      else if (pending.has(slot.id)) {
        values.push(pending.get(slot.id))
        pending.delete(slot.id)
      }
    }
    this.app.saveLocalStorage(key, [...values, ...pending.values()])
  }
  private storageError?: unknown
  private unsaved = false
  private cleanup = new Set<Draft>()
  private refreshStorage?: () => void
  private storageWarning(el: HTMLElement) {
    const warning = el.createDiv()
    warning.createSpan({ text: '本机未保存，关闭应用可能丢失更改。' })
    btn(warning, '重试保存', () => {
      if (!this.unsaved) return
      this.persist()
    }, 'vl-retry-storage')
    const refresh = () => { warning.hidden = !this.unsaved }
    refresh()
    this.refreshStorage = refresh
    return refresh
  }
  persist(changed?: Draft) {
    const membershipChanged = !!this.cleanup?.size
    const next = membershipChanged ? this.drafts.filter(d => !this.cleanup.has(d)) : this.drafts
    try {
      this.writeDrafts(next)
      this.drafts = next
      this.cleanup?.clear()
      this.storageError = undefined
      this.unsaved = false
    } catch (error) {
      this.storageError = error
      if (!this.unsaved && !this.cleanup?.size) new Notice('本机未保存，关闭应用可能丢失更改，请在词篓重试保存。')
      this.unsaved = true
    }
    this.refreshDrafts(membershipChanged ? undefined : changed)
    return !this.unsaved
  }
  private refreshDrafts(changed?: Draft) {
    this.refreshStorage?.()
    try {
      if (changed) this.refreshBasket?.(changed.id)
      else {
        this.refreshBasket?.()
        this.badges()
      }
    }
    catch { new Notice('界面刷新失败，请重开词篓') }
  }
  private sizeObserver?: ResizeObserver
  private observedHeader?: HTMLElement
  private pane?: HTMLElement
  refreshAssistant?: () => void
  private badgeFrame?: number
  private scheduleBadges = () => {
    if (this.badgeFrame !== undefined || !this.l.enabled) return
    this.badgeFrame = window.requestAnimationFrame(() => {
      this.badgeFrame = undefined
      if (this.l.enabled) this.badges()
    })
  }
  badges() {
    if (this.badgeFrame !== undefined) {
      window.cancelAnimationFrame(this.badgeFrame)
      this.badgeFrame = undefined
    }
    this.refreshAssistant?.()
    const view = this.l.current()
    const valid = this.l.ok(view)
    const actions = valid
      ? view.containerEl.querySelector<HTMLElement>('.view-header .view-actions')
      : null
    const count = valid ? this.drafts.filter((d) => this.usable(d)).length : 0
    const layout = shell(this.app.workspace)
    const header =
      layout === 'dock' ? (actions?.closest<HTMLElement>('.view-header') ?? undefined) : undefined
    if (this.observedHeader !== header) {
      this.sizeObserver?.disconnect()
      this.observedHeader = header
      if (header) {
        this.sizeObserver ??= new ResizeObserver(this.scheduleBadges)
        this.sizeObserver.observe(header)
        if (actions) this.sizeObserver.observe(actions)
      }
    }
    const target = basketTarget(
      layout === 'native' ? basketMode(this.app) : 'auto',
      count,
      layout,
      actions,
    )
    const compact = target === 'pane'
    const host = valid ? view.containerEl : null
    if (
      target === 'none' ||
      !!this.removeFloat !== (target === 'float') ||
      this.pane !== (compact ? host : undefined) ||
      (this.badge && host && this.badge.ownerDocument !== host.ownerDocument)
    ) {
      this.pane = undefined
      this.removeFloat?.()
      this.removeFloat = undefined
      this.badge?.remove()
      this.badge = undefined
    }
    if (target === 'none') return
    const badge = (this.badge ??= this.createBasketAction(
      target === 'float' ? host!.ownerDocument.body : compact ? host! : actions!,
    ))
    if (target === 'float') {
      this.removeFloat ??= floatBasket(badge)
    } else if (compact) {
      this.pane = host!
      badge.addClass('vl-pane-basket')
    } else if (actions && badge.parentElement !== actions) actions.prepend(badge)
    if (target === 'float' || target === 'pane')
      badge.inert = badge.ownerDocument.body.classList.contains('is-hidden-nav')
    if (badge.dataset.count === String(count)) return
    badge.dataset.count = String(count)
    badge.querySelector('.vl-badge-count')?.remove()
    if (count) {
      badge.createSpan({
        cls: count > 99 ? 'vl-badge-count vl-wide' : 'vl-badge-count',
        text: count > 99 ? '99+' : String(count),
        attr: { 'aria-hidden': 'true' },
      })
    }
    badge.title = '词篓与草稿 · ' + count
    badge.setAttribute('aria-label', badge.title)
  }
  private createBasketAction(actions: HTMLElement) {
    const badge = btn(
      actions,
      '',
      () => {
        this.list(badge.ownerDocument)
      },
      'vl-badge',
    )
    badge.addClass('clickable-icon', 'view-action')
    actions.prepend(badge)
    basketIcon(badge)
    return badge
  }
  private createModal(owner: Document = this.app.workspace.containerEl.ownerDocument) {
    // Android may keep a hidden native sidebar active after it closes.
    // Modal chooses its document in the constructor, before open().
    if (
      Platform.isMobile &&
      activeDocument !== owner &&
      (activeDocument.body.hasClass('is-sidebar-web-view') ||
        owner.body.hasClass('is-sidebar-web-view'))
    )
      owner.defaultView?.dispatchEvent(new Event('focus'))
    return new Modal(this.app)
  }
  closeActive() {
    const modal = this.active
    this.active = undefined
    modal?.close()
  }
  list(sidebar?: Document, top?: number) {
    this.resultNotice?.hide()
    this.l.reset()
    this.hide()
    const m = this.createModal(sidebar)
    this.active = m
    m.modalEl.addClass('vl-basket')
    if (top !== undefined) m.modalEl.addClass('vl-basket-return')
    const list = this.renderBasket(m, sidebar)
    m.open()
    if (top) list.scrollTop = top
  }
  private draftIssue(d: Draft) {
    if (this.cleanup?.has(d)) return '本机未保存'
    if (d.partial) return d.stage === 'targetVerified' ? '待补链接' : '待核对'
    if (this.legacy.has(d)) return '待核对'
  }
  private draftInspector(d: Draft, source: boolean, current: () => boolean) {
    const folder = d.folder
    const pathOf = () => {
      if (d.folder !== folder || !this.usable(d)) throw Error('草稿目录或权限已变化')
      if (source) return d.path
      if (!folder) throw Error('请先核对词条目录')
      const path = this.store.targetPath(d.lemma)
      if (d.receipt && path !== d.receipt.target) throw Error('目标路径已变化')
      return path
    }
    // Bind the action to the displayed file. A later replacement at the same
    // path must be inspected from a fresh basket rather than an old button.
    let path: string | undefined
    let file: ReturnType<App['vault']['getFileByPath']> = null
    try {
      path = pathOf()
      file = this.app.vault.getFileByPath(path)
    } catch { return }
    if (!file) return
    return async () => {
      if (!current() || !this.drafts.includes(d) || !this.draftIssue(d)) return
      const next = pathOf()
      if (!file || !this.app.vault.getFileByPath(next)) throw Error('文件已移动或删除，请重新检查')
      if (next !== path || file.path !== path || this.app.vault.getFileByPath(next) !== file)
        throw Error('文件已变化，请重新打开词篓核对')
      this.closeActive()
      await this.app.workspace.getLeaf(false).openFile(file, { state: { mode: 'preview' } })
      if (!source || this.l.current()?.file !== file || !this.usable(d)) return
      const view = this.l.current()!
      const body = view.getViewData()
      if (body.includes('#^ctx-' + d.id + '|')) {
        const info = await this.store.reviewDraft(d)
        if (info.target && info.block && this.l.current() === view && view.file === file && this.usable(d))
          return this.back(info.target, d.path.slice(0, -3), info.block, d.id, d.path)
      }
      const hit = draftHit(body, d)
      if (!hit) return void new Notice('无法唯一定位原词，请在原文中重新选择')
      const line = projection(hit.line)!
      const key = line.visible.trim()
      const valid = () => this.usable(d) && this.app.vault.getFileByPath(next) === file &&
        this.l.current() === view && view.file === file && view.getViewData() === body
      const task = this.beginBack()
      // Wait for the reader to restore its previous scroll position before seeking.
      const win = view.contentEl.ownerDocument.defaultView ?? window
      const frame = win.requestAnimationFrame(() => {
        if (this.cancelBack === task.cancel && valid()) view.setEphemeralState({ line: hit.row })
      })
      task.cleanup.push(() => win.cancelAnimationFrame(frame))
      await this.followPreview(view, valid, root => Array.from(root.querySelectorAll<HTMLElement>('p'))
        .filter(p => {
          if (!p.textContent?.includes(key) || p.closest('.internal-embed,.markdown-embed,blockquote,table,li')) return false
          const section = this.l.sectionInfo(p)
          return section ? section.lineStart <= hit.row && hit.row <= section.lineEnd :
            p.textContent.split('\n').some(part => part.trim() === key)
        }),
        async () => (await this.app.vault.read(file)).replace(/\r\n/g, '\n') === body.replace(/\r\n/g, '\n'), p => {
          const text = p.textContent
          const at = text.indexOf(key)
          if (at < 0 || at !== text.lastIndexOf(key)) return
          return indicateMatch(p, d.word, at + line.map.indexOf(hit.col) - line.visible.indexOf(key))
        }, task)
    }
  }
  private inspectionButtons(host: HTMLElement, d: Draft, current: () => boolean) {
    for (const source of [true, false]) {
      const open = this.draftInspector(d, source, current)
      if (!open) continue
      const title = source ? '打开原文' : '核对词条'
      const b = btn(host, title, open, source ? 'vl-basket-open-source' : 'vl-basket-open-target')
      b.setAttribute('aria-label', title + ' · ' + d.word)
    }
  }
  private async checkDraft(d: Draft): ReturnType<Store['reviewDraft']> {
    try {
      return await this.store.reviewDraft(d)
    } catch (e) {
      const reason = message(e)
      const detail = /[\u4e00-\u9fff]/.test(reason) ? reason : '暂时无法读取原文或词条'
      return { status: '待核对', detail: detail + '。请重新检查，或单独移出本机草稿。' }
    }
  }
  private resumeDraft(d: Draft, hit: NonNullable<ReturnType<typeof locate>>, restart: boolean) {
    const { row, col, line, context, stamp } = hit
    const next = { ...d, row, col, line, context, stamp, originCol: col + d.originCol - d.col,
      partial: !restart, status: restart ? '草稿' : '核对后点「补齐链接」完成收录。' }
    if (restart) { next.stage = 'draft'; next.senseId = '' }
    if (!this.changeBasket(this.drafts.map(item => item === d ? next : item))) return
    return next
  }
  // Commit membership first. A failed local write must never schedule deletion
  // via cleanup (which is reserved for completed note operations).
  private changeBasket(next: Draft[], restoring = false) {
    try {
      this.writeDrafts(next)
    } catch (error) {
      if (restoring) {
        // The undo notice is gone. Keep the recovered drafts available for retry.
        this.drafts = next
        this.storageError = error
        this.unsaved = true
        this.refreshDrafts()
      } else new Notice('本机保存失败，词篓未更改')
      return false
    }
    this.drafts = next
    this.refreshDrafts()
    return true
  }
  private dropDrafts(m: Modal, chosen: Draft[], state: BasketState) {
    const selection = state.selection
    const removed = new Set(chosen)
    const before = this.drafts
    const after = before.filter(d => !removed.has(d))
    const count = after.length
    state.selection = undefined
    if (!this.changeBasket(after)) {
      state.selection = selection
      return
    }
    for (const d of chosen) this.cancelDraft(d)
    const label = chosen.length === 1 ? chosen[0].word : chosen.length + ' 个单词'
    this.showFeedback('移出', label, '撤销', () => {
      if (this.active !== m || !m.modalEl.isConnected || this.drafts !== after ||
          after.length !== count || chosen.some(d => !this.usable(d))) {
        new Notice('词篓已变化，无法撤销')
        return
      }
      // New identities keep restored items out of an already running AI queue.
      const restored = before.map(d => {
        if (!removed.has(d)) return d
        const copy = { ...d, status: d.status === '分析中' ? '已中断，可重试' : d.status }
        if (this.legacy.has(d)) this.legacy.add(copy)
        return copy
      })
      if (this.changeBasket(restored, true)) this.showFeedback('恢复', label)
    })
  }
  private renderBasket(m: Modal, sidebar?: Document, state: BasketState = {}) {
    const storage = this.storageWarning(m.contentEl)
    const items = this.drafts.filter((d) => this.usable(d))
    m.setTitle('词篓与草稿 · ' + items.length)
    const current = () => this.active === m && m.modalEl.isConnected && this.refreshBasket === update
    const edit = (draft: Draft, rest?: Draft[], top = list.scrollTop) => {
      if (!this.drafts.includes(draft) || !this.usable(draft)) return this.refreshBasket?.()
      m.close()
      this.edit(draft, rest, false, { sidebar, top })
    }
    const available = new Set(items.filter(d => !this.draftIssue(d)))
    const selection = state.selection
    if (selection) for (const d of selection) if (!available.has(d)) selection.delete(d)
    const removeItems = (chosen: Draft[]) => {
      const issue = !selection && chosen.length === 1 && this.draftIssue(chosen[0])
      const remove = () => {
        if (!current() || !chosen.length || chosen.some(d =>
          !this.drafts.includes(d) || !this.usable(d) || this.cleanup.has(d) ||
          (issue ? this.draftIssue(d) !== issue : !!this.draftIssue(d)))) return
        this.dropDrafts(m, chosen, state)
      }
      if (!issue && !chosen.some(d => d.update) && !(selection &&
          (chosen.length === available.size || chosen.some(d => d.edited)))) return remove()
      const confirm = this.createModal(sidebar)
      confirm.setTitle('移出词篓')
      confirm.contentEl.createEl('p', {
        text: issue ? '仅移出「' + chosen[0].word + '」的本机草稿？原文和词条不会改变，未完成的链接也不会自动补齐。'
          : '移出 ' + chosen.length + ' 条草稿并放弃其中的修改？原文和已收录词条不会改变。',
      })
      const actions = confirm.contentEl.createDiv('vl-actions vl-basket-confirm')
      btn(actions, '取消', () => confirm.close())
      btn(actions, '确认移出', () => { confirm.close(); remove() }, 'mod-warning')
      confirm.open()
    }
    let all: HTMLButtonElement | undefined
    let syncSelection = () => {}
    const marks: (() => void)[] = []
    if (!items.length)
      m.contentEl.createEl('p', {
        text: '词篓还是空的。点选文中的词，再选「放入词篓」。',
      })
    else {
      const bar = m.contentEl.createDiv('vl-basket-actions')
      if (available.size || selection)
        btn(bar, selection ? '完成' : '管理', () => {
          if (!current()) return
          this.resultNotice?.hide()
          state.selection = selection ? undefined : new Set()
          update()
        }, 'vl-manage')
      if (selection) {
        all = btn(bar, '全选', () => {
          if (selection.size === available.size) selection.clear()
          else for (const d of available) selection.add(d)
          syncSelection()
        }, 'vl-select-all')
      } else if (available.size > 1)
        btn(
          bar,
          '连续编辑 · ' + available.size,
          () => {
            if (!current()) return
            const [first, ...rest] = available
            edit(first, rest)
          },
          'mod-cta vl-review',
        )
      const eligible = (d: Draft) =>
          !this.cleanup?.has(d) &&
          !d.partial && !this.legacy.has(d) &&
          !d.update &&
          !d.edited &&
          !this.running.has(d.id) &&
          d.status !== '待确认' &&
          !d.zh &&
          !d.en &&
          !d.meaning
      const queue = items.filter(eligible)
      state.progress = undefined
      if (state.batch && !selection) {
        state.progress = btn(bar, state.batch, () => {}, 'vl-batch')
        state.progress.disabled = true
      } else if (queue.length && !selection) {
        const batch = btn(
          bar,
          queue.length === 1 ? 'AI 获取释义' : 'AI 批量释义 · ' + queue.length,
          async () => {
            if (!this.ready()) {
              new Notice('请先在插件设置中配置 AI 服务')
              return
            }
            const service = JSON.stringify(this.service)
            const revision = this.serviceRevision
            if (!current() || state.batch) return
            batch.disabled = true
            state.progress = batch
            state.batch = '正在获取'
            try {
              for (const [i, d] of queue.entries()) {
                if (this.active !== m || !m.modalEl.isConnected ||
                    revision !== this.serviceRevision || service !== JSON.stringify(this.service) ||
                    !this.ready() || !this.usable(d)) break
                if (!this.drafts.includes(d) || !eligible(d)) continue
                state.batch = '正在获取 ' + (i + 1) + ' / ' + queue.length
                state.progress?.setText(state.batch)
                if (await this.run(d, true) === false) break
              }
            } finally {
              state.batch = undefined
              state.progress = undefined
              if (!current() && this.active === m && m.modalEl.isConnected) this.refreshBasket?.()
              if (current()) {
                const failed = queue.filter(d => this.drafts.includes(d) && eligible(d))
                queue.splice(0, queue.length, ...failed)
                if (failed.length) {
                  batch.setText('重试 · ' + failed.length)
                  batch.disabled = false
                } else batch.remove()
              }
            }
          },
          'vl-batch',
        )
        batch.title = '按当前原文范围逐词发送，关闭词篓停止后续请求'
      }
    }
    const list = m.contentEl.createDiv('vl-basket-list')
    const multipleSources = new Set(items.map((d) => d.path)).size > 1
    const rows = new Map<string, () => void>()
    for (const d of items) {
      const item = list.createDiv('vl-basket-item')
      let primary: HTMLButtonElement | undefined
      const row = btn(
        item,
        '',
        () => {
          if (!current()) return
          if (selection) {
            if (this.draftIssue(d)) return
            if (!selection.delete(d)) selection.add(d)
            syncSelection()
            return
          }
          if (this.draftIssue(d)) {
            if (primary) primary.click()
            else new Notice(this.cleanup.has(d) ? '请先重试保存本机草稿' : '请查看下方提示或重新检查')
            return
          }
          edit(d)
        },
        'vl-basket-row',
      )
      row.title = d.path + ' · ' + d.sentence
      const word = row.createSpan({ cls: 'vl-basket-word', text: d.word })
      const status = row.createSpan({ cls: 'vl-basket-state' })
      const preview = row.createSpan({ cls: 'vl-basket-preview' })
      if (multipleSources)
        row.createSpan({
          cls: 'vl-basket-file',
          text: d.path.split('/').pop(),
        })
      const icon = row.createSpan('vl-basket-icon')
      if (selection) {
        row.disabled = !!this.draftIssue(d)
        if (row.disabled) setIcon(icon, 'lock')
        else {
          setIcon(icon, 'circle')
          marks.push(() => row.setAttribute('aria-pressed', String(selection.has(d))))
        }
      } else if (this.cleanup.has(d)) setIcon(icon, 'lock')
      else {
        const issue = this.draftIssue(d)
        setIcon(icon, issue ? 'info' : 'pencil')
        const drop = btn(item, '', () => removeItems([d]), issue ? 'vl-basket-discard' : 'vl-basket-remove')
        drop.setAttribute('aria-label', '移出词篓 · ' + d.word + ' · ' + d.path)
        setIcon(drop, 'x')
      }
      let inspect: HTMLElement | undefined
      rows.set(d.id, () => {
        const issue = this.draftIssue(d)
        const label = issue ?? d.status
        status.setText(label)
        status.hidden = label === '草稿'
        word.setAttribute('data-vl-wide', String(status.hidden))
        if (issue && !inspect) {
          inspect = item.createDiv('vl-basket-inspect')
          const live = () => current() && this.drafts.includes(d) && this.usable(d)
          const detail = inspect.createSpan({ cls: 'vl-review-detail' })
          if (!selection) this.inspectionButtons(inspect, d, live)
          if (this.cleanup.has(d)) detail.setText('笔记操作已完成，请在上方重试保存。')
          else if (selection) detail.setText('此项需单独确认。请点「完成」后处理。')
          else {
            detail.setText('正在核对原文和词条…')
            btn(inspect, '重新检查', () => { if (current()) update() }, 'vl-review-retry')
            const actions = inspect
            void this.checkDraft(d).then(info => {
              if (!live()) return
              status.setText(info.status)
              detail.setText(info.detail)
              row.setAttribute('aria-label', [d.word, info.status, info.detail].join(' · '))
              if (info.status === '已收录')
                primary = btn(actions, '清理草稿', () => removeItems([d]))
              else if (info.hit)
                primary = btn(actions, info.status === '未完成收录' ? '重新编辑' : '核对并补链', async () => {
                  if (!live()) return
                  const fresh = await this.checkDraft(d)
                  if (!live()) return
                  if (!fresh.hit || fresh.status !== info.status) return update()
                  const top = list.scrollTop
                  const next = this.resumeDraft(d, fresh.hit, fresh.status === '未完成收录')
                  if (next) edit(next, undefined, top)
                }, 'vl-review-action')
            })
          }
        }
        if (inspect) inspect.hidden = !issue
        const selected = d.lookupKeys
        const gloss = selected
          ?.map((k) => (k === 'meaning' ? d.meaning : k === 'zh' ? d.zh : k === 'en' ? d.en : ''))
          .find(Boolean)
        const extra = selected
          ?.filter((k) => k.startsWith('extra:'))
          .map((k) => d.extra?.[k.slice(6)])
          .find(Boolean)
        preview.setText(
          selected ? gloss || extra || d.sentence : d.meaning || d.zh || d.en || d.sentence,
        )
        row.setAttribute(
          'aria-label',
          [selection ? '选择' : '编辑', d.word, label, preview.textContent, d.path].join(' · '),
        )
      })
    }
    if (selection) {
      const footer = m.contentEl.createDiv('vl-basket-footer')
      const drop = btn(footer, '', () => removeItems([...selection]), 'vl-drop-selected')
      syncSelection = () => {
        all?.setText(selection.size === available.size ? '取消全选' : '全选')
        drop.disabled = !selection.size
        drop.setText('移出词篓 · ' + selection.size)
        marks.forEach(refresh => refresh())
      }
      syncSelection()
    }
    const update = (id?: string) => {
      if (this.refreshBasket !== update) return
      if (id !== undefined) rows.get(id)?.()
      else {
        const top = list.scrollTop
        m.contentEl.empty()
        this.renderBasket(m, sidebar, state).scrollTop = top
      }
    }
    rows.forEach(render => render())
    this.refreshBasket = update
    m.onClose = () => {
      if (this.refreshStorage === storage) this.refreshStorage = undefined
      if (this.refreshBasket === update) {
        this.refreshBasket = undefined
        this.resultNotice?.hide()
      }
    }
    return list
  }
  private cancelDraft(d: Draft) {
    this.running.get(d.id)?.abort()
    this.running.delete(d.id)
  }
  remove(d: Draft) {
    this.cancelDraft(d)
    this.cleanup.add(d)
    return this.persist()
  }
  private existing(path: string, h: Pick<Draft, 'line' | 'row' | 'col' | 'word'>) {
    const current = projection(h.line)
    return this.drafts.find((d) => {
      if (!this.usable(d) || d.path !== path || d.row !== h.row || d.original !== h.word)
        return false
      if (d.line === h.line) return d.originCol === h.col
      const previous = projection(d.line)
      const i = previous?.map.indexOf(d.originCol) ?? -1
      return (
        i >= 0 &&
        current != null &&
        current.visible === previous?.visible &&
        current.map[i] === h.col
      )
    })
  }
  async start(
    path: string,
    h: NonNullable<ReturnType<typeof locate>>,
    mode: 'local' | 'lookup' | 'edit' | 'basket' | 'auto' = 'auto',
    rect?: DOMRect,
    paragraph?: Element | null,
    origin?: SelectionSource,
  ) {
    if (!this.l.enabled || !this.l.selectable(path)) return
    if (mode === 'local') {
      const { folder } = this.l.cfg
      if (!folder || !this.inScope(path)) {
        new Notice('请先设置词条目录并授权当前来源')
        return
      }
      const version = this.l.version
      const current = () => version === this.l.version && this.inScope(path) && folder === this.l.cfg.folder
      const entries: Entry[] = []
      try {
        for (const key of new Set([h.word.toLowerCase(), root(h.word)])) {
          const entry = await this.store.lookup(key)
          if (!current()) return
          if (entry && !entries.some(e => e.path === entry.path)) entries.push(entry)
        }
      } catch (error) {
        if (current()) new Notice('本地读取失败：' + message(error))
        return
      }
      if (!entries.length) {
        new Notice('本地未收录该词')
        return
      }
      this.localResults(entries, (entry, senseId) => {
        if (!current()) return
        if (this.existing(path, h)) {
          new Notice('此处已有草稿，请在词篓中继续')
          return
        }
        void this.beginDraft(path, h, 'edit', rect, paragraph, origin, { lemma: entry.lemma, senseId })
      }, h.word)
      return
    }
    return this.beginDraft(path, h, mode, rect, paragraph, origin)
  }
  private localResults(entries: Entry[], choose: (entry: Entry, id: string) => void, word: string) {
    const m = this.createModal()
    this.active = m
    m.setTitle('离线查看 · ' + word)
    for (const entry of entries) {
      const groups = groupContexts(entry)
      const basis = entry.lemma.toLowerCase() === word.toLowerCase() ? '原词' : '还原词形'
      m.contentEl.createEl('h3', { text: basis + ' · ' + entry.lemma })
      for (const sense of entry.senses) {
        const section = m.contentEl.createDiv('vl-local-sense')
        section.createEl('p', { text: [sense.pos, sense.zh, sense.en].filter(Boolean).join(' · ') })
        for (const c of groups.get(sense.id) || [])
          section.createEl('blockquote', { text: c.sentence })
        section.createEl('button', { text: '按此义收录' }).onclick = () => {
          m.close()
          choose(entry, sense.id)
        }
      }
    }
    m.contentEl.createEl('button', { text: '取消', cls: 'vl-local-cancel' }).onclick = () => m.close()
    m.open()
  }
  private beginDraft(
    path: string, h: NonNullable<ReturnType<typeof locate>>,
    mode: 'lookup' | 'edit' | 'basket' | 'auto', rect?: DOMRect,
    paragraph?: Element | null, origin?: SelectionSource, selected?: Pick<Draft, 'lemma' | 'senseId'>,
  ) {
    const old = this.existing(path, h)
    if (old && mode !== 'lookup') {
      if (mode === 'basket') new Notice('已在词篓中', 1200)
      else this.edit(old, undefined, false, undefined, origin)
      return
    }
    const tail = h.line.slice(h.col + h.word.length)
    const phrase = /^wiped$/i.test(h.word) && /^ out\b/i.test(tail) ? h.word + tail.slice(0, 4) : ''
    const d: Draft = {
      ...h,
      folder: this.inScope(path) ? this.l.cfg.folder : '',
      path,
      originCol: h.col,
      id: uid(),
      original: h.word,
      lemma: root(h.word),
      phrase,
      pos: '',
      en: '',
      zh: '',
      meaning: '',
      senseId: '',
      status: '草稿',
      edited: false,
    }
    if (mode === 'lookup') return this.quick(d, rect, paragraph, origin)
    if (selected) Object.assign(d, selected)
    this.collect(d, mode, origin)
  }
  private collect(d: Draft, mode: 'auto' | 'edit' | 'basket', origin?: SelectionSource) {
    if (!this.usable(d)) return
    d.stage = 'draft'
    this.drafts.push(d)
    if (this.persist() === false) return
    if (mode === 'basket') {
      const badge = this.badge
      if (!badge?.isShown()) new Notice('已放入词篓 · ' + d.word, 1200)
      else if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        badge.animate(
          [
            { backgroundColor: 'var(--background-modifier-hover)' },
            { backgroundColor: 'transparent' },
          ],
          650,
        )
    } else if (mode === 'auto' && this.service.enabled) {
      void this.run(d)
      new Notice('已开始分析 · 可继续阅读', 1300)
    } else
      this.edit(
        d,
        undefined,
        mode === 'edit' && !d.senseId && this.service.enabled && d.status === '草稿',
        undefined,
        origin,
      )
  }
  private lookupController?: AbortController
  private async quick(
    d: Draft,
    rect?: DOMRect,
    paragraph?: Element | null,
    origin?: SelectionSource,
  ) {
    this.hide()
    this.resultNotice?.hide()
    const view = this.l.current()
    if (!view || view.file?.path !== d.path) return
    const pane = view.contentEl
    const card = (this.menu = pane.ownerDocument.body.createDiv('vl-card vl-quick'))
    this.pinned = true
    const body = card.createDiv('vl-card-body')
    body.createEl('strong', { text: d.word })
    const status = body.createEl('p', {
      text: '正在查词…',
      attr: { role: 'status' },
    })
    const actions = card.createDiv('vl-actions')
    const position = () => {
      if (rect?.height) positionCard(card, pane, rect, undefined, Platform.isMobile, paragraph)
      else {
        const box = pane.getBoundingClientRect()
        card.style.width = Math.min(355, box.width - 16) + 'px'
        card.style.left = box.left + (box.width - card.offsetWidth) / 2 + 'px'
        card.style.top = box.top + 12 + 'px'
      }
    }
    const transfer = (mode: 'edit' | 'basket') => {
      this.hide()
      if (!this.usable(d)) return
      const old = this.existing(d.path, d)
      if (!old) return this.collect(d, mode)
      // A lookup may complete a queued blank, but must not replace a user's draft.
      const fill =
        d.lookupKeys &&
        !old.edited &&
        !old.partial && !this.legacy.has(old) &&
        !old.update &&
        !this.running.has(old.id) &&
        old.status === '草稿' &&
        !old.meaning &&
        !old.zh &&
        !old.en &&
        !old.pos &&
        !old.senseId &&
        !Object.values(old.extra || {}).some(Boolean)
      if (fill) {
        Object.assign(old, d, { id: old.id })
        if (this.persist(old) === false) return
      }
      if (mode === 'edit') this.edit(old)
      else new Notice(fill ? '已补充词篓释义' : '已在词篓中', 1200)
    }
    btn(actions, '关闭', () => this.hide())
    btn(actions, '放入词篓', () => transfer('basket'))
    btn(actions, '收集并编辑', () => transfer('edit'), 'mod-cta')
    position()
    if (!this.ready()) {
      status.setText('请先在 Vocabulary Lab 设置中配置 AI 服务和 API Key。')
      position()
      return
    }
    const keys = quickKeys(this.l.cfg)
    const ac = (this.lookupController = new AbortController())
    const timer = window.setTimeout(() => {
      ac.abort()
      if (this.menu === card) {
        status.setText('请求超时，请重试')
        retry()
      }
    }, suggestionTimeout(this.service))
    ac.signal.addEventListener('abort', () => window.clearTimeout(timer), {
      once: true,
    })
    const retry = () => {
      btn(body, '重试', () => void this.quick(d, rect, paragraph))
      position()
    }
    try {
      const result = await this.suggestCapture(d, ac.signal, undefined, keys, origin)
      if (this.menu !== card || ac.signal.aborted || !this.usable(d)) return
      Object.assign(d, result, { status: '待确认', lookupKeys: keys })
      status.remove()
      renderQuick(body, keys, result)
      position()
    } catch (e) {
      if (this.menu !== card || ac.signal.aborted) return
      status.setText(
        /^(原文|服务返回|地址变化|请先)/.test(message(e))
          ? message(e)
          : '查词失败，请检查网络或 AI 设置',
      )
      retry()
    } finally {
      origin = undefined
      window.clearTimeout(timer)
    }
  }
  async suggestCapture(
    d: Draft,
    signal: AbortSignal,
    alive = () => this.usable(d) && !signal.aborted,
    quick?: string[],
    selection?: SelectionSource | string,
  ) {
    const revision = this.serviceRevision
    const service = { ...this.service }
    const path = d.path
    const source = this.app.vault.getFileByPath(path)
    if (!source || !this.usable(d)) throw Error('原文来源已失效，请重新选词')
    if (!d.lemma.trim()) throw Error('请先填写原形')
    // A bare preview snapshot carries no editor authority. Retries and restored
    // drafts must agree with disk, even if all open buffers agree with each other.
    const origin = typeof selection === 'string' ? undefined : selection
    const fromEditor = origin?.mode === 'source'
    const changed = () => Error('原文有变化，请先保存并重新选词')
    if (origin && (origin.file !== source || origin.path !== path)) throw changed()
    if (signal.aborted || !alive()) throw Error('请求已中断')
    if (this.app.loadLocalStorage('vl-approved-url') !== endpoint(service.url))
      throw Error('地址变化，请重新保存密钥')
    const text =
      typeof selection === 'string'
        ? selection
        : (origin?.text ?? (await this.app.vault.read(source)))
    const normalized = text.replace(/\r\n/g, '\n')
    const matches = (value: string) => value.replace(/\r\n/g, '\n') === normalized
    const verify = (disk?: string) => {
      if (signal.aborted || revision !== this.serviceRevision || !alive()) throw Error('请求已中断')
      if (
        endpoint(this.service.url) !== endpoint(service.url) ||
        this.app.loadLocalStorage('vl-approved-url') !== endpoint(service.url)
      )
        throw Error('地址变化，请重新保存密钥')
      if (
        !this.usable(d) ||
        d.path !== path ||
        source.path !== path ||
        this.app.vault.getFileByPath(path) !== source ||
        (disk !== undefined && !matches(disk))
      )
        throw changed()
      let found = !origin
      for (const { view } of this.app.workspace.getLeavesOfType('markdown')) {
        if (!(view instanceof MarkdownView) || view.file?.path !== path) continue
        if (view === origin?.view) found = true
        if (view.getMode() !== 'source') continue
        if (view.file !== source || !matches(view.editor.getValue())) throw changed()
      }
      if (
        origin &&
        (!found ||
          origin.file !== source ||
          origin.path !== path ||
          origin.view.file !== source ||
          origin.view.getMode() !== origin.mode)
      )
        throw changed()
    }
    verify()
    const line = text.split(/\r?\n/)[d.row]
    const before = projection(d.line),
      after = line && projection(line)
    const index = before?.map.indexOf(d.col) ?? -1
    const col = before && after && before.visible === after.visible ? after.map[index] : undefined
    const hit = col != null && col >= 0 ? locate(text, d.row, col, d.word) : undefined
    if (!hit || hit.context !== d.context) throw Error('原文有变化，请重新选词')
    const { context, targetSentence } = prepareExcerpt(service, text, hit)
    let entry = quick || !d.folder ? undefined : await this.store.lookup(d.lemma)
    verify(fromEditor ? undefined : await this.app.vault.read(source))
    let a = await suggest(
      this.app,
      service,
      d.word,
      context,
      d.lemma,
      entry?.senses || [],
      signal,
      this.l.cfg.fields || [],
      targetSentence,
      quick,
    )
    verify(fromEditor ? undefined : await this.app.vault.read(source))
    if (!quick && d.folder && a.lemma.toLowerCase() !== d.lemma.toLowerCase() && !entry) {
      entry = await this.store.lookup(a.lemma)
      verify(fromEditor ? undefined : await this.app.vault.read(source))
      if (entry)
        a = await suggest(
          this.app,
          service,
          d.word,
          context,
          entry.lemma,
          entry.senses,
          signal,
          this.l.cfg.fields || [],
          targetSentence,
        )
      if (entry) verify(fromEditor ? undefined : await this.app.vault.read(source))
    }
    if (!quick && !a.phrase) a.phrase = d.phrase
    if (a.phrase && a.phrase !== d.word && a.lemma.includes(' ') && !d.word.includes(' '))
      a.lemma = root(d.word)
    if (entry && entry.lemma.toLowerCase() !== a.lemma.toLowerCase()) a.senseId = ''
    return a
  }
  async run(d: Draft, manual = false) {
    if (this.cleanup?.has(d) || !this.usable(d) || this.running.has(d.id) || d.update || d.partial) return
    const ac = new AbortController()
    this.running.set(d.id, ac)
    const alive = () => this.usable(d) && this.running.get(d.id) === ac && !ac.signal.aborted
    let timer: number | undefined
    let started = false
    let saved = true
    try {
      timer = window.setTimeout(() => ac.abort(), suggestionTimeout(this.service))
      d.status = '分析中'
      if (this.persist(d) === false) {
        d.status = '未开始，可重试'
        this.refreshBasket?.(d.id)
        return false
      }
      started = true
      const a = await this.suggestCapture(d, ac.signal, alive)
      if (!alive()) return
      if (!manual && d.edited) {
        d.status = '保留手填内容'
        return
      }
      if (manual) {
        for (const k of ['pos', 'zh', 'en', 'meaning', 'senseId'] as const)
          if (d[k].trim()) a[k] = d[k]
        if (d.lemma !== root(d.word)) a.lemma = d.lemma
        if (
          d.edited &&
          (d.zh || d.en || d.pos || Object.values(d.extra || {}).some((v) => v.trim())) &&
          !d.senseId
        )
          a.senseId = ''
      }
      for (const [key, value] of Object.entries(d.extra || {}))
        if (value.trim()) a.extra[key] = value
      Object.assign(d, a, { status: '待确认' })
      if ((!manual || !this.active?.modalEl.isConnected) && this.l.ok(this.l.current()))
        new Notice('「' + d.word + '」已整理 · 点词汇查看', 2200)
    } catch (e) {
      if (this.running.get(d.id) === ac)
        d.status = ac.signal.aborted
          ? '请求已中断'
          : '分析失败 · ' +
            (/^(服务返回|地址变化|请先|原文有变化|上下文为空|原文范围)/.test(message(e))
              ? message(e)
              : '可手填或重试')
    } finally {
      window.clearTimeout(timer)
      if (this.running.get(d.id) === ac) {
        this.running.delete(d.id)
        if (d.status === '分析中') d.status = '已中断'
        if (started) saved = this.persist(d) !== false
      }
    }
    return saved
  }
  private showResult(lemma: string, undo?: () => void) {
    this.showFeedback(undo ? '保存' : '撤回', lemma, '撤回', undo)
  }
  private showFeedback(action: string, lemma: string, label?: string, undo?: () => void) {
    this.resultNotice?.hide()
    const fragment = createFragment()
    const row = fragment.createDiv('vl-saved')
    row.createSpan({
      text: '已' + action + ' · ' + lemma,
      attr: { title: lemma },
    })
    const notice = new Notice(fragment, 0)
    notice.messageEl.addClass('vl-saved-message')
    notice.containerEl.addClass('vl-saved-notice')
    const events = new AbortController()
    const basket = this.refreshBasket && this.active
    if (basket?.containerEl) {
      const { modalEl, containerEl } = basket
      const banner = notice.containerEl
      banner.addClass('vl-basket-feedback')
      containerEl.appendChild(banner)
      const align = () => {
        const box = modalEl.getBoundingClientRect()
        const host = containerEl.getBoundingClientRect()
        const above = box.top - host.top - banner.offsetHeight - 10
        banner.setCssStyles({
          top: (above >= 0 ? above : box.bottom - host.top + 10) + 'px',
          left: (box.left + box.width / 2 - host.left) + 'px',
        })
      }
      const observer = new ResizeObserver(align)
      observer.observe(modalEl)
      observer.observe(containerEl)
      observer.observe(banner)
      events.signal.addEventListener('abort', () => observer.disconnect())
      align()
    }
    const hide = () => {
      if (events.signal.aborted) return
      events.abort()
      window.clearTimeout(timer)
      notice.hide()
      this.resultNotice = undefined
    }
    const timer = window.setTimeout(hide, 2200)
    this.resultNotice = { hide }
    if (undo && label)
      btn(row, label, () => {
        if (events.signal.aborted) return
        hide()
        if (this.l.enabled) undo()
      })
    const close = btn(row, '', hide, 'clickable-icon vl-dismiss')
    close.setAttribute('aria-label', '关闭' + action + '提示')
    setIcon(close, 'x')
    const noticeDoc = notice.containerEl.ownerDocument
    const options = { capture: true, passive: true, signal: events.signal }
    noticeDoc.addEventListener(
      'pointerdown',
      (e) => {
        if (!notice.containerEl.contains(e.target as Node)) hide()
      },
      options,
    )
    // Restoring a rebuilt book's scrollTop also fires scroll. Dismiss on input
    // instead: outside pointerdown covers touch swipes and scrollbar drags.
    noticeDoc.addEventListener('wheel', hide, options)
    noticeDoc.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') hide()
        else if (
          !notice.containerEl.contains(e.target as Node) &&
          ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)
        )
          hide()
      },
      options,
    )
    row.addEventListener('click', (e) => {
      if (!(e.target as Element).closest('button')) hide()
    })
  }
  private async submitDraft(d: Draft) {
    if (this.cleanup?.has(d)) throw Error('笔记操作已完成，请在词篓重试保存')
    const snapshot = { ...d, lemma: d.lemma.trim() }
    const resume = !!d.partial
    try {
      const entry = await this.store.save(snapshot, resume, {
        receipt: d.receipt,
        pending: this.drafts.filter(a => a.partial && a.id !== d.id &&
          a.path === d.path && a.folder === d.folder),
        prepare: receipt => {
          if (!this.usable(d) || !this.drafts.includes(d)) throw Error('草稿已变化，请重新核对')
          const prepared = { ...d, receipt, partial: true, stage: 'prepared' as const }
          this.writeDrafts(this.drafts.map(item => item === d ? prepared : item))
          Object.assign(d, prepared)
        },
      })
      if (!this.remove(d)) {
        d.status = '笔记已保存，词篓待同步'
        throw this.storageError
      }
      return entry
    } catch (error) {
      if (needsReview(error) && error instanceof SaveFailure) {
        d.partial = true
        d.stage = error.stage
      } else if (!resume && error instanceof SaveFailure && error.stage === 'beforeWrite' && d.receipt) {
        delete d.receipt
        d.partial = false
        d.stage = 'draft'
      }
      throw error
    }
  }
  edit(d: Draft, remaining?: Draft[], auto = false, basket?: { sidebar?: Document; top: number }, origin?: SelectionSource) {
    if (!this.usable(d)) return
    if (this.cleanup?.has(d)) {
      new Notice('笔记操作已结束，请在词篓重试保存')
      return
    }
    if (this.legacy.has(d) && !d.partial) {
      d.partial = true
      d.status = '旧草稿未记录保存阶段，请核对词条与原文。补齐只会使用已有语境。'
    }
    if (this.running.has(d.id)) {
      this.running.get(d.id)?.abort()
      this.running.delete(d.id)
      d.status = '已转为手动填写'
    }
    this.resultNotice?.hide()
    const m = this.createModal(basket?.sidebar),
      el = m.contentEl
    this.active = m
    const storage = this.storageWarning(el)
    el.addClass('vl-form')
    m.modalEl.addClass('vl-dialog', 'vl-entry-editor', 'vl-capture')
    if (Platform.isAndroidApp) m.modalEl.addClass('vl-android-sheet')
    const heading = m.titleEl.createSpan({ cls: 'vl-headword', text: d.word })
    m.titleEl.addClass('vl-editor-title')
    const toolbar = m.titleEl.createDiv('vl-editor-toolbar')
    const ai = btn(toolbar, 'AI 获取释义', () => {}, 'vl-editor-ai vl-ai')
    ai.hidden = !!d.update || !!d.partial
    ai.title = '原文范围 · ' + sourceRanges[this.service.range || 'paragraph'].label
    const scroll = el.createDiv('vl-form-scroll')
    const suggestions = scroll.createDiv('vl-suggestions')
    const inline = scroll.createDiv('vl-inline')
    const panel = scroll.createDiv('vl-editor-fields')
    const applied = el.createDiv('vl-ai-applied')
    const controls = el.createDiv('vl-suggestion-actions vl-actions')
    controls.hidden = true
    const status = el.createDiv({
      cls: 'vl-status',
      text: d.status === '草稿' ? '' : d.status === '待确认' ? '请核对 AI 释义' : d.status,
    })
    status.setAttribute('role', 'status')
    const actions = el.createDiv('vl-actions')
    let busy = false,
      seq = 0
    let recommended: { lemma: string; id: string } | undefined
    const ui = bindForm({
      flow: this,
      modal: m,
      heading,
      toolbar,
      scroll,
      panel,
      suggestions,
      inline,
      actions,
      controls,
      applied,
      status,
      ai,
      compactLabel: d.update ? '编辑语境' : '收录词汇',
      busy: () => busy,
      fetchSuggestion: (signal) =>
        this.suggestCapture({ ...d, lemma: d.lemma.trim() }, signal, undefined, undefined, origin),
      example: () => ({ sentence: d.sentence, count: 0 }),
      onResult: (result) => {
        if (result.phrase && !d.phrase) {
          d.phrase = result.phrase
          renderPhrase()
        }
        recommended = result.senseId ? { lemma: result.lemma, id: result.senseId } : undefined
        if (recommended) void refresh()
      },
    })
    const searches = captureLookup(this.app, this.store)
    const back = () => {
      if (!basket || !this.l.enabled || this.active !== m) return
      m.containerEl.addClass('vl-editor-leaving')
      this.list(basket.sidebar, basket.top)
    }
    const closeForm = m.onClose.bind(m)
    m.onClose = () => {
      searches.close()
      if (this.refreshStorage === storage) this.refreshStorage = undefined
      origin = undefined
      closeForm()
      // Let a synchronous transition to the next editor take ownership first.
      if (basket && !busy) queueMicrotask(back)
    }
    panel.createDiv('vl-editor-source').createEl('small', {
      text: [d.update ? '编辑语境' : '收录', d.path.split('/').pop()?.replace(/\.md$/, ''), d.stamp]
        .filter(Boolean)
        .join(' · '),
    })
    const field = (
      host: HTMLElement,
      key: string,
      label: string,
      value: string,
      placeholder: string,
      put: (text: string) => void,
    ) => {
      const box = host.createEl('label')
      box.createSpan({ text: label })
      const input = box.createEl('textarea', {
        attr: { rows: '1' },
        placeholder,
      })
      input.dataset.key = key
      input.value = value
      ui.observe(input)
      input.oninput = () => {
        ui.changed(input)
        put(input.value)
        d.edited = true
        status.empty()
        this.persist(d)
      }
      return input
    }
    const quote = panel.createEl('details', { cls: 'vl-quote' })
    const summary = quote.createEl('summary')
    const paint = () => {
      summary.empty()
      if (quote.open) {
        summary.setText('收起例句编辑')
        return
      }
      const text = d.sentence
      let at = text.indexOf(d.word)
      if (at !== text.lastIndexOf(d.word)) {
        const source = projection(d.line)
        const offset = source?.map.indexOf(d.col) ?? -1
        const start = source?.visible.lastIndexOf(text, offset) ?? -1
        at =
          start >= 0 && text.slice(offset - start, offset - start + d.word.length) === d.word
            ? offset - start
            : -1
      }
      if (at < 0) {
        summary.setText(text || '编辑例句')
        return
      }
      summary.appendText(text.slice(0, at))
      summary.createEl('mark', { text: d.word })
      summary.appendText(text.slice(at + d.word.length))
    }
    summary.title = '点击编辑例句'
    quote.ontoggle = paint
    paint()
    field(quote, 'sentence', '原文例句 · 仅修改词条记录', d.sentence, '填写例句', (v) => {
      d.sentence = v
      paint()
    })
    const phrase = panel.createDiv('vl-phrase-choice')
    field(
      panel,
      'meaning',
      '文中意思',
      d.meaning,
      '这个词在句中是什么意思？',
      (v) => (d.meaning = v),
    )
    const section = panel.createDiv('vl-editor-section')
    section.createEl('strong', { text: '词条释义' })
    const hint = section.createEl('small')
    const top = panel.createDiv('vl-top')
    const lemma = field(top, 'lemma', '原形或短语', d.lemma, '如 wipe out', (v) => {
      d.lemma = v.replace(/[\r\n]+/g, ' ')
      d.senseId = ''
      void refresh()
    })
    const pos = field(top, 'pos', '词性', d.pos, '如 noun', (v) => (d.pos = v))
    const host = panel.createDiv('vl-sense-choice')
    const defs = panel.createDiv('vl-capture-defs')
    field(defs, 'zh', '中文释义', d.zh, '填写中文释义', (v) => (d.zh = v))
    field(defs, 'en', '英文释义', d.en, '填写英文释义', (v) => (d.en = v))
    d.extra ??= {}
    for (const key of new Set([...(this.l.cfg.fields || []), ...Object.keys(d.extra)])) {
      const value = Object.prototype.hasOwnProperty.call(d.extra, key) ? d.extra[key] : ''
      d.extra[key] = value
      const input = field(
        defs,
        'extra-' + key,
        key,
        value,
        presetFor(key)?.[3] ?? '填写' + key,
        (v) => (d.extra![key] = v),
      )
      input.dataset.extra = key
    }
    const refresh = async () => {
      if (d.partial) return
      const id = ++seq
      top.toggleClass('vl-long-lemma', d.lemma.length > 24)
      host.empty()
      hint.setText('新增义项')
      defs.hidden = false
      pos.disabled = !!d.partial || !!d.update
      pos.value = d.pos
      if (!d.folder || !d.lemma.trim()) return
      try {
        if (!this.usable(d)) return
        const e = await searches.lookup(d.lemma.trim(), d.folder)
        if (id !== seq || d.partial || !this.usable(d) || busy || this.active !== m || !m.modalEl.isConnected)
          return
        if (!e) {
          d.senseId = ''
          return
        }
        const selected =
          recommended?.lemma.toLowerCase() === e.lemma.toLowerCase() ? recommended.id : ''
        const select = host.createEl('select', {
          cls: 'dropdown vl-sense',
          attr: { 'aria-label': '选择已有义项或新增' },
        })
        for (const s of e.senses)
          select.createEl('option', {
            value: s.id,
            text: [s.id === selected ? 'AI 推荐' : '', s.pos, s.zh || s.en || '待补充']
              .filter(Boolean)
              .join(' · '),
          })
        if (!d.update) select.createEl('option', { value: '', text: '＋ 新增义项' })
        select.value = d.senseId || ''
        const info = host.createDiv('vl-sense-info')
        const choose = () => {
          if (d.partial) return
          const s = e.senses.find((x) => x.id === select.value)
          d.senseId = s?.id || ''
          hint.setText(s ? '仅追加例句' : e.senses.length + ' 个已有义项')
          if (d.update) hint.setText('仅修改语境')
          defs.hidden = !!s
          pos.disabled = !!s || !!d.partial || !!d.update
          pos.value = s?.pos || d.pos
          info.setText(
            s
              ? [
                  s.zh,
                  s.en,
                  ...Object.entries(s.extra || {})
                    .filter(([, v]) => v)
                    .map(([k, v]) => k + ' ' + v),
                ]
                  .filter(Boolean)
                  .join('\n')
              : e.senses
                  .map((x) =>
                    [x.id === selected ? 'AI 推荐' : '', x.zh || x.en || '待补充']
                      .filter(Boolean)
                      .join(' · '),
                  )
                  .join(' / '),
          )
          this.persist(d)
        }
        select.onchange = () => {
          ui.changed()
          choose()
        }
        select.disabled = !!d.update || !!d.partial
        choose()
      } catch (e) {
        if (id === seq) status.setText(message(e))
      }
    }
    lemma.disabled = !!d.update || !!d.partial
    const setBusy = (on: boolean) => {
      ai.disabled = on
      el.querySelectorAll<HTMLInputElement>('input,textarea,select,button').forEach((t) => {
        if (on && !t.disabled) {
          t.disabled = true
          t.dataset.busy = '1'
        } else if (!on && t.dataset.busy) {
          t.disabled = false
          delete t.dataset.busy
        }
      })
    }
    const renderPhrase = () => {
      phrase.empty()
      const alt = d.phrase,
        idx = alt ? d.line.indexOf(alt) : -1
      if (
        d.update ||
        d.partial ||
        !alt ||
        alt === d.original ||
        idx < 0 ||
        idx > d.originCol ||
        idx + alt.length < d.originCol + d.original.length ||
        d.line.lastIndexOf(alt) !== idx
      )
        return
      const toggle = btn(
        phrase,
        d.word === d.original ? '改选短语 · ' + alt : '恢复单词 · ' + d.original,
        () => {
          ui.changed()
          const expand = d.word === d.original
          d.word = expand ? alt : d.original
          d.col = expand ? idx : d.originCol
          d.lemma = lemma.value = root(d.word)
          d.senseId = ''
          d.edited = true
          toggle.setText(expand ? '恢复单词 · ' + d.original : '改选短语 · ' + alt)
          ui.title(d.word)
          paint()
          status.setText('已改变选区，请核对原形和释义')
          this.persist(d)
          void refresh()
        },
      )
    }
    renderPhrase()
    const next = () => {
      if (!remaining?.length || !this.l.enabled || this.active !== m) return
      const [head, ...tail] = remaining
      if (!this.usable(head) || !this.drafts.includes(head) || this.draftIssue(head)) return false
      this.edit(head, tail, false, basket)
      return true
    }
    if (!basket || remaining?.length) btn(actions, remaining ? '结束' : '取消', () => {
      if (!busy) {
        if (!remaining && !d.partial) {
          if (!this.remove(d)) { this.cleanup.delete(d); return }
        } else if (!this.persist(d)) return
        m.close()
        back()
      }
    })
    btn(actions, remaining?.length ? '留待下次' : '留草稿', () => {
      if (!busy) {
        if (!d.partial) d.status = '草稿'
        if (!this.persist(d)) return
        m.close()
        if (!next()) back()
      }
    })
    const save = btn(
      actions,
      d.update
        ? '确认更新'
        : d.partial
          ? '补齐链接'
          : remaining?.length
            ? '保存并继续'
            : '确认保存',
      async () => {
        if (busy || !this.usable(d)) return
        if (!d.folder || !this.inScope(d.path)) {
          status.setText(
            '草稿已留在词篓。请在 Vocabulary Lab 设置中选择「词条保存到」，再从词篓打开并保存。',
          )
          return
        }
        if (!d.lemma.trim()) {
          status.setText('请填原形，或先留作草稿')
          lemma.focus()
          return
        }
        ui.resetAI()
        busy = true
        setBusy(true)
        save.setText('保存中…')
        try {
          if (!this.usable(d)) throw Error('目标目录已变，请重新确认')
          const entry = await this.submitDraft(d)
          const advance = m.modalEl.isConnected
          m.close()
          if (!this.l.enabled || this.active !== m || (advance && next())) return
          back()
          if (d.update) new Notice('已更新 · ' + d.lemma, 1400)
          else this.showResult(d.lemma, () => this.confirmWithdraw(entry, d.id))
        } catch (e) {
          if (this.cleanup.has(d)) {
            m.close()
            new Notice(d.status)
            if (this.l.enabled && this.active === m) this.list(basket?.sidebar, basket?.top)
            return
          }
          d.status = message(e)
          if (d.partial) lockPartial()
          status.setText(d.status)
          new Notice(d.status)
          this.persist(d)
          if (!m.modalEl.isConnected) back()
        } finally {
          busy = false
          setBusy(false)
          if (d.partial) lockPartial()
          save.setText(d.partial ? '补齐链接' : '重试保存')
        }
      },
      'mod-cta vl-save',
    )
    const review = scroll.createDiv('vl-binding-review')
    const lockPartial = () => {
      if (!review.childElementCount)
        this.inspectionButtons(review, d, () => !busy && this.active === m && m.modalEl.isConnected)
      ai.hidden = true
      el.querySelectorAll<HTMLInputElement>('input,textarea,select').forEach(
        (x) => (x.disabled = true),
      )
      phrase.empty()
    }
    if (d.partial) lockPartial()
    m.scope.register(['Mod'], 'Enter', () => {
      if (!controls.hidden) controls.querySelector<HTMLButtonElement>('.vl-apply-ai')?.click()
      else if (!inline.childElementCount) save.click()
      return false
    })
    m.open()
    // The mobile header starts a native exit animation before onClose fires.
    if (basket && Platform.isMobile)
      m.modalEl.querySelector('.modal-header-button')?.addEventListener('click', () => {
        if (!busy) m.modalEl.win.requestAnimationFrame(back)
      })
    void refresh()
    if (auto && !d.partial) ai.click()
  }
  private generation = 0
  private anchor?: HTMLElement
  private pinned = false
  private timer = 0
  private leave() {
    if (!this.menu) {
      this.hide()
      return
    }
    window.clearTimeout(this.timer)
    if (!this.pinned) this.timer = window.setTimeout(() => this.hide(), 350)
  }
  hide() {
    this.lookupController?.abort()
    this.lookupController = undefined
    window.clearTimeout(this.timer)
    this.generation++
    this.anchor = undefined
    this.pinned = false
    this.menu?.remove()
    this.menu = undefined
  }
  bindLinks() {
    const l = this.l
    const mainDoc = l.app.workspace.containerEl.ownerDocument
    const match = (ev: MouseEvent) => {
      const el = ev.target
      const v = l.current()
      if (
        !v?.file ||
        !isElement(el) ||
        !v.contentEl.contains(el) ||
        el.closest('.internal-embed,.markdown-embed,.popover')
      )
        return
      const a = el.closest<HTMLElement>(
        'a.internal-link,.cm-hmd-internal-link,.cm-link-alias,.cm-link',
      )
      if (!a) return
      let row: number | undefined
      let dest = a.getAttribute('data-href') || ''
      if (v.getMode() === 'source') {
        const cm = (
          v.editor as typeof v.editor & {
            cm?: {
              posAtCoords(coords: { x: number; y: number }): number | null
            }
          }
        ).cm
        const offset = cm?.posAtCoords?.({ x: ev.clientX, y: ev.clientY })
        if (offset == null) return
        const pos = v.editor.offsetToPos(offset),
          line = v.editor.getLine(pos.line)
        const ref = [...line.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].find(
          (m) => m.index <= pos.ch && m.index + m[0].length >= pos.ch,
        )
        if (ref) dest = ref[1]
        row = pos.line
      }
      const [path, id] = dest.split('#^')
      if (!id) return
      const source = v.file.path
      if (
        this.inScope(source) &&
        path.startsWith(l.cfg.folder + '/VOC-') &&
        /^ctx-[a-z0-9]+$/.test(id)
      )
        return { a, path, id: id.slice(4), source, back: false }
      if (source.startsWith(l.cfg.folder + '/VOC-') && this.inScope(path + '.md')) {
        let node: Element | null = a
        while (node && !l.sections.has(node)) node = node.parentElement
        if (node) row = l.sections.get(node)?.()?.lineStart
        const lines = v.getViewData().split(/\r?\n/)
        const ctx =
          row === undefined ? undefined : lines[row - 2]?.match(/ \^ctx-([a-z0-9]+)$/)?.[1]
        return { a, path, id, source, back: true, ctx }
      }
    }
    // A pinned card owns plain clicks on other vocabulary links. Keep native
    // navigation for modified clicks and leave unrelated links alone.
    const switching = (ev: MouseEvent) =>
      !Platform.isMobile &&
      this.pinned &&
      ev.button === 0 &&
      !ev.ctrlKey &&
      !ev.metaKey &&
      !ev.shiftKey &&
      !ev.altKey
    l.registerDomEvent(
      mainDoc,
      'mouseover',
      (e) => {
        if (Platform.isMobile || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
        const x = match(e)
        if (!x || x.back) return
        e.stopPropagation()
        window.clearTimeout(this.timer)
        if (this.pinned || (this.anchor === x.a && this.menu)) return
        this.timer = window.setTimeout(() => {
          if (l.enabled && x.a.matches(':hover'))
            void this.card(x.path, x.id, x.source, x.a, e.clientY)
        }, 220)
      },
      true,
    )
    l.registerDomEvent(
      mainDoc,
      'mouseout',
      (e) => {
        if (Platform.isMobile || this.pinned || !isElement(e.target)) return
        const a = e.target.closest('a.internal-link,.cm-hmd-internal-link,.cm-link-alias,.cm-link')
        if (!a || (isNode(e.relatedTarget) && a.contains(e.relatedTarget))) return
        this.leave()
      },
      true,
    )
    l.registerDomEvent(
      mainDoc,
      'scroll',
      (e) => {
        if (isNode(e.target) && (e.target === mainDoc || l.current()?.contentEl.contains(e.target)))
          this.hide()
      },
      true,
    )
    l.registerDomEvent(window, 'resize', () => this.hide())
    l.registerDomEvent(
      mainDoc,
      'pointerdown',
      (e) => {
        if (isNode(e.target) && this.menu?.contains(e.target)) {
          window.clearTimeout(this.timer)
          this.pinned = true
          return
        }
        if (switching(e)) {
          const x = match(e)
          if (x && !x.back && x.a !== this.anchor) {
            // Stop Live Preview moving the caret before click resolves the alias.
            e.preventDefault()
            e.stopPropagation()
            return
          }
        }
        this.hide()
      },
      true,
    )
    l.registerDomEvent(
      mainDoc,
      'click',
      (e) => {
        const x = match(e)
        if (!x || e.ctrlKey || e.metaKey || e.shiftKey) return
        if (x.back) {
          e.preventDefault()
          e.stopPropagation()
          void this.back(x.source, x.path, x.id, x.ctx)
        } else if (Platform.isMobile || (switching(e) && x.a !== this.anchor)) {
          e.preventDefault()
          e.stopPropagation()
          void this.card(x.path, x.id, x.source, x.a, e.clientY, !Platform.isMobile)
        }
      },
      true,
    )
    l.registerDomEvent(mainDoc, 'keydown', (e) => {
      if (e.key === 'Escape') this.hide()
    })
  }
  private cancelBack?: () => void
  async back(source: string, path: string, block: string, ctx?: string, host = source) {
    const { vault, workspace, metadataCache } = this.app
    const folder = this.l.cfg.folder
    const origin = this.l.current()
    if (!origin || origin.file?.path !== host) return
    const { cancel, cleanup } = this.beginBack()
    const active = () => this.cancelBack === cancel && folder === this.l.cfg.folder &&
      source.startsWith(folder + '/VOC-') && this.l.enabled
    const atOrigin = () => active() && this.l.current() === origin && origin.file?.path === host
    try {
      const entry = await this.store.read(source)
      if (!atOrigin()) return cancel()
      const list = entry?.contexts.filter(c => c.path === path + '.md' && c.block === block)
      if (!list?.length || !/^[A-Za-z0-9-]+$/.test(block)) throw Error('原文位置已失效')
      const choices = ctx ? list.filter(c => c.id === ctx) : list
      const chosen = choices.length === 1 ? choices[0] : undefined
      if (ctx && !chosen) throw Error('词条已变化，请重新打开词汇书')

      // Resolve a shortened link relative to its entry, never relative to the book.
      const exact = path.includes('/') && vault.getFileByPath(path + '.md')
      const resolve = () => metadataCache.getFirstLinkpathDest(path, source)
      const file = exact || resolve()
      if (!file) throw Error('原文不可用，请检查返回链接')
      const dest = file.path
      if (!this.inScope(dest)) throw Error('原文不在当前采集范围，请检查文稿来源和子目录设置')
      const valid = () => active() && this.inScope(dest) && file.path === dest &&
        vault.getFileByPath(dest) === file && (!!exact || resolve() === file)
      const text = await vault.read(file)
      if (!atOrigin()) return cancel()
      if (!valid()) throw Error('原文已变化，请重新点击返回原文')
      const anchors = new RegExp('(?:^|[ \\t]+)\\^' + block + '[ \\t]*$', 'gm')
      if (text.match(anchors)?.length !== 1) throw Error('原文段落标识缺失或重复，请检查返回链接')

      // Either side may have been shortened independently by Obsidian.
      const full = source.slice(0, -3)
      const suffix = '#^ctx-' + (chosen?.id ?? '') + '|'
      const alias = (body: string) => {
        if (!chosen) return
        const at = body.indexOf(suffix)
        if (at < 0 || at !== body.lastIndexOf(suffix)) return
        const open = body.lastIndexOf('[[', at)
        if (open < 0) return
        const link = body.slice(open + 2, at)
        if (!link || /[\r\n[\]|#]/.test(link)) return
        if (link !== full && link !== source && metadataCache.getFirstLinkpathDest(link, dest)?.path !== source) return
        const start = at + suffix.length, end = body.indexOf(']]', start)
        if (end <= start || /[\r\n[\]]/.test(body.slice(start, end))) return
        const tail = body.slice(end + 2).split(/\r?\n[ \t]*\r?\n/, 1)[0]
        if (!tail.trimEnd().endsWith('^' + block)) return
        return { start, end, href: body.slice(open + 2, start - 1) }
      }
      const match = alias(text)
      if (!exact && !match) throw Error('无法核对原文中的词条链接和段落，请检查返回链接')
      await workspace.openLinkText(dest.slice(0, -3) + '#^' + block, chosen ? source : host, false)
      const view = this.l.current()
      if (!valid() || !view || view.file !== file) return cancel()
      const paragraph = () => {
        if (valid() && this.l.current() === view && view.file === file) new Notice('仅定位到原段落')
        cancel()
      }
      if (!chosen || !match) return paragraph()
      if (view.getMode() === 'source') {
        const ed = view.editor, range = alias(ed.getValue())
        if (!range) return paragraph()
        const from = ed.offsetToPos(range.start), to = ed.offsetToPos(range.end)
        ed.setSelection(from, to)
        ed.scrollIntoView({ from, to }, true)
        return cancel()
      }

      const links = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('a[data-href]'))
        .filter(a => a.dataset.href === match.href && !a.closest('.internal-embed,.markdown-embed'))
      await this.followPreview(view, valid, links, async () => {
        const latest = await vault.read(file)
        return alias(latest)?.href === match.href && alias(view.getViewData())?.href === match.href
      }, a => {
        a.addClass('vl-flash')
        return () => a.removeClass('vl-flash')
      }, { cancel, cleanup })
    } catch (e) {
      if (this.cancelBack === cancel) new Notice(message(e))
      cancel()
    }
  }
  private beginBack() {
    this.cancelBack?.()
    const cleanup: (() => void)[] = []
    const cancel = () => {
      if (this.cancelBack !== cancel) return
      this.cancelBack = undefined
      for (const release of cleanup.splice(0)) release()
    }
    this.cancelBack = cancel
    return { cancel, cleanup }
  }
  private async followPreview(view: MarkdownView, valid: () => boolean,
    links: (root: HTMLElement) => HTMLElement[], verify: () => boolean | Promise<boolean>,
    mark: (item: HTMLElement) => (() => void) | undefined, { cancel, cleanup } = this.beginBack()) {
    const workspace = this.app.workspace
    const file = view.file
    const paragraph = () => {
      if (current()) new Notice('仅定位到原段落')
      cancel()
    }
    const root = view.contentEl.querySelector<HTMLElement>('.markdown-reading-view') ?? view.contentEl
    const win = root.ownerDocument.defaultView ?? window
    const current = () => this.cancelBack === cancel && valid() && this.l.current() === view && view.file === file &&
      view.getMode() === 'preview' && root.isConnected
    const check = () => { if (!current()) cancel() }
    const refs = [workspace.on('file-open', check), workspace.on('active-leaf-change', check)]
    cleanup.push(() => refs.forEach(ref => workspace.offref(ref)))
    const key = (e: KeyboardEvent) => {
      if (['ArrowDown','ArrowUp','PageDown','PageUp','Home','End',' '].includes(e.key)) cancel()
    }
    root.addEventListener('keydown', key, true)
    cleanup.push(() => root.removeEventListener('keydown', key, true))
    for (const name of ['wheel','touchmove','pointerdown']) {
      root.addEventListener(name, cancel, true)
      cleanup.push(() => root.removeEventListener(name, cancel, true))
    }
    let checking = false
    const inspect = async () => {
      if (!current()) return cancel()
      if (checking) return
      const hits = links(root)
      if (!hits.length) return
      if (hits.length !== 1) return paragraph()
      checking = true
      try {
        const matched = await verify()
        if (!current()) return cancel()
        if (!matched) return paragraph()
        const mounted = links(root)
        if (!mounted.length) return
        if (mounted.length !== 1) return paragraph()
        const a = mounted[0]
        for (const release of cleanup.splice(0)) release()
        a.scrollIntoView({ block: 'center' })
        const clear = mark(a)
        if (!clear) return paragraph()
        const flash = win.setTimeout(cancel, 2400)
        cleanup.push(() => { win.clearTimeout(flash); clear() })
      } catch {
        paragraph()
      } finally {
        checking = false
      }
    }
    const observer = new win.MutationObserver(() => { void inspect() })
    const timeout = win.setTimeout(paragraph, 1500)
    cleanup.push(() => { observer.disconnect(); win.clearTimeout(timeout) })
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-href'] })
    await inspect()
  }
  private pencil?: Node
  editButton(host: HTMLElement, entry: Entry) {
    const button = btn(host, '', () => this.editEntry(entry), 'vl-edit-note vl-placed')
    button.setAttribute('aria-label', '编辑词条 ' + entry.lemma)
    button.title = '编辑词条'
    if (this.pencil) button.appendChild(this.pencil.cloneNode(true))
    else {
      setIcon(button, 'pencil')
      this.pencil = button.firstChild?.cloneNode(true)
    }
  }
  private editEntry(entry: Entry, contextId?: string) {
    if (!this.l.enabled || !this.l.appearance.managed(entry.path)) return
    this.hide()
    this.entryEditor?.close()
    const modal = (this.entryEditor = this.createModal())
    buildEntryEditor(this, modal, entry, contextId, (id, dirty) => {
      this.confirmWithdraw(entry, id, () => modal.close(), dirty)
    })
    const close = modal.onClose.bind(modal)
    modal.onClose = () => {
      close()
      if (this.entryEditor === modal) this.entryEditor = undefined
    }
    modal.open()
  }
  async suggestEdit(entry: Entry, index: number, signal: AbortSignal) {
    const c = entry.contexts[index]
    const sense = entry.senses.find((s) => s.id === c.senseId)!
    if (
      !this.inScope(c.path) ||
      !this.l.appearance.managed(entry.path) ||
      !this.app.vault.getFileByPath(c.path)
    )
      throw Error('请检查文稿来源和词条目录')
    if (!this.ready()) throw Error('请先设置模型与密钥')
    // Editing uses only the displayed example, never fetches the full source article.
    const service: Service = {
      ...this.service,
      range: this.service.range === 'word' ? 'word' : 'sentence',
    }
    const revision = this.serviceRevision
    const result = await suggest(
      this.app,
      service,
      c.word,
      service.range === 'word' ? c.word : c.sentence,
      entry.lemma,
      [sense],
      signal,
      this.l.cfg.fields || [],
    )
    if (
      signal.aborted ||
      revision !== this.serviceRevision ||
      !this.ready() ||
      endpoint(service.url) !== endpoint(this.service.url)
    )
      throw Error('请求已中断')
    return result
  }
  private confirmWithdraw(entry: Entry, initialId: string, done?: () => void, dirty = false) {
    this.hide()
    if (!entry.contexts.some((x) => x.id === initialId)) return
    const modal = this.createModal()
    this.confirmation?.close()
    this.confirmation = modal
    modal.onClose = () => {
      if (this.confirmation === modal) this.confirmation = undefined
    }
    modal.modalEl.addClass('vl-withdraw-dialog')
    modal.setTitle('撤回收录 · ' + entry.lemma)
    const scope = modal.contentEl.createDiv('vl-withdraw-scope')
    scope.hidden = !done || entry.contexts.length === 1
    const one = btn(scope, '当前例句', () => draw(initialId), 'vl-one')
    const all = btn(scope, '整个词条', () => draw(null), 'vl-all')
    const info = modal.contentEl.createDiv('vl-impact')
    if (dirty)
      modal.contentEl.createEl('p', {
        cls: 'vl-unsaved',
        text: '确认撤回会放弃卡片中所有未保存的修改。取消可返回继续编辑。',
      })
    let id: string | null = initialId
    let selected: Entry['contexts']
    let preview: Awaited<ReturnType<Store['previewWithdrawal']>>
      | undefined
    let generation = 0
    let submitting = false
    const draw = (value: string | null) => {
      if (submitting || this.confirmation !== modal) return
      const request = ++generation
      preview = undefined
      id = value
      selected = entry.contexts.filter((x) => id === null || x.id === id)
      const c = selected[0]
      one.setAttribute('aria-pressed', String(id !== null))
      all.setAttribute('aria-pressed', String(id === null))
      ok.setText(id === null ? '确认撤回整个词条' : '确认撤回')
      info.empty()
      if (id !== null) info.createEl('blockquote', { text: c.sentence })
      const paths = new Set(selected.map((x) => x.path))
      info.createEl('p', {
        text:
          '将恢复 ' +
          paths.size +
          ' 篇文稿中的 ' +
          selected.length +
          ' 处原词，并清理不再使用的插件块标识。',
      })
      const list = info.createEl('ul', { cls: 'vl-affected' })
      for (const path of paths) list.createEl('li', { text: path })
      const last = entry.contexts.length === selected.length
      const same = entry.contexts.some((x) => x.id !== id && x.senseId === c.senseId)
      info.createEl('p', {
        text: last
          ? '整篇词条（包括手写内容）将按 Obsidian 删除偏好处理，可能永久删除。其他笔记中指向该词条的链接可能失效。'
          : (same ? '仅移除此条例句。' : '同时移除该义项的默认释义，保留自定义字段和备注。') +
            '其余 ' +
            (entry.contexts.length - 1) +
            ' 条语境将保留。',
      })
      ok.disabled = last
      if (!last) return
      info.createEl('p', { text: entry.path })
      const status = info.createEl('p', { text: '正在读取词条…' })
      const active = () => this.confirmation === modal && request === generation
      void this.store.previewWithdrawal(entry, value).then((result) => {
        if (!active()) return
        status.setText('请核对全文中的手写备注后再确认。')
        const details = info.createEl('details')
        details.createEl('summary', { text: '查看完整正文（含手写备注）' })
        details.createEl('pre', { cls: 'vl-withdraw-preview', text: result.body })
        preview = result
        ok.disabled = false
      }).catch((e) => {
        if (active()) status.setText(message(e))
      })
    }
    const actions = modal.contentEl.createDiv('vl-actions')
    const cancel = btn(actions, '取消', () => modal.close())
    const ok = btn(
      actions,
      '确认撤回',
      async () => {
        if (submitting || ok.disabled || this.confirmation !== modal) return
        submitting = true
        const choice = { id, preview, selected: selected.slice() }
        ok.disabled = true
        one.disabled = all.disabled = cancel.disabled = true
        try {
          await this.store.withdraw(entry, choice.id, choice.preview)
          done?.()
          let cleanupFailed = false
          for (const d of this.drafts.filter((d) =>
            choice.selected.some((x) => x.id === d.id && d.path === x.path),
          )) {
            try {
              if (this.remove(d) !== false) continue
            } catch { /* The note action has already completed. */ }
            d.status = '撤回已完成，词篓待同步'
            cleanupFailed = true
          }
          if (cleanupFailed) new Notice('撤回已完成，本机草稿未能清理，请检查词篓，无需再次撤回。')
          if (this.l.enabled) this.showResult(entry.lemma)
        } catch (e) {
          new Notice(message(e))
        }
        modal.close()
      },
      'mod-warning vl-confirm-withdraw',
    )
    draw(initialId)
    modal.open()
  }
  async card(path: string, id: string, source: string, a: HTMLElement, y?: number, pin = false) {
    this.hide()
    this.resultNotice?.hide()
    const token = this.generation
    this.anchor = a
    try {
      if (!this.inScope(source)) return
      const e = await this.store.read(path, true),
        c = e?.contexts.find((x) => x.id === id && x.path === source)
      if (
        token !== this.generation ||
        a.ownerDocument.querySelector('.modal-container') ||
        !e ||
        !c ||
        !this.inScope(source) ||
        this.l.current()?.file?.path !== source ||
        !a.isConnected
      )
        return
      const s = e.senses.find((x) => x.id === c.senseId)!
      this.pinned = pin
      const card = (this.menu = a.ownerDocument.body.createDiv('vl-card'))
      const body = card.createDiv('vl-card-body')
      if (this.l.appearance.look.style !== 'plain') body.addClass('vl-entry')
      this.l.appearance.apply(body)
      const detail = renderCardFields(body, e.lemma, s, c, this.cardFields)
      const actions = card.createDiv('vl-actions')
      btn(actions, '撤回收录', () => this.confirmWithdraw(e, id), 'vl-withdraw')
      btn(actions, '关闭', () => this.hide())
      btn(actions, '编辑词条', () => this.editEntry(e, id), 'vl-edit-card')
      btn(
        actions,
        '打开词条',
        () => {
          this.hide()
          if (
            this.inScope(source) &&
            path.startsWith(this.l.cfg.folder + '/VOC-') &&
            this.app.vault.getFileByPath(path + '.md')
          )
            void this.app.workspace.openLinkText(path + '#^ctx-' + id, source, false)
        },
        'mod-cta',
      )
      positionCard(card, this.l.current()!.contentEl, a, y, Platform.isMobile)
      detail.ontoggle = () => {
        if (this.menu !== card) return
        this.pinned = true
        window.clearTimeout(this.timer)
        detail.querySelector('summary')?.setText(detail.open ? '收起释义' : '展开释义')
      }
      if (!Platform.isMobile) {
        card.onmouseenter = () => window.clearTimeout(this.timer)
        card.onmouseleave = () => this.leave()
      }
    } catch {
      if (token === this.generation) this.hide()
    }
  }
  ready() {
    try {
      return (
        !!this.service.model.trim() &&
        this.app.loadLocalStorage('vl-approved-url') === endpoint(this.service.url) &&
        !!this.app.secretStorage.getSecret(secret)
      )
    } catch {
      return false
    }
  }
  settingsSummary() {
    const svc = this.service
    return [
      this.ready() ? '已配置' : '未配置',
      sourceRanges[svc.range || 'paragraph'].label,
      svc.enabled ? '自动' : '手动',
    ].join(' · ')
  }
  settings(el: HTMLElement, inline = false, onSaved?: () => void) {
    const svc = this.service
    const options = el.createEl('details', { cls: 'vl-service' })
    const summary = options.createEl('summary', {
      text: svc.model + ' · 接口设置',
    })
    const status = el.createDiv('vl-status')
    const line = new Setting(el).setName('API Key').setClass('vl-key-row')
    let off = () => {}
    const keyField = line.controlEl.createEl('input', {
      type: 'password',
      cls: 'vl-key',
    })
    keyField.autocomplete = 'off'
    const sync = () => {
      keyField.placeholder = this.ready() ? '已配置 · 输入可更换' : '粘贴 API Key'
      summary.setText(
        inline
          ? (svc.model || '模型') + ' · 接口设置'
          : '接口配置 · ' + (svc.model || '未设置模型'),
      )
    }
    const commit = () => {
      if (!keyField.value.trim()) return
      try {
        const address = endpoint(svc.url)
        if (!svc.model.trim()) throw Error()
        this.stop()
        this.app.secretStorage.setSecret(secret, keyField.value.trim())
        this.app.saveLocalStorage('vl-approved-url', address)
        keyField.value = ''
        confirm.disabled = true
        sync()
        status.setText('密钥已保存')
        if (inline) {
          el.empty()
          onSaved?.()
        }
      } catch {
        status.setText('请检查地址和模型')
        options.open = true
      }
    }
    const confirm = btn(line.controlEl, '保存', commit, 'vl-key-save')
    keyField.oninput = () => {
      confirm.disabled = !keyField.value.trim()
    }
    keyField.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        commit()
      }
    }
    confirm.disabled = true
    new Setting(options).setName('服务地址').addText((t) =>
      t.setValue(svc.url).onChange((v) => {
        svc.url = v.trim()
        svc.enabled = false
        off()
        this.saveService()
        sync()
        status.empty()
      }),
    )
    new Setting(options).setName('模型').addText((t) =>
      t.setValue(svc.model).onChange((v) => {
        svc.model = v.trim()
        this.saveService()
        sync()
      }),
    )
    el.append(options)
    if (!inline) {
      const style = new Setting(el).setName('释义风格').setClass('vl-ai-style')
      style.settingEl.addClass('vl-ai-choice', 'vl-dropdown')
      const previewStyle = () => {
        const option = explanationStyles[explanationStyle(svc.style)]
        style.setDesc(
          option.description +
            (svc.style === 'technical'
              ? ' 官方 DeepSeek Flash 会开启轻量思考，等待时间和用量会增加。'
              : ''),
        )
        const details = style.descEl.createEl('details', {
          cls: 'vl-style-preview',
        })
        details.createEl('summary', { text: '查看释义示例' })
        const example = details.createDiv('vl-style-example')
        example.createEl('small', {
          text: '示例 · The river overflowed its banks.',
        })
        example.createDiv({ text: option.example })
      }
      style.addDropdown((d) => {
        d.selectEl.setAttribute('aria-label', '释义风格')
        for (const [value, option] of Object.entries(explanationStyles))
          d.addOption(value, option.label)
        d.setValue(explanationStyle(svc.style)).onChange((value) => {
          svc.style = explanationStyle(value)
          // In-flight requests already have their own service snapshot.
          this.app.saveLocalStorage('vocabulary-service', svc)
          previewStyle()
        })
      })
      previewStyle()
      const preference = new Setting(el).setName('补充提示词（可选）').setClass('vl-ai-choice')
      preference.setDesc('与所选风格一起发送给 AI，留空即停用。请勿填写密钥或隐私信息。')
      preference.addTextArea((t) => {
        const area = t.inputEl
        area.addClass('vl-ai-preference')
        area.setAttribute('aria-label', '补充提示词')
        area.maxLength = preferenceLimit
        area.rows = 3
        t.setPlaceholder('例如：我在读电子工程教材。请用简明中文解释术语，必要时注明单位。')
        const counter = preference.descEl.createSpan('vl-ai-count')
        const count = () => counter.setText(area.value.length + ' / ' + preferenceLimit)
        t.setValue(
          typeof svc.preference === 'string' ? svc.preference.slice(0, preferenceLimit) : '',
        )
        count()
        t.onChange((value) => {
          svc.preference = value
          count()
          this.app.saveLocalStorage('vocabulary-service', svc)
        })
      })
      const scope = new Setting(el).setName('发送的原文范围').setClass('vl-source-range')
      scope.settingEl.addClass('vl-ai-choice', 'vl-dropdown')
      const describe = () => scope.setDesc(sourceRanges[svc.range || 'paragraph'].description)
      scope.addDropdown((d) => {
        d.selectEl.setAttribute('aria-label', '发送的原文范围')
        for (const [value, option] of Object.entries(sourceRanges)) d.addOption(value, option.label)
        d.setValue(svc.range || 'paragraph').onChange((value) => {
          svc.range = value as Service['range']
          this.saveService()
          describe()
        })
      })
      describe()
      // Keep the DOM and reading order aligned: label, control, explanation.
      for (const row of [style, preference, scope]) row.controlEl.after(row.descEl)
      const automatic = new Setting(el)
        .setName('采集时自动获取')
        .setDesc('直接编辑新词时自动预览 AI 建议。放入词篓时不发送请求。')
        .addToggle((t) => {
          off = () => {
            t.setValue(false)
          }
          t.setValue(svc.enabled).onChange((v) => {
            if (v && !this.ready()) {
              t.setValue(false)
              status.setText('请先保存 API Key')
              return
            }
            svc.enabled = v
            this.saveService()
          })
        })

      // Keep inline setup unchanged. Organize the full settings page by task.
      const serviceGroup = el.createDiv('vl-ai-group')
      serviceGroup.createEl('h3', {
        text: '模型服务',
        cls: 'vl-ai-group-heading',
      })
      serviceGroup.append(options, status)
      options.insertBefore(line.settingEl, options.querySelector('.setting-item'))

      const privacyGroup = el.createDiv('vl-ai-group')
      privacyGroup.createEl('h3', {
        text: '获取与隐私',
        cls: 'vl-ai-group-heading',
      })
      privacyGroup.append(automatic.settingEl, scope.settingEl)

      const preferenceGroup = el.createDiv('vl-ai-group')
      preferenceGroup.createEl('h3', {
        text: '释义偏好',
        cls: 'vl-ai-group-heading',
      })
      preferenceGroup.append(style.settingEl)
      const preferenceDetails = preferenceGroup.createEl('details', {
        cls: 'vl-ai-preference-details',
      })
      const preferenceSummary = preferenceDetails.createEl('summary')
      const updatePreferenceSummary = () =>
        preferenceSummary.setText('补充提示词 · ' + (svc.preference?.trim() ? '已设置' : '未设置'))
      updatePreferenceSummary()
      preferenceDetails.append(preference.settingEl)
      preference.settingEl
        .querySelector('textarea')
        ?.addEventListener('input', updatePreferenceSummary)
    }
    sync()
  }
  cardSettings(el: HTMLElement) {
    return cardFieldSettings(el, this.cardFields, this.l.cfg.fields || [], () => {
      this.hide()
      this.app.saveLocalStorage('vl-card-fields', this.cardFields)
    })
  }
}
