import { accents, sizes, variables, type Look } from './appearance-format'
import { editStyle } from './appearance-import'
export type { Look } from './appearance-format'
import { clearLayout, layoutFields, senseHosts } from './field-layout'
import { presets, decorateField } from './presets'
import { MarkdownView, Setting, TFile, type TAbstractFile } from 'obsidian'
import type Lab from './main'
import { localDateText, type Entry } from './store'
import { resolveStyle, styleOptions } from './styles'
const fieldKinds = new Map([
  ['词性', 'pos'],
  ['English Definition', 'en'],
  ['中文释义', 'zh'],
  ['原词', 'word'],
  ['文中意思', 'context'],
])

const defaults: Look = { style: 'classic', color: '#11677a', font: 'serif', size: 17, space: 1.65 }
export class Appearance {
  look: Look
  private clean = new Map<HTMLElement, () => void>()
  private cached = new WeakMap<TFile, { path: string; revision: number; job: Promise<Entry | null> }>()
  private revisions = new WeakMap<TFile, number>()
  private generation = 0
  private disposed = false
  private timer = 0
  constructor(private l: Lab) {
    const saved: unknown = l.app.loadLocalStorage('vl-appearance')
    this.look = { ...defaults, ...(saved && typeof saved === 'object' ? saved : {}) }
    this.look.style = resolveStyle(this.look.style)
    const w = l.app.workspace
    const scan = () => this.schedule()
    l.registerEvent(w.on('file-open', scan))
    l.registerEvent(w.on('layout-change', scan))
    const invalidate = (file: TAbstractFile) => {
      if (!(file instanceof TFile)) return
      this.revisions.set(file, (this.revisions.get(file) ?? 0) + 1)
      if (this.cached.delete(file) || this.managed(file.path)) scan()
    }
    l.registerEvent(l.app.vault.on('modify', invalidate))
    l.registerEvent(l.app.vault.on('delete', invalidate))
    l.registerEvent(l.app.vault.on('rename', invalidate))
    l.registerMarkdownPostProcessor((_el, ctx) => {
      if (this.managed(ctx.sourcePath)) scan()
    })
    l.register(() => {
      this.disposed = true
      this.generation++
      window.clearTimeout(this.timer)
      for (const reset of this.clean.values()) reset()
      this.clean.clear()
    })
    this.schedule()
  }
  managed(p: string) {
    const base = this.l.cfg.folder
    return (
      !!base &&
      this.l.hasSource() &&
      p.startsWith(base + '/VOC-') &&
      p.slice(0, p.lastIndexOf('/')) === base &&
      p.endsWith('.md')
    )
  }
  schedule() {
    if (this.disposed) return
    this.generation++
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.draw(), 60)
  }
  apply(el: HTMLElement) {
    const o = this.look
    el.dataset.vlStyle = o.style
    if (o.style === 'custom') {
      el.style.setProperty('--vl-color', o.color)
      el.style.setProperty(
        '--vl-face',
        o.font === 'serif' ? 'Georgia,serif' : 'var(--font-interface)',
      )
      el.style.setProperty('--vl-size', o.size + 'px')
      el.style.setProperty('--vl-space', String(o.space))
      for (const key of accents) el.style.setProperty('--vl-' + key, o.overrides?.[key] ?? '')
      for (const key of sizes) {
        const value = o.overrides?.[key]
        el.style.setProperty('--vl-' + key, value === undefined ? '' : value + 'px')
      }
    } else if (el.style.getPropertyValue('--vl-color'))
      for (const k of variables) el.style.removeProperty('--vl-' + k)
  }
  async occurrence(c: Entry['contexts'][number], sentence: string) {
    const v = this.l.app.vault
    if (!this.l.flow.inScope(c.path)) return -1
    const f = v.getFileByPath(c.path)
    if (!f) return -1
    const src = await v.cachedRead(f).catch(() => '')
    if (!this.l.flow.inScope(c.path) || f.path !== c.path) return -1
    const needle = '#^ctx-' + c.id + '|'
    if (src.split(needle).length !== 2) return -1
    const line = src.split(/\r?\n/).find((s) => s.includes(needle)) || ''
    const visible = line
      .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, (link, value: string) =>
        link.includes(needle) ? '\u0001' + value : value,
      )
      .replace(/\*\*|\x60/g, '')
    const offset = visible.indexOf('\u0001'),
      plain = visible.replace('\u0001', '')
    const start = plain.indexOf(sentence)
    if (
      start < 0 ||
      start !== plain.lastIndexOf(sentence) ||
      offset < start ||
      !sentence.startsWith(c.word, offset - start)
    )
      return -1
    return offset - start
  }
  async draw() {
    if (this.disposed || !this.l.enabled) return
    const generation = ++this.generation
    const current = () => this.l.enabled && !this.disposed && generation === this.generation
    const live = new Map<HTMLElement, () => boolean>()
    for (const leaf of this.l.app.workspace.getLeavesOfType('markdown')) {
      const view = leaf.view
      if (
        !(view instanceof MarkdownView) ||
        view.getMode() !== 'preview' ||
        !view.file ||
        !this.managed(view.file.path) ||
        this.look.style === 'plain'
      )
        continue
      const root = view.contentEl.querySelector<HTMLElement>(
        '.markdown-reading-view .markdown-preview-sizer',
      )
      if (!root?.isConnected) continue
      const file = view.file, path = file.path
      const revision = this.revisions.get(file) ?? 0
      const owns = () => current() && leaf.view === view &&
        this.l.app.workspace.getLeavesOfType('markdown').includes(leaf) &&
        view.file === file && file.path === path && view.getMode() === 'preview' &&
        this.l.app.vault.getAbstractFileByPath(path) === file &&
        (this.revisions.get(file) ?? 0) === revision && this.managed(path) &&
        this.look.style !== 'plain' && root.isConnected &&
        view.contentEl.querySelector('.markdown-reading-view .markdown-preview-sizer') === root
      if (!owns()) continue
      let cached = this.cached.get(file)
      if (!cached || cached.path !== path || cached.revision !== revision) {
        const job = this.l.flow.store.read(path, true).catch(() => null)
        cached = { path, revision, job }
        this.cached.set(file, cached)
      }
      const entry = await cached.job
      if (!entry && this.cached.get(file) === cached) this.cached.delete(file)
      if (!current()) return
      if (!entry || entry.path !== path || !owns()) continue
      live.set(root, owns)
      this.apply(root)
      if (!this.clean.has(root)) {
        root.addClass('vl-entry')
        const observer = new MutationObserver(() => this.schedule())
        observer.observe(root, { childList: true })
        this.clean.set(root, () => {
          observer.disconnect()
          clearLayout(root)
          root.removeClass('vl-entry', 'vl-dated')
          delete root.dataset.vlStyle
          for (const k of variables) root.style.removeProperty('--vl-' + k)
          root.querySelectorAll('mark.vl-hit').forEach((x) => {
            const parent = x.parentElement
            x.replaceWith(x.textContent || '')
            parent?.normalize()
          })
          root.querySelectorAll('[data-vl]').forEach((x) => {
            x.removeAttribute('data-vl')
            x.removeAttribute('data-vl-source')
            x.removeAttribute('data-vl-field')
            x.removeAttribute('data-vl-format')
          })
        })
      }
      clearLayout(root)
      const headingHost = root.querySelector<HTMLElement>('.el-h1 > h1')
      if (!owns()) return
      if (headingHost) this.l.flow.editButton(headingHost, entry)
      root.toggleClass('vl-dated', !!headingHost && Number.isFinite(entry.collectedAt))
      if (Number.isFinite(entry.collectedAt)) {
        root.querySelector<HTMLElement>('.el-h1')?.createEl('time', {
          cls: 'vl-placed vl-collected',
          text: '首次收录 ' + localDateText(entry.collectedAt),
        })
      }
      const words = Array.from(root.children) as HTMLElement[]
      const extras = new Set(entry.senses.flatMap((s) => Object.keys(s.extra ?? {})))
      let form = '',
        heading = '',
        contextIndex = -1
      for (const el of words) {
        const p = el.firstElementChild as HTMLElement | null
        if (!p) continue
        if (p.tagName === 'H2') heading = p.textContent?.trim() ?? ''
        delete el.dataset.vlFormat
        delete el.dataset.vlField
        delete el.dataset.vl
        const label = p.querySelector(':scope > strong:first-child')?.textContent || ''
        const kind = fieldKinds.get(label)
        if (kind) {
          el.dataset.vl = kind
          if (kind === 'word') {
            contextIndex++
            form = (p.textContent || '').slice(2).trim()
          }
          if (kind === 'zh') {
            if (heading && heading === (p.textContent || '').slice(label.length).trim())
              el.dataset.vl = 'duplicate'
          }
        } else if (p.tagName === 'P' && extras.has(label)) {
          el.dataset.vl = (p.textContent || '').slice(label.length).trim() ? 'extra' : 'duplicate'
          decorateField(el, label)
        }
        if (p.tagName === 'BLOCKQUOTE' && form) {
          el.dataset.vl = 'example'
          const target = p.querySelector('p')
          if (target && target.childNodes.length === 1 && target.firstChild?.nodeType === 3) {
            const text = target.textContent || ''
            let start = text.indexOf(form)
            if (start >= 0 && text.lastIndexOf(form) !== start) {
              const c = entry.contexts[contextIndex]
              const backlink =
                el.nextElementSibling?.nextElementSibling?.querySelector('a')?.dataset.href
              start =
                c &&
                c.sentence === text &&
                c.word === form &&
                backlink === c.path.slice(0, -3) + '#^' + c.block
                  ? await this.occurrence(c, text)
                  : -1
              if (!owns()) return
            }
            if (
              owns() &&
              start >= 0 &&
              target.isConnected &&
              target.childNodes.length === 1 &&
              target.textContent === text &&
              root.hasClass('vl-entry')
            ) {
              const r = target.ownerDocument.createRange()
              r.setStart(target.firstChild, start)
              r.setEnd(target.firstChild, start + form.length)
              const mark = createEl('mark')
              mark.className = 'vl-hit'
              r.surroundContents(mark)
            }
          }
          form = ''
        }
        const a = p.querySelector<HTMLAnchorElement>(':scope > a.internal-link[data-href]')
        if (a && a.textContent === '返回原文') {
          const path = a.dataset.href!.split('#^')[0]
          el.dataset.vl = 'source'
          el.dataset.vlSource = path.split('/').pop() || ''
        }
      }
      if (extras.size && owns() && root.hasClass('vl-entry')) {
        const hosts = new Map<string, ReturnType<typeof senseHosts>>()
        const lines = view.getViewData().split(/\r?\n/)
        let ordinal = -1
        let pos: HTMLElement | undefined, en: HTMLElement | undefined, last: HTMLElement | undefined
        const save = () => {
          const s = entry.senses[ordinal]
          if (s && pos && en) hosts.set(s.id, senseHosts(pos, en, last ?? en.parentElement!))
        }
        for (const el of words) {
          if (el.querySelector(':scope > h2')) {
            save()
            pos = en = last = undefined
            const row = this.l.sections.get(el)?.()?.lineStart
            const id =
              row === undefined
                ? undefined
                : lines
                    .slice(Math.max(0, row - 2), row + 1)
                    .join(' ')
                    .match(/<!-- voc-sense ([a-z0-9]+) -->/)?.[1]
            ordinal = id ? entry.senses.findIndex((s) => s.id === id) : ordinal + 1
          }
          if (el.dataset.vl === 'pos') pos = el.firstElementChild as HTMLElement
          if (el.dataset.vl === 'en') en = el.firstElementChild as HTMLElement
          if (el.dataset.vl === 'source') last = el
        }
        save()
        if (!owns()) return
        layoutFields(
          entry.senses,
          root.querySelector('.el-h1>h1'),
          hosts,
          words.filter((el) => el.dataset.vl === 'extra'),
        )
      }
    }
    if (!current()) return
    for (const [el, reset] of this.clean)
      if (!live.get(el)?.()) {
        reset()
        this.clean.delete(el)
      }
  }
  previewFields(el: HTMLElement) {
    const preview = el.querySelector<HTMLElement>('.vl-sample')
    if (!preview) return
    clearLayout(preview)
    const extra = Object.fromEntries(
      (this.l.cfg.fields || []).map((name) => [
        name,
        presets.find((p) => p[0] === name)?.[2] || '自定义内容',
      ]),
    )
    const sample = { id: 'preview', zh: '柳树', en: '', pos: 'noun', extra }
    const pos = preview.querySelector<HTMLElement>('small')!,
      usage = preview.querySelector<HTMLElement>('.vl-preview-fields')!
    layoutFields(
      [sample],
      preview.querySelector('strong'),
      new Map([
        [sample.id, { register: pos, usage, notes: preview, related: preview, forms: usage }],
      ]),
    )
  }
  settings(parent: HTMLElement) {
    const el = parent.createDiv()
    this.controls(el)
  }
  private controls(el: HTMLElement) {
    const o = this.look
    const custom = el.createDiv('vl-options')
    const preview = el.createDiv('vl-sample')
    preview.createEl('strong', { text: 'willow' })
    preview.createEl('small', { text: 'noun · 柳树' })
    preview.createDiv('vl-preview-fields')
    const p = preview.createEl('p')
    p.appendText('They sat beneath the ')
    p.createEl('mark', { text: 'willow' })
    p.appendText('.')
    preview.createSpan({ text: '他们坐在柳树下。' })
    this.previewFields(el)
    const expand = el.createEl('button', { cls: 'vl-preview-toggle' })
    const showPreview = (full: boolean) => {
      preview.toggleClass('vl-compact-preview', !full)
      expand.setAttribute('aria-expanded', String(full))
      expand.setText(full ? '收起预览' : '查看完整预览')
    }
    showPreview(false)
    expand.onclick = () => showPreview(preview.hasClass('vl-compact-preview'))
    const change = () => {
      custom.hidden = o.style !== 'custom'
      expand.hidden = preview.hidden = o.style === 'plain'
      this.l.book?.restyle()
      const card = this.l.flow.menu?.querySelector<HTMLElement>('.vl-card-body')
      if (card) {
        card.classList.toggle('vl-entry', o.style !== 'plain')
        this.apply(card)
      }
      this.apply(preview)
      this.l.app.saveLocalStorage('vl-appearance', o)
      this.schedule()
    }
    const row = new Setting(el).setName('词条样式').setClass('vl-dropdown').addDropdown((t) =>
      t
        .addOptions(styleOptions)
        .setValue(o.style)
        .onChange((v) => {
          o.style = resolveStyle(v)
          change()
        }),
    )
    el.insertBefore(row.settingEl, custom)
    const exchange = new Setting(el)
      .setName('自定义样式文件')
      .setDesc('选择 JSON 文件或粘贴配置，也可保存一份当前自定义样式。')
      .addButton((b) =>
        b.setButtonText('导入 / 导出').onClick(() =>
          editStyle(this.l.app, o, (value) => {
            Object.assign(o, value)
            el.empty()
            this.controls(el)
          }),
        ),
      )
    exchange.settingEl.addClass('vl-exchange')
    if (Object.keys(o.overrides ?? {}).length)
      new Setting(custom)
        .setName('文件中的分区样式')
        .setDesc('分区设置优先于下方通用设置。')
        .addButton((b) =>
          b.setButtonText('清除分区设置').onClick(() => {
            o.overrides = {}
            el.empty()
            this.controls(el)
          }),
        )
    const color = new Setting(custom)
      .setName('主题色').setClass('vl-color-row')
      .controlEl.createEl('input', { type: 'color' })
    color.value = o.color
    color.oninput = () => {
      o.color = color.value
      change()
    }
    new Setting(custom).setName('英文字体').setClass('vl-dropdown').addDropdown((t) =>
      t
        .addOptions({ serif: '衬线', sans: '无衬线' })
        .setValue(o.font)
        .onChange((v) => {
          o.font = v
          change()
        }),
    )
    new Setting(custom).setName('例句字号').addSlider((t) =>
      t
        .setLimits(14, 24, 1)
        .setValue(o.size)
        .onChange((v) => {
          o.size = v
          change()
        }),
    )
    new Setting(custom).setName('例句行距').addSlider((t) =>
      t
        .setLimits(1.3, 2.2, 0.05)
        .setValue(o.space)
        .onChange((v) => {
          o.space = v
          change()
        }),
    )
    change()
  }
}
