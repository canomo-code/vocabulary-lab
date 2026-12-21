import { App, Modal, Notice, Setting } from 'obsidian'
import { exportLook, maxBytes, parseLook, type Look } from './appearance-format'

export function editStyle(app: App, look: Look, apply: (value: Look) => void) {
  const modal = new Modal(app)
  modal.setTitle('导入或导出自定义样式')
  const el = modal.contentEl
  el.createEl('p', {
    text: '下方是本机的自定义配置。选择文件或粘贴 JSON，应用后将替换自定义配置并切换到自定义样式。',
  })
  const input = el.createEl('input', { type: 'file' })
  input.accept = '.json,application/json'
  const editor = el.createEl('textarea')
  editor.rows = 12
  editor.style.width = '100%'
  editor.setAttribute('aria-label', '样式 JSON')
  editor.value = exportLook(look)
  editor.maxLength = maxBytes + 1
  const message = el.createEl('p')
  message.setAttribute('role', 'alert')
  const read = () => {
    try {
      return parseLook(editor.value)
    } catch (err) {
      message.textContent = (err as Error).message
    }
  }
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    input.value = ''
    editor.value = ''
    if (file.size > maxBytes) {
      message.textContent = '样式文件不能超过 16 KiB'
      return
    }
    input.disabled = editor.disabled = true
    try {
      editor.value = await file.text()
      if (read()) message.textContent = '校验通过，点击应用生效。'
    } catch {
      message.textContent = '无法读取文件，可直接粘贴 JSON。'
    } finally {
      input.disabled = editor.disabled = false
    }
  }
  editor.oninput = () => {
    message.textContent = ''
  }
  new Setting(el)
    .addButton((b) =>
      b.setButtonText('复制').onClick(async () => {
        try {
          await navigator.clipboard.writeText(editor.value)
          new Notice('已复制样式')
        } catch {
          editor.select()
          message.textContent = '请手动复制选中的内容。'
        }
      }),
    )
    .addButton((b) =>
      b.setButtonText('下载').onClick(() => {
        const value = read()
        if (!value) return
        const link = el.ownerDocument.createElement('a')
        link.href = URL.createObjectURL(new Blob([exportLook(value)], { type: 'application/json' }))
        link.download = 'vocabulary-lab-style.json'
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      }),
    )
    .addButton((b) =>
      b
        .setButtonText('应用')
        .setCta()
        .onClick(() => {
          const value = read()
          if (!value) return
          apply(value)
          modal.close()
          new Notice('已应用自定义样式')
        }),
    )
  modal.open()
}
