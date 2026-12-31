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
function report(observation) {
  if (process.argv.includes('--observations')) console.log('OBS ' + JSON.stringify(observation))
}
async function wire(endpoint, opts) {
  assert.equal(endpoint, url)
  assert.equal(opts.redirect, 'error')
  const fields = JSON.parse(JSON.parse(opts.body).messages[1].content)
  calls.push({ fields, hidden: /YAMLFLAG|TAGFLAG|HTMLFLAG/.test(opts.body) })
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
const yaml = '---\ntitle: YAMLFLAG\n---\n'
const inline = 'A bank %%TAGFLAG%% opens.'
const cross = 'Before %%TAGFLAG\nTAGFLAG\nTAGFLAG%% A bank.'
const old = yaml + inline + '\nVisible.\n\nOther paragraph.'
// Columns: scenario, original note, range, expected context, optional settings.
// null means no transmission, undefined means the key must be absent.
const cases = [
  ['A1.1 attached', yaml + 'A bank.', 'paragraph', 'A bank.'],
  ['A1.1 separated', yaml + '\nA bank.', 'paragraph', 'A bank.'],
  ['A1.2 article', inline, 'article', 'A bank opens.'],
  ['A1.2 word', inline, 'word', undefined],
  ['A1.2 sentence', inline, 'sentence', 'A bank opens.'],
  ['A1.2 paragraph', inline, 'paragraph', 'A bank opens.'],
  [
    'A1.2 long mask',
    inline.replace('TAGFLAG', 'TAGFLAG' + 'x'.repeat(25000)),
    'sentence',
    'A bank opens.',
  ],
  ['A1.3 cross', cross, 'article', /^Before *\n *\n *A bank\.$/],
  ['A1.3 closing line', cross, 'paragraph', 'A bank.'],
  [
    'A1.3 html',
    'Intro.\n<!-- HTMLFLAG\nTAGFLAG -->\nA bank.',
    'article',
    /^Intro\.\n *\n *\nA bank\.$/,
  ],
  ['A1.3 mixed', '%% <!-- TAGFLAG --> %%\nA bank.\n<!-- %%HTMLFLAG%% -->', 'article', 'A bank.'],
  ['A1.3 hidden', '%%TAGFLAG\nA bank.\n%%', 'article', null],
  ['A1.3 hidden word', 'A %%bank%% opens.', 'word', null],
  ['A1.3 html inside', '<!-- HTMLFLAG\nA bank.\n-->', 'word', null],
  ['A1.3 unsupported', 'A bank. <!-- HTMLFLAG -->', 'article', null, { diagnostic: /尖括号/ }],
  ['A1.3 open', 'A bank.\n%%TAGFLAG\nTAGFLAG', 'article', 'A bank.'],
  ['A1.3 open inside', '<!-- HTMLFLAG\nA bank.', 'sentence', null],
  ['A1.3 crossing', '%% <!-- TAGFLAG %%\nA bank.\n-->', 'word', null],
  ['A1.3 crossing HTML', '<!-- %% HTMLFLAG -->\nA bank.\n%%', 'paragraph', null],
  ['A1.3 visible prefix', 'A bank.\n<!-- %% -->\nTAGFLAG\n%%', 'article', 'A bank.'],
  ['A1.3 same line', '%%TAGFLAG%% A bank. %%TAGFLAG%%', 'sentence', 'A bank.'],
  [
    'A1.4 CRLF',
    (yaml + '🌿 %%TAGFLAG%% A bank.').replaceAll('\n', '\r\n'),
    'paragraph',
    '🌿 A bank.',
  ],
  ['A1.4 first column', (yaml + 'bank.').replaceAll('\n', '\r\n'), 'paragraph', 'bank.'],
  ['A1.4 BOM dots', '\uFEFF--- \t\r\ntitle: YAMLFLAG\r\n... \t\r\nA bank.', 'paragraph', 'A bank.'],
  [
    'A1.4 dots protected',
    '---\ntitle: YAMLFLAG\n...\nA bank.',
    'paragraph',
    null,
    { diagnostic: /属性区/ },
  ],
  ['A1.4 unclosed', '\uFEFF---\ntitle: YAMLFLAG\nA bank.', 'paragraph', null],
  ['A1.4 unclosed word', '--- \t\ntitle: YAMLFLAG\nA bank.', 'word', null],
  ['A1.4 in header', '\uFEFF---\ntitle: bank\n---\nVisible.', 'word', null],
  [
    'A1.4 timestamp',
    'Previous.\n12:34 A **bank** %%TAGFLAG%% opens.\n13:00 Next.',
    'paragraph',
    '12:34 A bank opens.',
  ],
  [
    'A1.4 second',
    'A bank closed. The **bank** %%TAGFLAG%% opens.',
    'paragraph',
    'A bank closed. The bank opens.',
    { target: 'The bank opens.', raw: '**bank**' },
  ],
  [
    'A1.4 recheck',
    'A bank closed. The bank %%TAGFLAG%% opens.',
    'article',
    'A bank closed. The bank opens.',
    { target: 'The bank opens.', recheck: true },
  ],
  [
    'A1.4 separator',
    'Intro.\n---\nA  bank.\n---\nTail.',
    'article',
    'Intro.\n---\nA  bank.\n---\nTail.',
  ],
  ['A1.4 wiki', '[[Read/Note|River]] bank. ^src-abc\n%%TAGFLAG%%', 'article', 'River bank.'],
  [
    'A1.4 preview',
    '🌿 A **bank**.\n\n%%TAGFLAG%%',
    'paragraph',
    '🌿 A bank.',
    { rendered: '🌿 A bank.' },
  ],
  ['A1.5 restored', old, 'paragraph', 'A bank opens.\nVisible.', { batch: true }],
  [
    'A1.5 mismatch',
    old,
    'paragraph',
    null,
    { batch: true, current: old.replace('Visible.', 'Changed.') },
  ],
]

async function probe([name, text, range, expected, options = {}]) {
  const { raw = 'bank', rendered, batch, recheck, diagnostic, target, current = text } = options
  const lines = text.split(/\r?\n/)
  const row = lines.findIndex((s) => s.includes(raw))
  const hit = locateSelection(text, row, (rendered ?? lines[row]).lastIndexOf(raw), raw, rendered)
  if (diagnostic) {
    assert.match(hit, diagnostic)
    return { name, blocked: 'selection', calls: 0, writes: 0 }
  }
  assert.equal(typeof hit, 'object', name)
  assert.equal(hit.row, row)
  assert.equal(hit.col, lines[row].lastIndexOf('bank'))
  const file = { path: 'Read/A.md' }
  let writes = 0
  const write = () => {
    writes++
    throw Error('unexpected note write')
  }
  const saved = []
  const app = {
    vault: {
      getFileByPath: () => file,
      read: async () => current,
      process: write,
      modify: write,
      create: write,
    },
    workspace: { getLeavesOfType: () => [] },
    loadLocalStorage: () => url,
    saveLocalStorage(key, data) {
      assert.equal(key, 'vocabulary-lab-drafts-v1')
      saved.push(structuredClone(data))
    },
    secretStorage: { getSecret: () => 'fixture' },
  }
  const draft = {
    ...hit,
    id: 'aa',
    lemma: recheck ? 'banks' : 'bank',
    folder: recheck ? 'Words' : '',
    path: file.path,
    phrase: '',
    edited: true,
    zh: 'manual',
    status: '草稿',
    original: hit.word,
    originCol: hit.col,
  }
  const [d] = JSON.parse(JSON.stringify([draft]))
  const flow = Object.assign(Object.create(Flow.prototype), {
    app,
    l: {
      enabled: true,
      cfg: { fields: [], folder: 'Words' },
      selectable: () => true,
      permitted: () => true,
    },
    service: { url: 'https://fixture.invalid', model: 'offline', range },
    serviceRevision: 0,
    drafts: [d],
    running: new Map(),
    badges() {},
    store: {
      lookup: async (lemma) =>
        lemma === 'bank' ? { lemma, senses: [{ id: 'existing' }] } : undefined,
      save: write,
    },
  })
  const n = calls.length
  let error
  if (batch) {
    assert.match(d.context, /YAMLFLAG/)
    assert.match(d.context, /TAGFLAG/)
    assert(!d.context.includes('Other paragraph.'))
    await flow.run(d)
    assert.equal(saved.length, 2)
    assert.equal(saved[0][0].status, '分析中')
    assert.equal(flow.running.size, 0)
    if (current !== text) assert.match(d.status, /原文有变化/)
    else assert.equal(d.status, '保留手填内容')
    assert.deepEqual(saved[1][0], d)
    for (const [item] of saved) assert.deepEqual({ ...item, status: draft.status }, draft)
  } else {
    try {
      await flow.suggestCapture(
        d,
        new AbortController().signal,
        undefined,
        recheck ? undefined : ['zh'],
        rendered && text,
      )
    } catch (e) {
      error = e
    }
    assert.deepEqual(d, draft)
  }
  const sent = calls.slice(n)
  const observation = {
    name,
    calls: sent.length,
    writes,
    saves: saved.length,
    fields: sent.map(({ fields, hidden }) => [
      hidden,
      fields.context?.length ?? 0,
      fields.targetSentence?.length ?? 0,
    ]),
  }
  report(observation)
  assert.equal(writes, 0)
  if (expected === null) {
    assert.equal(sent.length, 0)
    if (!batch) assert.match(error?.message, /原文范围.*重新选词.*手填/)
    return
  }
  if (error) throw error
  assert.equal(sent.length, recheck ? 2 : 1)
  if (recheck) {
    assert(!('senses' in sent[0].fields))
    assert.equal(sent[1].fields.senses[0].id, 'existing')
  }
  for (const { fields, hidden } of sent) {
    assert.equal(hidden, false)
    assert.equal(fields.word, 'bank')
    assert.equal('context' in fields, expected !== undefined)
    if (expected instanceof RegExp) assert.match(fields.context, expected)
    else assert.equal(fields.context, expected)
    assert.equal('targetSentence' in fields, target !== undefined)
    assert.equal(fields.targetSentence, target)
    if (name.startsWith('A1.1')) assert.equal(fields.context.length, 7)
  }
}
;(async () => {
  let failed = 0
  for (const item of cases) {
    try {
      const blocked = await probe(item)
      if (blocked) report(blocked)
    } catch (e) {
      failed++
      console.error(item[0], e.message)
    }
  }
  assert.equal(failed, 0, failed + '/' + cases.length + ' excerpt checks failed')
  console.log('PASS A1.1–A1.5:', cases.length, 'excerpt checks')
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
