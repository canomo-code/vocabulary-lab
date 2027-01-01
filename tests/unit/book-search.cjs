const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  ts = require('typescript')
const { root } = require('../../scripts/paths.cjs')
const mock = { setIcon() {} }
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
class El {
  children = []
  dataset = {}
  style = { removeProperty() {} }
  scrollTop = 0
  createEl(tag, opt = {}) {
    const el = new El()
    el.label = opt.attr?.['aria-label']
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
  querySelector(selector) {
    return this.all.find((e) => '.' + e.cls === selector) ?? null
  }
  replaceChildren(...els) {
    this.children = els
  }
  ownerDocument = { adoptNode: node => node }
  appendText() {}
  getBoundingClientRect() {
    return { top: 0, bottom: 1 }
  }
  addClass() {}
  append() {}
  remove() {}
  removeClass() {}
  toggleClass() {}
  addEventListener(name, fn) {
    this[name] = fn
  }
  contains(e) {
    return this.all.includes(e)
  }
  setAttribute() {}
}
const { bookSearch } = load('book-search')
global.createFragment = () => new El()
global.window = { requestAnimationFrame: queueMicrotask }
const tick = () => new Promise((r) => setImmediate(r))
const row = (text, target) => [{ text, target, kind: 'zh', key: text, detail: '' }]
function setup(readB, n = 3, custom) {
  const counts = Array(n).fill(0),
    jumps = []
  let live = true
  const files = counts.map((_, i) => ({ basename: 'VOC-' + (['bank', 'heron'][i] || i), i, path: 'Words/VOC-' + i + '.md' }))
  const { bar, update } = bookSearch(
    new El().createDiv(),
    files,
    () => live,
    async ({ i }) => {
      counts[i]++
      if (custom) return custom(i)
      return i === 1 ? readB(counts[i]) : i === 0 ? row('银行', 'a') : []
    },
    async (...args) => jumps.push(args),
  )
  const find = (fn) => bar.all.find(fn)
  const input = find((e) => e.tag === 'input'),
    scope = find((e) => e.tag === 'select'),
    menu = find((e) => e.cls === 'vl-matches')
  const retry = () => find((e) => e.textContent === '重试未索引项')
  const hit = () => find((e) => e.cls === 'vl-match')
  const type = async (q, kind = 'all') => {
    scope.value = kind
    input.value = q
    input.oninput()
    await tick()
  }
  return {
    counts,
    jumps,
    update,
    input,
    scope,
    menu,
    retry,
    hit,
    type,
    close: () => (live = false),
    scroll: () => bar.parentElement.parentElement.wheel({ deltaY: 1, target: bar.parentElement }),
    down: () => bar.onkeydown({ key: 'ArrowDown', target: input, preventDefault() {} }),
    enter: () => bar.onkeydown({ key: 'Enter', target: input, preventDefault() {} }),
  }
}
async function f6() {
  {
    const rows = pos => load('book-search').searchRows({senses:[{id:'a',zh:'',en:'',pos}],contexts:[]})
    const x = setup(null, 2, i => rows(i ? 'verb' : 'noun'))
    await x.type('noun','pos')
    assert.equal(x.hit().dataset.target, 'pos-a')
    x.update(0)
    x.update(0, rows('adj'))
    await tick()
    assert.equal(x.hit(),undefined)
    await x.type('adj','pos')
    assert.equal(x.hit().dataset.target,'pos-a')
    assert.deepEqual(x.counts,[1,1])
  }
  const failed = x => x.menu.all.filter(e => e.cls === 'vl-index-failure')
  const normal = setup(null, 12, i => row('苍鹭', 'id' + i))
  await normal.type('苍鹭', 'zh')
  console.log('F6.2-index-control', normal.counts.reduce((a,b)=>a+b,0), failed(normal).length, normal.menu.all.filter(e=>e.cls==='vl-match').length)
  assert.deepEqual(normal.counts, Array(12).fill(1))
  assert.equal(failed(normal).length, 0)
  const seen = new Set()
  const x = setup(null, 14, i => {
    if ([10,12].includes(i) && !seen.has(i)) { seen.add(i); return null }
    return row('苍鹭', 'id' + i)
  })
  await x.type('苍鹭', 'zh')
  x.menu.all.find(e => e.label === '下一页').onclick()
  const selection = x.hit().dataset.target
  console.log('F6.2-index-before', failed(x).length, !!x.retry(), selection, x.counts)
  assert.equal(failed(x).length, 2)
  const retry = i => failed(x).find(e => e.dataset.path === 'Words/VOC-' + i + '.md')
    ?.all.find(e => e.cls === 'vl-index-retry')
  await retry(10).onclick()
  await tick()
  let expected = Array(14).fill(1)
  expected[10]++
  assert.deepEqual(x.counts, expected)
  assert.equal(x.hit().dataset.target, selection)
  assert.equal(x.input.value, '苍鹭')
  assert.equal(failed(x).length, 1)
  await retry(12).onclick()
  await tick()
  expected[12]++
  assert.deepEqual(x.counts, expected)
  assert.equal(failed(x).length, 0)
  assert.equal(x.hit().dataset.target, selection)
  console.log('F6.2-index-after', x.counts, failed(x).length, selection, x.input.value)
}
async function f2() {
  const pause = process.argv.includes('--pause-trial')
  const total = (x) => x.counts.reduce((a, b) => a + b, 0)
  const targets = (x) => x.menu.all.filter((e) => e.cls === 'vl-match').map((e) => e.dataset.target)
  const expected = Array.from({ length: 33 }, (_, i) => 'id' + i)
  for (const mode of ['full', 'clear', 'word', 'dismiss', 'edit', 'close']) {
    let release
    const gate = new Promise((r) => (release = r))
    const x = setup(null, 33, async (i) => {
      if (i === 1) await gate
      return row('苍鹭', 'id' + i)
    })
    await x.type('苍', 'zh')
    assert.equal(total(x), 16)
    await x.type('苍鹭', 'zh')
    await x.type('苍', 'zh')
    if (mode === 'clear' || mode === 'edit') await x.type('', 'zh')
    if (mode === 'word') {
      x.scope.value = 'word'
      x.scope.onchange()
    }
    if (mode === 'dismiss') x.scroll()
    if (mode === 'edit') {
      x.update(1)
      x.update(1, row('苍鹭', 'new'))
    }
    if (mode === 'close') x.close()
    const before = x.menu.children[0]
    release()
    await tick()
    const stopped = total(x)
    console.log('F2', mode, 'entered 16 released', stopped)
    if (mode === 'close') {
      assert.equal(stopped, 16)
      assert.equal(x.menu.children[0], before)
      assert.deepEqual(x.jumps, [])
      continue
    }
    if (mode === 'dismiss') assert.ok(x.menu.hidden && x.input.value === '苍')
    assert.equal(stopped, pause && ['clear', 'word', 'edit'].includes(mode) ? 16 : 33)
    await x.type('苍鹭', 'zh')
    assert.deepEqual(x.counts, Array(33).fill(1))
    const all = []
    for (;;) {
      const page = targets(x)
      assert.equal(page.length, Math.min(8, 33 - all.length))
      all.push(...page)
      if (all.length === 33) break
      x.menu.all.find((e) => e.label === '下一页').onclick()
    }
    const order = expected.slice()
    if (mode === 'edit') order[1] = 'new'
    assert.deepEqual(all, order)
    const stale = x.hit()
    await x.type('苍', 'zh')
    stale.onclick()
    assert.deepEqual(x.jumps, [])
    x.down()
    x.enter()
    assert.deepEqual(x.jumps, [[1, order[1], '苍']])
    console.log('F2', mode, 'completed 33 unique, order 33, pages 8/8/8/8/1, keyboard', order[1])
  }
}

async function run() {
  await f2()
  const x = setup((n) => (n === 1 ? null : row('苍鹭', 'b')))
  await x.type('银行')
  assert.equal(x.hit().dataset.target, 'a')
  await x.type('苍')
  await x.type('')
  await x.type('苍鹭', 'zh')
  x.scope.onchange()
  console.log('D3.1', x.counts, !!x.retry(), !!x.hit())
  assert.deepEqual(x.counts, [1, 1, 1])
  assert.ok(x.retry())
  x.retry().onclick()
  await tick()
  assert.deepEqual(x.counts, [1, 2, 1])
  assert.ok(!x.retry())
  x.hit().onclick()
  assert.deepEqual(x.jumps, [[1, 'b', '苍鹭']])
  console.log('D3.1 retry', x.counts)
  {
    let reject
    const y = setup((n) => {
      if (n === 1) throw Error('first')
      if (n === 2) return new Promise((_, r) => (reject = r))
      return row('苍鹭', 'b')
    })
    await y.type('银行')
    const retry = y.retry()
    retry.onclick()
    retry.onclick()
    assert.equal(retry.disabled, true)
    assert.deepEqual(y.counts, [1, 2, 1])
    assert.equal(y.hit().dataset.target, 'a')
    reject(Error('retry'))
    await tick()
    assert.equal(y.retry().disabled, false)
    y.retry().onclick()
    await tick()
    await y.type('苍鹭')
    assert.equal(y.hit().dataset.target, 'b')
    assert.deepEqual(y.counts, [1, 3, 1])
    console.log('D3.2', y.counts)
  }
  {
    let release
    const y = setup((n) => (n === 1 ? null : new Promise((r) => (release = r))))
    await y.type('银行')
    const old = y.hit()
    y.retry().onclick()
    assert.equal(y.counts[1], 2)
    await y.type('苍鹭', 'zh')
    y.update(1)
    y.update(1, row('苍鹭', 'new'))
    release(row('苍鹭', 'old'))
    await tick()
    old.onclick()
    assert.equal(y.jumps.length, 0)
    y.enter()
    assert.deepEqual(y.jumps, [[1, 'new', '苍鹭']])
    console.log('D3.3', y.jumps)
  }
  {
    let release
    const y = setup(() => new Promise((r) => (release = r)), 17)
    await y.type('bank', 'word')
    assert.equal(
      y.counts.reduce((a, b) => a + b),
      0,
    )
    assert.ok(y.hit())
    await y.type('苍鹭')
    const before = y.menu.children[0]
    assert.equal(y.counts[1], 1)
    y.close()
    release(row('苍鹭', 'late'))
    await tick()
    assert.equal(y.menu.children[0], before)
    assert.equal(y.counts[16], 0)
    assert.equal(y.jumps.length, 0)
    console.log('D3.4 word=0 next=0 jumps=0')
  }
}
(process.argv.includes('--f6') ? f6() : run().then(f6)).catch((e) => {
  console.error(e)
  process.exitCode = 1
})
