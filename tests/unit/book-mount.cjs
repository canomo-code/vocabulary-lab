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
const mock = {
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
  scrolls = []
  top = 0
  get scrollTop() {
    return this.top
  }
  set scrollTop(v) {
    this.scrolls.push(v - this.top)
    this.top = v
  }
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
    const key = q.split('"')[1]
    if (!key) return null
    return (
      this.all.find((e) =>
        q.startsWith('[data-word')
          ? e.dataset.wordIndex === key
          : e.dataset.vlTarget === key || e.dataset.vlAliases?.split(' ').includes(key),
      ) || null
    )
  }
  get firstElementChild() {
    return this.children[0]
  }
  get childElementCount() {
    return this.children.length
  }
  get clientHeight() {
    return 500
  }
  offsetHeight = 20
  setCssStyles() {}
  empty() {
    this.children = []
  }
  getBoundingClientRect() {
    const height = this.children.length * 100
    const top = this.dataset.segment !== undefined ? -1000 : 100
    return { top, bottom: top + height, height }
  }
  insertBefore(el, next) {
    el.parentElement = this
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, el)
  }
  closest() {
    return null
  }
  addClasses() {}

  replaceChildren(...els) {
    this.children = els
    for (const el of els) el.parentElement = this
  }
  ownerDocument = { adoptNode: node => node }
  appendText() {}
  addClass(c) {
    if (c === 'vl-found') highlights.push(this)
  }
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
  constructor(cb) {
    this.cb = cb
  }
  observe() {
    this.watching = true
  }
  disconnect() {}
  unobserve() {
    this.watching = false
  }
}
global.createFragment = () => new El()
global.window = { clearTimeout() {}, setTimeout() {}, requestAnimationFrame: queueMicrotask }
const begin = '<!-- vl-index -->',
  end = '<!-- /vl-index -->'
const link = (w) => '- [[Words-Main/VOC-' + w + '|' + w + ']]'
const original = ['before', begin, link('bank'), link('heron'), end, 'after'].join('\n')
function setup(mode) {
  notices = []
  const entry = (w) =>
    new TFile(
      'Words-Main/VOC-' + w + '.md',
      require('../fixtures/entries.json')[w],
    )
  const mid = entry('pandemic')
  const a = entry('bank'),
    b = entry('heron'),
    note = new TFile('Reading/00_Vocabulary.md', original)
  let folder = Object.assign(new TFolder(), { path: 'Words-Main', children: [a, mid, b] })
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
    mid,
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
    openedFiles: [],
    linkOpens: 0,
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
      const gate = x.readGate?.(f,n)
      if (gate) await gate
      if (mode === 'far' && f === x.mid && n === 3) throw Error('render')
      if (f === x.mid && n === 2 && mode !== 'normal' && mode !== 'far') throw Error('first body')
      if (f === x.mid && n >= 4) {
        if (x.fail) throw Error('again')
        await x.wait
      }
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
    async create() { x.creates++ },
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
      openLinkText: (p) => { x.linkOpens++; x.opened = p },
      getLeaf: () => ({ openFile: async file => { x.opened = file.path; x.openedFiles.push(file) } }),
      on() {},
      onLayoutReady() {},
      getLeavesOfType: () => leaves,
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
    appearance: {
      look: { style: 'plain' },
      apply() {},
      occurrence: async () => -1,
      managed: (p) => x.allowed !== false && p.startsWith(l.cfg.folder + '/VOC-'),
    },
    flow: {
      editButton() {},
      store: new Store(
        app,
        () => true,
        () => folder.path,
      ),
    },
  }
  const book = new Book(l)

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

