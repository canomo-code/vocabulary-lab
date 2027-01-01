const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  ts = require('typescript')
const { root } = require('../../scripts/paths.cjs')
class TFile {
  constructor(path, text) {
    Object.assign(this, {
      path,
      text,
      name: path.split('/').pop(),
      stat: { mtime: 1, size: text.length },
    })
    this.basename = this.name.slice(0, -3)
  }
}
class TFolder {}
class MarkdownView {}
let notices = []
let dialogs, choice, beforeChoice
const mock = {
  Modal: class {
    contentEl = new El()
    setTitle() {}
    open() {
      dialogs.push(this.contentEl.all.map((e) => e.textContent))
      beforeChoice?.()
      if (choice === 'close') this.close()
      else this.contentEl.all.find((e) => e.textContent === choice).onclick()
    }
    close() {
      this.onClose()
    }
  },
  TFile,
  TFolder,
  MarkdownView,
  Platform: {},
  setIcon() {},
  Notice: class {
    constructor(t) {
      notices.push(t)
    }
  },
}
const mods = {}
function load(name) {
  if (mods[name]) return mods[name]
  const mod = (mods[name] = {})
  Function(
    'exports',
    'require',
    ts.transpile(fs.readFileSync(root + '/src/' + name + '.ts', 'utf8'), {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    }),
  )(mod, (id) => (id === 'obsidian' ? mock : load(id.slice(2))))
  return mod
}
const { Book } = load('book'),
  { Store } = load('store')
class El {
  children = []
  dataset = {}
  style = { removeProperty() {} }
  scrollTop = 0
  createEl(tag, opt = {}) {
    const el = new El()
    this.children.push(el)
    Object.assign(el, { parentElement: this, tag, textContent: opt.text, cls: opt.cls || opt })
    return el
  }
  createDiv(opt) {
    return this.createEl('div', opt)
  }
  createSpan(opt) {
    return this.createEl('span', opt)
  }
  get lastElementChild() {
    return this.children.at(-1)
  }
  get all() {
    return [this, ...this.children.flatMap((e) => e.all)]
  }
  setText(t) {
    this.textContent = t
  }
  querySelectorAll() {
    return []
  }
  querySelector(q) {
    if (q.startsWith('[data-word-index='))
      return this.all.find(e => e.dataset.wordIndex === q.split('"')[1]) ?? null
    return null
  }
  replaceChildren(...els) {
    this.children = els
    for (const el of els) el.parentElement = this
  }
  get firstElementChild() { return this.children[0] }
  getBoundingClientRect() { return { top: 0, bottom: 0, height: this.children.length * 100 } }
  insertBefore(el, next) {
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, el)
    el.parentElement = this
  }
  ownerDocument = { adoptNode: node => node }
  appendText() {}
  addClass() {}
  append() {}
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(e => e !== this)
    this.parentElement = null
  }
  removeClass() {}
  toggleClass() {}
  addEventListener() {}
  setAttribute() {}
}
global.createDiv = () => new El()
global.IntersectionObserver = class {
  observe() {}
  disconnect() {}
  unobserve() {}
}
global.createFragment = () => new El()
global.window = { clearTimeout() {}, setTimeout() {} }
const begin = '<!-- vl-index -->',
  end = '<!-- /vl-index -->'
