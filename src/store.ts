import { App, MarkdownView, TFile, TFolder } from 'obsidian'
import { filename, locate, projection } from './core'
import {
  type Job,
  type Entry,
  parse,
  editFields,
  changeEntry,
  expectedBinding,
  checkBinding,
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
const blockEnd = /(?:^|[ \t]+)\^([a-zA-Z0-9-]+)[ \t]*$/
// Obsidian requires a terminal block ID. Preserve spaces by moving them
// before the ID, so removing the delimiter restores the original line.
function normalizeAnchor(line: string) {
  return line.replace(/(\^src-[a-z0-9]+)([ \t]+)(\r?)$/, '$2$1$3')
}
// Strip only our own links for comparisons. Offsets stay in source coordinates.
function plain(line: string) {
  return line
    .replace(/[ \t]\^src-[a-z0-9]+[ \t]*$/, '')
    .replace(/\[\[[^\]\n|]+\/VOC-[^\]\n|]+#\^ctx-[a-z0-9]+\|([^\]\n]+)\]\]/g, '$1')
}
// Metadata supplies Markdown boundaries (including fences, rules and HTML).
// During import or an editor transaction the index may still describe older text.
function paragraphEnd(rows: string[], row: number, sections?: import('obsidian').SectionCache[]) {
  const section = sections?.find(({ position: p }) => p.start.line <= row && row <= p.end.line)
  if (section?.type === 'paragraph') {
    const { start, end } = section.position
    if (
      rows[end.line]?.length === end.col &&
      rows.slice(start.line, end.line + 1).every((l) => l.trim())
    )
      return end.line
  }
  let end = row
  while (
    end + 1 < rows.length &&
    rows[end + 1].trim() &&
    !/^\s*(?:#|>|[-*+] |\d+[.)] |[|]|\x60{3,}|~{3,}|(?:[-*_]\s*){3,}$|<)/.test(rows[end + 1])
  )
    end++
  return end
}

export function linkCounts(src: string, target: string, id: string, word: string) {
  const marker = '#^ctx-' + id + '|'
  const link = '[[' + target.slice(0, -3) + marker + word + ']]'
  return { link, existing: src.split(link).length - 1, markers: src.split(marker).length - 1 }
}

export function plan(src: string, j: Pick<Job, 'id' | 'word' | 'row' | 'col' | 'line' | 'update'>, target: string, sections?: import('obsidian').SectionCache[]) {
  const { link, existing, markers } = linkCounts(src, target, j.id, j.word)
  const rows = src.split(/\r?\n/)
  requireOk(existing === markers, '语境链接别名或目标不一致，未写入')
  requireOk(existing <= 1, '发现多个相同语境链接，未写入')
  const row = existing ? rows.findIndex((s) => s.includes(link)) : j.row
  const line = rows[row]
  requireOk(line && (!j.update || existing), shifted)
  const end = paragraphEnd(rows, row, sections)
  const oldBlock = rows[end].match(blockEnd)?.[1]
  const block = oldBlock || 'src-' + j.id
  requireOk(
    rows.filter((r) => r.match(blockEnd)?.[1] === block).length === (oldBlock ? 1 : 0),
    '原文块标识重复',
  )
  if (existing) {
    requireOk(oldBlock, shifted)
    return { block, end, next: src }
  }
  requireOk(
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
  for (const br of src.matchAll(/\r?\n/g)) offsets.push(br.index + br[0].length)
  const tail = rows[end]
  const fixed = oldBlock ? normalizeAnchor(tail) : tail + ' ^' + block
  const withBlock = src.slice(0, offsets[end]) + fixed + src.slice(offsets[end] + tail.length)
  const pos = offsets[row] + i
  return { block, end, next: withBlock.slice(0, pos) + link + withBlock.slice(pos + j.word.length) }
}

// Resolve the original occurrence, including a moved line. Reading-mode
// coordinates reject duplicate lines and map visible offsets through markup.
export function draftHit(text: string, j: Pick<Job, 'line' | 'col' | 'word'>) {
  const line = projection(j.line)
  const index = line?.map.indexOf(j.col) ?? -1
  if (line && index >= 0) return locate(text, -1, index, j.word, line.visible)
}

export type Receipt = {
  target: string
  entryId?: string
  version: Entry['version']
  block: string
  senseId: string
}
type Pending = Pick<Job, 'id' | 'path' | 'word' | 'lemma' | 'line' | 'col' | 'row' | 'senseId'> & {
  folder: string
  receipt?: Receipt
}
type SaveOptions = {
  pending?: readonly Pending[]
  receipt?: Receipt
  prepare?: (receipt: Receipt) => void
}
type Stage = 'beforeWrite' | 'targetUnknown' | 'targetVerified' | 'sourceUnknown'
export class SaveFailure extends Error {
  constructor(readonly stage: Stage, cause: unknown) {
    const prefix = {
      beforeWrite: '',
      targetUnknown: '词条保存结果未知，请核对词条与编辑器。',
      targetVerified: '词条已保存，原文待核对。',
      sourceUnknown: '词条已保存，原文写入结果未知，请重新核对两侧。',
    }
    super(prefix[stage] + (cause instanceof Error ? cause.message : String(cause)))
  }
}

type Withdrawal = Readonly<{
  file: TFile
  path: string
  id: string | null
  ids: string
  body: string
  snapshot: string
}>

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
  private names?: { dir: TFolder; path: string; items: Map<string, TFolder['children']> }
  invalidateNames(path?: string) {
    const base = this.names?.path
    if (!base || !path || base === path || base.startsWith(path + '/') ||
        path.slice(0, path.lastIndexOf('/')) === base) this.names = undefined
  }
  private path(lemma: string, preview = false) {
    const dir = this.dir(),
      name = filename(lemma, [])
    requireOk(name.endsWith('.md') && legal(name), '词条名称无效')
    const key = fold(name)
    let hits
    if (preview) {
      if (this.names?.dir !== dir || this.names.path !== dir.path) {
        const items = new Map<string, TFolder['children']>()
        for (const child of dir.children) {
          const id = fold(child.name)
          const group = items.get(id)
          if (group) group.push(child)
          else items.set(id, [child])
        }
        this.names = { dir, path: dir.path, items }
      }
      hits = this.names.items.get(key) ?? []
    } else hits = dir.children.filter((f) => fold(f.name) === key)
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
  private async readCurrent(f: TFile, validate: () => void) {
    validate()
    const disk = await this.app.vault.read(f)
    validate()
    const view = this.view(f.path)
    requireOk(!view || (view.file === f && view.editor.getValue() === disk),
      '编辑器与磁盘不一致，请核对：' + f.path)
    return disk
  }
  private verifySaved(body: string, entry: Entry, j: Job, block: string, receipt?: Receipt) {
    const target = entry.path
    const context = entry.contexts.find(c => c.id === j.id)
    requireOk(context, '待核对语境缺失，请检查词条')
    requireOk(context.block === block,
      '词条回链 ^' + context.block + ' 与原文块 ^' + block + ' 不一致')
    const expected = expectedBinding(target, entry, j, block)
    if (receipt) {
      expected.entryId = receipt.entryId
      expected.version = receipt.version
      expected.context.senseId = receipt.senseId
    }
    checkBinding(entry, expected)
    changeEntry(body, entry, { ...j, update: false }, block)
    return expected
  }
  // Read-only, using the same binding, buffer and block checks as a resumed save.
  async reviewDraft(j: Job & {folder: string; receipt?: Receipt; stage?: string}) {
    const { vault } = this.app
    const { path, folder, receipt } = j
    requireOk(folder && this.folder() === folder && this.allowed(path), '来源或词条目录已变化')
    const source = vault.getAbstractFileByPath(path)
    if (!(source instanceof TFile)) return { status: '原文未找到', detail: '请检查原文是否改名或移动，再重新检查。' }
    const target = this.targetPath(j.lemma)
    requireOk(!receipt || target === receipt.target, '目标路径已变化')
    const file = vault.getAbstractFileByPath(target)
    const guard = () => requireOk(this.folder() === folder && this.allowed(path) &&
      source.path === path && vault.getAbstractFileByPath(path) === source &&
      this.targetPath(j.lemma) === target && vault.getAbstractFileByPath(target) === file,
      '文件或权限已变化，请重新检查')
    const text = await this.readCurrent(source, guard)
    const linked = text.includes('#^ctx-' + j.id + '|')
    const hit = linked ? undefined : draftHit(text, j)
    if (!linked && !hit) {
      const line = projection(j.line)?.visible.trim()
      if (line && text.split(/\r?\n/).filter(s => projection(s)?.visible.trim() === line).length > 1)
        return { status: '位置不唯一', detail: '原文有多处相同内容。请查看原文，确认后移出草稿并重新选词。' }
      return { status: '原文已变化', detail: '找不到原来的选词位置。请查看原文，确认后移出草稿并重新选词。' }
    }
    if (!file && (receipt || linked || j.update || j.stage === 'targetVerified' || j.stage === 'sourceUnknown' ||
        text.includes('^ctx-' + j.id)))
      return { status: '待核对', detail: '存在保存记录，但找不到对应词条。请检查目录或文件是否移动。' }
    const { block } = plan(text, hit ? { ...j, ...hit } : j, target,
      this.app.metadataCache?.getFileCache(source)?.sections)
    if (!file) return { status: '未完成收录', detail: '未找到词条和收录链接，可重新编辑或移出。', hit }
    requireOk(file instanceof TFile, conflict)
    const body = await this.readCurrent(file, guard)
    const entry = parse(body, target)
    if (!entry.contexts.some(c => c.id === j.id))
      return { status: '待核对', detail: '同名词条中没有这条例句，请核对词条。' }
    try {
      this.verifySaved(body, entry, j, block, receipt)
    } catch {
      return { status: '待核对', detail: '词条中的例句、来源或链接与草稿不一致，请对照两边的内容。' }
    }
    return linked
      ? { status: '已收录', detail: '词条和原文链接均已核实，可清理本机草稿。', target, block }
      : { status: '待补链接', detail: '词条已保存，原文还没有链接。', hit }
  }
  async lookup(lemma: string) {
    return this.read(this.path(lemma, true))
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
    const directory = this.dir()
    const f = this.app.vault.getAbstractFileByPath(path)
    if (!f) return null
    requireOk(f instanceof TFile, conflict)
    const verify = () => {
      guard()
      requireOk(this.dir() === directory && f.path === path &&
        this.app.vault.getAbstractFileByPath(path) === f, '词条文件或目录已变化')
    }
    verify()
    const body = cached
      ? (this.view(f.path)?.editor.getValue() ?? (await this.app.vault.cachedRead(f)))
      : await this.fetch(f)
    verify()
    return parse(body, path)
  }
  private async modify(
    f: TFile,
    guard: () => void,
    fn: (text: string) => string,
    restoreOnFailure = false,
    starting?: () => void,
  ) {
    guard()
    const v = this.view(f.path)
    if (!v) {
      await this.app.vault.process(f, (text) => {
        guard()
        requireOk(!this.view(f.path), '编辑状态已变化，请重试')
        const next = fn(text)
        starting?.()
        return next
      })
      return
    }
    const ed = v.editor,
      src = ed.getValue(),
      next = fn(src)
    starting?.()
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
        guard()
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
  // Repair only indexed paragraphs containing the matching original context.
  // Run on explicit request, never on render or import.
  repairBlocks(source: TFile) {
    const path = source.path
    const run = this.queue.then(async () => {
      const guard = () =>
        requireOk(
          this.allowed(path) && this.app.vault.getAbstractFileByPath(path) === source,
          shifted,
        )
      guard()
      const before = await this.fetch(source)
      const sections = this.app.metadataCache.getFileCache(source)?.sections
      requireOk(sections, '请等待文稿索引完成后重试')
      const rows = before.split('\n')
      let count = 0
      for (const {
        type,
        position: { start, end },
      } of sections) {
        if (type !== 'paragraph') continue
        const tail = rows[end.line]?.replace(/\r$/, '')
        const match = tail?.match(/ \^src-([a-z0-9]+)([ \t]+)$/)
        if (!match || end.col !== tail.length) continue
        const paragraph = rows.slice(start.line, end.line + 1).join('\n')
        const owns = Array.from(
          paragraph.matchAll(/\[\[([^\]\n|]+)#\^ctx-([a-z0-9]+)\|[^\]\n]+\]\]/g),
        ).some((link) => link[1].startsWith(this.folder() + '/VOC-') && link[2] === match[1])
        if (!owns) continue
        rows[end.line] = normalizeAnchor(rows[end.line])
        count++
      }
      if (count)
        await this.modify(
          source,
          guard,
          (text) => {
            requireOk(text === before, shifted)
            return rows.join('\n')
          },
          true,
        )
      return count
    })
    this.queue = run.catch(() => {})
    return run
  }

  // Retain handwritten IDs, shared anchors and indexed references in other notes.
  private releaseBlock(
    before: string,
    text: string,
    entry: Entry,
    remaining: string,
    item: Entry['contexts'][number],
  ) {
    if (item.block !== 'src-' + item.id) return text
    const ref = '#^' + item.block
    if (remaining.includes(ref) || text.includes(ref)) return text
    const rows = text.split('\n')
    const matches = rows.flatMap((line, i) =>
      line.replace(/\r$/, '').match(blockEnd)?.[1] === item.block ? [i] : [],
    )
    if (matches.length !== 1) return text
    const end = matches[0]
    let first = end
    while (first > 0 && rows[first - 1].trim()) first--
    if (
      rows.slice(first, end + 1).some((line) => line.includes('#^ctx-')) ||
      !before
        .split('\n')
        .slice(first, end + 1)
        .some((line) => line.includes('#^ctx-' + item.id + '|'))
    )
      return text
    const cache = this.app.metadataCache
    if (cache) {
      for (const [path, targets] of Object.entries(cache.resolvedLinks)) {
        if (!targets[item.path] || path === entry.path) continue
        const info = cache.getCache(path)
        if (
          !info ||
          [info.links, info.embeds, info.frontmatterLinks].some((group) =>
            group?.some((link) => link.link.includes(ref)),
          )
        )
          return text
      }
    }
    rows[end] = rows[end].replace(/ \^src-[a-z0-9]+([ \t]*\r?)$/, '$1')
    return rows.join('\n')
  }

  // null explicitly selects the entire entry. An unknown ID must never widen the operation.
  private previews = new WeakSet<Withdrawal>()

  private withdrawalScope(entry: Entry, id: string | null) {
    requireOk(id === null || (typeof id === 'string' && !!id.trim()), shifted)
    const selected = entry.contexts.filter((x) => id === null || x.id === id)
    requireOk(selected.length > 0 && (id === null || selected.length === 1), shifted)
    const file = this.app.vault.getAbstractFileByPath(entry.path)
    requireOk(file instanceof TFile && file.path === entry.path && this.path(entry.lemma) === entry.path, shifted)
    const last = selected.length === entry.contexts.length
    if (last) requireOk(!this.view(entry.path), '请先将词条切换到阅读模式，或关闭词条编辑窗口')
    return { file, selected, last, ids: JSON.stringify(selected.map(x => x.id).sort()) }
  }

  async previewWithdrawal(entry: Entry, id: string | null): Promise<Withdrawal> {
    const { file, last, ids } = this.withdrawalScope(entry, id)
    requireOk(last, shifted)
    const path = entry.path
    const body = await this.app.vault.read(file)
    const scope = this.withdrawalScope(entry, id)
    requireOk(scope.file === file && path === entry.path && scope.ids === ids, shifted)
    const snapshot = JSON.stringify(parse(body, path))
    requireOk(snapshot === JSON.stringify(entry), '词条已变化，请重新打开后再试')
    const preview = Object.freeze({ file, path, id, ids, body, snapshot })
    this.previews.add(preview)
    return preview
  }

  withdraw(entry: Entry, id: string | null, preview?: Withdrawal) {
    const issued = preview && this.previews.delete(preview)
    const run = this.queue.then(async () => {
      const vault = this.app.vault
      const { file, selected, last, ids } = this.withdrawalScope(entry, id)
      const body = last ? await vault.read(file) : await this.fetch(file)
      const current = parse(body, entry.path)
      const snapshot = JSON.stringify(current)
      requireOk(snapshot === JSON.stringify(entry), '词条已变化，请重新打开后再试')
      if (last) {
        requireOk(issued && preview && preview.file === file && preview.path === entry.path &&
          preview.id === id && preview.ids === ids && preview.snapshot === snapshot &&
          preview.body === body, '请重新打开预览并确认删除')
      } else requireOk(!preview, shifted)
      const c = selected[0]
      const guard = () =>
        requireOk(
          this.path(entry.lemma) === entry.path &&
            file.path === entry.path &&
            vault.getAbstractFileByPath(entry.path) === file,
          shifted,
        )
      const closed = () =>
        requireOk(!this.view(file.path), '请先将词条切换到阅读模式，或关闭词条编辑窗口')
      guard()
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
        const { link, existing, markers } = linkCounts(change.before, entry.path, item.id, item.word)
        requireOk(
          existing === 1 && markers === 1,
          '原文链接缺失或重复，未撤回：' + path,
        )
        change.after = change.after.replace(link, () => item.word)
      }
      for (const item of selected) {
        const change = changes.get(item.path)!
        change.after = this.releaseBlock(change.before, change.after, entry, last ? '' : next, item)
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
              if (last) closed()
              verify()
            },
            (t) => check(t, before, after),
            true,
          )
          undo.push(() => this.modify(source, () => {
            guard()
            verify()
          }, (t) => check(t, after, before)))
        }
        guard()
        if (last) {
          check(await vault.read(file), body, body)
          guard()
          closed()
          let result: unknown
          let failure: Error | undefined
          try {
            result = await this.app.fileManager.trashFile(file)
          } catch (error) {
            failure = error instanceof Error ? error : Error('删除失败')
          } finally {
            this.invalidateNames()
          }
          let exists: boolean | undefined
          try {
            exists = await vault.adapter.exists(entry.path)
          } catch {
            // A failed probe cannot establish that it is safe to restore links.
          }
          const remaining = vault.getAbstractFileByPath(entry.path)
          if (exists && remaining === file && file.path === entry.path)
            throw failure ?? Error('词条未删除，请检查删除偏好或权限')
          if (exists !== false || remaining || failure || result === false) {
            // Never restore links to a missing, replaced or unverifiable target.
            undo.length = 0
            throw Error('删除状态异常，请核对词条文件和原文链接')
          }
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
  private pending = new Map<string, Pending>()
  private async checkParagraph(
    items: readonly Pending[], source: TFile, text: string, current: ReturnType<typeof plan>,
    guard: () => void,
  ) {
    const sections = this.app.metadataCache?.getFileCache(source)?.sections
    const rows = text.split(/\r?\n/)
    for (const a of items) {
      guard()
      const possible = rows.flatMap((line, index) => plain(line) === plain(a.line) ? [index] : [])
      const row = possible.includes(a.row) ? a.row : possible.length === 1 ? possible[0] : -1
      const nearby = possible.length ? possible : [a.row]
      if (row < 0 && !nearby.some(i => i >= 0 && i < rows.length &&
        paragraphEnd(rows, i, sections) === current.end)) continue
      if (row >= 0 && paragraphEnd(rows, row, sections) !== current.end) continue
      const path = this.targetPath(a.lemma)
      if (a.receipt && path !== a.receipt.target) continue
      const counts = linkCounts(text, path, a.id, a.word)
      if (counts.existing === 1 && counts.markers === 1) continue
      const entry = await this.read(path)
      guard()
      const context = entry?.contexts.find(c => c.id === a.id)
      if (!entry || !context || context.path !== source.path || context.word !== a.word ||
        (a.senseId && a.senseId !== context.senseId)) continue
      if (a.receipt && (a.receipt.entryId !== entry.entryId || a.receipt.version !== entry.version ||
        a.receipt.block !== context.block || a.receipt.senseId !== context.senseId)) continue
      requireOk(row >= 0, '前一条位置不唯一，请核对原文')
      const previous = plan(text, { ...a, row }, path, sections)
      requireOk(previous.end !== current.end || context.block === current.block,
        '请先补前一条「' + a.word + '」。从词篓补齐链接后再保存当前词。')
    }
  }
  targetPath(lemma: string) {
    return this.path(single(lemma).normalize('NFC'))
  }
  save(job: Job, requireExisting = false, options: SaveOptions = {}): Promise<Entry> {
    const snapshot: SaveOptions = { ...options, receipt: options.receipt && { ...options.receipt },
      pending: options.pending?.map(a => ({ ...a, receipt: a.receipt && { ...a.receipt } })) }
    const request = { ...job, extra: job.extra && { ...job.extra }, prior: job.prior && { ...job.prior } },
      folder = this.folder()
    const run = this.queue.then(async () => {
      let stage: Stage = 'beforeWrite'
      try {
        requireOk(folder === this.folder(), '词条目录已变化，请重新确认')
        const candidates = new Map((snapshot.pending ?? []).map(a => [a.id, a]))
        for (const a of this.pending.values()) candidates.set(a.id, a)
        snapshot.pending = [...candidates.values()].filter(a =>
          a.id !== request.id && a.folder === folder && a.path === request.path)
        const entry = await this.commit(request, requireExisting, snapshot, (value, receipt) => {
          stage = value
          if (value === 'targetVerified' && receipt && !request.update) {
            const { id, path, word, lemma, line, col, row, senseId } = request
            this.pending.set(id, { id, path, word, lemma, line, col, row, senseId, folder, receipt })
          }
        })
        this.pending.delete(request.id)
        return entry
      } catch (error) {
        throw new SaveFailure(stage, error)
      }
    })
    this.queue = run.catch(() => {})
    return run
  }
  private async commit(j: Job, requireExisting: boolean, options: SaveOptions, mark: (stage: Stage, receipt?: Receipt) => void) {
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
    const prepare = (text: string) =>
      plan(text, j, target, this.app.metadataCache?.getFileCache(source)?.sections)
    const original = await this.fetch(source)
    const initial = prepare(original)
    const linked = initial.next === original
    const receipt = options.receipt
    if (receipt) {
      requireOk(receipt.target === target, '原目标路径与当前词条不一致')
      requireOk(receipt.block === initial.block,
        '词条回链 ^' + receipt.block + ' 与原文块 ^' + initial.block + ' 不一致')
    }
    guard()
    const candidates = !linked && !requireExisting && !receipt ? options.pending : undefined
    if (candidates?.length) {
      await this.checkParagraph(candidates, source, original, initial, guard)
      guard()
    }
    const recheck = async () => {
      requireOk(await this.fetch(source) === original, shifted)
      guard()
    }
    if (candidates?.length) await recheck()
    const found = vault.getAbstractFileByPath(target)
    let file: TFile
    let expected: ReturnType<typeof expectedBinding>
    const transform = (old: string, exists: boolean) => {
      const before = exists ? parse(old, target) : null
      const next = addDateProperty(changeEntry(old, before, j, initial.block))
      expected = expectedBinding(target, before, j, initial.block)
      checkBinding(parse(next, target), expected)
      return next
    }
    let verifiedBody: string | undefined
    const both = () => {
      guard()
      requireOk(file.path === target && vault.getAbstractFileByPath(target) === file,
        '目标词条文件已变化')
      const editor = this.view(target)
      if (editor) requireOk(editor.file === file &&
        (verifiedBody === undefined || editor.editor.getValue() === verifiedBody),
        '目标词条编辑器已变化')
    }
    const resume = requireExisting || !!receipt || (linked && !j.update && !!options.prepare)
    const binding = () => ({
      target, version: expected.version, entryId: expected.entryId,
      block: expected.context.block, senseId: expected.context.senseId,
    })
    if (resume) {
      requireOk(found instanceof TFile, '待核对词条已删除或移动，请核对词条')
      file = found
      const sourceText = await this.readCurrent(source, both)
      requireOk(sourceText === original, shifted)
      const body = await this.readCurrent(file, both)
      const entry = parse(body, target)
      expected = this.verifySaved(body, entry, j, initial.block, receipt)
    } else if (!found) {
      guard()
      requireOk(!vault.getAbstractFileByPath(target), conflict)
      const content = transform('', false)
      options.prepare?.(binding())
      mark('targetUnknown')
      try { file = await vault.create(target, content) }
      finally { this.invalidateNames() }
    } else {
      requireOk(found instanceof TFile, conflict)
      file = found
      const before = await this.readCurrent(file, both)
      if (candidates?.length) await recheck()
      const content = transform(before, true)
      both()
      options.prepare?.(binding())
      await this.modify(file, both, body => {
        requireOk(body === before, '词条内容已变化，请重试')
        return content
      }, false, () => mark('targetUnknown'))
    }
    const verifyTarget = async () => {
      const body = await this.readCurrent(file, both)
      both()
      const entry = parse(body, target)
      checkBinding(entry, expected)
      changeEntry(body, entry, { ...j, update: false }, initial.block)
      verifiedBody = body
      return entry
    }
    await verifyTarget()
    both()
    mark('targetVerified', binding())
    if (!j.update && !(resume && linked)) {
      if (resume) requireOk(await this.readCurrent(source, both) === original, shifted)
      await this.modify(source, both, text => {
        if (resume) requireOk(text === original, shifted)
        const current = prepare(text)
        requireOk(current.block === initial.block, shifted)
        return current.next
      }, false, () => mark('sourceUnknown'))
    }
    mark('sourceUnknown')
    const text = await this.readCurrent(source, both)
    const current = prepare(text)
    requireOk(current.block === initial.block && current.next === text, shifted)
    const entry = await verifyTarget()
    both()
    const currentView = this.view(j.path)
    requireOk(!currentView || (currentView.file === source && currentView.editor.getValue() === text), shifted)
    return entry
  }
}
