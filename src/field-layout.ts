import type { Sense } from './store'
import { decorateField } from './presets'

type Place = 'sound' | 'forms' | 'register' | 'usage' | 'related' | 'notes'
type Hosts = Partial<Record<Place, HTMLElement>>
const locations = new Map<string, Place>([
  ['音标', 'sound'],
  ['词形变化', 'forms'],
  ['语域', 'register'],
  ['常用搭配', 'usage'],
  ['常用短语', 'usage'],
  ['语法用法', 'usage'],
  ['近义词', 'related'],
  ['反义词', 'related'],
  ['派生词', 'related'],
  ['词根词缀', 'notes'],
  ['易混词辨析', 'notes'],
  ['记忆提示', 'notes'],
])

export function clearLayout(root: HTMLElement) {
  root.querySelectorAll('.vl-placed').forEach((el) => el.remove())
  root.querySelectorAll('[data-vl-moved]').forEach((el) => el.removeAttribute('data-vl-moved'))
}

// Hosts are local to a sense, except for the headword and shared inflections.
export function layoutFields(
  senses: Sense[],
  head: HTMLElement | null,
  hosts: Map<string, Hosts>,
  originals: HTMLElement[] = [],
) {
  const groups = new Map<HTMLElement, Map<Place, HTMLElement>>()
  const covered = new Map<string, Set<string>>()
  const same = (name: string, value: string) => senses.every((s) => s.extra?.[name] === value)
  const shared = new Map<string, HTMLElement>()
  for (const [i, s] of senses.entries()) {
    const local = hosts.get(s.id) || {}
    for (const [j, [name, value]] of Object.entries(s.extra || {}).entries()) {
      if (!value) continue
      const place = locations.get(name) || 'notes'
      const common = (place === 'sound' || place === 'forms') && same(name, value)
      const anchor =
        place === 'sound'
          ? head
          : place === 'forms' && common && head?.closest('article,.markdown-preview-sizer')
            ? head?.parentElement
            : local[place]
      if (!anchor) continue
      const id = 'extra-' + s.id + '-' + j
      const known = shared.get(name)
      if (!covered.has(name)) covered.set(name, new Set())
      covered.get(name)!.add(s.id)
      if (known) {
        known.dataset.vlAliases += ' ' + id
        continue
      }
      if (!groups.has(anchor)) groups.set(anchor, new Map())
      const slots = groups.get(anchor)!
      let slot = slots.get(place)
      if (!slot) {
        slot = anchor.createSpan({ cls: 'vl-placed vl-' + place })
        const order: Place[] = ['sound', 'register', 'forms', 'usage', 'related', 'notes']
        const next = order.slice(order.indexOf(place) + 1).find((key) => slots.has(key))
        if (next) anchor.insertBefore(slot, slots.get(next)!)
        if (place === 'sound') {
          const edit = anchor.querySelector('.vl-edit-note')
          if (edit) anchor.insertBefore(slot, edit)
        }
        slots.set(place, slot)
      }
      const field = slot.createSpan({ cls: 'vl-field' })
      decorateField(field, name)
      field.dataset.vlTarget = id
      field.dataset.vlAliases = id
      if (common) shared.set(name, field)
      if (place === 'sound' && !common)
        field.createEl('sup', { text: String(i + 1), attr: { 'aria-label': '义项 ' + (i + 1) } })
      if (place !== 'sound' && place !== 'register') field.createEl('strong', { text: name })
      field.createSpan({ text: value })
      if (place === 'sound' || place === 'register')
        field.setAttribute('aria-label', name + ' ' + value)
    }
  }
  for (const line of originals) {
    const key = line.dataset.vlField!
    const ids = covered.get(key)
    if (ids && senses.every((s) => !s.extra?.[key] || ids.has(s.id))) line.dataset.vlMoved = 'true'
  }
}

export function senseHosts(pos: HTMLElement, en: HTMLElement, last: HTMLElement): Hosts {
  return {
    register: pos,
    forms: pos.parentElement!,
    usage: en.parentElement!,
    related: last,
    notes: last,
  }
}