const link = (w) => '- [[Words-Main/VOC-' + w + '|' + w + ']]'
const original = ['before', begin, link('bank'), link('heron'), end, 'after'].join('\n')
function setup(mode) {
  dialogs = []
  choice = '取消'
  beforeChoice = null
  notices = []
  const entry = (w) =>
    new TFile(
      'Words-Main/VOC-' + w + '.md',
      require('../fixtures/entries.json')[w],
    )
  const a = entry('bank'),
    b = entry('heron'),
    note = new TFile('Reading/00_Vocabulary.md', original)
  let folder = Object.assign(new TFolder(), { path: 'Words-Main', children: [a, b] })
  const view = Object.assign(new MarkdownView(), {
    file: note,
    getMode: () => 'preview',
    contentEl: new El(),
    containerEl: new El(),
  })
  const leaves = [{ view }],
    events = {},
    commands = {},
    reads = new Map()
  const x = {
    swap: (f) => (folder = x.folder = f),
    a,
    b,
    folder,
    note,
    leaves,
    view,
    events,
    commands,
    reads,
    writes: 0,
    attempts: 0,
    doc: note,
    linkOpens: 0,
    openedFiles: [],
    creates: 0,
  }
  const vault = {
    on: (k, f) => (events[k] = f),
    getAbstractFileByPath: (p) => [x.doc, folder, ...folder.children].find((f) => f.path === p),
    async cachedRead(f) {
      const n = (reads.get(f) || 0) + 1
      reads.set(f, n)
      const error = x.readError?.(f, n)
      if (error) throw error
      if (
        mode === 'all' ||
        (f === b && ((mode === 'first' && n === 1) || (mode === 'body' && n > 1)))
      )
        throw Error('read')
      if (f === b && n === 1) await x.wait
      return f.text
    },
    async read(f) {
      return f.text
    },
    async create() {
      x.creates++
    },
    async process(f, fn) {
      x.attempts++
      x.inject?.()
      f.text = fn(f.text)
      x.writes++
    },
  }
  const app = {
    vault,
    workspace: {
      on() {}, onLayoutReady() {}, getLeavesOfType: () => leaves,
      openLinkText: () => x.linkOpens++,
      getLeaf: () => ({ openFile: async file => x.openedFiles.push(file) }),
    },
    loadLocalStorage: () => x.cache,
    saveLocalStorage: (k, v) => (x.cache = v),
  }
  const l = {
    app,
    enabled: true,
    cfg: { folder: folder.path, sources: ['Reading'] },
    dir: () => true,
    current: () => view,
    hasSource: () => true,
    register() {},
    registerEvent() {},
    addCommand: (c) => (commands[c.id] = c.checkCallback),
    addRibbonIcon: () => ({}),
    appearance: { managed: (p) => x.allowed !== false && p.startsWith(l.cfg.folder + '/VOC-') },
    flow: {
      store: new Store(
        app,
        () => true,
        () => folder.path,
      ),
    },
  }
  const book = new Book(l)
  book.article = (frag) => frag.createEl('article')
  const loadPage = book.load.bind(book)
  book.load = (v, p) => (x.done = loadPage(v, p))
  Object.assign(x, {
    book,
    l,
    scan: () => {
      book.sync()
      return x.done
    },
    page: () => book.pages.get(view),
    write: () => book.writeIndex(view, x.page()),
    can: () => commands['write-book-index'](true),
    texts: () =>
      x
        .page()
        .root.all.map((e) => e.textContent)
        .join(' '),
  })
  return x
}
function samples() {
  return Array.from({ length: 40 }, (_, i) =>
    load('entry-format').changeEntry(
      '',
      null,
      {
        id: 'f1x' + i,
        lemma: 'test' + i,
        word: 'test' + i,
        path: 'Reading/F1.md',
        sentence: 'test',
        meaning: 'test',
        pos: 'noun',
        en: 'test',
        zh: 'test',
        extra: {},
        stamp: '',
        phrase: '',
      },
      'block' + i,
    ),
  )
}
module.exports = samples
async function f6() {
  const rows = x => x.page().root.all.filter(e => e.cls === 'vl-book-failure')
  const retry = (x, file) => rows(x).find(e => e.dataset.path === file.path)
    ?.all.find(e => e.cls === 'vl-book-retry')
  const failures = []
  const check = async (name, fn) => {
    try { await fn() } catch (error) { failures.push(name); console.error(name, error.message) }
  }
  const normal = setup()
  await normal.scan()
  console.log('F6.2-head-control', normal.page().files.length, normal.reads.get(normal.a), normal.reads.get(normal.b), rows(normal).length, normal.writes)
  assert.deepEqual([normal.page().files.length, normal.reads.get(normal.a), normal.reads.get(normal.b), rows(normal).length, normal.writes], [2, 2, 2, 0, 0])
  await check('F6.2-head-retry', async () => {
    const x = setup('first')
    await x.scan()
    const page = x.page(), first = page.root.all.find(e => e.tag === 'article')
    const before = [x.reads.get(x.a), x.reads.get(x.b)]
    assert.equal(x.can(), false)
    console.log('F6.2-head-before', before, rows(x).length, x.can(), page.files.length)
    assert.equal(rows(x).length, 1)
    assert.match(rows(x)[0].all.map(e => e.textContent).join(' '), /暂不可读/)
    assert.ok(retry(x, x.b))
    await retry(x, x.b).onclick()
    await new Promise(resolve => setImmediate(resolve))
    console.log('F6.2-head-after', [x.reads.get(x.a)-before[0], x.reads.get(x.b)-before[1]], rows(x).length, x.can(), page.files.length)
    assert.equal(x.page(), page)
    assert.equal(page.root.all.find(e => e.tag === 'article'), first)
    assert.deepEqual([x.reads.get(x.a)-before[0], x.reads.get(x.b)-before[1]], [0, 1])
    assert.equal(rows(x).length, 0)
    assert.deepEqual(page.files, [x.a, x.b])
    assert.equal(x.can(), true)
    assert.equal(x.writes + x.creates + x.linkOpens, 0)
  })
  await check('F6.2-head-distinction', async () => {
    const x = setup()
    x.a.text = 'bad'
    x.readError = (f) => f === x.b ? Object.assign(Error('access denied'), { code: 'EACCES' }) : undefined
    await x.scan()
    console.log('F6.2-head-distinction-before', rows(x).length, x.can(), x.page().files.length)
    assert.equal(rows(x).length, 2)
    assert.match(rows(x).find(e => e.dataset.path === x.a.path).all.map(e => e.textContent).join(' '), /格式异常/)
    assert.match(rows(x).find(e => e.dataset.path === x.b.path).all.map(e => e.textContent).join(' '), /无权限/)
    assert.equal(x.can(), false)
    x.readError = undefined
    await retry(x, x.b).onclick()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual([x.reads.get(x.a), x.reads.get(x.b)], [1, 2])
    assert.equal(rows(x).length, 1)
    assert.deepEqual(x.page().files, [x.b])
    assert.equal(x.can(), true)
    assert.equal(x.writes + x.creates + x.linkOpens, 0)
    console.log('F6.2-head-distinction-after', [x.reads.get(x.a), x.reads.get(x.b)], rows(x).length, x.can())
  })
  await check('F6.2-head-insert-before', async () => {
    const x = setup()
    x.readError = (f, n) => f === x.a && n === 1 ? Error('first') : undefined
    await x.scan()
    const page = x.page(), first = page.root.all.find(e => e.tag === 'article')
    const input = page.root.all.find(e => e.tag === 'input')
    page.root.all.find(e => e.tag === 'select').value = 'word'
    input.value = 'heron'
    input.oninput()
    const find = () => page.root.all.filter(e => e.cls === 'vl-match')
    assert.equal(find().length, 1)
    assert.equal(first.dataset.wordIndex, '0')
    await retry(x, x.a).onclick()
    assert.deepEqual(page.files, [x.a, x.b])
    assert.deepEqual(page.root.all.filter(e => e.tag === 'article').map(e=>e.dataset.wordIndex), ['0','1'])
    assert.equal(page.root.all.filter(e => e.tag === 'article')[1], first)
    assert.equal(x.page(), page)
    assert.deepEqual([x.reads.get(x.a), x.reads.get(x.b)], [2,2])
    assert.equal(rows(x).length,0)
    assert.equal(input.value,'heron')
    assert.equal(find().length,1)
    console.log('F6.2-head-insert-before', [x.reads.get(x.a), x.reads.get(x.b)], first.dataset.wordIndex, find().length, rows(x).length)
  })
  assert.deepEqual(failures, [])
}
async function run() {
  const observers = new Set()
  const originalObserver = global.IntersectionObserver
  global.IntersectionObserver = class extends originalObserver {
    observe() {
      observers.add(this)
    }
    disconnect() {
      observers.delete(this)
    }
  }
  try {
    for (let round = 0; round < 10; round++) {
      const x1 = setup()
      const rows = await require('./f1-scans.cjs')({
        book: x1.book,
        file: x1.a,
        folder: x1.folder,
        note: x1.note,
        el: global.createDiv,
        bodies: samples(),
      })
      if (!round) console.log('F1', JSON.stringify(rows))
      assert.deepEqual(
        rows.map((r) => r.heads),
        [40, 80, 80, 56],
      )
      assert.deepEqual(
        rows.map((r) => r.bodies),
        [3, 3, 6, 3],
      )
      assert.deepEqual(
        rows.map((r) => r.saves),
        [1, 2, 2, 1],
      )
      assert.deepEqual(
        rows.map((r) => r.peak),
        [16, 32, 32, 32],
      )

      assert.equal(observers.size, 0)
      assert.ok(rows.every((row) => !row.livePages && !row.pending))
    }
    console.log('F1 10 cycles: observers, live pages and pending reads 0')
  } finally {
    global.IntersectionObserver = originalObserver
  }
  const assertions = []
  for (const mode of ['normal', 'first', 'source']) {
    const x = setup(mode)
    await x.scan()
    if (mode === 'first') assert.ok(await x.l.flow.store.read(x.b.path))
    if (mode === 'source')
      x.inject = () =>
        x.leaves.push({
          view: Object.assign(new MarkdownView(), { file: x.note, getMode: () => 'source' }),
        })
    await x.write()
    console.log(mode, x.writes, x.page().files.length, x.note.text === original)
    assertions.push([x.writes, mode === 'normal' ? 1 : 0])
  }
  for (const [a, b] of assertions) assert.equal(a, b)
  {
    const x = setup('first')
    await x.scan()
    assert.ok(await x.l.flow.store.read(x.b.path))
    assert.match(x.texts(), /未确认 1/)
    const find = (tag) => x.page().root.all.find((e) => e.tag === tag)
    const input = find('input')
    find('select').value = 'word'
    input.value = 'bank'
    input.oninput()
    assert.ok(x.page().root.all.some((e) => e.cls === 'vl-match'))
    assert.equal(x.can(), false)
    await x.write()
    assert.equal(x.note.text, original)
    assert.equal(x.attempts, 0)
    await x.page()
      .root.all.find((e) => e.textContent === '重试整理')
      .onclick()
    await x.scan()
    assert.equal(x.can(), true)
    await x.write()
    assert.equal(x.writes, 1)
    assert.equal(x.note.text, original)
    console.log('D1.1 search 1, unknown 1 -> 0, writes 0 -> 1, links 2')
  }
  for (const mode of ['all', 'empty']) {
    const x = setup(mode)
    if (mode === 'empty') x.folder.children = []
    await x.scan()
    await x.write()
    assert.equal(x.writes, 0)
    assert.equal(x.can(), false)
    assert.equal(/还没有/.test(x.texts()), mode === 'empty')
    if (mode === 'all') assert.match(x.texts(), /未确认 2.*重试整理/)
    console.log('D1.2', mode, x.writes)
  }
  for (const mode of ['rename', 'folder', 'replace']) {
    const x = setup()
    let release
    x.wait = new Promise((r) => (release = r))
    const job = x.scan(),
      old = x.page()
    assert.equal(x.reads.get(x.b), 1)
    const b = x.b
    if (mode === 'rename') b.path = 'Words-Main/VOC-new.md'
    if (mode === 'folder') {
      x.l.cfg.folder = 'Other'
      x.swap(
        Object.assign(new TFolder(), {
          path: 'Other',
          children: [new TFile('Other/VOC-heron.md', b.text)],
        }),
      )
    }
    if (mode === 'replace')
      x.folder.children[1] = new TFile(b.path, b.text.replace('2026-', '2025-'))
    release()
    await job
    assert.notEqual(x.page(), old)
    await x.book.writeIndex(x.view, old)
    assert.equal(x.writes, 0)
    await x.scan()
    assert.deepEqual(
      x.page().files,
      mode === 'replace' ? [...x.folder.children].reverse() : x.folder.children,
    )
    console.log('D1.3', mode, 0, x.page().files.length)
  }
  for (const mode of ['source', 'note', 'add', 'time']) {
    const x = setup()
    await x.scan()
    x.inject = () => {
      x.note.text += ' latest'
      if (mode === 'source')
        x.leaves.push({
          view: Object.assign(new MarkdownView(), { file: x.note, getMode: () => 'source' }),
        })
      if (mode === 'note') x.doc = new TFile(x.note.path, x.note.text)
      if (mode === 'add') x.folder.children.push(new TFile('Words-Main/VOC-new.md', x.a.text))
      if (mode === 'time') {
        x.b.text = x.b.text.replace('2026-', '2025-')
        x.b.stat.mtime++
      }
    }
    await x.write()
    assert.equal(x.attempts, 1)
    assert.equal(x.writes, 0)
    assert.equal(x.doc.text, original + ' latest')
    assert.ok(!notices.some((t) => t.includes('已更新')))
    console.log('D1.4', mode, x.attempts, x.writes)
  }
  for (const mode of ['bad', 'body', 'delete']) {
    const x = setup(mode)
    if (mode === 'bad') x.b.text = 'bad'
    if (mode === 'delete') {
      await x.scan()
      x.folder.children.pop()
      x.events.delete(x.b)
      choice = '确认更新'
    }
    await x.scan()
    await x.write()
    if (mode === 'bad') {
      assert.match(x.texts(), /格式异常.*heron/)
      assert.ok(x.texts().includes(link('heron')))
      assert.equal(x.writes, 0)
    } else assert.equal(x.writes, 1)
    if (mode === 'body') {
      assert.equal(x.reads.get(x.b), 2)
      assert.equal(x.book.parsed.has(x.b), false)
    }
    assert.equal(
      x.note.text,
      mode === 'delete' ? original.replace(link('heron') + '\n', '') : original,
    )
    console.log('D1.5', mode, x.writes, x.note.text.split('[[').length - 1)
  }
  const extra = original.replace(end, '- [[Handwritten]]\n' + link('bank') + '\n' + end)
  for (const action of ['取消', 'close', '确认更新']) {
    const x = setup()
    await x.scan()
    x.note.text = extra
    choice = action
    await x.write()
    console.log('D2.2', action, dialogs.length, x.writes, x.note.text === extra)
    assert.equal(dialogs.length, 1)
    assert.ok(dialogs[0].includes('- [[Handwritten]]'))
    assert.ok(dialogs[0].includes(link('bank')))
    assert.equal(x.writes, action === '确认更新' ? 1 : 0)
    assert.equal(x.note.text, action === '确认更新' ? original : extra)
  }
  for (const eol of ['\n', '\r\n'])
    for (const mode of ['append', 'add', 'order', 'same']) {
      const x = setup()
      await x.scan()
      const text =
        mode === 'append'
          ? 'before\nafter'
          : mode === 'add'
            ? original.replace(link('heron') + '\n', '')
            : mode === 'order'
              ? original.replace(
                  link('bank') + '\n' + link('heron'),
                  link('heron') + '\n' + link('bank'),
                )
              : original
      x.note.text = text.replaceAll('\n', eol)
      await x.write()
      assert.equal(x.writes, 1)
      assert.equal(dialogs.length, 0)
      assert.equal(
        x.note.text,
        (mode === 'append' ? text + '\n\n' + original.slice(7, -5) : original).replaceAll(
          '\n',
          eol,
        ),
      )
      console.log('D2.1', mode, eol.length, dialogs.length)
    }
  for (const mode of ['inside', 'outside', 'source', 'silent']) {
    const x = setup()
    await x.scan()
    choice = '确认更新'
    x.note.text = mode === 'silent' ? original : extra
    beforeChoice = () => {
      if (mode === 'inside') x.note.text = extra.replace('Handwritten', 'HandwritteN')
      if (mode === 'outside') x.note.text += ' latest'
      if (mode === 'source')
        x.leaves.push({
          view: Object.assign(new MarkdownView(), { file: x.note, getMode: () => 'source' }),
        })
    }
    if (mode === 'silent') x.inject = () => (x.note.text = extra)
    await x.write()
    assert.equal(x.writes, mode === 'outside' ? 1 : 0)
    assert.equal(
      x.note.text,
      mode === 'outside'
        ? original + ' latest'
        : mode === 'inside'
          ? extra.replace('Handwritten', 'HandwritteN')
          : extra,
    )
    console.log('D2.3', mode, x.writes)
  }
  for (const text of [
    original.replace(end, ''),
    end + begin,
    original + begin,
    original.replace(end, 'manual\n' + end),
  ]) {
    const x = setup()
    await x.scan()
    x.note.text = text
    await x.write()
    assert.equal(x.attempts, 0)
    assert.equal(x.note.text, text)
    assert.equal(dialogs.length, 0)
    assert.match(notices[0], /停止更新/)
    console.log('D2.4', x.writes)
  }
  for (const [a, b] of assertions) assert.equal(a, b)
}
if (require.main === module)
  (process.argv.includes('--f6') ? f6() : run().then(f6)).catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
