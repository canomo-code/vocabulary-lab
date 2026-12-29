// In-memory contract test. No network or filesystem writes.
const fs = require('node:fs'),
  ts = require('typescript'),
  assert = require('node:assert/strict')
assert.equal(process.cwd(), require('../../scripts/paths.cjs').root)
const code = ts.transpile(fs.readFileSync(__dirname + '/../../src/ai.ts', 'utf8'), {
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2020,
})
const api = {},
  officialRequests = []
let requests = 0,
  response
const prompts = [],
  inputs = []
Function(
  'exports',
  'require',
  'fetch',
  code,
)(
  api,
  () => ({
    requestUrl: async ({ body }) => {
      const req = JSON.parse(body)
      officialRequests.push(req)
      return {
        status: 200,
        json: {
          choices: [{ message: { content: JSON.stringify({ lemma: 'rate', meaning: '速率' }) } }],
        },
      }
    },
  }),
  async (url, opts) => {
    requests++
    const data = JSON.parse(opts.body)
    prompts.push(data.messages[0].content)
    inputs.push(data.messages[1].content)
    const input = JSON.parse(data.messages[1].content)
    if (requests === 3) assert(!('context' in input))
    assert(!opts.body.includes('NEVER_SEND_UNRELATED_SENSE'))
    assert.deepEqual(input.extraFields, ['常用搭配', '音标'])
    assert(!opts.body.includes('NEVER_SEND_EXISTING_EXTRAS'))
    const content = JSON.stringify(
      response ?? {
        lemma: 'willow',
        meaning: '柳树',
        extra: { 常用搭配: 'weeping willow', unexpected: 'discard' },
      },
    )
    return { status: 200, json: async () => ({ choices: [{ message: { content } }] }) }
  },
)
;(async () => {
  const result = await api.suggest(
    { secretStorage: { getSecret: () => 'mock' } },
    { url: 'https://example.invalid', model: 'offline' },
    'willow',
    'A willow stood beside the river.',
    'willow',
    [
      {
        id: 'abc',
        pos: 'noun',
        en: 'tree',
        zh: '柳树',
        extra: { 备注: 'NEVER_SEND_EXISTING_EXTRAS' },
      },
    ],
    new AbortController().signal,
    ['常用搭配', '音标'],
  )
  assert.deepEqual(result.extra, { 常用搭配: 'weeping willow', 音标: '' })
  const flowApi = {}
  const flowCode = ts.transpile(fs.readFileSync('src/flow.ts', 'utf8'), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  })
  const requestsFromEditor = []
  const mockAI = {
    ...api,
    suggest: async (...args) => {
      requestsFromEditor.push(args)
      return api.suggest(...args)
    },
  }
  Function('exports', 'require', flowCode)(flowApi, (id) => (id === './ai' ? mockAI : {}))
  const flow = Object.create(flowApi.Flow.prototype)
  const entry = {
    path: 'Words/VOC-willow.md',
    lemma: 'willow',
    senses: [
      {
        id: 'a',
        zh: '柳树',
        pos: 'noun',
        en: 'tree',
        extra: { 备注: 'NEVER_SEND_EXISTING_EXTRAS' },
      },
      { id: 'b', zh: 'NEVER_SEND_UNRELATED_SENSE' },
    ],
    contexts: [
      { word: 'willow', path: 'Read/Test.md', senseId: 'a', sentence: 'The willow near the park.' },
    ],
  }
  flow.l = {
    enabled: true,
    permitted: () => true,
    appearance: { managed: () => true },
    cfg: { fields: ['常用搭配', '音标'] },
  }
  flow.app = {
    secretStorage: { getSecret: () => 'mock' },
    loadLocalStorage: () => 'https://example.invalid/chat/completions',
    vault: { getFileByPath: () => ({}) },
  }
  flow.service = {
    url: 'https://example.invalid',
    model: 'offline',
    range: 'article',
    style: 'technical',
  }
  const signal = new AbortController().signal
  await flow.suggestEdit(entry, 0, signal)
  assert.equal(requestsFromEditor[0][1].range, 'sentence')
  assert.equal(requestsFromEditor[0][3], entry.contexts[0].sentence)
  assert.equal(requestsFromEditor[0][5].length, 1)
  flow.service.range = 'word'
  const wordOnly = await flow.suggestEdit(entry, 0, signal)
  assert.equal(wordOnly.meaning, '')
  assert.equal(requestsFromEditor[1][3], 'willow')
  flow.l.permitted = () => false
  await assert.rejects(flow.suggestEdit(entry, 0, signal), /文稿来源/)
  flow.l.permitted = () => true
  flow.service.url = 'https://changed.invalid'
  await assert.rejects(flow.suggestEdit(entry, 0, signal), /模型与密钥/)
  assert.equal(requests, 3)
  assert(prompts[0].endsWith(api.explanationStyles.dictionary.prompt))
  assert(prompts[1].endsWith(api.explanationStyles.technical.prompt))
  assert(!prompts[1].includes('en限12词'))
  assert(!prompts[1].includes('meaning限35字'))
  assert(prompts[1].includes('必要条件') && prompts[1].includes('分子分母'))
  for (const rule of ['折算关系', '统计量', '谁减谁', '权利义务', '同义同领域']) {
    assert(prompts[1].includes(rule) && !prompts[0].includes(rule))
  }
  assert(prompts[0].includes('en限12词') && !prompts[0].includes('分子分母'))
  assert(prompts[0].includes('临时比喻') && prompts[0].includes('短语动词'))
  assert.equal(api.needsTarget('A bank. More text.', 'bank', 'A bank.'), false)
  assert.equal(api.needsTarget('A bank. Bank fees.', 'bank', 'A bank.'), true)
  assert.equal(api.needsTarget('A bank. More text.', 'bank', 'A **bank**.'), true)
  flow.service.url = 'https://example.invalid'
  flow.service.range = 'sentence'
  for (const style of [...Object.keys(api.explanationStyles), '__proto__', 'constructor', 'bad']) {
    flow.service.style = style
    await flow.suggestEdit(entry, 0, signal)
    const expected = Object.hasOwn(api.explanationStyles, style) ? style : 'dictionary'
    assert(prompts.at(-1).endsWith(api.explanationStyles[expected].prompt))
    assert.equal(prompts.at(-1).split('本次只采用')[0], prompts[0].split('本次只采用')[0])
    assert.equal(inputs.at(-1), inputs[1])
  }
  assert.equal(prompts[1], prompts[2])
  assert.deepEqual(Object.keys(JSON.parse(inputs[1])), ['extraFields', 'context', 'word', 'senses'])
  flow.service.preference = '  结合学科背景  '
  await flow.suggestEdit(entry, 0, signal)
  assert.equal(JSON.parse(inputs.at(-1)).preference, '结合学科背景')
  assert(!prompts.at(-1).includes('结合学科背景'))
  assert.equal(api.preferenceText('甲'.repeat(501)).length, 500)
  flow.service.style = 'technical'
  flow.service.preference = '   '
  await flow.suggestEdit(entry, 0, signal)
  assert.equal(inputs.at(-1), inputs[1])
  response = {
    type: 'json_object',
    data: { lemmas: ['willow'], meaning: '柳树', phrase: 'willow grove' },
  }
  const wrapped = await flow.suggestEdit(entry, 0, signal)
  assert.equal(wrapped.lemma, 'willow')
  assert.equal(wrapped.phrase, '')
  response = { lemmas: ['willow', 'tree'], meaning: '柳树' }
  await assert.rejects(flow.suggestEdit(entry, 0, signal), /无法解析/)
  console.log('PASS: wrapped JSON, unique lemma, ambiguous lemma rejection and absent phrase')
  for (const [style, model, enabled] of [
    ['technical', 'deepseek-flash', true],
    ['technical', 'other', false],
    ['dictionary', 'deepseek-flash', false],
  ]) {
    const svc = { url: 'https://api.deepseek.com', style, model }
    await api.suggest(flow.app, svc, 'rate', 'The rate rose.', 'rate', [], signal)
    const body = officialRequests.at(-1)
    assert.equal(body.thinking.type, enabled ? 'enabled' : 'disabled')
    assert.equal(body.reasoning_effort, enabled ? 'low' : undefined)
    assert.equal(api.suggestionTimeout(svc), enabled ? 90000 : 30000)
    assert.equal(body.max_tokens, enabled ? 4096 : style === 'technical' ? 900 : 420)
  }
  assert(
    !api.technicalThinking({
      style: 'technical',
      model: 'deepseek-flash',
      url: 'https://example.invalid',
    }),
  )
  const technicalService = {
    url: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    style: 'technical',
    range: 'paragraph',
  }
  const context = 'The rate rose. The rate fell.'
  const requestFor = async (word, source, sentence) => {
    await api.suggest(flow.app, technicalService, word, source, word, [], signal, [], sentence)
    return officialRequests.at(-1).messages
  }
  const single = await requestFor('rate', 'The rate rose. More news.', 'The rate rose.')
  for (const word of ['Potential Difference', 'bid‑ask spread', 'mass', 'yield', 'unseen term']) {
    const messages = await requestFor(word, word, '')
    assert.equal(messages[0].content, single[0].content)
    assert.equal(JSON.parse(messages[1].content).word, word)
  }
  const repeated = await requestFor('rate', context, 'The rate fell.')
  assert.equal(single[0].content, repeated[0].content)
  assert.deepEqual(JSON.parse(single[1].content), {
    context: 'The rate rose. More news.',
    word: 'rate',
  })
  assert.deepEqual(JSON.parse(repeated[1].content), {
    context,
    targetSentence: 'The rate fell.',
    word: 'rate',
  })
  assert(single[0].content.includes('法律') && single[0].content.includes('不改变事实'))
  assert(!single[0].content.includes(api.explanationStyles.literary.prompt))
  console.log(
    'PASS: stable instructions, no empty fields or redundant source, repeated occurrence retained',
  )
  console.log('PASS: technical prompt depth, endpoint, effort and timeout isolation')
  console.log('PASS: all explanation prompts, default and invalid styles, unchanged user data')
  console.log('PASS: editor AI sentence cap, word-only mode, source and endpoint guards')
  console.log(
    'PASS: custom AI labels, existing extras omitted, unknown keys discarded, missing fields empty',
  )
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
