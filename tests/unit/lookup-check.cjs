// Inspect the outgoing wire format, not just the fields rendered on the card.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const api = {}
const sent = []
let reply
const respond = (body) => {
  sent.push(JSON.parse(body))
  return {
    choices: [
      {
        message: {
          content: typeof reply === 'string' ? reply : JSON.stringify(reply),
        },
      },
    ],
  }
}
Function(
  'exports',
  'require',
  'fetch',
  ts.transpile(fs.readFileSync('src/ai.ts', 'utf8'), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  }),
)(
  api,
  () => ({
    requestUrl: async ({ body }) => ({ status: 200, json: respond(body) }),
  }),
  async (url, { body }) => ({ status: 200, json: async () => respond(body) }),
)
const run = async (keys, result, opts = {}, app, context) => {
  reply = result
  const service = {
    url: 'https://test.invalid',
    model: 'offline',
    range: 'sentence',
    ...opts,
  }
  const out = await api.suggest(
    app ?? { secretStorage: { getSecret: () => 'mock' } },
    service,
    'went',
    service.range === 'word' ? 'went' : (context ?? 'They went home.'),
    'go',
    [{ id: 'old', zh: 'unrelated' }],
    new AbortController().signal,
    ['unselected'],
    '',
    keys,
  )
  const [system, user] = sent.at(-1).messages.map((m) => m.content)
  return { out, system, input: JSON.parse(user) }
}
;(async () => {
  const app = { secretStorage: { getSecret: () => 'mock' } }
  const six = ['extra:音标', 'meaning', 'lemma', 'pos', 'zh', 'en']
  const full = {
    lemma: 'go',
    pos: 'verb',
    zh: '去',
    meaning: '他们回家了',
    en: 'move',
    extra: { 音标: 'went' },
  }
  const firstLookup = await run(six, full, {}, app)
  assert.equal(
    Object.keys(JSON.parse(firstLookup.system.split('本次唯一输出模板：').pop()))[0],
    'meaning',
  )
  firstLookup.out.extra.音标 = 'edited'
  const start = sent.length
  assert.equal((await run(six, {}, {}, app)).out.extra.音标, 'went')
  assert.equal(sent.length, start)
  await run(six, full, {}, app, 'They went abroad.')
  await run(six, full, { preference: '简明' }, app)
  await run(six, full, { model: 'other' }, app)
  await run(six, full, { style: 'technical' }, app)
  await run(six, full, { range: 'article' }, app)
  await run(six, full, { range: 'article' }, app)
  api.resetSuggestions(app)
  await run(six, { ...full, zh: '' }, {}, app)
  await run(six, full, {}, app)
  assert.equal(sent.length, start + 8)
  console.log('PASS: six-field exact reuse, independent copies, invalidation, incomplete results')
  const defaults = ['meaning', 'lemma', 'pos', 'zh', 'en']
  for (const fields of [defaults, ['zh']]) {
    const before = sent.length
    await run(fields, full, {}, app)
    assert.equal((await run(fields, {}, {}, app)).out.zh, '去')
    assert.equal(sent.length, before + 1)
    api.resetSuggestions(app)
  }
  console.log('PASS: default and single-field lookups reuse complete answers')
  const original = require('../fixtures/style-prompts-0.18.1.json')
  assert.deepEqual(Object.keys(api.explanationStyles), Object.keys(original))
  const base = await run(undefined, { lemma: 'go', meaning: '回去' })
  const one = await run(['zh'], { zh: '去' })
  assert.deepEqual(one.input, { word: 'went', context: 'They went home.' })
  assert.deepEqual(one.out, {
    zh: '去',
    lemma: 'go',
    meaning: '',
    en: '',
    pos: '',
    phrase: '',
    senseId: '',
    extra: {},
  })
  assert(one.system.includes('"zh"') && one.system.length < base.system.length)
  assert.deepEqual(JSON.parse(one.system.split('本次唯一输出模板：').pop()), {
    zh: '中文核心义',
  })
  for (const style of Object.keys(api.explanationStyles)) {
    const { label, prompt } = api.explanationStyles[style]
    assert.equal(prompt, original[style])
    const capture = await run(undefined, { lemma: 'go', meaning: '回去' }, { style })
    const guide = capture.system.slice(capture.system.indexOf(label + '。'))
    assert(guide.startsWith(label + '。') && guide.endsWith(original[style]))
    for (const keys of [
      ['zh'],
      ['meaning'],
      ['extra:音标'],
      ['zh', 'meaning', 'en', 'lemma', 'pos'],
      ['extra:音标', 'zh', 'meaning', 'en', 'lemma', 'pos'],
    ]) {
      const lookup = await run(
        keys,
        { lemma: 'go', zh: '去', meaning: '回去' },
        { style, preference: '保留偏好' },
      )
      assert.equal(lookup.system.split(guide).length, 2)
      assert(lookup.system.indexOf(guide) < lookup.system.indexOf('本次唯一输出模板：'))
      assert.equal(lookup.input.preference, '保留偏好')
    }
    const selected = await run(
      ['extra:音标'],
      {
        extra: { 音标: '/went/', 无关: 'omit' },
        lemma: 'bad',
        zh: 'omit',
        senseId: 'old',
        meaning: 'omit',
        pos: 'omit',
        en: 'omit',
      },
      { style, url: 'https://api.deepseek.com', model: 'deepseek-flash' },
    )
    assert.deepEqual(selected.input.extraFields, ['音标'])
    assert.deepEqual(JSON.parse(selected.system.split('本次唯一输出模板：').pop()), { extra: {} })
    assert.deepEqual(selected.out, {
      zh: '',
      lemma: 'go',
      meaning: '',
      en: '',
      pos: '',
      phrase: '',
      senseId: '',
      extra: { 音标: '/went/' },
    })
  }
  for (const [k, v] of Object.entries({
    pos: 'v.',
    meaning: '回去',
    lemma: 'go',
    phrase: 'went home',
    en: 'moved',
  })) {
    const only = await run([k], { [k]: v })
    assert.equal(only.out[k], v)
    assert(only.system.includes('"' + k + '"'))
    assert.equal(
      only.system.split('本次唯一输出模板：')[0],
      one.system.split('本次唯一输出模板：')[0],
    )
  }
  const word = await run(
    ['meaning', 'phrase', 'zh'],
    { zh: '去', meaning: 'omit', phrase: 'went home' },
    { range: 'word' },
  )
  assert.deepEqual(word.input, { word: 'went' })
  assert.doesNotMatch(word.system, /"meaning"|"phrase"/)
  console.log(
    'PASS: all five 0.18.1 prompts preserved verbatim in capture and 25 lookup combinations',
  )
  const collocation = await run(['meaning', 'extra:常用搭配'], {
    meaning: '走',
    extra: { 常用搭配: 'go home' },
  })
  assert(collocation.system.includes('只给一个含选词的地道英文短语'))
  const n = sent.length
  const dup = '{"zh":"收费","meaning":"向某人收取费用","phrase":"charge someone for something"}'
  assert.equal((await run(['zh'], dup + dup)).out.zh, '收费')
  assert.equal(sent.length, n + 1)
  const wrapped = JSON.stringify({
    type: 'json_object',
    data: { extra: { 音标: '}{ "quoted" \\ end' } },
  })
  assert.equal(
    (await run(['extra:音标'], wrapped + '\n' + wrapped)).out.extra.音标,
    '}{ "quoted" \\ end',
  )
  const first = '{"lemma":"charge","zh":"收费","meaning":"向某人收取费用"}'
  assert.equal(
    (await run(undefined, first + '{"lemma":"charge","zh":"要价","meaning":"索取费用"}')).out.zh,
    '收费',
  )
  await assert.rejects(run(undefined, first + '{"lemma":"go","meaning":"走"}'), /不同原形/)
  await assert.rejects(run(['zh'], dup + '{"zh":'))
  await assert.rejects(run(['zh'], dup + 'untrusted'))
  for (const invalid of ['null', '[]', '{"type":"json_object","data":[1]}'])
    await assert.rejects(run(['zh'], invalid))
  assert.equal((await run(['zh'], { zh: { value: 'invalid' } })).out.zh, '')
  console.log(
    'PASS: stable prefix, consecutive objects, escaped strings, no retries, malformed/conflicting output rejected',
  )
  const count = sent.length
  await assert.rejects(run(['meaning', 'phrase'], {}, { range: 'word' }), /原文范围/)
  assert.equal(sent.length, count)
  await assert.rejects(run(undefined, { zh: '去' }), /无法解析/)
  console.log(
    'PASS: lookup field allowlist, custom-only, word-only, no empty request, full capture unchanged. System prompt characters (capture vs zh lookup):',
    base.system.length,
    one.system.length,
  )
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
