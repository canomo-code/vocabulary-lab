import { Modal, Notice, Platform } from 'obsidian'
import type { Flow } from './flow'
import { suggestionTimeout, type Suggestion } from './ai'
const btn = (host: HTMLElement, text: string, handler: () => void, cls = '') => {
  const b = host.createEl('button', { text, cls })
  b.onclick = handler
  return b
}

type FormOptions = {
  modal: Modal
  flow: Flow
  heading: HTMLElement
  toolbar: HTMLElement
  scroll: HTMLElement
  panel: HTMLElement
  suggestions: HTMLElement
  inline: HTMLElement
  actions: HTMLElement
  controls: HTMLElement
  applied: HTMLElement
  status: HTMLElement
  ai: HTMLButtonElement
  markdown?: HTMLButtonElement
  compactLabel: string
  busy: () => boolean
  fetchSuggestion: (signal: AbortSignal) => Promise<Suggestion>
  example: () => { sentence: string; count: number }
  onResult?: (result: Suggestion) => void
}
export function bindForm({
  modal,
  flow,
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
  markdown,
  compactLabel,
  busy,
  fetchSuggestion,
  example,
  onResult,
}: FormOptions) {
  const focusField = (ev: FocusEvent) => {
    const t = ev.target
    if (t instanceof HTMLElement && t.matches('input,textarea'))
      t.scrollIntoView({ block: 'nearest' })
  }
  scroll.addEventListener('focusin', focusField)
  const blurField = () => {
    const focused = modal.modalEl.ownerDocument.activeElement
    if (focused?.instanceOf(HTMLElement) && modal.modalEl.contains(focused)) focused.blur()
  }
  // A tap on blank space ends input. Let controls handle their own focus and clicks.
  modal.modalEl.addEventListener('click', (event) => {
    if (!(event.target as Element).closest('input, textarea, select, label, button, a, summary')) blurField()
  }, true)
  let controller: AbortController | undefined,
    timer = 0
  function resetAI() {
    controller?.abort()
    controller = undefined
    window.clearTimeout(timer)
    ai.setText('AI 获取释义')
    suggestions.empty()
    controls.empty()
    controls.hidden = true
    actions.hidden = false
    panel.hidden = false
    if (markdown) markdown.hidden = false
    inline.empty()
  }
  // On a short screen the full headword travels with the form, leaving room for the keyboard.
  const compactTitle = modal.titleEl.createSpan({ text: compactLabel, cls: 'vl-compact-title' })
  compactTitle.hidden = true
  modal.titleEl.insertBefore(compactTitle, toolbar)
  let measuredWidth = 0,
    longTitle = false
  const layout = () => {
    const width = modal.titleEl.clientWidth
    if (width && width !== measuredWidth) {
      measuredWidth = width
      compactTitle.hidden = true
      modal.titleEl.insertBefore(heading, toolbar)
      longTitle = heading.offsetHeight > parseFloat(getComputedStyle(heading).lineHeight) * 2.1
    }
    const compact =
      longTitle || (Platform.isAndroidApp ? modal.modalEl.clientHeight : innerHeight) < 420
    if (compact && heading.parentElement !== scroll) scroll.prepend(heading)
    else if (!compact && heading.parentElement !== modal.titleEl)
      modal.titleEl.insertBefore(heading, toolbar)
    compactTitle.hidden = !compact
    const focused = scroll.ownerDocument.activeElement
    if (Platform.isAndroidApp && focused?.instanceOf(HTMLElement) && scroll.contains(focused))
      focused.scrollIntoView({ block: 'nearest' })
  }
  const resize = new ResizeObserver(layout)
  resize.observe(scroll)
  resize.observe(modal.modalEl)
  // Older Android WebViews lack field-sizing. Refit on width/visibility changes as well as input.
  const fit = (area: HTMLTextAreaElement) => {
    if (!area.clientWidth) return
    const top = scroll.scrollTop
    area.style.removeProperty('height')
    area.setCssStyles({ height: area.scrollHeight + area.offsetHeight - area.clientHeight + 'px' })
    scroll.scrollTop = top
  }
  const widths = new WeakMap<Element, number>()
  const fallback = CSS.supports('field-sizing', 'content')
    ? null
    : new ResizeObserver((entries) => {
        for (const { target } of entries)
          if (target.instanceOf(HTMLTextAreaElement) && widths.get(target) !== target.clientWidth) {
            widths.set(target, target.clientWidth)
            fit(target)
          }
      })
  const close = modal.onClose.bind(modal)
  modal.onClose = () => {
    close()
    resize.disconnect()
    fallback?.disconnect()
    resetAI()
  }
  async function request() {
    if (busy()) return
    if (controller || suggestions.childElementCount || inline.childElementCount) {
      resetAI()
      return
    }
    applied.empty()
    status.empty()
    scroll.scrollTop = 0
    blurField()
    if (!flow.ready()) {
      flow.settings(inline, true, () => {
        resetAI()
        new Notice('已配置，请点击 AI 获取释义')
      })
      ai.setText('收起设置')
      return
    }
    const ac = (controller = new AbortController())
    ai.setText('停止获取')
    suggestions.createEl('small', {
      text: '正在获取释义…',
    })
    timer = window.setTimeout(() => {
      if (controller === ac) {
        resetAI()
        status.setText('请求超时，请重试。')
      }
    }, suggestionTimeout(flow.service))
    try {
      const result = await fetchSuggestion(ac.signal)
      if (controller !== ac) return
      resetAI()
      preview(result)
    } catch (e) {
      if (controller !== ac) return
      resetAI()
      const message = e instanceof Error ? e.message : ''
      status.setText(
        /^(请检查|请先|服务返回|原文范围|上下文为空|原文有变化|来源已失效|地址变化)/.test(message)
          ? message
          : '获取失败，请检查模型和网络后重试。',
      )
    }
  }
  function preview(result: Suggestion) {
    const updates: Array<{
      input: HTMLInputElement | HTMLTextAreaElement
      value: string
      label: string
    }> = []
    for (const input of panel.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      '[data-key]',
    )) {
      if (input.disabled || input.closest('[hidden]')) continue
      const key = input.dataset.key!
      const value = key.startsWith('extra-')
        ? result.extra[key.slice(6)]
        : ['meaning', 'pos', 'zh', 'en', 'lemma'].includes(key)
          ? result[key as 'meaning' | 'pos' | 'zh' | 'en' | 'lemma']
          : ''
      if (typeof value === 'string' && value && input.value.trim() !== value)
        updates.push({ input, value, label: input.parentElement!.firstElementChild!.textContent })
    }
    onResult?.(result)
    if (!updates.length) {
      new Notice('没有新的释义建议')
      return
    }
    ai.setText('返回编辑')
    panel.hidden = true
    actions.hidden = true
    if (markdown) markdown.hidden = true
    controls.hidden = false
    suggestions.createEl('strong', { text: 'AI 建议' })
    const { sentence, count } = example()
    if (flow.service.range !== 'word')
      suggestions.createDiv({ cls: 'vl-ai-example', text: sentence })
    suggestions.createEl('small', {
      text:
        '默认只补空白，勾选后可替换原内容。' +
        (count > 1 ? '该义项用于 ' + count + ' 条例句。' : ''),
    })
    const checks = updates.map(({ input, value, label }) => {
      const line = suggestions.createEl('label', { cls: 'vl-suggestion' })
      const check = line.createEl('input', { type: 'checkbox' })
      check.checked = !input.value.trim()
      check.dataset.field = input.dataset.key
      const text = line.createDiv()
      text.createEl('small', { text: label })
      if (!check.checked) text.createDiv({ cls: 'vl-previous', text: input.value })
      text.createDiv({ text: value })
      check.onchange = () => sync()
      return check
    })
    const all = btn(controls, '全选', () => {
      const checked = !checks.every((c) => c.checked)
      for (const check of checks) check.checked = checked
      sync()
    })
    btn(controls, '取消', resetAI)
    const apply = btn(
      controls,
      '应用',
      () => {
        const chosen = updates.filter((_, i) => checks[i].checked)
        const prior = chosen.map(({ input }) => ({ input, value: input.value }))
        resetAI()
        for (const { input, value } of chosen) {
          input.value = value
          input.dispatchEvent(new Event('input'))
        }
        applied.createEl('small', { text: '已填入 ' + chosen.length + ' 项，尚未保存' })
        btn(
          applied,
          '撤销填入',
          () => {
            for (const { input, value } of prior) {
              input.value = value
              input.dispatchEvent(new Event('input'))
            }
            applied.empty()
          },
          'vl-undo-ai',
        )
        scroll.scrollTop = 0
      },
      'mod-cta vl-apply-ai',
    )
    function sync() {
      const n = checks.filter((c) => c.checked).length
      all.setText(n === checks.length ? '清空选择' : '全选')
      apply.disabled = n === 0
      apply.setText('应用所选 · ' + n)
    }
    sync()
    scroll.scrollTop = 0
  }

  ai.onclick = () => void request()
  return {
    resetAI,
    observe: (input: HTMLTextAreaElement) => fallback?.observe(input),
    resetFields: () => fallback?.disconnect(),
    changed: (input?: HTMLTextAreaElement) => {
      if (controller || suggestions.childElementCount) resetAI()
      applied.empty()
      if (input && fallback) fit(input)
    },
    title: (word: string) => {
      heading.setText(word)
      measuredWidth = 0
      layout()
    },
  }
}
