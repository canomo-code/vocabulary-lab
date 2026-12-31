// Inspect the final model message on both simulated transports. No network or vault writes.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const official = 'https://api.deepseek.com'
const third = 'https://fixture.invalid'
const signal = new AbortController().signal
const sense = { id: 's1', pos: 'noun', en: 'a shore', zh: '岸' }
const modules = {}
let calls, reply, status, reads, now, clockReads

function wire(route, url, opts) {
  assert.equal(url, (route === 'official' ? official : third) + '/chat/completions')
  if (route === 'third') {
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.referrerPolicy, 'no-referrer')
  }
  const fields = JSON.parse(JSON.parse(opts.body).messages[1].content)
  calls.push({ route, fields })
  assert.doesNotMatch(opts.body, /TAGFLAG|PRIVATE_EXTRA|OTHER_SENSE/)
  const data = { choices: [{ message: { content: JSON.stringify(reply) } }] }
  return { status, json: route === 'official' ? data : async () => data }
}
const host = {
  MarkdownView: class {},
  requestUrl: async (opts) => wire('official', opts.url, opts),
}
function load(name) {
  if (modules[name]) return modules[name]
  const code = ts.transpile(fs.readFileSync('src/' + name + '.ts', 'utf8'), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  })
  const out = (modules[name] = {})
  const dep = (id) =>
    id === 'obsidian' ? host : ['./core', './ai'].includes(id) ? load(id.slice(2)) : {}
  Function(
    'exports',
    'require',
    'fetch',
    'Date',
    code,
  )(out, dep, async (url, opts) => wire('third', url, opts), {
    now() {
      clockReads++
      return now
    },
  })
  return out
}
const ai = load('ai')
const { Flow } = load('flow')
const { locateSelection } = load('core')

function fixture(range, url = third) {
  const file = { path: 'Reading/Example.md' }
  let text
  const read = async () => {
    reads++
    return text
  }
  const app = {
    vault: { getFileByPath: (path) => (path === file.path ? file : null), read, cachedRead: read },
    workspace: { getLeavesOfType: () => [] },
    loadLocalStorage: () => url + '/chat/completions',
    secretStorage: { getSecret: () => 'fixture' },
  }
  const service = { url, range, model: 'fixture', enabled: true }
  const flow = Object.assign(Object.create(Flow.prototype), {
    app,
    service,
    serviceRevision: 0,
    l: {
      enabled: true,
      cfg: { folder: 'Words', fields: [] },
      permitted: () => true,
      appearance: { managed: () => true },
    },
    store: {
      lookup: async () => ({
        lemma: 'bank',
        senses: [{ ...sense, extra: { note: 'PRIVATE_EXTRA' } }],
      }),
    },
  })
  const request = (context, sentence = '', keys) =>
    ai.suggest(app, service, 'bank', context, 'bank', [sense], signal, [], sentence, keys)
  const capture = (note, keys, column = note.lastIndexOf('bank')) => {
    text = note
    const hit = locateSelection(text, 0, column, 'bank')
    assert.equal(typeof hit, 'object')
    return flow.suggestCapture(
      { ...hit, path: file.path, folder: 'Words', lemma: 'bank', phrase: '' },
      signal,
      undefined,
      keys,
    )
  }
  return { request, capture, flow }
}
const tests = []
const test = (name, run) => tests.push({ name, run })
const quick = ['zh']
function excerpt(index, body, target) {
  const { fields } = calls[index]
  assert.equal(fields.word, 'bank')
  assert.equal('context' in fields, body !== undefined)
  assert.equal('targetSentence' in fields, target !== undefined)
  assert.equal(fields.context, body)
  assert.equal(fields.targetSentence, target)
}
async function blocked(request, reason) {
  await assert.rejects(request(), reason)
  assert.equal(calls.length, 0)
  assert.equal(clockReads, 0, 'invalid request reached lookup cache')
}

