import { openAudit } from './audit'
import { LinkColor } from './link-color'
import { wordLinks } from './word-links'
import { isElement, shell } from './layout'
import { registerAssistant } from './assistant-view'
import { basketMode, saveBasketMode } from './mobile-basket'
import { pageLink, type Page } from './settings-page'
import { fieldEditor } from './field-editor'
import { styleOptions } from './styles'
import { quickKeys, quickSettings } from './quick-fields'
import { readingBounds, wordMenuPosition } from './card-position'
import { presets } from './presets'
import { Book } from './book'
import { Appearance } from './appearance'
import { Flow } from './flow'
import {
  Plugin,
  MarkdownView,
  TFolder,
  Setting,
  PluginSettingTab,
  type SettingDefinitionItem,
  type SettingDefinitionRender,
  type SettingGroupItem,
  Notice,
  Platform,
  setIcon,
} from 'obsidian'
import { validLabel, Config, allowed, hasSource, selectable, valid, locateSelection } from './core'
const wordActions = [
  ['lookup', '查词'],
  ['edit', '收集并编辑'],
  ['basket', '放入词篓'],
] as const
type Pick = {
  v: MarkdownView
  file: NonNullable<MarkdownView['file']>
  path: string
  mode: string
  raw: string
  row: number
  col: number
  rendered?: string
  snapshot?: string
  tapRects?: DOMRect[]
  paragraph?: Element | null
  rect?: DOMRect
  version: number
  source?: string
}
declare const INSTALL_BUILD: boolean
const installBuild = typeof INSTALL_BUILD !== 'undefined' && INSTALL_BUILD
export default class Lab extends Plugin {
  cfg: Config = {
    sources: [],
    folder: '',
    recursive: false,
    button: 'float',
  }
  sections = new WeakMap<Element, () => import('obsidian').MarkdownSectionInformation | null>()
  sectionInfo(el: Element | null) {
    while (el && !this.sections.has(el)) el = el.parentElement
    return el && this.sections.get(el)?.()
  }
  button?: HTMLElement
  last?: Pick
  version = 0
  private refreshFrame?: number
  private pointerTimer?: number
  private corrections: number[] = []

  private scheduleRefresh() {
    if (!this.enabled || this.refreshFrame !== undefined) return
    this.refreshFrame = window.requestAnimationFrame(() => {
      this.refreshFrame = undefined
      if (this.enabled) this.refresh()
    })
  }
  private clearCorrections() {
    for (const timer of this.corrections) window.clearTimeout(timer)
    this.corrections = []
  }

