// In-memory selection regression; no vault or application is opened.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
assert.equal(process.cwd(), require('../../scripts/paths.cjs').root)
const source = fs.readFileSync('src/core.ts', 'utf8')
const js = ts.transpile(source, {
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2020,
})
const core = {}
Function('exports', 'require', js)(core, require)
const { locate, projection } = core
const scope = { sources: ['Reading'], folder: '', recursive: true }
const exists = p => ['Reading', 'Reading/Words'].includes(p)
const note = 'Reading/Walk.md'
assert(core.selectable(scope, note, exists))
assert(!core.allowed(scope, note, exists))
for (const p of ['Other/X.md', 'Reading/Backup/X.md', 'Reading/VOC-x.md', 'Reading/00_Vocabulary.md', 'Reading/../X.md'])
  assert(!core.selectable(scope, p, exists))
scope.folder = 'Reading/Words'
assert(core.allowed(scope, note, exists))
assert(!core.selectable(scope, 'Reading/Words/X.md', exists))
let failures = 0,
  checks = 0
function check(name, fn) {
  checks++
  try {
    fn()
  } catch (error) {
    failures++
    console.error('FAIL:', name, '-', error.message)
  }
}
function hit(name, src, row, col, raw, rendered, expectedRow, expectedCol) {
  check(name, () => {
    const result = locate(src, row, col, raw, rendered)
    assert.ok(result, 'selection should resolve')
    assert.equal(result.row, expectedRow)
    assert.equal(result.col, expectedCol)
    assert.equal(result.word, raw)
    assert.equal(src.split(/\r?\n/)[result.row].slice(result.col, result.col + raw.length), raw)
  })
}
function reject(name, src, row, col, raw, rendered) {
  check(name, () => assert.equal(locate(src, row, col, raw, rendered), undefined))
}
// Independently specified rendered strings; columns count UTF-16 code units.
for (const suffix of ['', ' ^src-abc']) {
  check('trailing escapes ' + suffix, () => {
    assert.deepEqual(projection('a\\' + suffix), { visible: 'a', map: [0] })
    assert.equal(projection('a\\\\' + suffix).visible, 'a\\')
    assert.equal(projection('a\\\\\\' + suffix), undefined)
    assert.equal(projection('a\\\\\\\\' + suffix).visible, 'a\\\\')
  })
}
const variants = [
  ['plain', 'The model uses neural signals.', 'The model uses neural signals.', 15],
  ['emphasis *', 'The model uses *neural* signals.', 'The model uses neural signals.', 16],
  ['strong **', 'The model uses **neural** signals.', 'The model uses neural signals.', 17],
  [
    'strong emphasis ***',
    'The model uses ***neural*** signals.',
    'The model uses neural signals.',
    18,
  ],
  ['emphasis _', 'The model uses _neural_ signals.', 'The model uses neural signals.', 16],
  ['strong __', 'The model uses __neural__ signals.', 'The model uses neural signals.', 17],
  ['nested', 'The model uses **_neural_** signals.', 'The model uses neural signals.', 18],
  ['deletion', 'The model uses ~~neural~~ signals.', 'The model uses neural signals.', 17],
  ['highlight', 'The model uses ==neural== signals.', 'The model uses neural signals.', 17],
]
for (const [name, src, visible, sourceCol] of variants) {
  check(name + ' projection', () => assert.equal(projection(src)?.visible, visible))
  for (const row of [0, -1])
    hit(name + ' reading row ' + row, src, row, 15, 'neural', visible, 0, sourceCol)
  hit(name + ' source', src, 0, sourceCol, 'neural', undefined, 0, sourceCol)
}
const linkCases = [
  ['emphasis', '[*neural* model](https://example.org)', 'neural model'],
  ['strong', '[**neural** model](https://example.org)', 'neural model'],
  ['triple', '[***neural*** model](https://example.org)', 'neural model'],
  ['underscore', '[_neural_ model](https://example.org)', 'neural model'],
  ['double underscore', '[__neural__ model](https://example.org)', 'neural model'],
  ['nested', '[**_neural_** model](https://example.org)', 'neural model'],
  ['deletion', '[~~neural~~ model](https://example.org)', 'neural model'],
  ['highlight', '[==neural== model](https://example.org)', 'neural model'],
  ['URL parentheses and title', '[neural model](https://example.org/a(b) "Study")', 'neural model'],
  ['wiki alias', '[[Research/Study|neural model]]', 'neural model'],
]
for (const [name, link, label] of linkCases) {
  const src = 'Signals precede ' + link + ' and signals follow.'
  const visible = 'Signals precede ' + label + ' and signals follow.'
  const lastCol = 16 + link.length + 5
  check(name + ' link projection', () => assert.equal(projection(src)?.visible, visible))
  for (const row of [0, -1]) {
    hit(name + ' before', src, row, 0, 'Signals', visible, 0, 0)
    hit(name + ' after', src, row, 33, 'signals', visible, 0, lastCol)
    reject(name + ' protected label', src, row, 16, 'neural', visible)
  }
  reject(name + ' protected source label', src, 0, src.indexOf('neural'), 'neural')
}
const special = [
  ['inline code', 'The model uses `neural` signals.', 'The model uses neural signals.', 16, true],
  ['amp entity', 'Data &amp; neural signals evolve.', 'Data & neural signals evolve.', 11, false],
  [
    'nbsp entity',
    'Data&nbsp;neural signals evolve.',
    'Data\u00a0neural signals evolve.',
    10,
    false,
  ],
  [
    'decimal entity',
    'Data &#38; neural signals evolve.',
    'Data & neural signals evolve.',
    11,
    false,
  ],
  ['hex entity', 'Data &#x26; neural signals evolve.', 'Data & neural signals evolve.', 12, false],
  ['escaped star', 'Data \\* neural signals evolve.', 'Data * neural signals evolve.', 8, false],
]
for (const [name, src, visible, sourceCol, protectedWord] of special) {
  check(name + ' projection', () => assert.equal(projection(src)?.visible, visible))
  const visibleCol = name === 'inline code' ? 15 : name === 'nbsp entity' ? 5 : 7
  for (const row of [0, -1]) {
    if (protectedWord) reject(name + ' protected', src, row, visibleCol, 'neural', visible)
    else hit(name + ' reading', src, row, visibleCol, 'neural', visible, 0, sourceCol)
  }
}
const multi = 'Header\r\n\r\nThe neural model adapts.\\\r\n  The neural signal changes.\r\n'
const display = 'The neural model adapts.\nThe neural signal changes.'
hit('CRLF second line known row', multi, 2, 29, 'neural', display, 3, 6)
hit('CRLF second line fallback', multi, -1, 29, 'neural', display, 3, 6)
hit('CRLF source position', multi, 3, 6, 'neural', undefined, 3, 6)
reject('ambiguous paragraph fallback', multi + '\r\n' + multi, -1, 4, 'neural', display)
reject('cross-format selection', 'The neu**ral** network.', 0, 4, 'neural', 'The neural network.')
reject('fenced code', '```text\nThe neural model.\n```', 1, 4, 'neural')
reject('stale rendered text', 'The neural model.', 0, 4, 'neural', 'The neural system.')
const reports = [
  [
    'A cathode stores energy. In [*Cell Reports*](https://example.org/a(b)), the team tested a **second** cathode. ^lab-2',
    'A cathode stores energy. In Cell Reports, the team tested a second cathode.',
  ],
  [
    'A cathode’s charge declined. [**A &amp; B**](https://example.org) and [[Papers/One|Study One]] measured the cathode.',
    'A cathode’s charge declined. A & B and Study One measured the cathode.',
  ],
  [
    '🔬 A cathode in `trial_1` retained 90% of its charge. In&nbsp;_trial two_, the ==same== cathode failed.',
    '🔬 A cathode in trial_1 retained 90% of its charge. In\u00a0trial two, the same cathode failed.',
  ],
]
for (const [i, [line, visible]] of reports.entries()) {
  const article = reports.map(([s]) => s).join('\r\n\r\n')
  for (const method of ['indexOf', 'lastIndexOf']) {
    for (const row of [-1, 2 * i])
      hit(
        'article ' + i + ' ' + method + ' row ' + row,
        article,
        row,
        visible[method]('cathode'),
        'cathode',
        visible,
        2 * i,
        line[method]('cathode'),
      )
  }
}
for (const [reason, args] of [
  ['跨越多行', ['A\nword', 0, 0, 'A\nword']],
  ['标点', ['word,', 0, 0, 'word,']],
  ['没有英文字母', ['2026', 0, 0, '2026']],
  ['属性区', ['---\nword: abc\n---', 1, 0, 'word']],
  ['代码块', ['~~~\nword\n~~~', 1, 0, 'word']],
  ['列表', ['- word', 0, 2, 'word']],
  ['受保护', ['[word](url)', 0, 1, 'word']],
  ['受保护', ['`word`', 0, 1, 'word']],
  ['跨越链接', ['one **word**', 0, 0, 'one word', 'one word']],
  ['多段相同正文', ['word\n\nword', -1, 0, 'word', 'word']],
  ['没有提供行号', ['word', -1, 0, 'word', 'word changed']],
  ['第2行', ['intro\nword', 1, 0, 'word', 'word changed']],
  ['链接文字', ['word [*broken](url)', 0, 0, 'word']],
  ['未配对', ['word **broken', 0, 0, 'word']],
  ['图片', ['word ![diagram](url)', 0, 0, 'word']],
  ['HTML 实体', ['word &unknown;', 0, 0, 'word']],
]) {
  check('diagnostic ' + reason, () => {
    const error = core.locateSelection(...args)
    assert.equal(typeof error, 'string')
    assert.ok(error.includes(reason) && error.includes('请'), error)
    assert.equal(locate(...args), undefined)
  })
}
console.log(`${checks - failures}/${checks} selection checks passed`)
if (failures) process.exitCode = 1