for (const [range, limit] of [
  ['sentence', 4000],
  ['paragraph', 4000],
  ['article', 24000],
]) {
  const full = 'bank ' + 'x'.repeat(limit - 5)
  const tooLong = new RegExp('原文范围.*' + limit + '.*缩小范围')
  test('A2.1 ' + range + ' exact', async () => {
    const { request, flow } = fixture(range)
    flow.service.preference = 'p'.repeat(500)
    await request(full)
    assert.equal(calls.length, 1)
    excerpt(0, full)
    assert.equal(calls[0].fields.preference.length, 500)
    assert.deepEqual(calls[0].fields.senses, [sense])
  })
  for (const [label, body] of [
    ['over', full + 'x'],
    ['empty', ''],
    ['spaces', ' \t\n '],
  ]) {
    test('A2.1 ' + range + ' ' + label, () =>
      blocked(
        () => fixture(range).request(body, '', quick),
        label === 'over' ? tooLong : /上下文为空/,
      ),
    )
  }
  if (range === 'sentence') continue
  for (const [kind, sentence, prefix] of [
    ['repeated', 'A bank.', 'A bank. A bank. '],
    ['UTF16', '🌿 bank.', 'A bank. 🌿 bank. '],
    ['normalized', 'A bank.', 'A **bank**. '],
  ]) {
    const body = prefix.padEnd(limit - sentence.length, 'x')
    const name = 'A2.2 ' + range + ' ' + kind
    test(name + ' exact', async () => {
      await fixture(range).request(body, sentence, quick)
      assert.equal(calls.length, 1)
      excerpt(0, body, sentence)
      assert.equal(body.length + sentence.length, limit)
    })
    test(name + ' over', () =>
      blocked(() => fixture(range).request(body + 'x', sentence, quick), tooLong),
    )
  }
  test('A2.2 ' + range + ' unique at limit', async () => {
    const body = 'A bank. More text. '.padEnd(limit, 'x')
    await fixture(range).request(body, 'A bank.')
    assert.equal(calls.length, 1)
    excerpt(0, body)
  })
  test('A2.2 ' + range + ' full capture over', () =>
    blocked(
      () => fixture(range, official).request('A bank. A bank. '.padEnd(limit - 6, 'x'), 'A bank.'),
      tooLong,
    ),
  )
}
test('A2.2 sentence cannot add a second excerpt', async () => {
  reply.phrase = 'bank vault'
  const result = await fixture('sentence').request('A bank.', 'The bank vault.')
  excerpt(0, 'A bank.')
  assert.equal(result.phrase, '')
})
test('A2.2 word has no excerpt keys', async () => {
  await fixture('word').request('bank', 'A bank.', quick)
  assert.deepEqual(calls[0].fields, { word: 'bank' })
})

const repeated = 'They sat by the bank. The bank %%TAGFLAG%% offers loans.'
const clean = 'They sat by the bank. The bank offers loans.'
const selected = 'The bank offers loans.'
for (const range of ['paragraph', 'article']) {
  test('A2.3 ' + range + ' long hidden phrase', async () => {
    reply.phrase = 'bank vault'
    const note = 'A bank %%TAGFLAG bank vault ' + 'x'.repeat(25000) + '%% opens.'
    const { capture } = fixture(range)
    // The same word inside the comment must not qualify the suggested phrase.
    const result = await capture(note, undefined, 2)
    excerpt(0, 'A bank opens.')
    assert.equal(result.phrase, '')
    reply.phrase = 'bank opens'
    assert.equal(
      (await capture(note.replace(' bank vault ', ''), ['zh', 'phrase'])).phrase,
      'bank opens',
    )
    excerpt(1, 'A bank opens.')
    assert.equal(calls.length, 2)
  })
  test('A2.3 ' + range + ' second meaning', async () => {
    await fixture(range).capture(repeated)
    excerpt(0, clean, selected)
    assert.equal(calls.length, 1)
  })
  test('A2.3 ' + range + ' identical sentences', async () => {
    await fixture(range).capture('A bank. A bank.')
    excerpt(0, 'A bank. A bank.', 'A bank.')
    assert.equal(calls.length, 1)
  })
}
test('A2.3 omitted sentence still limits phrase', async () => {
  reply.phrase = 'bank. Fees'
  const out = await fixture('paragraph').capture('A bank. Fees rose.')
  excerpt(0, 'A bank. Fees rose.')
  assert.equal(out.phrase, '')
})

