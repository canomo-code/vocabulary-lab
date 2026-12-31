// Real selection, draft matching, excerpt preparation and final serialized messages.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const modules = {}
const url = 'https://fixture.invalid/chat/completions'
const host = {
  MarkdownView: class {},
  requestUrl() {
    throw Error('unexpected route')
  },
}
const calls = []
let pause
function report(observation) {
  if (process.argv.includes('--observations')) console.log('OBS ' + JSON.stringify(observation))
}
async function wire(endpoint, opts) {
  assert.equal(endpoint, url)
  assert.equal(opts.redirect, 'error')
  const fields = JSON.parse(JSON.parse(opts.body).messages[1].content)
  calls.push({ fields, hidden: /YAMLFLAG|TAGFLAG|HTMLFLAG/.test(opts.body) })
  if (pause) await pause()
  return {
    status: 200,
    json: async () => ({
      choices: [{ message: { content: '{"zh":"test","lemma":"bank","meaning":"sense"}' } }],
    }),
  }
}
function load(name) {
  if (modules[name]) return modules[name]
  const code = ts.transpile(fs.readFileSync('src/' + name + '.ts', 'utf8'), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  })
  const exp = (modules[name] = {})
  const dep = (id) =>
    id === 'obsidian' ? host : ['./ai', './core'].includes(id) ? load(id.slice(2)) : {}
  Function('exports', 'require', 'fetch', 'window', code)(exp, dep, wire, globalThis)
  return exp
}
const { Flow } = load('flow')
const { locateSelection } = load('core')
const original = 'A bank.\n\nVisible'
const other = original.replace('Visible', 'OTHERFLAG')
async function probe(name, expected, options = {}) {
  calls.length = 0
  const file = { path: 'Read/A.md' }
  let current = file,
    allowed = true,
    approved = url,
    disk = original
  const views = (options.views || [original]).map((text) =>
    Object.assign(new host.MarkdownView(), {
      file,
      getMode: () => 'source',
      editor: { getValue: () => text },
    }),
  )
  let writes = 0
  const write = () => {
    writes++
    throw Error('unexpected write')
  }
  const app = {
    vault: {
      process: write,
      create: write,
      modify: write,
      getFileByPath: () => current,
      read: async () => disk,
    },
    workspace: { getLeavesOfType: () => views.map((view) => ({ view })) },
    loadLocalStorage: () => approved,
    secretStorage: { getSecret: () => 'fixture' },
    saveLocalStorage(key) {
      assert.equal(key, 'vocabulary-lab-drafts-v1')
    },
  }
  const ac = new AbortController()
  const d = JSON.parse(
    JSON.stringify({
      ...locateSelection(original, 0, 2, 'bank'),
      path: file.path,
      folder: options.free ? '' : 'Words',
      lemma: options.correct ? 'banks' : 'bank',
      phrase: '',
      id: 'aa',
      edited: true,
      zh: 'manual',
    }),
  )
  const flow = Object.assign(Object.create(Flow.prototype), {
    app,
    l: {
      enabled: true,
      cfg: { fields: [], folder: 'Words' },
      selectable: () => allowed,
      permitted: () => allowed,
    },
    service: { url: 'https://fixture.invalid', model: 'offline', range: 'article' },
    serviceRevision: 0,
    drafts: [d],
    running: new Map(),
    badges() {},
    store: { lookup: async () => undefined },
  })
  const quick = options.capture ? undefined : ['zh']
  const preview = Object.assign(new host.MarkdownView(), { file, getMode: () => 'preview' })
  if (!options.source) views.push(preview)
  const origin = {
    file,
    path: file.path,
    mode: options.source ? 'source' : 'preview',
    view: options.source ? views[0] : preview,
    text: original,
  }
  const entered = Promise.withResolvers(),
    release = Promise.withResolvers()
  const wait = () => {
    entered.resolve()
    return release.promise
  }
  let lookups = 0
  flow.store.lookup = async (lemma) => {
    lookups++
    if (options.change && !options.late && lookups === (options.correct ? 2 : 1)) await wait()
    if (options.correct && lemma === 'bank') return { lemma, senses: [{ id: 'corrected' }] }
  }
  if (options.late) pause = wait
  if (options.denied) allowed = false
  if (options.unsaved) disk = other
  if (options.stale) views[0].file = { ...file }
  const request = async () => {
    if (options.batch) {
      await flow.run(d)
      assert.equal(flow.running.size, 0)
      assert.equal(d.zh, 'manual')
      return d.status === '保留手填内容'
    }
    return !!(await flow.suggestCapture(
      { ...d },
      ac.signal,
      undefined,
      quick,
      options.retry ? undefined : origin,
    ))
  }
  let cacheHits = 0
  if (options.cache) {
    flow.service.range = 'sentence'
    assert(await request())
    assert.equal(calls.length, 1)
    assert(await request())
    assert.equal(calls.length, 1)
    cacheHits++
    calls.length = 0
    views[0].editor.getValue = () => other
  }
  const task = request().catch((e) => {
    assert.match(e.message, /原文|中断|地址|来源/)
    return false
  })
  if (options.change) {
    await Promise.race([
      entered.promise,
      task.then(() => {
        throw Error('missed wait ' + name)
      }),
    ])
    const mutations = {
      replace: () => (current = { ...file }),
      permission: () => (allowed = false),
      endpoint: () => (approved = ''),
      service: () => flow.serviceRevision++,
      close: () => (views.length = 0),
      buffer: () => (views[0].editor.getValue = () => other),
      disk: () => (disk = other),
      cancel: () => ac.abort(),
      same: () => {},
    }
    mutations[options.change]()
    release.resolve()
  }
  const ok = await task
  pause = undefined
  assert.equal(writes, 0)
  report({
    name,
    writes,
    cacheHits,
    calls: calls.length,
    ok,
    lookups,
    wait: options.change || null,
  })
  assert.equal(calls.length, expected, name)
  assert.equal(ok, expected > 0 && !options.reject, name)
  if (ok) assert.equal(calls[0].fields.context, original)
  if (quick && !options.batch) assert.equal(lookups, 0)
  if (expected === 2) {
    assert.equal(calls[0].fields.senses, undefined)
    assert.deepEqual(calls[1].fields.senses, [{ id: 'corrected' }])
  }
}
async function main() {
  await probe('A3.1 equal', 1, { views: [original, original] })
  await probe('A3.1 conflict', 0, { views: [other] })
  await probe('A3.1 forward', 0, { views: [original, other] })
  await probe('A3.1 reverse', 0, { views: [other, original] })
  await probe('A3.1 cached conflict', 0, { retry: true, cache: true })
  await probe('A3.1 identity', 0, { stale: true })
  for (const change of [
    'replace',
    'permission',
    'endpoint',
    'service',
    'close',
    'buffer',
    'disk',
    'same',
  ])
    await probe('A3.2 ' + change, change === 'same' ? 1 : 0, {
      capture: true,
      source: change !== 'disk',
      change,
    })
  await probe('A3.3 changed', 1, { capture: true, correct: true, change: 'buffer', reject: true })
  await probe('A3.3 stable', 2, { capture: true, correct: true, change: 'same' })
  await probe('A3.3 quick', 1, { correct: true })
  await probe('A3.4 restored', 1, { batch: true })
  await probe('A3.4 dirty', 0, { batch: true, unsaved: true })
  await probe('A3.4 cancel', 1, { capture: true, late: true, change: 'cancel', reject: true })
  await probe('A3.4 late', 1, { capture: true, late: true, change: 'disk', reject: true })
  for (const [name, options] of Object.entries({
    reading: {},
    source: { source: true, unsaved: true },
    retry: { retry: true },
    capture: { capture: true },
    batch: { batch: true },
    free: { free: true },
  }))
    await probe('A3.5 ' + name, 1, { views: [original.replaceAll('\n', '\r\n')], ...options })
  await probe('A3.5 denied', 0, { free: true, denied: true })
  await probe('A3.5 dirty retry', 0, { retry: true, unsaved: true })
  console.log('PASS A3 selection, recheck, retry and restored drafts')
}
const timer = setTimeout(() => {
  throw Error('unresolved probe')
}, 10000)
main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => clearTimeout(timer))
