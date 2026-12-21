import { Modal, Notice, Platform, setIcon } from 'obsidian'
import type { Flow } from './flow'
import type { Entry } from './store'
import { bindForm } from './form-ui'

const btn = (host: HTMLElement, text: string, handler: () => void | Promise<void>, cls = '') => {
  const b = host.createEl('button', { text, cls })
  b.onclick = () => {
    void Promise.resolve(handler()).catch(
      (e) => new Notice(e instanceof Error ? e.message : '操作失败'),
    )
  }
  return b
}
const icon = (host: HTMLElement, name: string, label: string, handler: () => void, cls = '') => {
  const b = btn(host, '', handler, cls)
  setIcon(b, name)
  b.setAttribute('aria-label', label)
  b.title = label
  return b
}
export function buildEntryEditor(
  flow: Flow,
  modal: Modal,
  entry: Entry,
  contextId: string | undefined,
  withdraw: (id: string, dirty: boolean) => void,
) {
  modal.modalEl.addClass('vl-dialog', 'vl-entry-editor')
  if (Platform.isAndroidApp) modal.modalEl.addClass('vl-android-sheet')
  const heading = modal.titleEl.createSpan({ cls: 'vl-headword', text: entry.lemma })
  const el = modal.contentEl
  el.addClass('vl-form')
  const snapshot = JSON.stringify(entry)
  const draft = structuredClone(entry)
  let index = Math.max(
      0,
      entry.contexts.findIndex((c) => c.id === contextId),
    ),
    busy = false
  const dirty = () => JSON.stringify(draft) !== snapshot
  const toolbar = modal.titleEl.createDiv('vl-editor-toolbar')
  modal.titleEl.addClass('vl-editor-title')
  const nav = el.createDiv('vl-editor-nav')
  const prev = icon(nav, 'chevron-left', '上一条例句', () => go(index - 1), 'vl-prev')
  const scroll = el.createDiv('vl-form-scroll')
  const select = nav.createEl('select', {
    cls: 'dropdown vl-occurrence',
    attr: { 'aria-label': '选择例句' },
  })
  const next = icon(nav, 'chevron-right', '下一条例句', () => go(index + 1), 'vl-next')
  nav.hidden = draft.contexts.length === 1
  const ai = btn(toolbar, 'AI 获取释义', () => {}, 'vl-editor-ai')
  ai.title = flow.service.range === 'word' ? '原文仅发送单词或短语' : '根据当前例句获取建议'
  const markdown = icon(
    toolbar,
    'file-pen-line',
    '打开 Markdown',
    () => void openSource(),
    'vl-open-source',
  )
  const suggestions = scroll.createDiv('vl-suggestions')
  const inline = scroll.createDiv('vl-inline')
  const options = draft.contexts.map((_, i) => select.createEl('option', { value: String(i) }))
  const panel = scroll.createDiv('vl-editor-fields')
  const applied = el.createDiv('vl-ai-applied')
  const controls = el.createDiv('vl-suggestion-actions vl-actions')
  controls.hidden = true
  const status = el.createDiv('vl-status')
  status.setAttribute('role', 'status')
  const actions = el.createDiv('vl-actions')
  btn(
    actions,
    '撤回收录',
    () => {
      resetAI()
      withdraw(draft.contexts[index].id, dirty())
    },
    'vl-editor-withdraw',
  )
  btn(actions, '取消', () => modal.close())
  const save = btn(
    actions,
    '保存修改',
    async () => {
      if (busy || !dirty()) return
      resetAI()
      busy = true
      ai.disabled = true
      el.querySelectorAll<HTMLInputElement>('input,select,textarea,button').forEach(
        (x) => (x.disabled = true),
      )
      try {
        await flow.store.editEntry(entry, draft)
        flow.l.book.refresh()
        modal.close()
        new Notice('已更新 · ' + entry.lemma)
      } catch (e) {
        status.setText(e instanceof Error ? e.message : '保存失败')
        el.querySelectorAll<HTMLInputElement>('input,select,textarea,button').forEach(
          (x) => (x.disabled = false),
        )
      } finally {
        busy = false
        ai.disabled = false
        updateNav()
      }
    },
    'mod-cta vl-save-entry',
  )
  save.disabled = true
  modal.scope.register(['Mod'], 'Enter', () => {
    if (!controls.hidden) controls.querySelector<HTMLButtonElement>('.vl-apply-ai')?.click()
    else if (!inline.childElementCount) save.click()
    return false
  })
  async function openSource() {
    if (busy) return
    if (dirty()) {
      status.setText('请先保存卡片中的修改。')
      return
    }
    const file = flow.app.vault.getFileByPath(entry.path)
    if (!file || !flow.l.appearance.managed(file.path)) return
    modal.close()
    await flow.app.workspace.getLeaf().openFile(file, { state: { mode: 'source', source: false } })
  }
  const updateNav = () => {
    select.value = String(index)
    select.title = draft.contexts[index].path
    prev.disabled = index === 0
    next.disabled = index === options.length - 1
  }
  const go = (i: number) => {
    if (busy || i < 0 || i >= options.length) return
    resetAI()
    status.empty()
    applied.empty()
    index = i
    render()
  }
  const ui = bindForm({
    flow,
    modal,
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
    compactLabel: '编辑词条',
    busy: () => busy,
    fetchSuggestion: (signal) => flow.suggestEdit(draft, index, signal),
    example: () => {
      const c = draft.contexts[index]
      return {
        sentence: c.sentence,
        count: draft.contexts.filter((x) => x.senseId === c.senseId).length,
      }
    },
  })
  const { resetAI } = ui
  const render = () => {
    updateNav()
    ui.resetFields()
    panel.empty()
    const c = draft.contexts[index],
      s = draft.senses.find((x) => x.id === c.senseId)!
    const count = draft.contexts.filter((x) => x.senseId === s.id).length
    const field = (
      host: HTMLElement,
      key: string,
      label: string,
      value: string,
      put: (v: string) => void,
    ) => {
      const box = host.createEl('label')
      box.createSpan({ text: label })
      const input = box.createEl('textarea', { attr: { rows: '1' } })
      ui.observe(input)
      input.dataset.key = key
      input.placeholder =
        (
          {
            meaning: '这个词在句中是什么意思？',
            zh: '填写中文释义',
            en: '填写英文释义',
            pos: '如 noun',
          } as Record<string, string>
        )[key] || '填写' + label
      input.value = value
      input.oninput = () => {
        ui.changed(input)
        put(input.value)
        save.disabled = !dirty()
        status.empty()
      }
    }
    for (const [i, item] of draft.contexts.entries()) {
      options[i].textContent = [
        i + 1 + ' / ' + options.length,
        item.path.split('/').pop()!.replace(/\.md$/i, ''),
        item.stamp,
        i === index ? '' : item.sentence.slice(0, 90),
      ]
        .filter(Boolean)
        .join(' · ')
    }
    if (nav.hidden)
      panel
        .createDiv('vl-editor-source')
        .createEl('small', { text: [c.path, c.stamp].filter(Boolean).join(' · ') })
    const quote = panel.createEl('details', { cls: 'vl-quote' })
    const summary = quote.createEl('summary')
    const paint = (text: string) => {
      summary.empty()
      const at = text.indexOf(c.word) === text.lastIndexOf(c.word) ? text.indexOf(c.word) : -1
      if (at < 0) summary.setText(text || '编辑例句')
      else {
        summary.appendText(text.slice(0, at))
        summary.createEl('mark', { text: c.word })
        summary.appendText(text.slice(at + c.word.length))
      }
    }
    summary.title = '点击编辑例句'
    paint(c.sentence)
    quote.ontoggle = () => {
      if (quote.open) summary.setText('收起例句编辑')
      else paint(c.sentence)
    }
    field(quote, 'sentence', '原文例句 · 仅修改词条记录', c.sentence, (v) => {
      c.sentence = v
      if (!quote.open) paint(v)
    })
    field(panel, 'meaning', '文中意思', c.meaning, (v) => (c.meaning = v))
    const section = panel.createDiv('vl-editor-section')
    section.createEl('strong', { text: count > 1 ? '共享释义' : '词条释义' })
    section.createEl('small', {
      text: count > 1 ? '修改将影响 ' + count + ' 条例句' : '仅此义项',
    })
    const top = panel.createDiv('vl-top')
    field(top, 'zh', '中文释义', s.zh, (v) => (s.zh = v))
    field(top, 'pos', '词性', s.pos, (v) => (s.pos = v))
    field(panel, 'en', '英文释义', s.en, (v) => (s.en = v))
    for (const key of new Set([...Object.keys(s.extra ?? {}), ...(flow.l.cfg.fields ?? [])])) {
      field(panel, 'extra-' + key, key, s.extra?.[key] ?? '', (v) => {
        s.extra ??= {}
        if (
          !v &&
          !Object.prototype.hasOwnProperty.call(
            entry.senses.find((x) => x.id === s.id)?.extra ?? {},
            key,
          )
        )
          delete s.extra[key]
        else s.extra[key] = v
      })
    }
    scroll.scrollTop = 0
  }
  select.onchange = () => go(Number(select.value))
  render()
}
