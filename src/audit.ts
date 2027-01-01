import { Modal, TFile, TFolder, type TAbstractFile } from 'obsidian'
import type Lab from './main'
import { entryHeader, legal, parse, type Context } from './entry-format'
import { linkCounts, plan } from './store'

type Status = '正常' | '未检查' | '暂不可读' | '缺失' | '重复' | '归属不一致' | '格式异常'
type Result = { path: string; status: Status; target?: string; id?: string }
type Binding = { target: string; context: Context }

function inspect(text: string, { target, context: c }: Binding, sections?: import('obsidian').SectionCache[]): Status {
  const { markers, existing } = linkCounts(text, target, c.id, c.word)
  if (markers > 1) return '重复'
  if (!markers) return '缺失'
  if (!existing) return '归属不一致'
  try {
    const job = { id: c.id, word: c.word, update: true, row: 0, col: 0, line: '' }
    return plan(text, job, target, sections).block === c.block ? '正常' : '归属不一致'
  } catch (error) {
    return error instanceof Error && error.message.includes('重复') ? '重复' : '归属不一致'
  }
}

// One file per batch. Never put source text or thrown messages into results.
export async function auditLibrary(l: Lab, signal: AbortSignal) {
  const { vault, metadataCache } = l.app
  const folder = l.cfg.folder
  const dir = vault.getAbstractFileByPath(folder)
  if (!legal(folder) || !(dir instanceof TFolder) || dir.path !== folder) return
  const scope = () => JSON.stringify([l.cfg.folder, l.cfg.sources, l.cfg.recursive])
  const initial = scope()
  const live = () => !signal.aborted && l.enabled && scope() === initial && dir.path === folder &&
    vault.getAbstractFileByPath(folder) === dir
  const results: Result[] = []
  const groups = new Map<string, Binding[]>()
  const checks: (() => boolean)[] = []
  function snapshot(path: string, file: TAbstractFile | null) {
    const stamp = file instanceof TFile ? [file.stat.mtime, file.stat.size] : []
    const check = () => vault.getAbstractFileByPath(path) === file && (!file || file.path === path) &&
      (!(file instanceof TFile) || (file.stat.mtime === stamp[0] && file.stat.size === stamp[1]))
    checks.push(check)
    return check
  }
  const entries = dir.children.filter((file): file is TFile => file instanceof TFile &&
    legal(file.path) && file.path.startsWith(folder + '/VOC-') &&
    file.path.slice(0, file.path.lastIndexOf('/')) === folder && file.path.endsWith('.md'))
    .map(file => ({file, path: file.path, check: snapshot(file.path, file)}))
  const targets = new Map(entries.map(e => [e.path, e.check]))
  let batch = 0
  const pause = async () => {
    if (++batch % 8 === 0) await new Promise(resolve => window.setTimeout(resolve, 0))
  }
  for (const {file, path, check} of entries) {
    await pause()
    if (!live() || !check()) return
    let body: string
    try {
      body = await vault.read(file)
    } catch {
      results.push({path, status:'暂不可读'})
      if (!live() || !check()) return
      continue
    }
    if (!live() || !check()) return
    try {
      if (!entryHeader(body)) throw Error()
      for (const context of parse(body, path).contexts) {
        const list = groups.get(context.path) || []
        list.push({target:path, context})
        groups.set(context.path, list)
      }
    } catch {
      results.push({path, status:'格式异常'})
    }
  }
  for (const [path, bindings] of groups) {
    await pause()
    if (!live()) return
    const issue = (status: Status) => {
      for (const { target, context } of bindings)
        results.push({ path, status, target, id: context.id })
    }
    if (!l.permitted(path)) {
      issue('未检查')
      continue
    }
    const file = vault.getAbstractFileByPath(path)
    const check = snapshot(path, file)
    if (!check()) return
    if (!(file instanceof TFile)) {
      issue(file ? '归属不一致' : '缺失')
      continue
    }
    const current = () => live() && check() && l.permitted(path) &&
      bindings.every(item => targets.get(item.target)?.())
    if (!current()) return
    let text: string
    try {
      text = await vault.read(file)
    } catch {
      if (!current()) return
      issue('暂不可读')
      continue
    }
    if (!current()) return
    const sections = metadataCache.getFileCache(file)?.sections
    for (const item of bindings) {
      results.push({path, target:item.target, id:item.context.id, status:inspect(text,item,sections)})
    }
  }
  if (live() && checks.every(check => check())) return results
}

export function openAudit(l: Lab) {
  const m = new Modal(l.app)
  const ctrl = new AbortController()
  const vault = l.app.vault
  const folder = l.cfg.folder
  const {contentEl: el} = m
  m.setTitle('只读词库检查')
  const status = el.createEl('p',{cls:'vl-audit-status',text:'正在核对词条和来源…'})
  const cancel = el.createEl('button',{cls:'vl-audit-cancel',text:'取消'})
  cancel.onclick = () => m.close()
  const invalidate = () => {
    ctrl.abort()
    if (el.isConnected) {
      el.empty()
      el.createEl('p',{text:'文件或检查范围已变化，请重新检查。'})
    }
  }
  const changed = (file: TAbstractFile, before?: string) => {
    const relevant = (path: string) => path === folder || path.startsWith(folder + '/') || l.permitted(path)
    if (relevant(file.path) || (before && relevant(before))) invalidate()
  }
  const refs = [
    vault.on('modify',changed), vault.on('delete',changed),
    vault.on('rename',changed), vault.on('create',changed),
  ]
  const editor = l.app.workspace.on('editor-change',invalidate)
  const close = () => m.close()
  m.onClose = () => {
    ctrl.abort()
    for (const ref of refs) vault.offref(ref)
    l.app.workspace.offref(editor)
    if (l.audit?.close === close) l.audit = undefined
  }
  m.open()
  const done = auditLibrary(l,ctrl.signal).then(rows => {
    if (ctrl.signal.aborted || !el.isConnected) return
    if (!rows) { invalidate(); return }
    const failed = rows.filter(r => r.status !== '正常')
    status.setText('正常语境 ' + (rows.length - failed.length) + ' · 待核对 ' + failed.length)
    cancel.setText('关闭')
    for (const row of failed) {
      const line = el.createDiv('vl-audit-row')
      line.createEl('p',{text:[row.status,row.path,row.target,row.id && '^ctx-' + row.id].filter(Boolean).join(' · ')})
      if (row.status === '未检查') continue
      const path = row.target || row.path
      const canOpen = () => !ctrl.signal.aborted && l.enabled && folder === l.cfg.folder &&
        path.startsWith(folder + '/VOC-') && path.slice(0, path.lastIndexOf('/')) === folder
      const file = canOpen() && vault.getAbstractFileByPath(path)
      if (file instanceof TFile)
        line.createEl('button',{text:'打开词条'}).onclick = () => {
          if (!canOpen() || file.path !== path || vault.getAbstractFileByPath(path) !== file) return
          m.close()
          void l.app.workspace.getLeaf(false).openFile(file,{state:{mode:'preview'},eState:row.id ? {subpath:'#^ctx-' + row.id} : {}})
        }
    }
  }).catch(() => {
    if (!ctrl.signal.aborted) status.setText('检查未完成，请核对目录后重试。')
  })
  return { close, done }
}
