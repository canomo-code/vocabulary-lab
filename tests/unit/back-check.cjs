const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  ts = require('typescript')
const api = {},
  timers = new Map(),
  observers = new Set(),
  events = new Set()
let now = 0,
  serial = 0
class Observer {
  constructor(cb) {
    this.cb = cb
  }
  observe(root) {
    this.root = root
    observers.add(this)
  }
  disconnect() {
    observers.delete(this)
  }
}
const win = {
  MutationObserver: Observer,
  setTimeout(fn, ms) {
    timers.set(++serial, { fn, at: now + ms })
    return serial
  },
  clearTimeout(id) {
    timers.delete(id)
  },
}
const tick = () => new Promise((r) => setImmediate(r))
async function advance(ms) {
  const end = now + ms
  for (;;) {
    const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0]
    if (!next || next[1].at > end) break
    timers.delete(next[0])
    now = next[1].at
    next[1].fn()
    await tick()
  }
  now = end
}
Function(
  'exports',
  'require',
  'window',
  'MutationObserver',
  ts.transpile(fs.readFileSync('src/flow.ts', 'utf8'), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  }),
)(
  api,
  (id) =>
    id === 'obsidian'
      ? { Notice: class {}, Platform: {} }
      : id === './ai'
        ? { resetSuggestions() {} }
        : {},
  win,
  Observer,
)
const source = 'Words/VOC-bank.md',
  path = 'Read/doc',
  dest = path + '.md'
