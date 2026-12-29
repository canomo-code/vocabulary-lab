const fs = require('node:fs')
const assert = require('node:assert/strict')
const ts = require('typescript')
function load(name, dependencies, fetch, window) {
  const api = {}
  const code = ts.transpile(fs.readFileSync('src/' + name + '.ts', 'utf8'), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  })
  Function(
    'exports',
    'require',
    'fetch',
    'window',
    code,
  )(api, (id) => dependencies[id] || {}, fetch, window)
  return api
}
const calls = []
const app = { secretStorage: { getSecret: () => 'fixture' } }
const fields = ['lemma', 'pos', 'zh', 'meaning', 'en', 'extra:note']
function wire(official, opts) {
  if (official) assert.equal(opts.throw, false)
  else {
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.referrerPolicy, 'no-referrer')
  }
  return new Promise((resolve, reject) => {
    calls.push({
      official,
      signal: opts.signal,
      reject,
      reply(status, value) {
        const json = () => {
          if (!value) throw Error('private response')
          const data = {
            lemma: 'go',
            pos: 'verb',
            zh: value,
            meaning: value,
            en: value,
            extra: { note: value },
          }
          return { choices: [{ message: { content: JSON.stringify(data) } }] }
        }
        resolve(
          official
            ? {
                status,
                get json() {
                  return json()
                },
              }
            : { status, json },
        )
      },
    })
  })
}
const ai = load('ai', { obsidian: { requestUrl: (opts) => wire(true, opts) } }, (_, opts) =>
  wire(false, opts),
)
let timer
const { Flow } = load('flow', { './ai': ai }, undefined, {
  setTimeout(fn, ms) {
    timer = { fn, ms }
    return 1
  },
  clearTimeout() {
    timer = null
  },
})
async function check(official) {
  const service = {
    url: official ? 'https://api.deepseek.com' : 'https://fixture.invalid',
    model: 'deepseek-flash',
    range: 'sentence',
  }
  const lookup = (ac = new AbortController()) =>
    ai.suggest(app, service, 'go', 'We go.', 'go', [], ac.signal, [], '', fields)
  const before = calls.length
  const stopped = new AbortController()
  stopped.abort()
  await assert.rejects(lookup(stopped), /中断/)
  assert.equal(calls.length, before)
  for (const status of [301, 302, 303, 307, 308, 401, 429, 503, 200]) {
    const request = lookup()
    const call = calls.at(-1)
    assert.equal(call.official, official)
    call.reply(status)
    await assert.rejects(
      request,
      status === 200 ? /无法解析模型结果/ : new RegExp('HTTP ' + status),
    )
  }
  assert.equal(calls.length, before + 9)
  const failure = lookup()
  calls.at(-1).reject(Error('offline'))
  await assert.rejects(failure, /offline/)
  assert.equal(calls.length, before + 10)
  const flow = Object.assign(Object.create(Flow.prototype), {
    service,
    app,
    running: new Map(),
    drafts: [],
    usable: () => true,
    persist() {},
    suggestCapture: (_, signal) => lookup({ signal }),
  })
  for (const style of ['standard', 'technical']) {
    service.style = style
    const draft = { id: 'draft' }
    const task = flow.run(draft)
    assert.equal(timer.ms, official && style === 'technical' ? 90000 : 30000)
    timer.fn()
    await task
    assert.equal(timer, null)
    assert.equal(draft.status, '请求已中断')
    calls.at(-1).reply(200, 'late')
    assert.equal(draft.zh, undefined)
  }
  const previous = lookup()
  const stale = calls.at(-1)
  flow.service = { ...service, url: 'https://changed.invalid' }
  flow.stop()
  await assert.rejects(previous, /中断/)
  if (!official) assert.equal(stale.signal.aborted, true)
  const fresh = lookup()
  calls.at(-1).reply(200, 'new')
  assert.equal((await fresh).zh, 'new')
  stale.reply(200, 'old')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal((await lookup()).zh, 'new')
  assert.equal(calls.length, before + 14)
  ai.resetSuggestions(app)
}
;(async () => {
  await check(true)
  await check(false)
  console.log(
    'PASS transport: both routes, status before JSON, no fallback, pre-abort, timed cancellation, service reset and late cache protection',
  )
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
