import { App, MarkdownView, TFile, TFolder } from 'obsidian'
import { filename } from './core'
import {
  type Job,
  type Entry,
  parse,
  editFields,
  changeEntry,
  addDateProperty,
  removeContext,
  single,
  legal,
  fold,
  requireOk,
  damaged,
  conflict,
} from './entry-format'
export {
  entryHeader,
  localDateText,
  type Entry,
  type Sense,
  type Context,
  type Job,
} from './entry-format'

const shifted = '原文已变化，无法确认选区，请重新选词'
const blockEnd = /[ \t]+\^([a-zA-Z0-9-]+)[ \t]*$/
// Strip only our own links for comparisons. Offsets stay in source coordinates.
function plain(line: string) {
  return line
    .replace(/[ \t]+\^src-[a-z0-9]+$/, '')
    .replace(/\[\[[^\]\n|]+\/VOC-[^\]\n|]+#\^ctx-[a-z0-9]+\|([^\]\n]+)\]\]/g, '$1')
}
function plan(src: string, j: Job, target: string) {
  const marker = '#^ctx-' + j.id + '|'
  const link = '[[' + target.slice(0, -3) + marker + j.word + ']]'
  const rows = src.split(/\r?\n/)
  const existing = src.split(link).length - 1
  requireOk(existing <= 1, '发现多个相同语境链接，未写入')
  const row = existing ? rows.findIndex((s) => s.includes(link)) : j.row
  const line = rows[row]
  requireOk(line && (!j.update || existing), shifted)
  let end = row
  while (
    end + 1 < rows.length &&
    rows[end + 1].trim() &&
    !/^\s*(?:#|>|[-*+] |\d+\. |[|])/.test(rows[end + 1])
  )
    end++
  const oldBlock = rows[end].match(blockEnd)?.[1]
  const block = oldBlock || 'src-' + j.id
  requireOk(
    rows.filter((r) => r.match(blockEnd)?.[1] === block).length === (oldBlock ? 1 : 0),
    '原文块标识重复',
  )
  if (existing) {
    requireOk(oldBlock, shifted)
    return { block, next: src }
  }
  requireOk(
    !src.includes(marker) &&
      plain(line) === plain(j.line) &&
      j.line.slice(j.col, j.col + j.word.length) === j.word,
    shifted,
  )
  const prefix = plain(j.line.slice(0, j.col))
  const starts: number[] = []
  for (let pos = line.indexOf(j.word); pos >= 0; pos = line.indexOf(j.word, pos + 1)) {
    if (plain(line.slice(0, pos)) === prefix) starts.push(pos)
  }
  requireOk(starts.length === 1, shifted)
  const i = starts[0],
    before = line.slice(0, i)
  requireOk(
    before.lastIndexOf('[[') <= before.lastIndexOf(']]') && before.split('\x60').length % 2 === 1,
    shifted,
  )
  requireOk(
    !/^\s*(?:[|>#]|[-*+] |\d+\. )/.test(line) &&
      rows.slice(0, row).filter((r) => /^\s*(?:\x60{3,}|~~~)/.test(r)).length % 2 === 0,
    shifted,
  )
  const offsets = [0]
  for (const br of src.matchAll(/\r?\n/g)) offsets.push(br.index! + br[0].length)
  const append = offsets[end] + rows[end].trimEnd().length
  const withBlock = oldBlock ? src : src.slice(0, append) + ' ^' + block + src.slice(append)
  const pos = offsets[row] + i
  return { block, next: withBlock.slice(0, pos) + link + withBlock.slice(pos + j.word.length) }
}

export class Store {
  private queue: Promise<unknown> = Promise.resolve()
  constructor(
    private app: App,
    private allowed: (path: string) => boolean,
    private folder: () => string,
  ) {}
  private dir() {
    const path = this.folder()
    requireOk(legal(path), '词条目录无效')
    const dir = this.app.vault.getAbstractFileByPath(path)
    requireOk(dir instanceof TFolder, '词条目录不存在')
    return dir
  }
  private path(lemma: string) {
    const dir = this.dir(),
      name = filename(lemma, [])
    requireOk(name.endsWith('.md') && legal(name), '词条名称无效')
    const key = fold(name)
    const hits = dir.children.filter((f) => fold(f.name) === key)
    requireOk(hits.length <= 1, conflict)
    return hits[0]?.path || dir.path + '/' + name
  }
  private view(path: string) {
    const views = this.app.workspace
      .getLeavesOfType('markdown')
      .map((l) => l.view)
      .filter(
        (v): v is MarkdownView =>
          v instanceof MarkdownView && v.file?.path === path && v.getMode() === 'source',
      )
    requireOk(
      views.every((v) => v.editor.getValue() === views[0].editor.getValue()),
      '多个编辑窗口内容不一致',
    )
    return views[0]
  }
  private async fetch(f: TFile) {
    return this.view(f.path)?.editor.getValue() ?? (await this.app.vault.read(f))
  }
  async lookup(lemma: string) {
    return this.read(this.path(lemma))
  }
  async read(path: string, cached = false): Promise<Entry | null> {
    if (!path.endsWith('.md')) path += '.md'
    const guard = () =>
      requireOk(
        legal(path) &&
          path.startsWith(this.dir().path + '/VOC-') &&
          path.substring(0, path.lastIndexOf('/')) === this.folder(),
        '词条不在指定目录',
      )
    guard()
    const f = this.app.vault.getAbstractFileByPath(path)
    if (!f) return null
    requireOk(f instanceof TFile, conflict)
    const body = cached
      ? (this.view(f.path)?.editor.getValue() ?? (await this.app.vault.cachedRead(f)))
      : await this.fetch(f)
    guard()
    requireOk(f.path === path, conflict)
    return parse(body, path)
  }
  private async modify(
    f: TFile,
    guard: () => void,
    fn: (text: string) => string,
    restoreOnFailure = false,
  ) {
    guard()
    const v = this.view(f.path)
    if (!v) {
      await this.app.vault.process(f, (text) => {
        guard()
        requireOk(!this.view(f.path), '编辑状态已变化，请重试')
        return fn(text)
      })
      return
    }
    const ed = v.editor,
      src = ed.getValue(),
      next = fn(src)
    if (next !== src) {
      let a = 0,
        b = 0
      while (a < src.length && src[a] === next[a]) a++
      while (
        b < src.length - a &&
        b < next.length - a &&
        src[src.length - 1 - b] === next[next.length - 1 - b]
      )
        b++
      ed.transaction({
        changes: [
          {
            from: ed.offsetToPos(a),
            to: ed.offsetToPos(src.length - b),
            text: next.slice(a, next.length - b),
          },
        ],
      })
    }
    try {
      await v.save()
    } catch (error) {
      if (restoreOnFailure && next !== src) {
        requireOk(
          v.file === f && ed.getValue() === next,
          '保存失败且编辑内容有变化，请核对文件：' + f.path,
        )
        ed.transaction({
          changes: [{ from: ed.offsetToPos(0), to: ed.offsetToPos(next.length), text: src }],
        })
        try {
          await v.save()
        } catch {
          throw Error('已恢复编辑器内容，请检查磁盘并重新保存：' + f.path)
        }
      }
      throw error
    }
  }
  editEntry(entry: Entry, draft: Entry) {
    const run = this.queue.then(async () => {
      const vault = this.app.vault
      const file = vault.getAbstractFileByPath(entry.path)
      requireOk(file instanceof TFile, conflict)
      const guard = () =>
        requireOk(
          this.path(entry.lemma) === entry.path &&
            file.path === entry.path &&
            vault.getAbstractFileByPath(entry.path) === file,
          conflict,
        )
      await this.modify(
        file,
        guard,
        (body) => {
          requireOk(
            JSON.stringify(parse(body, entry.path)) === JSON.stringify(entry),
            '词条已变化，请重新打开后再试',
          )
          return editFields(body, entry, draft)
        },
        true,
      )
    })
    this.queue = run.catch(() => {})
    return run
  }
  // null explicitly selects the entire entry. An unknown ID must never widen the operation.
  withdraw(entry: Entry, id: string | null) {
    const run = this.queue.then(async () => {
      const vault = this.app.vault
      const file = vault.getAbstractFileByPath(entry.path)
      requireOk(file instanceof TFile && this.path(entry.lemma) === entry.path, shifted)
      const body = await this.fetch(file)
      const current = parse(body, entry.path)
      requireOk(JSON.stringify(current) === JSON.stringify(entry), '词条已变化，请重新打开后再试')
      const selected = current.contexts.filter((c) => id === null || c.id === id)
      const c = selected[0]
      requireOk(c, shifted)
      const last = selected.length === current.contexts.length
      const guard = () =>
        requireOk(
          this.path(entry.lemma) === entry.path &&
            file.path === entry.path &&
            vault.getAbstractFileByPath(entry.path) === file,
          shifted,
        )
      const closed = () =>
        requireOk(!this.view(file.path), '请先将词条切换到阅读模式，或关闭词条编辑窗口')
      if (last) closed()
      let next = body
      if (!last) {
        next = removeContext(body, current, c)
      }
      const changes = new Map<
        string,
        { source: TFile; before: string; after: string; verify: () => void }
      >()
      for (const item of selected) {
        const path = item.path
        let change = changes.get(path)
        if (!change) {
          const source = vault.getAbstractFileByPath(path)
          requireOk(
            source instanceof TFile && source !== file && this.allowed(path),
            '请检查文稿来源和文件：' + path,
          )
          const verify = () =>
            requireOk(
              this.allowed(path) &&
                source.path === path &&
                vault.getAbstractFileByPath(path) === source,
              shifted,
            )
          const before = await this.fetch(source)
          change = { source, before, after: before, verify }
          changes.set(path, change)
        }
        const link = '[[' + entry.path.slice(0, -3) + '#^ctx-' + item.id + '|' + item.word + ']]'
        requireOk(
          change.before.split(link).length === 2 &&
            change.before.split('#^ctx-' + item.id + '|').length === 2,
          '原文链接缺失或重复，未撤回：' + path,
        )
        change.after = change.after.replace(link, () => item.word)
      }
      const check = (text: string, expected: string, replacement: string) => {
        requireOk(text === expected, '文件已变化，请重新打开后再试')
        return replacement
      }
      const undo: Array<() => Promise<void>> = []
      try {
        for (const { source, verify, before, after } of changes.values()) {
          await this.modify(
            source,
            () => {
              guard()
              verify()
            },
            (t) => check(t, before, after),
            true,
          )
          undo.push(() => this.modify(source, verify, (t) => check(t, after, before)))
        }
        guard()
        if (last) {
          check(await vault.read(file), body, body)
          guard()
          closed()
          await vault.trash(file, false)
        } else await this.modify(file, guard, (t) => check(t, body, next), true)
      } catch (error) {
        let failed = false
        for (const restore of undo.reverse()) {
          try {
            await restore()
          } catch {
            failed = true
          }
        }
        if (failed) throw Error('撤回未完成，请核对原文链接和词条文件')
        throw error
      }
    })
    this.queue = run.catch(() => {})
    return run
  }
  save(job: Job): Promise<Entry> {
    const request = { ...job },
      folder = this.folder()
    const run = this.queue.then(() => {
      requireOk(folder === this.folder(), '词条目录已变化，请重新确认')
      return this.commit(request)
    })
    this.queue = run.catch(() => {})
    return run
  }
  private async commit(j: Job) {
    j.lemma = single(j.lemma).normalize('NFC')
    requireOk(
      /^[a-z0-9]+$/.test(j.id) &&
        /^[-\p{L}\p{M}’'0-9 ]+$/u.test(j.word) &&
        legal(j.path) &&
        j.path.endsWith('.md') &&
        this.allowed(j.path),
      '原文范围或选区无效',
    )
    const vault = this.app.vault,
      target = this.path(j.lemma),
      source = vault.getAbstractFileByPath(j.path)
    requireOk(source instanceof TFile && target !== j.path, '原文不存在')
    const guard = () =>
      requireOk(
        this.allowed(j.path) &&
          source.path === j.path &&
          source === vault.getAbstractFileByPath(j.path) &&
          this.path(j.lemma) === target,
        '目录或文件已变化，请检查后重试',
      )
    const initial = plan(await this.fetch(source), j, target)
    guard()
    const f = vault.getAbstractFileByPath(target)
    const transform = (old: string, exists: boolean) => {
      const next = addDateProperty(
        changeEntry(old, exists ? parse(old, target) : null, j, initial.block),
      )
      parse(next, target)
      return next
    }
    if (!f) await vault.create(target, transform('', false))
    else {
      requireOk(f instanceof TFile, conflict)
      await this.modify(
        f,
        () => {
          guard()
          requireOk(f.path === target && vault.getAbstractFileByPath(target) === f, conflict)
        },
        (body) => transform(body, true),
      )
    }
    try {
      guard()
      if (!j.update)
        await this.modify(source, guard, (text) => {
          const current = plan(text, j, target)
          requireOk(current.block === initial.block, shifted)
          return current.next
        })
      guard()
      const entry = await this.read(target)
      requireOk(entry && entry.contexts.some((c) => c.id === j.id), damaged)
      return entry
    } catch (e) {
      throw Error(
        '词条已保存，原文待核对。请保留当前记录并重试。' + (e instanceof Error ? e.message : ''),
      )
    }
  }
}