const href = (id) => 'Words/VOC-bank#^ctx-' + id
const text = (id) => '[[' + href(id) + '|bank]] ^p'
function setup() {
  const flow = Object.create(api.Flow.prototype),
    file = { path: dest },
    listeners = new Map()
  const x = {
    flow,
    file,
    links: [],
    scrolls: [],
    flashes: [],
    body: text('a') + '\n\n' + text('b').replace('^p', '^s'),
    opened: 0,
  }
  const root = {
    ownerDocument: { defaultView: win },
    isConnected: true,
    querySelector: () => root,
    querySelectorAll: () => x.links,
    contains: (a) => x.links.includes(a),
    addEventListener(k, fn) {
      listeners.set(k, fn)
    },
    removeEventListener(k) {
      listeners.delete(k)
    },
  }
  const view = {
    file,
    contentEl: root,
    getMode: () => x.mode || 'preview',
    getViewData: () => x.body,
    editor: {
      getValue: () => x.buffer,
      offsetToPos: (i) => i,
      setSelection: (a, b) => (x.selected = [a, b, x.buffer.slice(a, b)]),
      scrollIntoView() {},
    },
  }
  x.current = { file: { path: source } }
  const workspace = {
    async openLinkText(target) {
      x.target = target
      x.opened++
      x.current = view
    },
    on(k, cb) {
      const ref = { k, cb }
      events.add(ref)
      return ref
    },
    offref: (r) => events.delete(r),
  }
  Object.assign(flow, {
    l: {
      enabled: true,
      current: () => x.current,
      permitted: () => true,
      cfg: { folder: 'Words' },
      appearance: { managed: () => true },
    },
    app: {
      workspace,
      vault: { getFileByPath: (p) => (p === dest ? x.file : null), read: async () => x.body },
    },
    store: {
      read: async () => ({
        contexts: ['a', 'b'].map((id) => ({ id, path: dest, block: id === 'a' ? 'p' : 's' })),
      }),
    },
    drafts: [],
    running: new Map(),
  })
  x.go = async (id = 'a') => {
    await flow.back(source, path, id === 'a' ? 'p' : 's', id)
    await tick()
  }
  x.mount = async (id = 'a', url = href(id)) => {
    const a = {
      dataset: { href: url },
      closest: () => null,
      isConnected: true,
      scrollIntoView: () => x.scrolls.push(id),
      addClass: () => x.flashes.push(id),
      removeClass() {},
    }
    x.links.push(a)
    for (const o of [...observers]) if (o.root === root) o.cb([])
    await tick()
  }
  x.intent = (k) => listeners.get(k)?.({ key: 'PageDown', deltaY: 1 })
  x.leave = () => {
    x.current = null
    for (const e of [...events]) e.cb()
  }
  x.clean = () =>
    assert.deepEqual([observers.size, timers.size, events.size, listeners.size], [0, 0, 0, 0])
  return x
}
async function main() {
  // A move can shorten either or both wikilinks. Never navigate by basename alone.
  for (const mode of ['both', 'return', 'forward', 'editor', 'wrongEntry', 'wrongBlock', 'outside', 'missing', 'duplicate']) {
    const x = setup(), f = x.flow
    const host = 'Books/00_Vocabulary.md'
    const link = mode === 'forward' ? path : 'doc'
    const target = mode === 'return' ? href('a') : 'VOC-bank#^ctx-a'
    x.current.file.path = host
    x.body = 'A [[' + target + '|bank]]. ^' + (mode === 'wrongBlock' ? 'p2' : 'p')
    if (mode === 'duplicate') x.body += ' ' + x.body
    f.store.read = async () => ({ contexts: [{ id: 'a', path: link + '.md', block: 'p' }] })
    f.app.metadataCache = {
      getFirstLinkpathDest(name, from) {
        if (name === 'doc' && from === source) return mode === 'missing' ? null : x.file
        if (name === 'VOC-bank' && from === dest) return { path: mode === 'wrongEntry' ? 'Other/VOC-bank.md' : source }
        return null
      },
    }
    f.l.permitted = p => mode !== 'outside' && p === dest
    let reads = 0
    f.app.vault.read = async () => { reads++; return x.body }
    if (mode === 'editor') { x.mode = 'source'; x.buffer = x.body }
    await x.mount('a', target)
    await f.back(source, link, 'p', 'a', host)
    await advance(4000)
    if (['both', 'return', 'forward', 'editor'].includes(mode)) {
      assert.equal(x.target, path + '#^p', mode)
      if (mode === 'editor') assert.equal(x.selected[2], 'bank')
      else assert.deepEqual(x.flashes, ['a'], mode)
    } else assert.equal(x.opened, 0, mode)
    if (mode === 'outside' || mode === 'missing') assert.equal(reads, 0, mode)
    x.clean()
  }
  console.log('PASS: short backlinks, exact context, scope, ambiguous and missing targets')
  for (const mode of ['prefix', 'twoBlocks', 'wrongContext', 'extension', 'partial', 'embedded', 'switched', 'moved', 'double']) {
    const x = setup(), f = x.flow
    const link = mode === 'extension' ? 'Read/doc.md' : mode === 'partial' ? 'sub/doc' : path
    const url = mode === 'extension' ? 'Words/VOC-bank.md#^ctx-a' : href('a')
    x.body = 'A [[' + url + '|bank]]. ^p' + (mode === 'prefix' ? '2' : mode === 'twoBlocks' ? '\r\n\r\nOther ^p' : '')
    if (mode === 'partial') x.file.path = 'Read/sub/doc.md'
    f.app.vault.getFileByPath = p => p === x.file.path ? x.file : null
    f.app.metadataCache = {getFirstLinkpathDest: name => name === link ? x.file : null}
    f.store.read = async () => ({contexts:[{id:'a',path:link+'.md',block:'p'}]})
    if (mode === 'switched' || mode === 'moved') f.app.vault.read = async () => {
      if (mode === 'switched') x.current = {file:{path:source}}
      else x.file.path = 'Other/doc.md'
      return x.body
    }
    if (mode === 'embedded') {
      await x.mount('embed', url)
      x.links[0].closest = () => ({})
    }
    await x.mount('a', url)
    const go = () => f.back(source, link, 'p', mode === 'wrongContext' ? 'b' : 'a')
    if (mode === 'double') await Promise.all([go(), go()])
    else await go()
    await advance(4000)
    const ok = ['extension', 'partial', 'embedded', 'double'].includes(mode)
    assert.equal(x.opened, ok ? 1 : 0, mode)
    assert.deepEqual(x.flashes, ok ? ['a'] : [], mode)
    x.clean()
  }
  console.log('PASS: exact blocks, stale contexts, extensions, partial paths, embeds, switched views, double clicks')
  const results = []
  for (const delay of [0, 350, 900, 1600]) {
    const x = setup()
    if (!delay) await x.mount()
    await x.go()
    const immediate = x.flashes.length
    if (delay) {
      await advance(delay - 1)
      await advance(1)
      await x.mount()
    }
    await advance(4000)
    results.push([delay, immediate, x.flashes.length, x.scrolls.length])
    assert.equal(x.opened, 1)
    x.clean()
  }
  const normal = setup()
  await normal.mount()
  await normal.go()
  await advance(4000)
  assert.deepEqual(normal.flashes, ['a'])
  console.log(
    'F3.1 control',
    normal.flashes.length,
    'delay/immediate/flash/scroll',
    JSON.stringify(results),
  )
  const cases = {}
  for (const mode of [
    'duplicate',
    'duplicateDOM',
    'wrongPath',
    'latest',
    'wheel',
    'touchmove',
    'close',
    'folder',
    'replace',
    'unload',
    'race',
    'source',
  ]) {
    const x = setup()
    if (mode === 'duplicate') x.body += '\n' + text('a')
    if (mode === 'duplicateDOM') {
      await x.mount()
      await x.mount()
    }
    if (mode === 'source') {
      x.mode = 'source'
      x.buffer = 'prefix ' + text('a')
    }
    await x.go()
    if (mode === 'latest') x.body = 'gone ^p'
    if (mode === 'close') x.leave()
    if (mode === 'folder') x.flow.l.cfg.folder = 'Other'
    if (mode === 'replace') x.file = { path: dest }
    if (mode === 'unload') {
      x.flow.l.enabled = false
      x.flow.stop()
    }
    if (mode === 'race') {
      x.current = { file: { path: source } }
      await x.go('b')
      await x.mount('b')
    }
    x.intent(mode)
    await advance(120)
    if (mode !== 'duplicateDOM')
      await x.mount('a', mode === 'wrongPath' ? 'Other/VOC-bank#^ctx-a' : href('a'))
    await advance(4500)
    x.clean()
    cases[mode] = x.scrolls.join('')
    if (mode === 'source')
      assert.deepEqual(x.selected, [7 + href('a').length + 3, 7 + href('a').length + 7, 'bank'])
  }
  console.log('F3.2', JSON.stringify(cases))
  assert.deepEqual(results, [
    [0, 1, 1, 1],
    [350, 0, 1, 1],
    [900, 0, 1, 1],
    [1600, 0, 0, 0],
  ])
  for (const [mode, value] of Object.entries(cases))
    assert.equal(value, mode === 'race' ? 'b' : '', mode)
  for (const action of ['wheel', 'close', 'timeout', 'replace']) {
    const x = setup()
    await x.go()
    let release
    x.flow.app.vault.read = () => new Promise((r) => (release = r))
    await x.mount()
    assert.equal(typeof release, 'function')
    if (action === 'close') x.leave()
    if (action === 'wheel') x.intent('wheel')
    if (action === 'timeout') await advance(1500)
    if (action === 'replace') x.file = { path: dest }
    release(x.body)
    await tick()
    assert.deepEqual(x.scrolls, [])
    x.clean()
  }
  console.log('F3.2 pending verification: wheel, close, timeout, replacement, late scrolls 0')
  for (let i = 0; i < 10; i++) {
    const x = setup()
    await x.go()
    if (i % 3 === 0) {
      x.intent('touchmove')
      await x.mount()
      assert.equal(x.flashes.length, 0)
    }
    if (i % 3 === 1) {
      await x.mount()
      assert.equal(x.flashes.length, 1)
      await advance(2400)
    }
    if (i % 3 === 2) {
      await advance(1500)
      await x.mount()
      assert.equal(x.flashes.length, 0)
    }
    x.clean()
  }
  console.log('F3.2 10 cycles observers/timers/events/listeners 0')
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
