// Exercise the actual card controller against a minimal DOM and deterministic timers.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  ts = require('typescript')
let line,
  paragraph,
  detail,
  id = 0
const pending = new Map(),
  events = {}
const window = {
  setTimeout(fn) {
    pending.set(++id, fn)
    return id
  },
  clearTimeout(n) {
    pending.delete(n)
  },
}
class Element {
  get ownerDocument() { return document }
  instanceOf(type) { return this instanceof type }
  style = {}
  isConnected = true
  offsetWidth = 355
  getClientRects() {
    return [line]
  }
  getBoundingClientRect() {
    return line
  }
  closest() {
    return { getBoundingClientRect: () => paragraph }
  }
  createDiv() {
    return new Element()
  }
  createEl() {
    return new Element()
  }
  querySelector() {
    return null
  }
  contains(x) {
    return this === x
  }
  remove() {
    this.isConnected = false
  }
}
const document = { body: new Element(), querySelector: () => null }
const api = {}
function load(name) {
  if (name === './layout') {
    const out = {}
    Function('exports', 'require', 'Node', 'Element', ts.transpile(fs.readFileSync('src/layout.ts', 'utf8'), {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    }))(out, load, Element, Element)
    assert(!out.isNode(null) && !out.isElement(window))
    assert(out.isElement({ instanceOf: type => type === Element }))
    return out
  }
  if (name === './card-position') {
    const out = {}
    Function(
      'exports',
      'window',
      'innerHeight',
      'innerWidth',
      ts.transpile(fs.readFileSync('src/card-position.ts', 'utf8'), {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      }),
    )(out, window, 800, 1000)
    return out
  }
  if (name === 'obsidian') return { Platform: { isMobile: false } }
  if (name === './card-fields') return { renderCardFields: () => (detail = new Element()) }
  return {}
}
const code = ts.transpile(fs.readFileSync('src/flow.ts', 'utf8'), {
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2020,
})
Function(
  'exports',
  'require',
  'document',
  'window',
  'Node',
  'Element',
  'innerHeight',
  'innerWidth',
  code,
)(api, load, document, window, Element, Element, 800, 1000)
const flow = Object.create(api.Flow.prototype)
flow.generation = 0
flow.l = {
  app: { workspace: { containerEl: { ownerDocument: document } } },
  enabled: true,
  permitted: () => true,
  appearance: { look: { style: 'plain' }, apply() {} },
  current: () => ({
    file: { path: 'Read/a.md' },
    contentEl: {
      getBoundingClientRect: () => ({ top: 40, left: 100, right: 780, bottom: 760 }),
      contains: () => false,
    },
  }),
  registerDomEvent(_, name, fn) {
    events[name] = fn
  },
}
flow.bindLinks()
const entry = {
  lemma: 'bank',
  contexts: [{ id: 'a', path: 'Read/a.md', senseId: 's' }],
  senses: [{ id: 's' }],
}
flow.store = { read: async () => entry }
const open = () => flow.card('Words/VOC-bank', 'a', 'Read/a.md', new Element())
;(async () => {
  line = { top: 150, bottom: 170, left: 720 }
  paragraph = { top: 120, bottom: 212 }
  await open()
  assert.equal(flow.menu.style.left, '417px')
  assert.equal(flow.menu.style.top, '220px')
  flow.menu.onmouseleave()
  assert.equal(pending.size, 1)
  flow.menu.onmouseenter()
  assert.equal(pending.size, 0)
  events.pointerdown({ target: flow.menu })
  detail.open = true
  detail.ontoggle()
  flow.menu.onmouseleave()
  assert.equal(pending.size, 0)
  assert.equal(flow.menu.style.top, '220px')
  events.keydown({ key: 'Escape' })
  assert.equal(flow.menu, undefined)
  line = { top: 670, bottom: 690, left: 130 }
  paragraph = { top: 640, bottom: 720 }
  await open()
  assert.equal(flow.menu.style.bottom, '168px')
  detail.open = true
  detail.ontoggle()
  assert.equal(flow.menu.style.bottom, '168px')
  events.pointerdown({ target: document.body })
  assert.equal(flow.menu, undefined)
  const abandoned = open()
  flow.leave()
  await abandoned
  assert.equal(flow.menu, undefined)
  const delayed = open()
  events.keydown({ key: 'Escape' })
  await delayed
  assert.equal(flow.menu, undefined)
  console.log(
    'PASS: pane bounds, paragraph edges, hover grace, expansion, Escape, outside click, stale read',
  )
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