for (const [route, url] of [
  ['official', official],
  ['third', third],
]) {
  for (const range of ['paragraph', 'article']) {
    test('A2.4 ' + route + ' ' + range, async () => {
      const { capture } = fixture(range, url)
      await capture(repeated, quick)
      await capture(repeated)
      await capture(repeated, quick)
      assert.equal(calls.length, range === 'article' ? 3 : 2)
      for (const [i, call] of calls.entries()) {
        assert.equal(call.route, route)
        excerpt(i, clean, selected)
        assert.deepEqual(call.fields, {
          context: clean,
          targetSentence: selected,
          word: 'bank',
          ...(i === 1 ? { senses: [sense] } : {}),
        })
      }
    })
  }
  for (const [name, keys] of [
    ['quick', quick],
    ['capture', undefined],
  ]) {
    test('A2.4 ' + route + ' failure ' + name, async () => {
      status = 503
      await assert.rejects(fixture('paragraph', url).capture(repeated, keys), /HTTP 503/)
      assert.deepEqual(
        calls.map((c) => c.route),
        [route],
      )
      excerpt(0, clean, selected)
    })
  }
}
test('A2.4 per vault capacity', async () => {
  const { request } = fixture('sentence')
  for (let i = 0; i < 32; i++) await request('bank ' + i, '', quick)
  await request('bank 0', '', quick)
  assert.equal(calls.length, 32)
  await request('bank 32', '', quick)
  await request('bank 0', '', quick)
  assert.equal(calls.length, 34)
  await fixture('sentence').request('bank 0', '', quick)
  assert.equal(calls.length, 35)
})
test('A2.4 expiry at five minutes', async () => {
  const { request } = fixture('paragraph')
  await request('A bank.', '', quick)
  now += 299999
  await request('A bank.', '', quick)
  assert.equal(calls.length, 1)
  now++
  await request('A bank.', '', quick)
  assert.equal(calls.length, 2)
})
test('A2.5 edited example then word only', async () => {
  const { flow } = fixture('article')
  const entry = {
    path: 'Words/VOC-bank.md',
    lemma: 'bank',
    senses: [sense, { id: 's2', zh: 'OTHER_SENSE' }],
    contexts: [
      { path: 'Reading/Example.md', word: 'bank', senseId: sense.id, sentence: 'An old bank.' },
    ],
  }
  const draft = structuredClone(entry)
  draft.contexts[0].sentence = 'We reached the bank.'
  await flow.suggestEdit(draft, 0, signal)
  flow.service.range = 'word'
  await flow.suggestEdit(draft, 0, signal)
  assert.equal(calls.length, 2)
  excerpt(0, 'We reached the bank.')
  excerpt(1, undefined)
  for (const { fields } of calls) assert.deepEqual(fields.senses, [sense])
  assert.equal(reads, 0)
  assert.equal(entry.contexts[0].sentence, 'An old bank.')
})
;(async () => {
  let failed = 0
  for (const { name, run } of tests) {
    calls = []
    reply = { lemma: 'bank', zh: '岸', meaning: 'shore' }
    status = 200
    now = 1000
    reads = clockReads = 0
    let passed = false
    try {
      await run()
      passed = true
    } catch (e) {
      failed++
      console.error(name, e.message.slice(0, 150))
    }
    if (process.argv.includes('--observations'))
      console.log(
        'OBS ' +
          JSON.stringify({
            name,
            passed,
            reads,
            requests: calls.length,
            official: calls.filter((c) => c.route === 'official').length,
            sizes: calls
              .slice(0, 3)
              .map(({ fields }) => [
                fields.context?.length ?? 0,
                fields.targetSentence?.length ?? 0,
              ]),
          }),
      )
  }
  assert.equal(failed, 0, failed + '/' + tests.length + ' budget checks failed')
  console.log('PASS A2.1–A2.5:', tests.length, 'budget and message checks')
})().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