let highlights = []
const tick = () => new Promise((r) => setImmediate(r))
async function start(mode) {
  highlights = []
  const x = setup(mode)
  if (mode === 'far') {
    const sample = fs
      .readFileSync(root + '/docs/词条存储规范.md', 'utf8')
      .split('\x60\x60\x60markdown')[1]
      .split('\x60\x60\x60')[0]
      .trim()
    x.folder.children = Array.from({ length: 37 }, (_, i) => {
      const name = 'willow' + String(i).padStart(2, '0')
      let body = sample
        .replaceAll('willow', name)
        .replaceAll('a123', 'abc' + i)
        .replace('常用搭配', '音标')
        .replace('weeping ' + name, 'sound' + name)
      if (i === 29)
        body += '\n\n' + body.slice(body.indexOf('<!-- voc-sense')).replaceAll('abc29', 'def29')
      return new TFile('Words-Main/VOC-' + name + '.md', body)
    })
    x.mid = x.folder.children[29]
  }
  await x.scan()
  let r = x.page().root
  x.articles = () => r.all.filter((e) => e.tag === 'article')
  x.select = async (q = '大流行') => {
    r = x.page().root
    const input = r.all.find((e) => e.tag === 'input')
    r.all.find((e) => e.tag === 'select').value = 'all'
    input.value = q
    input.oninput()
    await tick()
    const hit = r.all.filter((e) => e.cls === 'vl-match').at(mode === 'far' ? -1 : 0)
    assert.ok(hit, q)
    hit.onclick()
    await tick()
  }
  return x
}
async function run() {
  for (const mode of ['normal', 'missing']) {
    const x = await start(mode),
      before = x.articles()
    assert.equal(before.length, mode === 'normal' ? 3 : 2)
    await x.select()
    const after = x.articles()
    console.log(
      'D4.1',
      mode,
      x.reads.get(x.mid),
      after.map((e) => e.dataset.wordIndex),
      highlights.length,
      notices,
    )
    assert.deepEqual(
      after.map((e) => e.dataset.wordIndex),
      ['0', '1', '2'],
    )
    assert.equal(after[0], before[0])
    assert.equal(after[2], before.at(-1))
    assert.equal(x.reads.get(x.mid), mode === 'normal' ? 2 : 4)
    assert.equal(highlights.length, 1)
    assert.equal(highlights[0].textContent, '大流行')
  }
  for (const action of ['same', 'other', 'modify', 'recycle', 'close']) {
    const x = await start('missing')
    const page = x.page(),
      box = x.articles()[0].parentElement
    let release
    x.wait = new Promise((r) => (release = r))
    await x.select()
    assert.equal(x.reads.get(x.mid), 4)
    if (action === 'same') await x.select()
    if (action === 'other') await x.select('bank')
    if (action === 'recycle')
      page.window.cb([{ target: box, isIntersecting: false, boundingClientRect: { height: 200 } }])
    if (action === 'close') x.book.close(x.view)
    if (action === 'modify') {
      x.mid.text = x.mid.text
        .replaceAll('2782122fb3d188247c44', 'abcdef123456')
        .replaceAll('大流行', '新义项')
      x.events.modify(x.mid)
    }
    release()
    await tick()
    await tick()
    assert.equal(highlights.length, ['same', 'other'].includes(action) ? 1 : 0)
    assert.equal(box.children.length, action === 'same' ? 3 : action === 'recycle' ? 0 : 2)
    if (action === 'same' || action === 'other') assert.equal(x.reads.get(x.mid), 4)
    if (action === 'other') assert.equal(highlights[0], box.children[0])
    assert.equal(notices.length, 0)
    if (action === 'modify') {
      await x.scan()
      await x.select('新义项')
      assert.equal(highlights.at(-1).dataset.vlTarget, 'zh-abcdef123456')
    }
    console.log('D4.2/3', action, box.children.length, highlights.length)
  }
  for (const fail of [false, true]) {
    const x = await start('far')
    x.fail = fail
    const page = x.page()
    assert.equal(page.files.length, 37)
    await x.select('soundwillow29')
    assert.equal(x.reads.get(x.mid), 4)
    assert.equal(page.observer.watching, true)
    if (fail) {
      assert.equal(highlights.length, 0)
      const message = notices.at(-1)
      assert.ok(message.all.some((e) => e.textContent === '无法读取或解析'))
      message.all.find((e) => e.textContent === '打开原笔记').onclick()
      assert.equal(x.opened, x.mid.path)
    } else {
      assert.equal(highlights.length, 1)
      assert.ok(highlights[0].dataset.vlAliases.includes('extra-def29-0'))
      assert.equal(page.chunks.at(-1).height, 1000)
      assert.equal(page.root.scrolls.filter((v) => v === 100).length, 1)
    }
    console.log('D4.4', fail, x.reads.get(x.mid), page.root.scrolls, highlights.length)
  }
}
async function f6() {
  const rows = x => x.page().root.all.filter(e => e.cls === 'vl-book-failure')
  const row = (x, file) => rows(x).find(e => e.dataset.path === file.path)
  const action = (x, file, cls) => row(x, file)?.all.find(e => e.cls === cls)
  const text = r => r.all.map(e => e.textContent).join(' ')
  const failures = []
  const check = async (name, fn) => {
    try { await fn() } catch (error) { failures.push(name); console.error(name, error.message) }
  }
  const normal = await start('normal')
  console.log('F6.2-body-control', normal.articles().length, normal.reads.get(normal.mid), rows(normal).length, normal.writes)
  assert.deepEqual([normal.articles().length, normal.reads.get(normal.mid), rows(normal).length, normal.writes], [3, 2, 0, 0])
  await check('F6.2-body-retry', async () => {
    const x = await start('missing'), page = x.page(), before = x.articles()
    const counts = [x.a, x.mid, x.b].map(f => x.reads.get(f))
    console.log('F6.2-body-before', counts, before.length, rows(x).length)
    assert.equal(rows(x).length, 1)
    assert.match(text(row(x,x.mid)), /暂不可读/)
    await action(x,x.mid,'vl-book-retry').onclick()
    await tick()
    const after = x.articles()
    const deltas = [x.a, x.mid, x.b].map((f,i) => x.reads.get(f)-counts[i])
    console.log('F6.2-body-after', deltas, after.map(e => e.dataset.wordIndex), rows(x).length, x.writes)
    assert.deepEqual(deltas,[0,1,0])
    assert.equal(rows(x).length,0)
    assert.equal(x.page(), page)
    assert.equal(after[0], before[0])
    assert.equal(after[2], before[1])
    assert.deepEqual(after.map(e => e.dataset.wordIndex), ['0','1','2'])
    assert.equal(x.writes + x.creates + x.linkOpens, 0)
  })
  await check('F6.2-body-format-open', async () => {
    const x = setup('normal')
    x.mid.text = x.mid.text.replace('<!-- /voc-sense', '<!-- /invalid-sense')
    x.readError = (f,n) => f === x.b && n === 2 ? Object.assign(Error('denied'), { code:'EPERM' }) : undefined
    await x.scan()
    console.log('F6.2-body-distinction-before', rows(x).length, x.reads.get(x.mid), x.reads.get(x.b))
    assert.equal(rows(x).length, 2)
    assert.match(text(row(x,x.mid)), /格式异常/)
    assert.match(text(row(x,x.b)), /无权限/)
    await action(x,x.mid,'vl-book-open-failed').onclick()
    assert.deepEqual(x.openedFiles,[x.mid])
    x.allowed = false
    await action(x,x.b,'vl-book-open-failed').onclick()
    assert.deepEqual(x.openedFiles,[x.mid])
    assert.ok(notices.some(t => typeof t === 'string' && t.includes('无权限')))
    x.allowed = true
    x.folder.children.splice(x.folder.children.indexOf(x.mid),1)
    await action(x,x.mid,'vl-book-open-failed').onclick()
    assert.deepEqual(x.openedFiles,[x.mid])
    assert.ok(notices.some(t => typeof t === 'string' && /不存在|已变化/.test(t)))
    x.folder.children.push(new TFile(x.mid.path,x.mid.text))
    await action(x,x.mid,'vl-book-open-failed').onclick()
    assert.deepEqual(x.openedFiles,[x.mid])
    assert.equal(x.writes + x.creates + x.linkOpens, 0)
    console.log('F6.2-body-open-after', x.openedFiles.length, x.linkOpens,x.creates,x.writes)
  })
  await check('F6.2-body-index-retry', async () => {
    const x = await start('missing'), before = x.articles()
    x.readError = (f,n) => f === x.mid && n === 3 ? Error('index') : undefined
    const input = x.page().root.all.find(e => e.tag === 'input')
    x.page().root.all.find(e => e.tag === 'select').value = 'zh'
    input.value = '大流行'
    input.oninput()
    await tick()
    assert.equal(rows(x).length,1)
    assert.match(text(row(x,x.mid)), /正文.*搜索索引/)
    const counts = [x.a,x.mid,x.b].map(f=>x.reads.get(f))
    assert.deepEqual(counts,[2,3,2])
    await action(x,x.mid,'vl-book-retry').onclick()
    await tick()
    assert.deepEqual([x.a,x.mid,x.b].map((f,i)=>x.reads.get(f)-counts[i]), [0,1,0])
    assert.equal(rows(x).length,0)
    assert.equal(input.value,'大流行')
    assert.equal(x.page().root.all.filter(e=>e.cls==='vl-match').length,1)
    assert.equal(x.articles()[0],before[0])
    assert.equal(x.articles()[2],before[1])
    console.log('F6.2-body-index-retry',[x.reads.get(x.a),x.reads.get(x.mid),x.reads.get(x.b)],rows(x).length)
  })
  for (const change of ['replace','forbidden','close']) await check('F6.2-stale-'+change, async () => {
    const x = await start('missing'), page=x.page(), before=x.articles()
    let release, entered=0
    const gate = new Promise(resolve=>release=resolve)
    x.readGate = (file,n) => {
      if (file===x.mid && n===3) { entered++; return gate }
    }
    const work=action(x,x.mid,'vl-book-retry').onclick()
    assert.equal(entered,1)
    if(change==='replace') x.folder.children[1]=new TFile(x.mid.path,x.mid.text)
    if(change==='forbidden') x.allowed=false
    if(change==='close') x.book.close(x.view)
    release()
    await work
    await tick()
    assert.equal(x.articles().length,before.length)
    assert.equal(x.articles()[0],before[0])
    assert.equal(x.book.parsed.has(x.mid),false)
    assert.equal(x.writes+x.creates+x.linkOpens+x.openedFiles.length,0)
    if(change==='replace') assert.match(text(row(x,x.mid)),/不存在|已变化/)
    if(change==='forbidden') assert.match(text(row(x,x.mid)),/无权限/)
    if(change==='close') assert.notEqual(x.page(),page)
    console.log('F6.2-stale',change,entered,x.articles().length,x.book.parsed.has(x.mid))
  })
  assert.deepEqual(failures, [])
}
(process.argv.includes('--f6') ? f6() : run().then(f6)).catch((e) => {
  console.error(e)
  process.exitCode = 1
})
