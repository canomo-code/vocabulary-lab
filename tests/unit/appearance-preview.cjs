const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  ts = require('typescript')
const { root } = require('../../scripts/paths.cjs')
class MarkdownView {}
class TFile {
  constructor(path) {
    this.path = path
  }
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
  )(mod, (id) =>
    id === 'obsidian'
      ? { MarkdownView, TFile }
      : id === './appearance-import'
        ? {}
        : load(id.slice(2)),
  )
  return mod
}
const { Appearance } = load('appearance')
let observers = 0,
  marks = 0
const timers = new Set()
global.window = {
  setTimeout(f) {
    timers.add(f)
    return f
  },
  clearTimeout(f) {
    timers.delete(f)
  },
}
global.MutationObserver = class {
  observe() {
    observers++
  }
  disconnect() {
    observers--
  }
}
global.createEl = () => ({})
function preview() {
  const r = {
    buttons: [],
    children: [],
    dataset: {},
    style: { getPropertyValue() {}, removeProperty() {} },
    isConnected: true,
    addClass() {
      this.active = true
    },
    removeClass() {
      this.active = false
    },
    hasClass() {
      return this.active
    },
    toggleClass() {},
    querySelectorAll(q) {
      return q === '.vl-placed'
        ? this.buttons.map((b) => ({
            remove: () => this.buttons.splice(this.buttons.indexOf(b), 1),
          }))
        : []
    },
    querySelector(q) {
      return q === '.el-h1 > h1' ? this : null
    },
  }
  return r
}
function deferred() {
  let release, reject
  const job = new Promise((a, b) => {
    release = a
    reject = b
  })
  return { job, release, reject }
}
const path = 'Words-Main/VOC-bank.md'
const entry = (id, p = path) => ({
  path: p,
  senses: [{ id }],
  contexts: [{ sentence: 'bank bank', word: 'bank', path: 'Reading/A.md', block: 'abc' }],
})
function setup() {
  const file = new TFile(path),
    events = {},
    x = { file, files: [file], leaves: [], reads: 0, source: () => entry('old') }
  x.add = (f) => {
    const view = Object.assign(new MarkdownView(), {
      file: f,
      root: preview(),
      mode: 'preview',
      getMode() {
        return this.mode
      },
      contentEl: { querySelector: () => view.root },
    })
    x.leaves.push({ view })
    return view
  }
  x.v = x.add(file)
  const l = {
    enabled: true,
    cfg: { folder: 'Words-Main' },
    hasSource: () => true,
    registerEvent() {},
    registerMarkdownPostProcessor() {},
    register: (f) => (x.unload = f),
    app: {
      loadLocalStorage() {},
      workspace: { on() {}, getLeavesOfType: () => x.leaves },
      vault: {
        on: (k, f) => (events[k] = f),
        getAbstractFileByPath: (p) => x.files.find((f) => f.path === p),
      },
    },
    flow: {
      store: {
        async read(p, c) {
          assert.equal(c, true)
          x.reads++
          return x.source(p)
        },
      },
      editButton: (host, e) => host.buttons.push(e.senses[0].id),
    },
  }
  x.a = new Appearance(l)
  x.events = events
  x.draw = () => x.a.draw()
  x.end = () => {
    x.unload()
    assert.equal(observers, 0)
    assert.equal(timers.size, 0)
  }
  return x
}
async function run() {
  const x = setup()
  await x.draw()
  await x.draw()
  assert.equal(x.reads, 1)
  assert.deepEqual(x.v.root.buttons, ['old'])
  x.leaves = []
  await x.draw()
  x.events.delete?.(x.file)
  x.files = [new TFile(path)]
  x.source = () => entry('new')
  const v = x.add(x.files[0])
  await x.draw()
  console.log('D5.1', x.reads, v.root.buttons)
  assert.equal(x.reads, 2)
  assert.deepEqual(v.root.buttons, ['new'])
  x.end()
  {
    const y = setup()
    await y.draw()
    y.file.path = 'Words-Main/VOC-other.md'
    y.events.rename(y.file, path)
    y.file.path = path
    y.events.rename(y.file, 'Words-Main/VOC-other.md')
    y.source = () => entry('returned')
    await y.draw()
    assert.equal(y.reads, 2)
    assert.deepEqual(y.v.root.buttons, ['returned'])
    y.end()
    console.log('D5.1 rename', y.reads)
  }
  for (const mode of ['reject', 'null']) {
    const y = setup()
    y.source = () => {
      if (mode === 'reject') throw Error(mode)
      return null
    }
    await y.draw()
    assert.equal(y.reads, 1)
    assert.deepEqual(y.v.root.buttons, [])
    y.leaves = []
    await y.draw()
    const fresh = y.add(y.file)
    y.source = () => entry('new')
    await y.draw()
    assert.deepEqual(fresh.root.buttons, ['new'])
    assert.equal(y.reads, 2)
    y.events.modify(y.file)
    y.source = () => null
    await y.draw()
    assert.deepEqual(fresh.root.buttons, [])
    assert.equal(y.a.clean.size, 0)
    y.end()
    console.log('D5.2', mode, 'reopen reads 2; stale 0')
  }
  for (const mode of ['reject', 'value']) {
    const y = setup(),
      d = deferred()
    y.source = () => d.job
    const old = y.draw()
    assert.equal(y.reads, 1)
    y.events.modify(y.file)
    y.source = () => entry('new')
    await y.draw()
    assert.deepEqual(y.v.root.buttons, ['new'])
    if (mode === 'reject') d.reject(Error('old'))
    else d.release(entry('old'))
    await old
    await y.draw()
    assert.equal(y.reads, 2)
    assert.deepEqual(y.v.root.buttons, ['new'])
    y.end()
    console.log('D5.3', mode, y.reads)
  }
  for (const mode of ['read', 'occurrence']) {
    const y = setup(),
      d = deferred()
    const r = y.v.root
    let entered = false
    if (mode === 'read')
      y.source = () => {
        entered = true
        return d.job
      }
    else {
      const target = {
        isConnected: true,
        childNodes: [{}],
        firstChild: { nodeType: 3 },
        textContent: 'bank bank',
        ownerDocument: {
          createRange: () => ({
            setStart() {},
            setEnd() {},
            surroundContents() {
              marks++
            },
          }),
        },
      }
      r.children = [
        {
          dataset: {},
          firstElementChild: {
            tagName: 'P',
            textContent: '原词 bank',
            querySelector: (q) => (q.includes('strong') ? { textContent: '原词' } : null),
          },
        },
        {
          dataset: {},
          firstElementChild: {
            tagName: 'BLOCKQUOTE',
            querySelector: (q) => (q === 'p' ? target : null),
          },
          nextElementSibling: {
            nextElementSibling: { querySelector: () => ({ dataset: { href: 'Reading/A#^abc' } }) },
          },
        },
      ]
      y.a.occurrence = () => {
        entered = true
        return d.job
      }
    }
    const old = y.draw()
    await new Promise((r) => setImmediate(r))
    assert.ok(entered)
    const next = new TFile('Words-Main/VOC-heron.md')
    y.files.push(next)
    y.source = () => entry('new', next.path)
    if (mode === 'read') {
      y.leaves = []
      y.v = y.add(next)
    } else {
      y.v.root = preview()
      y.v.file = next
    }
    await y.draw()
    assert.deepEqual(y.v.root.buttons, ['new'])
    d.release(mode === 'read' ? entry('old') : 0)
    await old
    assert.equal(marks, 0)
    assert.equal(y.a.clean.size, 1)
    assert.equal(observers, 1)
    assert.deepEqual(y.v.root.buttons, ['new'])
    assert.deepEqual(r.buttons, [])
    y.end()
    console.log('D5.4', mode, 'live 1 marks 0')
  }
  {
    const y = setup(),
      b = y.add(y.file),
      d = deferred()
    y.source = () => d.job
    const first = y.draw(),
      second = y.draw()
    assert.equal(y.reads, 1)
    d.release(entry('shared'))
    await Promise.all([first, second])
    assert.equal(y.a.clean.size, 2)
    assert.equal(y.reads, 1)
    y.leaves.shift()
    await y.draw()
    assert.deepEqual(y.v.root.buttons, [])
    assert.deepEqual(b.root.buttons, ['shared'])
    b.mode = 'source'
    await y.draw()
    assert.equal(observers, 0)
    assert.deepEqual(b.root.buttons, [])
    b.mode = 'preview'
    await y.draw()
    assert.equal(observers, 1)
    y.a.look.style = 'plain'
    await y.draw()
    assert.equal(observers, 0)
    y.a.look.style = 'classic'
    await y.draw()
    assert.equal(observers, 1)
    const late = deferred()
    y.events.modify(y.file)
    y.source = () => late.job
    const job = y.draw()
    assert.equal(y.reads, 2)
    y.end()
    late.release(entry('late'))
    await job
    assert.equal(observers, 0)
    assert.equal(y.a.clean.size, 0)
    assert.deepEqual(b.root.buttons, [])
    console.log('D5.5 shared 1 roots 2 -> 1 -> 0 unload 0')
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
