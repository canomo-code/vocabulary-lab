import { setIcon } from 'obsidian'

type FieldEditorOptions = {
  keys: () => string[]
  choices: () => string[]
  change: (keys: string[]) => void
  label?: (key: string) => string
  hint?: (key: string) => string | undefined
  quick?: boolean
}

// Keep drag events on the handle so the rest of a long list still scrolls on touch devices.
function bindDrag(
  handle: HTMLElement,
  rows: HTMLElement[],
  from: number,
  move: (to: number) => void,
) {
  let pointer: number | undefined
  let to = from
  const clear = () => rows[to].removeClass('vl-drop-before', 'vl-drop-after')
  const cancel = () => {
    clear()
    rows[from].removeClass('is-dragging')
    pointer = undefined
  }
  handle.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return
    event.preventDefault()
    handle.setPointerCapture(event.pointerId)
    pointer = event.pointerId
    to = from
    rows[from].addClass('is-dragging')
  }
  handle.onpointermove = (event) => {
    if (pointer !== event.pointerId) return
    clear()
    to = from
    rows.forEach((row, index) => {
      const { top, height } = row.getBoundingClientRect()
      const center = top + height / 2
      if (index < from && event.clientY <= center) to = Math.min(to, index)
      if (index > from && event.clientY >= center) to = index
    })
    if (to !== from) rows[to].addClass(to < from ? 'vl-drop-before' : 'vl-drop-after')
  }
  handle.onpointerup = (event) => {
    if (pointer !== event.pointerId) return
    cancel()
    if (from !== to) move(to)
  }
  handle.onlostpointercapture = handle.onpointercancel = cancel
}

export function fieldEditor(el: HTMLElement, options: FieldEditorOptions) {
  const { quick, change, label = (key) => key } = options
  const box = el.createDiv('vl-field-editor')
  const caption = box.createDiv('vl-field-caption')
  const list = box.createDiv('vl-field-list')
  const add = box.createDiv({ cls: 'vl-field-caption', text: '添加字段' })
  const choices = box.createDiv({
    cls: 'vl-presets',
    attr: { role: 'group', 'aria-label': '预设字段' },
  })
  if (quick) {
    list.addClass('vl-quick-selected')
    choices.addClass('vl-quick-options')
  }
  const draw = () => {
    const keys = [...options.keys()]
    caption.setText('已启用 · ' + keys.length)
    list.empty()
    choices.empty()
    const rows = keys.map(() => list.createDiv('vl-sort-row'))
    rows.forEach((row, i) => {
      const key = keys[i]
      const name = label(key)
      row.addClass(quick ? 'vl-quick-item' : 'vl-field-row')
      const move = (to: number) => {
        const next = [...keys]
        next.splice(i, 1)
        next.splice(to, 0, key)
        change(next)
      }
      const handle = row.createSpan({
        cls: 'vl-sort-handle',
        attr: { title: '拖动排序', 'aria-hidden': 'true' },
      })
      setIcon(handle, 'grip-vertical')
      bindDrag(handle, rows, i, move)
      row.createSpan({ cls: 'vl-sort-label', text: name })
      const action = (icon: string, title: string, click: () => void, disabled = false) => {
        const button = row.createEl('button', {
          cls: 'clickable-icon',
          attr: { type: 'button', 'aria-label': title + name, title },
        })
        setIcon(button, icon)
        button.disabled = disabled
        button.onclick = click
      }
      action('arrow-up', '上移', () => move(i - 1), i === 0)
      action('arrow-down', '下移', () => move(i + 1), i === keys.length - 1)
      action('x', '移除', () => change(keys.filter((_, index) => index !== i)))
    })
    for (const key of new Set(options.choices())) {
      if (keys.includes(key)) continue
      const name = label(key)
      const b = choices.createEl('button', {
        cls: 'vl-preset',
        attr: { type: 'button', 'aria-label': name, title: options.hint?.(key) || '添加' + name },
      })
      setIcon(b.createSpan(), 'plus')
      b.createSpan({ text: name })
      b.onclick = () => change([...keys, key])
    }
    add.hidden = choices.hidden = !choices.childElementCount
  }
  draw()
  return draw
}
