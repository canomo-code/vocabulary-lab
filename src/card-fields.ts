import { Notice, Setting } from 'obsidian'
import { validLabel } from './core'
import { layoutFields } from './field-layout'
import { presets } from './presets'
import type { Context, Sense } from './store'

type Placement = 'summary' | 'details' | 'hidden'
export type CardFields = Record<string, Placement>

const base = ['词性', '中文释义', '英文释义', '文中意思', '原文例句']
const placements = { summary: '默认显示', details: '展开后显示', hidden: '隐藏' }
function placement(fields: CardFields, name: string): Placement {
  const saved = fields[name]
  if (Object.prototype.hasOwnProperty.call(placements, saved)) return saved
  if (['词性', '中文释义', '文中意思', '音标', '语域'].includes(name)) return 'summary'
  return name === '原文例句' ? 'hidden' : 'details'
}

export function cardFieldSettings(
  el: HTMLElement,
  fields: CardFields,
  configured: string[],
  save: () => void,
) {
  const panel = el.createEl('details', { cls: 'vl-card-settings' })
  panel.createEl('summary', { text: '原文释义小窗' })
  panel.createEl('p', {
    cls: 'setting-item-description',
    text: '每个字段可选显示位置。小窗沿用阅读外观，词头始终显示。',
  })
  const rows = panel.createDiv()
  const standard = () => new Set([...base, ...presets.map(([name]) => name), ...configured])
  const draw = () => {
    const names = standard()
    rows.empty()
    for (const name of new Set([...names, ...Object.keys(fields).filter(validLabel)])) {
      const row = new Setting(rows).setName(name).setClass('vl-dropdown')
      row.addDropdown((d) =>
        d
          .addOptions(placements)
          .setValue(placement(fields, name))
          .onChange((value) => {
            fields[name] = value as Placement
            save()
          }),
      )
      if (!names.has(name))
        row.addButton((b) =>
          b
            .setIcon('x')
            .setTooltip('移除此字段设置')
            .onClick(() => {
              delete fields[name]
              save()
              draw()
            }),
        )
    }
  }
  draw()
  let fieldInput: HTMLInputElement
  new Setting(panel)
    .setName('笔记中的其他字段')
    .setDesc('可填写过去手动写入词条的字段名。')
    .addText((t) => {
      fieldInput = t.setPlaceholder('字段名').inputEl
    })
    .addButton((b) =>
      b.setButtonText('添加').onClick(() => {
        const label = fieldInput.value.trim()
        if (
          !validLabel(label) ||
          standard().has(label) ||
          Object.prototype.hasOwnProperty.call(fields, label)
        ) {
          new Notice('请输入有效且未列出的字段名')
          return
        }
        fieldInput.value = ''
        fields[label] = 'details'
        save()
        draw()
      }),
    )
  return draw
}

export function renderCardFields(
  body: HTMLElement,
  lemma: string,
  s: Sense,
  c: Context,
  fields: CardFields,
) {
  const head = body.createDiv('el-h1').createEl('h1', { text: lemma })
  const summary = body.createDiv('vl-card-summary')
  const detail = body.createEl('details', { cls: 'vl-card-detail' })
  detail.createEl('summary', { text: '展开释义' })
  const details = detail.createDiv()
  for (const [where, host] of [
    ['summary', summary],
    ['details', details],
  ] as const) {
    const show = (name: string) => placement(fields, name) === where
    const meta = host.createDiv('vl-card-meta')
    const pos = meta.createSpan({ cls: 'vl-card-pos', text: show('词性') ? s.pos : '' })
    if (show('中文释义') && s.zh) meta.createSpan({ text: s.zh })
    if (show('文中意思') && c.meaning) {
      const meaning = host.createDiv({ attr: { 'data-vl': 'context' } }).createEl('p')
      meaning.createEl('strong', { text: '文中意思 ' })
      meaning.appendText(c.meaning)
    }
    if (show('英文释义') && s.en) host.createDiv('vl-card-en').setText(s.en)
    if (show('原文例句') && c.sentence) {
      const example = host.createDiv({ attr: { 'data-vl': 'example' } })
      example.createEl('blockquote', { text: c.sentence })
    }
    const extra = host.createDiv()
    const values = Object.fromEntries(Object.entries(s.extra || {}).filter(([name]) => show(name)))
    layoutFields(
      [{ ...s, extra: values }],
      where === 'summary' ? head : extra,
      new Map([[s.id, { register: pos, forms: extra, usage: extra, related: extra, notes: extra }]]),
    )
    if (!pos.hasChildNodes()) pos.remove()
    if (!meta.hasChildNodes()) meta.remove()
    if (!extra.hasChildNodes()) extra.remove()
  }
  if (!summary.hasChildNodes()) summary.remove()
  if (!details.hasChildNodes()) detail.remove()
  return detail
}
