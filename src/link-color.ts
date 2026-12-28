import { Setting, type ColorComponent } from 'obsidian'
import type Lab from './main'

const key = 'vl-word-link-color'
const variable = '--vl-word-link-color'

function hex(input: unknown) {
  if (typeof input !== 'string') return ''
  const value = input.trim().replace(/^#/, '')
  if (!/^(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(value)) return ''
  return '#' + (value.length === 3 ? value.replace(/./g, '$&$&') : value).toLowerCase()
}

export class LinkColor {
  private value: string
  private documents = new Set<Document>()
  constructor(private lab: Lab) {
    this.value = hex(lab.app.loadLocalStorage(key))
    const ws = lab.app.workspace
    const attach = (doc: Document) => {
      this.documents.add(doc)
      this.apply(doc)
    }
    attach(ws.containerEl.ownerDocument)
    ws.iterateAllLeaves((leaf) => attach(leaf.view.containerEl.ownerDocument))
    lab.registerEvent(ws.on('window-open', (_, win) => attach(win.document)))
    lab.registerEvent(ws.on('window-close', (_, win) => this.documents.delete(win.document)))
    lab.register(() => {
      for (const doc of this.documents) doc.documentElement.style.removeProperty(variable)
      this.documents.clear()
    })
  }
  private apply(doc: Document) {
    doc.documentElement.style.setProperty(variable, this.value)
  }
  settings(el: HTMLElement) {
    const row = new Setting(el)
      .setName('单词链接颜色')
      .setDesc('阅读和编辑模式共用。留空跟随主题。')
    row.settingEl.addClass('vl-link-color')
    let picker: ColorComponent
    let input: HTMLInputElement
    const save = (value: string) => {
      this.value = value
      this.lab.app.saveLocalStorage(key, value)
      for (const doc of this.documents) this.apply(doc)
    }
    // ColorComponent.setValue also emits onChange on some Obsidian builds.
    let syncing = false
    const display = (value: string) => {
      syncing = true
      try {
        picker.setValue(value || '#008b89')
      } finally {
        syncing = false
      }
    }
    const sync = () => {
      input.value = this.value
      input.removeAttribute('aria-invalid')
      display(this.value)
    }
    row.addColorPicker((color) => {
      picker = color
      color.onChange((value) => {
        if (syncing) return
        save(hex(value))
        input.value = this.value
        input.removeAttribute('aria-invalid')
      })
    })
    row.addText((field) => {
      input = field.inputEl
      input.setAttribute('aria-label', '单词链接颜色代码')
      input.placeholder = '#RRGGBB'
      input.spellcheck = false
      input.oninput = () => {
        const value = hex(input.value)
        const invalid = !!input.value.trim() && !value
        input.setAttribute('aria-invalid', String(invalid))
        if (!invalid) {
          save(value)
          display(value)
        }
      }
      input.onblur = sync
      input.onkeydown = (event) => {
        if (event.key === 'Enter') input.blur()
      }
    })
    row.addExtraButton((button) =>
      button
        .setIcon('rotate-ccw')
        .setTooltip('恢复主题配色')
        .onClick(() => {
          save('')
          sync()
        }),
    )
    sync()
  }
}
