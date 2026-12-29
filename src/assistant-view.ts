import { basketIcon } from './basket-icon'
import { ItemView, Notice, setIcon, WorkspaceLeaf } from 'obsidian'
import type Lab from './main'

const type = 'vocabulary-lab-assistant'

class AssistantView extends ItemView {
  private count?: HTMLElement
  private busy = false
  constructor(
    leaf: WorkspaceLeaf,
    private lab: Lab,
  ) {
    super(leaf)
  }
  getViewType() {
    return type
  }
  getDisplayText() {
    return '词汇助手'
  }
  getIcon() {
    return 'book-open'
  }

  async onOpen() {
    this.contentEl.empty()
    this.contentEl.addClass('vl-assistant-body')
    const group = this.contentEl.createDiv('vl-assistant')
    const add = (icon: string, label: string, book: boolean) => {
      const button = group.createEl('button', { cls: 'vl-assistant-row' })
      const host = button.createSpan('vl-assistant-icon')
      if (book) setIcon(host, icon)
      else basketIcon(host)
      button.createSpan({ text: label, cls: 'vl-assistant-label' })
      if (!book) this.count = button.createSpan('vl-assistant-count')
      button.onclick = () => void this.launch(book)
    }
    add('book-open', '打开词汇书', true)
    add('', '词篓', false)
    this.refresh()
  }
  refresh() {
    if (!this.count) return
    const flow = this.lab.flow
    const n = flow.drafts.filter((d) => flow.usable(d)).length
    this.count.parentElement?.setAttribute('data-count', String(n))
    this.count.setText(n > 99 ? '99+' : String(n))
  }
  private async launch(book: boolean) {
    if (this.busy || !this.lab.enabled) return
    this.busy = true
    try {
      const ws = this.app.workspace
      if (!book) {
        this.lab.flow.list(this.contentEl.ownerDocument)
        return
      }
      const main = ws.getMostRecentLeaf(ws.rootSplit)
      ws.rightSplit.collapse()
      if (main) ws.setActiveLeaf(main, { focus: false })
      if (activeDocument !== ws.containerEl.ownerDocument && activeDocument.body.hasClass('is-sidebar-web-view'))
        window.dispatchEvent(new Event('focus'))
      await this.lab.book.open(main ?? undefined)
    } catch {
      new Notice(book ? '无法打开词汇书' : '无法打开词篓')
    } finally {
      this.busy = false
    }
  }
}

export function registerAssistant(lab: Lab, native: () => boolean) {
  const ws = lab.app.workspace
  let registered = false
  let enabled = false
  let creating: Promise<WorkspaceLeaf | null> | undefined
  const create = async () => {
    const current = ws.getLeavesOfType(type)[0]
    if (current) return current
    const leaf = ws.getRightLeaf(false)
    if (leaf) await leaf.setViewState({ type, active: false })
    return leaf
  }
  const show = async (reveal: boolean) => {
    try {
      const leaf = await (creating ??= create().finally(() => {
        creating = undefined
      }))
      if (!lab.enabled || !leaf) return
      if (!native()) {
        leaf.detach()
        return
      }
      if (reveal) await ws.revealLeaf(leaf)
      else if (lab.ok(lab.current()) && !lab.app.loadLocalStorage('vl-assistant-intro')) {
        new Notice('右侧栏已添加「词汇助手」，可从侧栏视图菜单打开。', 6000)
        lab.app.saveLocalStorage('vl-assistant-intro', true)
      }
    } catch {
      if (lab.enabled) new Notice('无法加载词汇助手，请用命令重新打开')
    }
  }
  const syncLayout = () => {
    if (!lab.enabled) return
    if (!native()) {
      if (enabled) lab.removeCommand('show-assistant')
      enabled = false
      // Remove only our own saved view when returning to the classic layout.
      if (ws.getLeavesOfType(type).length && !creating) ws.detachLeavesOfType(type)
      return
    }
    if (enabled) return
    enabled = true
    const restoring = ws.getLeavesOfType(type)[0]
    if (!registered) {
      lab.registerView(type, (leaf) => new AssistantView(leaf, lab))
      registered = true
    }
    lab.addCommand({ id: 'show-assistant', name: '打开词汇助手', callback: () => void show(true) })
    if (!restoring) void show(false)
  }
  ws.onLayoutReady(() => {
    if (!lab.enabled) return
    syncLayout()
    lab.registerEvent(ws.on('layout-change', syncLayout))
    const observer = new MutationObserver(syncLayout)
    observer.observe(ws.containerEl.ownerDocument.body, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    })
    lab.register(() => observer.disconnect())
  })
  lab.flow.refreshAssistant = () => {
    syncLayout()
    if (!enabled) return
    for (const leaf of ws.getLeavesOfType(type))
      if (leaf.view instanceof AssistantView) leaf.view.refresh()
  }
}
