import { Notice, Setting } from 'obsidian'
import { fieldEditor } from './field-editor'
import { Config, validLabel } from './core'
import { presets, presetFor } from './presets'
import type { Suggestion } from './ai'

const labels = new Map([
  ['meaning', '文中意思'],
  ['zh', '中文释义'],
  ['en', '英文释义'],
  ['lemma', '原形'],
  ['pos', '词性'],
  ['phrase', '相关短语'],
])
const defaults = ['meaning', 'lemma', 'pos', 'zh', 'en']
const label = (key: string) => labels.get(key) ?? key.slice(6)
export function quickKeys(cfg: Config) {
  const keys = Array.isArray(cfg.quickFields)
    ? cfg.quickFields.filter(
        (k) =>
          typeof k === 'string' &&
          (labels.has(k) || (k.startsWith('extra:') && validLabel(label(k)))),
      )
    : []
  return [...new Set(keys.length ? keys : defaults)]
}
export function renderQuick(body: HTMLElement, keys: string[], result: Suggestion) {
  const seen = new Set<string>()
  for (const key of keys) {
    const value = key.startsWith('extra:')
      ? result.extra[label(key)]
      : result[key as keyof Suggestion]
    if (typeof value !== 'string' || !value.trim() || seen.has(value)) continue
    seen.add(value)
    const row = body.createDiv('vl-quick-field')
    row.dataset.field = key
    row.createEl('small', { text: label(key) })
    row.createSpan({ text: value })
  }
  if (!seen.size)
    body.createEl('p', { text: '所选字段没有返回内容。可在「查词显示」中添加中文释义。' })
}

export function quickSettings(el: HTMLElement, cfg: Config, save: () => void) {
  const box = el.createDiv('vl-quick-settings')
  box.createEl('p', {
    cls: 'setting-item-description',
    text: '只向 AI 请求已启用的字段，按顺序显示，略过空值和重复内容。仅发送选词时不请求文中意思和相关短语。',
  })
  const change = (keys: string[]) => {
    if (!keys.length) {
      new Notice('请至少保留一个查词字段')
      return
    }
    cfg.quickFields = keys
    draw()
    save()
  }
  const draw = fieldEditor(box, {
    quick: true,
    keys: () => quickKeys(cfg),
    choices: () => [
      ...labels.keys(),
      ...presets.map(([n]) => 'extra:' + n),
      ...(cfg.fields || []).map((n) => 'extra:' + n),
    ],
    label,
    hint: (key) => presetFor(label(key))?.[3],
    change,
  })
  const custom = new Setting(box).setName('自定义查词字段')
  let input: HTMLInputElement
  const add = () => {
    const name = input.value.trim().replace(/\s+/g, ' ')
    const keys = quickKeys(cfg)
    if (
      !validLabel(name) ||
      [...labels.values(), ...keys.map(label)].some((n) => n.toLowerCase() === name.toLowerCase())
    ) {
      new Notice('请输入未重复的字段名，最多 32 字')
      return
    }
    change([...keys, 'extra:' + name])
    input.value = ''
  }
  custom.addText((t) => {
    input = t.setPlaceholder('如 常见误用').inputEl
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault()
        add()
      }
    }
  })
  custom.addButton((b) => b.setButtonText('添加').onClick(add))
  box.createEl('button', { text: '恢复默认字段' }).onclick = () => change([...defaults])
  return draw
}