  linkColor!: LinkColor
  book!: Book
  flow!: Flow
  appearance!: Appearance
  permitted = (path: string) =>
    (installBuild || this.app.vault.getName() === 'VocabularyLab') &&
    allowed(this.cfg, path, this.dir)
  hasSource = () => hasSource(this.cfg, this.dir)
  selectable = (path: string) =>
    (installBuild || this.app.vault.getName() === 'VocabularyLab') &&
    selectable(this.cfg, path, this.dir)
  dir = (p: string) => this.app.vault.getAbstractFileByPath(p) instanceof TFolder
  ok = (v: MarkdownView | null): v is MarkdownView =>
    !!v && !!v.file && this.selectable(v.file.path)
  current = () => this.app.workspace.getActiveViewOfType(MarkdownView)
  reset = () => {
    if (this.refreshFrame !== undefined) window.cancelAnimationFrame(this.refreshFrame)
    this.refreshFrame = undefined
    window.clearTimeout(this.pointerTimer)
    this.pointerTimer = undefined
    this.clearCorrections()
    this.version++
    this.last = undefined
    this.button?.remove()
    this.button = undefined
  }
  async onload() {
    if (!installBuild && this.app.vault.getName() !== 'VocabularyLab') return
    const saved: unknown = await this.loadData()
    if (saved && typeof saved === 'object' && !Array.isArray(saved))
      this.cfg = { ...this.cfg, ...saved }
    this.cfg.fields = Array.isArray(this.cfg.fields)
      ? [...new Set(this.cfg.fields.filter((k) => typeof k === 'string' && validLabel(k)))]
      : []
    const previous: unknown = this.cfg.button
    if (previous === 'off') this.cfg.showMenu = false
    this.cfg.button = previous === 'paragraph' ? 'paragraph' : 'float'
    this.flow = new Flow(this)
    this.appearance = new Appearance(this)
    this.book = new Book(this)
    registerAssistant(this, () => shell(this.app.workspace) === 'native' && this.hasSource())
    this.linkColor = new LinkColor(this)
    this.registerEditorExtension(wordLinks)
    this.addSettingTab(new Panel(this))
    this.registerMarkdownPostProcessor((el, ctx) => {
      // A rendered section can outlive a rename, move or change of scope.
      // Check permissions at selection and write time, never cache eligibility.
      this.sections.set(el, () => ctx.getSectionInfo(el))
    })
    const ws = this.app.workspace
    this.registerEvent(ws.on('active-leaf-change', this.reset))
    this.registerEvent(ws.on('file-open', this.reset))
    this.registerEvent(ws.on('editor-change', this.reset))
    this.registerEvent(this.app.vault.on('rename', this.reset))
    this.registerEvent(this.app.vault.on('delete', this.reset))
    this.registerEvent(
      ws.on('editor-menu', (menu, ed, info) => {
        const v = this.current()
        if (!this.ok(v) || info.file !== v.file || v.editor !== ed) return
        const p = this.capture()
        if (p)
          for (const [mode, label] of wordActions)
            menu.addItem((i) => i.setTitle(label).onClick(() => void this.show(p, mode)))
      }),
    )
    this.addCommand({
      id: 'audit-library',
      name: '只读检查词库',
      callback: () => {
        this.audit?.close()
        if (!valid(this.cfg, this.dir)) {
          new Notice('请先设置有效的词条目录和来源目录')
          return
        }
        this.audit = openAudit(this)
      },
    })
    this.addCommand({
      id: 'local-lookup',
      name: '离线查看已收录词',
      checkCallback: (checking) => {
        const p = this.capture() || this.saved()
        if (!p) return false
        if (!checking) void this.show(p, 'local')
        return true
      },
    })
    for (const [mode, label] of wordActions)
      this.addCommand({
        id: mode === 'edit' ? 'capture' : mode === 'lookup' ? 'quick-lookup' : 'to-basket',
        name: mode === 'edit' ? '采集词汇' : mode === 'lookup' ? 'AI 查词' : label,
        checkCallback: (checking) => {
          const p = this.capture() || this.saved()
          if (!p) return false
          if (!checking) void this.show(p, mode)
          return true
        },
      })
    this.addCommand({
      id: 'repair-source-blocks',
      name: '修复当前文稿中显示的词汇块标识',
      checkCallback: (checking) => {
        const v = this.current()
        if (!this.ok(v) || !v.file || !this.permitted(v.file.path)) return false
        if (!checking)
          void this.flow.store
            .repairBlocks(v.file)
            .then((n) => new Notice(n ? '已修复块标识：' + n : '未发现可安全修复的块标识'))
            .catch((e: unknown) => new Notice(e instanceof Error ? e.message : '修复失败'))
        return true
      },
    })
    // Keep the workspace listeners on the main document even when a sidebar has focus.
    const mainDoc = this.app.workspace.containerEl.ownerDocument
    this.registerDomEvent(mainDoc, 'click', (e) => this.pickWord(e))
    this.registerDomEvent(mainDoc, 'keydown', (e) => {
      if (e.key === 'Escape') this.reset()
    })
    this.registerDomEvent(mainDoc, 'selectionchange', () => {
      // Chromium may deliver the notification for removeAllRanges after reset.
      // In source mode the editor can hold a selection outside the DOM.
      if (
        !this.button &&
        !this.last &&
        mainDoc.getSelection()?.isCollapsed &&
        this.current()?.getMode() !== 'source'
      )
        return
      this.scheduleRefresh()
      // Android adjusts selection handles after the initial layout. Only the latest
      // selection needs the two delayed measurements.
      if (!Platform.isAndroidApp) return
      this.clearCorrections()
      if (!mainDoc.getSelection()?.isCollapsed || this.button) {
        this.corrections = [180, 560].map((wait) =>
          window.setTimeout(() => {
            if (this.button) this.scheduleRefresh()
          }, wait),
        )
      }
    })
    this.registerDomEvent(mainDoc, 'pointerup', () => {
      window.clearTimeout(this.pointerTimer)
      this.pointerTimer = window.setTimeout(() => this.scheduleRefresh(), 60)
    })
    this.registerDomEvent(
      mainDoc,
      'pointerdown',
      (e) => {
        if (
          isElement(e.target) &&
          (this.last?.tapRects ||
            e.target.closest('.markdown-source-view,.markdown-reading-view')) &&
          !this.button?.contains(e.target)
        )
          this.reset()
      },
      true,
    )
    this.registerDomEvent(window, 'orientationchange', this.reset)
    const reflow = () => {
      if (this.last?.tapRects) this.reset()
      else if (this.button) this.scheduleRefresh()
    }
    this.registerDomEvent(window, 'resize', reflow)
    this.registerDomEvent(mainDoc, 'scroll', reflow, true)
    const observer = new ResizeObserver(reflow)
    observer.observe(mainDoc.body)
    this.register(() => observer.disconnect())
    this.register(() => {
      this.audit?.close()
      this.enabled = false
      this.reset()
    })
  }
  audit?: ReturnType<typeof openAudit>
  enabled = true
  saved() {
    const p = this.last
    return p &&
      this.ok(p.v) &&
      this.current() === p.v &&
      p.path === p.v.file?.path &&
      p.mode === p.v.getMode() &&
      p.version === this.version &&
      Date.now() - this.when < 10000
      ? p
      : undefined
  }
  when = 0
  pickWord(e: MouseEvent) {
    const v = this.current()
    if (
      this.cfg.showMenu === false ||
      (Platform.isMobile && this.cfg.mobileTap === false) ||
      !this.ok(v) ||
      v.getMode() !== 'preview' ||
      e.defaultPrevented ||
      e.button !== 0 ||
      e.detail > 1 ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.shiftKey ||
      !v.contentEl.ownerDocument.getSelection()?.isCollapsed ||
      !isElement(e.target) ||
      !v.contentEl.contains(e.target) ||
      e.target.closest('a,code,button,input,textarea,[contenteditable=true]')
    )
      return
    const doc = e.target.ownerDocument
    let r: Range
    if (typeof doc.caretPositionFromPoint === 'function') {
      const caret = doc.caretPositionFromPoint(e.clientX, e.clientY)
      if (!caret || !caret.offsetNode.instanceOf(Text)) return
      r = doc.createRange()
      r.setStart(caret.offsetNode, caret.offset)
    } else {
      // Older mobile WebViews may only expose the legacy range API.
      const legacy = doc.caretRangeFromPoint?.(e.clientX, e.clientY)
      if (!legacy) return
      r = legacy
    }
    const node = r.startContainer,
      at = r.startOffset
    if (!node.instanceOf(Text) || !e.target.contains(node)) return
    for (const m of node.data.matchAll(/[A-Za-z]+(?:[-’'][A-Za-z]+)*/g)) {
      if (at < m.index || at > m.index + m[0].length) continue
      r.setStart(node, m.index)
      r.setEnd(node, m.index + m[0].length)
      const tapRects = Array.from(r.getClientRects()).filter((b) => b.width > 0 && b.height > 0)
      if (
        !tapRects.some(
          (b) =>
            e.clientX >= b.left &&
            e.clientX <= b.right &&
            e.clientY >= b.top &&
            e.clientY <= b.bottom,
        )
      )
        continue
      const p = this.capture(r)
      if (p) this.refresh({ ...p, tapRects })
      return
    }
  }
  capture(range?: Range): Pick | undefined {
    const v = this.current()
    if (!this.ok(v) || !v.file) return
    const base = { v, file: v.file, path: v.file.path, mode: v.getMode(), version: this.version }
    const sel = v.contentEl.ownerDocument.getSelection()
    const r = range ?? (sel?.rangeCount ? sel.getRangeAt(0) : undefined)
    const rect = r?.getBoundingClientRect()
    if (v.getMode() === 'source') {
      const ed = v.editor,
        from = ed.getCursor('from'),
        raw = ed.getSelection()
      if (
        r &&
        !r.collapsed &&
        (!v.contentEl.contains(r.commonAncestorContainer) ||
          r.startContainer.parentElement?.closest('.internal-embed,.markdown-embed'))
      )
        return
      if (!raw.trim() || ed.listSelections().length !== 1 || from.line !== ed.getCursor('to').line)
        return
      return {
        ...base,
        raw,
        row: from.line,
        col: from.ch,
        rect,
        paragraph: r?.startContainer.parentElement?.closest('.cm-line'),
        source: ed.getLine(from.line),
      }
    }
    if (!r || r.collapsed || !v.contentEl.contains(r.commonAncestorContainer)) return
    const el = (
      r.startContainer.instanceOf(Element) ? r.startContainer : r.startContainer.parentElement
    )?.closest('p')
    if (
      !el ||
      !el.contains(r.endContainer) ||
      !el.closest('.markdown-preview-view') ||
      el.closest('.markdown-embed,.internal-embed,.popover,blockquote,table,li') ||
      r.startContainer.parentElement?.closest('a,code,.internal-embed,.markdown-embed') ||
      r.endContainer.parentElement?.closest('a,code,.internal-embed,.markdown-embed')
    )
      return
    const info = this.sectionInfo(el)
    if (!info && !el.closest('.el-p')) return

    const before = r.cloneRange()
    before.selectNodeContents(el)
    before.setEnd(r.startContainer, r.startOffset)
    return {
      ...base,
      raw: r.toString(),
      row: info?.lineStart ?? -1,
      snapshot: info?.text ?? v.getViewData(),
      col: before.toString().length,
      paragraph: el,
      rendered: el.textContent || '',
      rect,
    }
  }
  refresh(pick?: Pick) {
    const doc =
      (pick?.v ?? this.current())?.contentEl.ownerDocument ??
      this.app.workspace.containerEl.ownerDocument
    if (this.flow.menu || doc.querySelector('.modal-container')) return
    const p = pick || this.capture()
    if (!p && this.last?.tapRects) return
    if (!p || !p.raw.trim()) {
      if (
        !doc.querySelector('.prompt,.menu,.modal-container') &&
        !this.button?.matches(':active')
      ) {
        this.button?.remove()
        this.button = undefined
        this.last = undefined
      }
      return
    }
    this.last = p
    this.when = Date.now()
    if (this.cfg.showMenu === false) return
    if (this.button && this.button.ownerDocument !== doc) {
      this.button.remove()
      this.button = undefined
    }
    if (!this.button) {
      const bar = (this.button = doc.body.createDiv('vl-word-actions'))
      // Only the button surface may establish a backdrop containing block.
      // Its sibling marks use viewport coordinates, just like the outer bar.
      const surface = bar.createDiv('vl-word-surface')
      if (Platform.isMobile) surface.addClass('mod-raised')
      bar.onpointerdown = (e) => {
        e.preventDefault()
        e.stopPropagation()
      }
      for (const [mode, label] of wordActions) {
        const b = surface.createEl('button', {
          text: label,
          cls:
            mode === 'lookup'
              ? 'mod-cta vl-lookup'
              : mode === 'edit'
                ? 'vocab-lab-btn'
                : 'vl-to-basket',
        })
        b.onclick = (e) => {
          e.stopPropagation()
          const x = this.last
          if (x) void this.show(x, mode)
        }
      }
    }
    const b = this.button,
      rect = p.rect
    this.markTappedWord(b, p.tapRects)
    b.removeClass('vl-outside-view')
    b.removeAttribute('style')
    const pane = p.v.contentEl
    const bounds = readingBounds(pane, Platform.isMobile)
    const position = rect?.height
      ? wordMenuPosition(
          rect,
          this.cfg.button === 'paragraph' ? p.paragraph?.getBoundingClientRect() : undefined,
          pane.getBoundingClientRect(),
          bounds,
          b.offsetWidth,
          b.offsetHeight,
          Platform.isMobile && !p.tapRects,
        )
      : { left: (b.win.innerWidth - b.offsetWidth) / 2, top: bounds.bottom - b.offsetHeight }
    if (!position) {
      b.addClass('vl-outside-view')
      return
    }
    b.style.left = position.left + 'px'
    b.style.top = position.top + 'px'
  }
  // The menu owns the marks, so closing it also clears every wrapped fragment.
  // No text-node edits, native selection handles or WebView Highlight dependency.
  private markTappedWord(bar: HTMLElement, rects?: DOMRect[]) {
    bar.querySelectorAll('.vl-tap-mark').forEach((mark) => mark.remove())
    if (!rects) return
    for (const rect of rects) {
      const mark = bar.createSpan({ cls: 'vl-tap-mark', attr: { 'aria-hidden': 'true' } })
      mark.style.left = rect.left + 'px'
      mark.style.top = rect.top + 'px'
      mark.style.width = rect.width + 'px'
      mark.style.height = rect.height + 'px'
    }
  }
  async show(p: Pick, mode: 'local' | 'lookup' | 'edit' | 'basket' = 'edit') {
    const check = () =>
      this.enabled &&
      this.version === p.version &&
      this.current() === p.v &&
      this.ok(p.v) &&
      p.v.file === p.file &&
      p.file.path === p.path &&
      p.v.getMode() === p.mode
    if (!check()) return
    const src = p.mode === 'source' ? p.v.editor.getValue() : await this.app.vault.read(p.v.file!)
    if (!check()) return
    // A re-import can move identical lines while the selection menu is open.
    const unchanged =
      p.snapshot === undefined ||
      p.snapshot === src ||
      p.snapshot.replace(/\r\n/g, '\n') === src.replace(/\r\n/g, '\n')
    const hit = !unchanged
      ? '阅读视图与磁盘上的笔记版本不同。请等待保存或同步完成，重新打开笔记后选词。'
      : p.source !== undefined && src.split(/\r?\n/)[p.row] !== p.source
        ? '选词后第' + (p.row + 1) + '行内容已变化。请在最新正文中重新选词。'
        : locateSelection(src, p.row, p.col, p.raw, p.rendered)
    this.reset()
    if (typeof hit === 'string') {
      const action = mode === 'local' ? '离线查看' : wordActions.find(([id]) => id === mode)![1]
      new Notice(action + '失败，未写入。\n' + hit, 9000)
      return
    }
    // Obsidian restores the underlying range on modal close. Clear only the
    // selection used for this capture, before the modal snapshots it.
    if (p.mode === 'preview') {
      const current = this.capture()
      if (current?.raw === p.raw && current.row === p.row && current.col === p.col)
        p.v.contentEl.ownerDocument.getSelection()?.removeAllRanges()
    }
    if (p.mode === 'source') {
      const ed = p.v.editor,
        from = ed.getCursor('from'),
        to = ed.getCursor('to')
      if (from.line === p.row && from.ch === p.col && ed.getSelection() === p.raw)
        ed.setSelection(to, to)
    }
    await this.flow.start(
      p.path,
      hit,
      mode,
      p.rect,
      p.paragraph,
      mode === 'basket'
        ? undefined
        : { view: p.v, file: p.file, path: p.path, mode: p.mode, text: src },
    )
  }
}
type AppWithSettings = import('obsidian').App & { setting?: { close?: () => void } }
class Panel extends PluginSettingTab {
  constructor(private lab: Lab) {
    super(lab.app, lab)
  }

  private refreshBook?: () => void
  getSettingDefinitions(): SettingDefinitionItem[] {
    const group = (heading: string, items: SettingGroupItem[], cls = 'vl-settings'): SettingDefinitionItem => ({
      type: 'group',
      heading,
      cls,
      items,
    })
    const section = (
      name: string,
      aliases: string[],
      mount: (el: HTMLElement) => void | (() => void),
    ): SettingDefinitionRender => ({
      name,
      aliases,
      render: (row) => {
        const el = row.settingEl
        el.empty()
        // Host phone rules for one setting row otherwise cascade into every nested control.
        el.removeClass('setting-item')
        el.addClass('vl-section')
        const dispose = mount(el)
        return () => {
          dispose?.()
          el.empty()
        }
      },
    })
    const l = this.lab,
      c = l.cfg
    const link = (page: Page, aliases: string[], hidden = false) =>
      section(page.title, aliases, (el) => pageLink(el, page, hidden))
    const quick: Page = {
      title: '查词字段',
      icon: 'search',
      summary: () => '即时查词向 AI 请求的内容 · ' + quickKeys(c).length + ' 项',
      render: (el) => {
        quickSettings(el, c, () => void l.saveData(c).catch(() => new Notice('查词字段保存失败')))
      },
    }
    const collect: Page = {
      title: '收录字段',
      icon: 'list-plus',
      summary: () => '新义项的扩展信息 · ' + (c.fields?.length ?? 0) + ' 项',
      render: (el) => this.fields(el),
    }
    const card: Page = {
      title: '原文小窗字段',
      icon: 'panels-top-left',
      summary: () => '回看已收录单词时显示的内容',
      render: (el) => {
        l.flow.cardSettings(el)
      },
    }
    const ai: Page = {
      title: 'AI 释义',
      icon: 'sparkles',
      summary: () => l.flow.settingsSummary(),
      render: (el) => l.flow.settings(el),
    }
    const aiDetail = (title: string, selector: string): Page => ({
      ...ai,
      title,
      render: (el) => {
        ai.render(el)
        const target = el.querySelector<HTMLDetailsElement>(selector)
        if (target) {
          target.open = true
          el.win.requestAnimationFrame(() => target.scrollIntoView({ block: 'nearest' }))
        }
      },
    })
    return [
      group('词汇书', [section('打开词汇书', ['创建词汇书'], (el) => this.bookSettings(el))], 'vl-settings vl-book-group'),
      group('目录与采集范围', [
        section(
          '采集范围与词条目录',
          ['文稿来源', '词条保存到', '词汇书保存到', '包含子目录'],
          (el) => this.rangeSettings(el),
        ),
      ]),
      group('偏好设置', [
        link(
          {
            title: '选词与词篓',
            icon: 'mouse-pointer-click',
            summary: () =>
              c.showMenu === false
                ? '选词菜单已关闭'
                : (Platform.isMobile
                    ? c.mobileTap === false
                      ? '长按选词'
                      : '轻点选词'
                    : '单击选词') +
                  ' · ' +
                  (c.button === 'float' ? '选区旁' : '所选段落旁'),
            render: (el) => this.menuSettings(el),
          },
          ['显示选词菜单', '轻点单词显示菜单', '选词菜单位置', '悬浮词篓显示方式'],
        ),
        link(ai, ['释义风格', '发送的原文范围', '采集时自动获取']),
        link(
          {
            title: '字段管理',
            icon: 'list-filter',
            summary: () => '查词、收录与原文小窗',
            render: (el) => {
              el.addClass('vl-link-list')
              for (const page of [quick, collect, card]) pageLink(el.createDiv(), page)
            },
          },
          ['字段设置'],
        ),
        link(aiDetail('模型与接口设置', '.vl-service'), ['服务地址', '密钥', 'API Key'], true),
        link(aiDetail('补充提示词', '.vl-ai-preference-details'), ['提示词'], true),
        link(quick, ['查词显示', '自定义查词字段'], true),
        link(collect, ['释义字段', '自定义字段', '预设字段', '字段排序'], true),
        link(card, ['原文释义小窗', '卡片字段'], true),
        link(
          {
            title: '阅读外观',
            icon: 'palette',
            summary: () => styleOptions[l.appearance.look.style],
            render: (el) => {
              l.appearance.settings(el)
              l.linkColor.settings(el)
            },
          },
          ['单词链接颜色', '样式导入', '词条样式', '主题色', '英文字体', '例句字号', '例句行距'],
        ),
      ]),
    ]
  }
  private toggle(el: HTMLElement, key: string, name: string, change?: (v: boolean) => void) {
    new Setting(el).setName(name).addToggle((t) =>
      t.setValue(!!this.getControlValue(key)).onChange((v) => {
        change?.(v)
        return this.setControlValue(key, v)
      }),
    )
  }
  private menuSettings(el: HTMLElement) {
    const dropdown = (
      box: HTMLElement,
      key: string,
      name: string,
      options: Record<string, string>,
    ) =>
      new Setting(box)
        .setName(name)
        .setClass('vl-dropdown')
        .addDropdown((d) =>
          d
            .addOptions(options)
            .setValue(String(this.getControlValue(key)))
            .onChange((v) => this.setControlValue(key, v)),
        )
    const menu = el.createDiv()
    this.toggle(menu, 'showMenu', '显示选词菜单', (v) => {
      details.hidden = !v
      hint.hidden = v
    })
    const hint = menu.createDiv({
      cls: 'setting-item-description',
      text: '关闭后仍可使用命令或上下文菜单采集。',
    })
    hint.hidden = this.lab.cfg.showMenu !== false
    const details = menu.createDiv()
    details.hidden = !hint.hidden
    if (Platform.isMobile) this.toggle(details, 'mobileTap', '轻点单词唤起')
    dropdown(details, 'button', '菜单位置', { float: '选区旁', paragraph: '所选段落旁' })
    details.createDiv({
      cls: 'setting-item-description',
      text: '选「所选段落旁」时，空间不足会改为靠近选区。',
    })
    if (shell(this.lab.app.workspace) === 'native') {
      dropdown(el, 'basket', '悬浮词篓', { auto: '跟随导航栏', hidden: '隐藏' })
      el.createDiv({
        cls: 'setting-item-description',
        text: '有草稿时显示，仅本机生效。',
      })
    }
  }
  getControlValue(key: string) {
    const l = this.lab
    switch (key) {
      case 'basket':
        return basketMode(l.app) === 'hidden' ? 'hidden' : 'auto'
      case 'mobileTap':
        return l.cfg.mobileTap !== false
      case 'showMenu':
        return l.cfg.showMenu !== false
      case 'button':
        return l.cfg.button
      case 'recursive':
        return l.cfg.recursive
    }
  }
  async setControlValue(key: string, value: unknown) {
    const l = this.lab,
      c = l.cfg
    if (value === this.getControlValue(key)) return
    if (key === 'basket' && (value === 'auto' || value === 'hidden')) {
      saveBasketMode(l.app, value)
      l.flow.badges()
      return
    }
    if (key === 'button' && (value === 'float' || value === 'paragraph')) c.button = value
    else if (
      (key === 'mobileTap' || key === 'recursive' || key === 'showMenu') &&
      typeof value === 'boolean'
    )
      c[key] = value
    else return
    await this.saveConfig(key === 'recursive')
  }
  private async saveConfig(scope: boolean) {
    const l = this.lab
    l.reset()
    l.appearance.schedule()
    if (scope) l.audit?.close()
    if (scope) l.book.refresh()
    l.flow.stop()
    l.flow.closeActive()
    if (scope) l.flow.bindDrafts()
    l.flow.hide()
    l.flow.badges()
    this.refreshBook?.()
    await l.saveData(l.cfg)
  }
  private bookSettings(el: HTMLElement) {
    const l = this.lab,
      c = l.cfg
    el.addClass('vl-link-row')
    const launch = el.createEl('button', { cls: 'vl-page-link vl-open-book' })
    setIcon(launch.createSpan('vl-nav-icon'), 'book-open')
    const body = launch.createSpan('vl-nav-body')
    const label = body.createSpan()
    const location = body.createSpan('vl-nav-caption vl-book-location')
    setIcon(launch.createSpan('vl-chevron'), 'arrow-up-right')
    launch.onclick = async () => {
      if (await l.book.open()) {
        update()
        ;(this.app as AppWithSettings).setting?.close?.()
      }
    }
    const update = () => {
      const dest = l.book.destination()
      launch.disabled = !dest
      label.setText(dest && !dest.file ? '创建并打开' : '打开词汇书')
      location.setText(
        dest?.path ??
          (c.bookFolder && !l.dir(c.bookFolder)
            ? '词汇书目录不存在，请重新选择'
            : '请先配置文稿来源和词条目录'),
      )
    }
    this.refreshBook = update
    update()
    return () => {
      this.refreshBook = undefined
    }
  }
  private rangeSettings(el: HTMLElement) {
    const l = this.lab,
      c = l.cfg
    const status = el.createEl('p')
    const update = () => {
      status.hidden = !c.folder || valid(c, l.dir)
      status.setText('请选择有效且不同的来源和词条目录')
    }

    update()
    const save = () => {
      update()
      return this.saveConfig(true)
    }
    const folders = () => {
      const out: string[] = []
      const walk = (parent: TFolder) => {
        for (const f of parent.children)
          if (f instanceof TFolder && !f.name.startsWith('.')) {
            out.push(f.path)
            walk(f)
          }
      }
      walk(this.app.vault.getRoot())
      return out.sort()
    }
    el.addClass('vl-range-section')
    const ranges = el.createDiv('vl-ranges')
    const closePicker = () => {
      ranges.querySelector('.vl-picker')?.remove()
      ranges.querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false')
    }
    const outside = (event: MouseEvent) => {
      const picker = ranges.querySelector('.vl-picker')
      if (!picker || event.composedPath().includes(picker)) return
      const trigger = ranges.querySelector('[aria-expanded="true"]')
      if (!trigger || !event.composedPath().includes(trigger)) closePicker()
    }
    const render = () => {
      ranges.empty()
      for (const role of ['sources', 'folder', 'bookFolder'] as const) {
        const multi = role === 'sources',
          book = role === 'bookFolder'
        const selected = book ? c.bookFolder : c.folder
        const box = ranges.createDiv('vl-range vl-range-' + role)
        const head = box.createDiv('vl-range-head')
        head.createSpan({ text: multi ? '文稿来源' : book ? '词汇书保存到' : '词条保存到' })
        const toggle = (multi ? head : box).createEl('button', { cls: 'vl-action' })
        setIcon(toggle.createSpan(), multi ? 'plus' : 'chevrons-up-down')
        toggle.createSpan({ text: multi ? '添加目录' : selected ? '更换' : '选择目录' })
        const paths = box.createDiv('vl-paths')
        const values = multi ? c.sources : selected ? [selected] : []
        if (!values.length)
          paths.createDiv({
            cls: 'vl-empty',
            text: book ? '自动选择' : '尚未选择',
          })
        for (const path of values) {
          const row = paths.createDiv('vl-directory')
          setIcon(row.createSpan(), 'folder')
          row.createSpan({ text: path })
          if (multi || book) {
            const remove = row.createEl('button', { attr: { 'aria-label': '移除 ' + path } })
            setIcon(remove, 'x')
            remove.onclick = () => {
              if (book) delete c.bookFolder
              else c.sources = c.sources.filter((x) => x !== path)
              render()
              void save()
            }
          }
        }
        if (multi) this.toggle(box, 'recursive', '包含子目录')
        toggle.setAttribute('aria-expanded', 'false')
        toggle.onclick = () => {
          const open = box.querySelector('.vl-picker')
          closePicker()
          if (open) return
          toggle.setAttribute('aria-expanded', 'true')
          const picker = box.createDiv('vl-picker')
          const tools = picker.createEl('header', { cls: 'vl-picker-tools' })
          const input = tools.createEl('input', {
            type: 'search',
            placeholder: '搜索目录',
            attr: { 'aria-label': '搜索目录' },
          })
          const cancel = tools.createEl('button', { text: '关闭', cls: 'vl-picker-close' })
          cancel.onclick = () => {
            closePicker()
            toggle.focus({ preventScroll: true })
          }
          const status = picker.createEl('small', {
            cls: 'vl-picker-count',
            attr: { role: 'status', 'aria-live': 'polite' },
          })
          if (book)
            picker.createEl('small', {
              text: '更换目录不会移动旧的 00_Vocabulary.md。清除选择可恢复自动模式。',
            })
          const list = picker.createDiv('vl-picker-results')
          const options = folders().filter((p) =>
            book
              ? p !== selected
              : multi
                ? !c.sources.includes(p) && p !== c.folder && !p.startsWith(c.folder + '/')
                : !c.sources.some((x) => x === p || x.startsWith(p + '/')) && p !== c.folder,
          )
          const fill = () => {
            list.empty()
            const query = input.value.trim().toLowerCase()
            const matches = options.filter((p) => p.toLowerCase().includes(query))
            status.setText(
              !options.length
                ? '没有可选目录'
                : !matches.length
                  ? '未找到匹配目录，试试其他关键词'
                  : query
                    ? '找到 ' + matches.length + ' 个匹配目录'
                    : '可选目录 · ' + options.length,
            )
            list.scrollTop = 0
            for (const p of matches) {
              const item = list.createEl('button')
              const index = p.toLowerCase().indexOf(query)
              if (query) {
                item.appendText(p.slice(0, index))
                item.createEl('mark', { text: p.slice(index, index + query.length) })
                item.appendText(p.slice(index + query.length))
              } else item.setText(p)
              item.onclick = () => {
                if (multi) c.sources.push(p)
                else if (book) c.bookFolder = p
                else c.folder = p
                render()
                void save()
              }
            }
          }
          input.oninput = fill
          input.onfocus = () => {
            if (Platform.isMobile)
              el.win.setTimeout(() => {
                if (picker.isConnected && input.matches(':focus'))
                  picker.scrollIntoView({ block: 'center' })
              }, 300)
          }
          picker.onkeydown = (e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              e.preventDefault()
              cancel.click()
            }
          }
          fill()
          if (!Platform.isMobile) input.focus()
          picker.scrollIntoView({ block: 'nearest' })
        }
      }
    }
    const doc = el.ownerDocument
    doc.addEventListener('click', outside, true)
    render()
    return () => doc.removeEventListener('click', outside, true)
  }
  private fields(el: HTMLElement) {
    const l = this.lab,
      c = l.cfg
    const box = el.createDiv('vl-def-fields')
    const names = (c.fields ??= [])
    const editor = box.createDiv()
    const custom = box.createDiv()
    let pending = ''
    let saving = Promise.resolve()
    const commit = () => {
      l.flow.stop()
      const data = { ...c, fields: [...names] }
      saving = saving
        .then(() => l.saveData(data))
        .catch(() => {
          new Notice('字段保存失败，请重试')
        })
      drawFields()
    }
    const refresh = fieldEditor(editor, {
      keys: () => names,
      choices: () => presets.map((p) => p[0]),
      hint: (name) => presets.find((p) => p[0] === name)?.[3],
      change: (keys) => {
        names.splice(0, names.length, ...keys)
        commit()
      },
    })
    const drawFields = () => {
      refresh()
      custom.empty()
      const add = new Setting(custom)
        .setClass('vl-add-field')
        .setName('自定义字段')
        .setDesc('用于新义项，移除不影响已有笔记。')
      let input: HTMLInputElement
      const submit = () => {
        const key = input.value.trim().replace(/\s+/g, ' ')
        if (names.some((k) => k.toLowerCase() === key.toLowerCase())) {
          new Notice('已添加「' + key + '」', 1500)
          return
        }
        if (!validLabel(key)) {
          new Notice('请输入未使用的字段名，最多 32 字，以字母、汉字或数字开头')
          return
        }
        names.push(key)
        pending = ''
        commit()
      }
      add.addText((t) => {
        t.setPlaceholder('如 考点提示')
          .setValue(pending)
          .onChange((value) => {
            pending = value
          })
        input = t.inputEl
        input.classList.add('vl-field-name')
        input.onkeydown = (e) => {
          if (!e.isComposing && e.key === 'Enter') {
            e.preventDefault()
            submit()
          }
        }
      })
      add.addButton((b) => b.setButtonText('添加').onClick(submit))
    }
    drawFields()
  }
}
