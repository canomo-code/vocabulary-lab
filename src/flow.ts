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
import { Store, Job, Entry } from './store'
import {
  Service,
  resetSuggestions,
  suggest,
  endpoint,
  secret,
  sourceRanges,
  sourceContext,
  preferenceLimit,
  suggestionTimeout,
  explanationStyles,
  explanationStyle,
} from './ai'
import { locate, projection } from './core'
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
  originalPath?: string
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
export class Flow {
  store: Store
  app: App
  cardFields: CardFields
  service: Service
  drafts: Draft[] = []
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
    this.service = (this.app.loadLocalStorage('vocabulary-service') as Service | null) || {
      enabled: false,
      url: '',
      model: '',
    }
    if (!Object.prototype.hasOwnProperty.call(sourceRanges, this.service.range ?? ''))
      this.service.range = 'paragraph'
    this.service.style = explanationStyle(this.service.style)
    this.service.url ||= 'https://api.deepseek.com'
    this.service.model ||= 'deepseek-flash'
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
    this.drafts = Array.isArray(drafts) ? (drafts as Draft[]) : []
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
      this.active?.close()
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
      if (d.folder !== '' || !this.l.permitted(d.path)) continue
      d.folder = this.l.cfg.folder
      changed = true
    }
    if (changed) this.app.saveLocalStorage(key, this.drafts)
  }
  private serviceRevision = 0
  stop() {
    this.serviceRevision++
    resetSuggestions(this.app)
    if (this.lookupController) this.hide()
    for (const d of this.drafts) if (this.running.has(d.id)) d.status = '已中断，可重试'
    for (const x of this.running.values()) x.abort()
    this.running.clear()
  }
  saveService() {
    this.stop()
    this.app.saveLocalStorage('vocabulary-service', this.service)
  }
  private refreshBasket?: () => void
  persist() {
    this.app.saveLocalStorage(key, this.drafts)
    this.refreshBasket?.()
    this.badges()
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
  list(sidebar?: Document) {
    this.resultNotice?.hide()
    this.l.reset()
    this.hide()
    const m = this.createModal(sidebar)
    m.setTitle('词篓与草稿')
    this.active = m
    m.modalEl.addClass('vl-basket')
    const items = this.drafts.filter((d) => this.usable(d))
    if (!items.length)
      m.contentEl.createEl('p', {
        text: '词篓还是空的。点选文中的词，再选「放入词篓」。',
      })
    else {
      const bar = m.contentEl.createDiv('vl-basket-actions')
      if (items.length > 1)
        btn(
          bar,
          '连续编辑 · ' + items.length,
          () => {
            m.close()
            this.edit(items[0], items.slice(1), false, sidebar)
          },
          'mod-cta vl-review',
        )
      const queue = items.filter(
        (d) =>
          !d.partial &&
          !d.update &&
          !d.edited &&
          !this.running.has(d.id) &&
          d.status !== '待确认' &&
          !d.zh &&
          !d.en &&
          !d.meaning,
      )
      if (queue.length) {
        const batch = btn(
          bar,
          queue.length === 1 ? 'AI 获取释义' : 'AI 批量释义 · ' + queue.length,
          async () => {
            if (!this.ready()) {
              new Notice('请先在插件设置中配置 AI 服务')
              return
            }
            const service = JSON.stringify(this.service)
            batch.disabled = true
            for (const [i, d] of queue.entries()) {
              if (
                this.active !== m ||
                !m.modalEl.isConnected ||
                service !== JSON.stringify(this.service) ||
                !this.usable(d)
              )
                return
              batch.setText('正在获取 ' + (i + 1) + ' / ' + queue.length)
              await this.run(d, true)
            }
            if (!m.modalEl.isConnected) return
            const failed = queue.filter((d) => d.status !== '待确认')
            if (failed.length) {
              queue.splice(0, queue.length, ...failed)
              batch.setText('重试 · ' + failed.length)
              batch.disabled = false
            } else batch.remove()
          },
          'vl-batch',
        )
        batch.title = '按当前原文范围逐词发送，关闭词篓停止后续请求'
      }
    }
    const multipleSources = new Set(items.map((d) => d.path)).size > 1
    const rows = items.map((d) => {
      const row = btn(
        m.contentEl,
        '',
        () => {
          m.close()
          this.edit(d, undefined, false, sidebar)
        },
        'vl-basket-row',
      )
      row.title = d.path + ' · ' + d.sentence
      row.createSpan({ cls: 'vl-basket-word', text: d.word })
      const state = row.createSpan({ cls: 'vl-basket-state' })
      const preview = row.createSpan({ cls: 'vl-basket-preview' })
      if (multipleSources)
        row.createSpan({
          cls: 'vl-basket-file',
          text: d.path.split('/').pop(),
        })
      setIcon(row.createSpan('vl-basket-icon'), 'pencil')
      return () => {
        state.setText(d.status)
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
          ['编辑', d.word, d.status, preview.textContent, d.path].join(' · '),
        )
      }
    })
    const update = () => rows.forEach((render) => render())
    update()
    this.refreshBasket = update
    m.onClose = () => {
      if (this.refreshBasket === update) this.refreshBasket = undefined
    }
    m.open()
  }
  remove(d: Draft) {
    this.running.get(d.id)?.abort()
    this.running.delete(d.id)
    this.drafts = this.drafts.filter((x) => x !== d)
    this.persist()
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
    mode: 'lookup' | 'edit' | 'basket' | 'auto' = 'auto',
    rect?: DOMRect,
    paragraph?: Element | null,
    freshText?: string,
  ) {
    if (!this.l.enabled || !this.l.selectable(path)) return
    const old = this.existing(path, h)
    if (old && mode !== 'lookup') {
      if (mode === 'basket') new Notice('已在词篓中', 1200)
      else this.edit(old)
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
    if (mode === 'lookup') return this.quick(d, rect, paragraph, freshText)
    this.collect(d, mode)
  }
  private collect(d: Draft, mode: 'auto' | 'edit' | 'basket') {
    if (!this.usable(d)) return
    this.drafts.push(d)
    this.persist()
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
    } else this.edit(d, undefined, mode === 'edit' && this.service.enabled && d.status === '草稿')
  }
  private lookupController?: AbortController
  private async quick(d: Draft, rect?: DOMRect, paragraph?: Element | null, freshText?: string) {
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
        !old.partial &&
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
        this.persist()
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
      const result = await this.suggestCapture(d, ac.signal, undefined, keys, freshText)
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
      window.clearTimeout(timer)
    }
  }
  async suggestCapture(
    d: Draft,
    signal: AbortSignal,
    alive = () => this.usable(d) && !signal.aborted,
    quick?: string[],
    freshText?: string,
  ) {
    const revision = this.serviceRevision
    const current = () => revision === this.serviceRevision && alive()
    if (!d.lemma.trim()) throw Error('请先填写原形')
    const approved: unknown = this.app.loadLocalStorage('vl-approved-url')
    if (approved !== endpoint(this.service.url)) throw Error('地址变化，请重新保存密钥')
    const source = this.app.vault.getFileByPath(d.path)
    if (!source || !this.usable(d)) throw Error('来源已失效')
    const view = this.app.workspace
      .getLeavesOfType('markdown')
      .map((x) => x.view)
      .find(
        (v): v is MarkdownView =>
          v instanceof MarkdownView && v.file === source && v.getMode() === 'source',
      )
    // Only the initial preview lookup arrives synchronously from show() with a verified read.
    // An open editor wins. Retries and draft requests always resolve the source anew.
    const text = view ? view.editor.getValue() : (freshText ?? (await this.app.vault.read(source)))
    const line = text.split(/\r?\n/)[d.row]
    const before = projection(d.line),
      after = line && projection(line)
    const index = before?.map.indexOf(d.col) ?? -1
    const col = before && after && before.visible === after.visible ? after.map[index] : undefined
    const hit = col != null && col >= 0 ? locate(text, d.row, col, d.word) : undefined
    if (!current() || source.path !== d.path || !hit || hit.context !== d.context)
      throw Error('原文有变化，请重新选词')
    const service = { ...this.service }
    const context = sourceContext(service, text, hit)
    const targetSentence =
      service.range === 'paragraph' || service.range === 'article' ? hit.sentence : ''
    let entry = quick || !d.folder ? undefined : await this.store.lookup(d.lemma)
    if (!current()) throw Error('请求已中断')
    if (this.app.loadLocalStorage('vl-approved-url') !== endpoint(service.url))
      throw Error('地址变化，请重新保存密钥')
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
    if (!current()) throw Error('请求已中断')
    if (!quick && d.folder && a.lemma.toLowerCase() !== d.lemma.toLowerCase() && !entry) {
      entry = await this.store.lookup(a.lemma)
      if (
        entry &&
        current() &&
        this.app.loadLocalStorage('vl-approved-url') === endpoint(service.url)
      )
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
    }
    if (!current()) throw Error('请求已中断')
    if (!quick && !a.phrase) a.phrase = d.phrase
    if (a.phrase && a.phrase !== d.word && a.lemma.includes(' ') && !d.word.includes(' '))
      a.lemma = root(d.word)
    if (entry && entry.lemma.toLowerCase() !== a.lemma.toLowerCase()) a.senseId = ''
    return a
  }
  async run(d: Draft, manual = false) {
    if (!this.usable(d) || this.running.has(d.id) || d.update) return
    const ac = new AbortController()
    this.running.set(d.id, ac)
    const alive = () => this.usable(d) && this.running.get(d.id) === ac && !ac.signal.aborted
    const timer = window.setTimeout(() => ac.abort(), suggestionTimeout(this.service))
    d.status = '分析中'
    this.persist()
    try {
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
        this.persist()
      }
    }
  }
  private showResult(lemma: string, undo?: () => void) {
    this.resultNotice?.hide()
    const fragment = createFragment()
    const row = fragment.createDiv('vl-saved')
    const action = undo ? '保存' : '撤回'
    row.createSpan({
      text: '已' + action + ' · ' + lemma,
      attr: { title: lemma },
    })
    const notice = new Notice(fragment, 0)
    notice.messageEl.addClass('vl-saved-message')
    notice.containerEl.addClass('vl-saved-notice')
    const events = new AbortController()
    const hide = () => {
      if (events.signal.aborted) return
      events.abort()
      window.clearTimeout(timer)
      notice.hide()
      this.resultNotice = undefined
    }
    const timer = window.setTimeout(hide, 2200)
    this.resultNotice = { hide }
    if (undo)
      btn(row, '撤回', () => {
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
  edit(d: Draft, remaining?: Draft[], auto = false, sidebar?: Document) {
    if (!this.usable(d)) return
    if (this.running.has(d.id)) {
      this.running.get(d.id)?.abort()
      this.running.delete(d.id)
      d.status = '已转为手动填写'
    }
    this.resultNotice?.hide()
    const m = this.createModal(sidebar),
      el = m.contentEl
    this.active = m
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
      fetchSuggestion: (signal) => this.suggestCapture({ ...d, lemma: d.lemma.trim() }, signal),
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
        this.persist()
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
      const id = ++seq
      top.toggleClass('vl-long-lemma', d.lemma.length > 24)
      host.empty()
      hint.setText('新增义项')
      defs.hidden = false
      pos.disabled = !!d.partial || !!d.update
      pos.value = d.pos
      if (!d.folder || !d.lemma.trim()) return
      try {
        const e = await this.store.lookup(d.lemma.trim())
        if (id !== seq || !this.usable(d) || busy || this.active !== m || !m.modalEl.isConnected)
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
          this.persist()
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
          this.persist()
          void refresh()
        },
      )
    }
    renderPhrase()
    const next = () => {
      if (!remaining?.length || !this.l.enabled) return
      const [head, ...tail] = remaining
      if (!this.usable(head) || !this.drafts.includes(head)) return false
      this.edit(head, tail, false, sidebar)
      return true
    }
    btn(actions, remaining ? '结束' : '取消', () => {
      if (!busy) {
        if (!remaining && !d.partial) this.remove(d)
        else this.persist()
        m.close()
      }
    })
    btn(actions, remaining?.length ? '留待下次' : '留草稿', () => {
      if (!busy) {
        d.status = '草稿'
        this.persist()
        m.close()
        next()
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
          const snapshot = { ...d, lemma: d.lemma.trim() }
          const entry = await this.store.save(snapshot)
          this.remove(d)
          m.close()
          if (next() || !this.l.enabled) return
          if (d.update) new Notice('已更新 · ' + d.lemma, 1400)
          else this.showResult(d.lemma, () => this.confirmWithdraw(entry, d.id))
        } catch (e) {
          d.status = message(e)
          if (d.status.startsWith('词条已保存')) {
            d.partial = true
            lockPartial()
          }
          status.setText(d.status)
          new Notice(d.status)
          this.persist()
        } finally {
          busy = false
          setBusy(false)
          if (d.partial) lockPartial()
          save.setText(d.partial ? '补齐链接' : '重试保存')
        }
      },
      'mod-cta vl-save',
    )
    function lockPartial() {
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
    void refresh()
    if (auto) ai.click()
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
  async back(source: string, path: string, block: string, ctx?: string, host = source) {
    try {
      const entry = await this.store.read(source),
        file = this.app.vault.getFileByPath(path + '.md')
      if (!entry || !file || !this.inScope(file.path)) throw Error('原文不可用')
      const text = await this.app.vault.read(file)
      if (
        !this.inScope(file.path) ||
        file.path !== path + '.md' ||
        this.l.current()?.file?.path !== host
      )
        return
      const list = entry.contexts.filter((c) => c.path === file.path && c.block === block)
      if (!list.length || !text.includes('^' + block)) throw Error('原文位置已失效')
      const go = async (id: string) => {
        if (!this.inScope(file.path) || file.path !== path + '.md') return
        const token = '[[' + source.slice(0, -3) + '#^ctx-' + id + '|'
        await this.app.workspace.openLinkText(path + '#^' + block, source, false)
        window.setTimeout(() => {
          const v = this.l.current()
          if (!v || v.file !== file || !this.inScope(file.path)) return
          if (text.split(token).length !== 2) {
            new Notice('仅定位到原段落')
            return
          }
          if (v.getMode() === 'source') {
            const ed = v.editor,
              t = ed.getValue(),
              at = t.indexOf(token)
            if (at < 0 || at !== t.lastIndexOf(token)) return
            const end = t.indexOf(']]', at)
            if (end < 0) return
            const from = ed.offsetToPos(at + token.length),
              to = ed.offsetToPos(end)
            ed.setSelection(from, to)
            ed.scrollIntoView({ from, to }, true)
          } else {
            const a = Array.from(v.contentEl.querySelectorAll<HTMLElement>('a[data-href]')).find(
              (a) => a.dataset.href?.endsWith('#^ctx-' + id),
            )
            if (a) {
              a.scrollIntoView({ block: 'center' })
              a.addClass('vl-flash')
              window.setTimeout(() => a.removeClass('vl-flash'), 2400)
            }
          }
        }, 350)
      }
      const chosen = ctx ? list.find((c) => c.id === ctx) : list.length === 1 ? list[0] : undefined
      if (chosen) await go(chosen.id)
      else {
        await this.app.workspace.openLinkText(path + '#^' + block, host, false)
        new Notice('仅定位到原段落')
      }
    } catch (e) {
      new Notice(message(e))
    }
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
    const draw = (value: string | null) => {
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
    }
    const actions = modal.contentEl.createDiv('vl-actions')
    const cancel = btn(actions, '取消', () => modal.close())
    const ok = btn(
      actions,
      '确认撤回',
      async () => {
        ok.disabled = true
        one.disabled = all.disabled = cancel.disabled = true
        try {
          await this.store.withdraw(entry, id)
          done?.()
          for (const d of this.drafts.filter((d) =>
            selected.some((x) => x.id === d.id && d.path === x.path),
          ))
            this.remove(d)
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
