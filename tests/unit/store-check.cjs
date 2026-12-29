// Standalone in-memory tests. Never open a real note.
const assert = require('node:assert/strict'),
  ts = require('typescript'),
  fs = require('node:fs')
assert.equal(process.cwd(), require('../../scripts/paths.cjs').root)
class TFolder {
  constructor(path) {
    Object.assign(this, { path, children: [] })
  }
}
class TFile {
  constructor(path, text) {
    Object.assign(this, { path, text, name: path.split('/').pop() })
  }
}
class MarkdownView {}
const mock = { TFolder, TFile, MarkdownView }
function load(name) {
  const source = fs.readFileSync(__dirname + '/../../src/' + name + '.ts', 'utf8')
  const js = ts.transpile(source, {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  })
  const mod = {}
  Function('exports', 'require', js)(mod, (id) => (id === 'obsidian' ? mock : load(id.slice(2))))
  return mod
}
const { searchRows, filterHits } = load('book-search')
{
  const words=['ab','bbab','aab','ab','b','abc','a','aa','aabb','abb','aaa'].map((key,index)=>
    ({index,row:{key,kind:'word',target:''}}))
  const rows=words.map(({index})=>['zh','en','example'].map(kind=>
    ({index,row:{key:kind==='zh'?'中文'+index:'abc'+index,kind,target:kind+index}})))
  let prev
  for(const [q,scope,ready=true] of [['a','all',false],['ab','all'],['abc','all'],['a','all'],
    ['a','word'],['ab','word'],['中','all'],['中文','zh'],['中文1','zh'],['abc','example'],
    ['abc1','example'],['abc11','example'],['abc111','example'],['b','all'],['bb','all']]){
    const result=filterHits(words,rows,q,scope,ready,prev)
    const rank=h=>h.row.key===q?0:h.row.key.startsWith(q)?1:2
    const expected=words.filter(h=>['word','all'].includes(scope)&&h.row.key.includes(q))
      .sort((a,b)=>rank(a)-rank(b)).concat(rows.flat().filter(h=>ready&&
        (scope==='all'||h.row.kind===scope)&&h.row.key.includes(q)))
    assert.deepEqual(result.matches,expected)
    prev=result.candidates
  }
}
for (const version of [1,2,3]) {
  const rows = searchRows({version,
    senses: ['b','empty','a'].map(id => ({id, zh:id, en:'', extra:{x:'one',y:'two'}})),
    contexts: ['a','b','a'].map((senseId,i) => ({senseId,id:'c'+i,sentence:'line',meaning:'test'}))})
  assert.deepEqual(rows.map(r=>r.target),[
    'zh-b','extra-b-0','extra-b-1','example-c1','meaning-c1',
    'zh-empty','extra-empty-0','extra-empty-1',
    'zh-a','extra-a-0','extra-a-1','example-c0','meaning-c0','example-c2','meaning-c2'])
  assert.equal(rows.at(-1).detail,'义项 3 · 例句 2')
}
const { Store } = load('store')
const { locate } = load('core')
const md = 'One willow.\\\r\n  **Next** [tree](url) and willow.  '
const dom = 'One willow.\nNext tree and willow.'
for (const row of [0, -1]) {
  const hit = locate(md, row, dom.lastIndexOf('willow'), 'willow', dom)
  assert.equal(hit.row, 1)
  assert.equal(hit.col, md.split('\n')[1].indexOf('willow'))
}
assert.equal(locate(md, -1, dom.indexOf('tree'), 'tree', dom), undefined)
assert.equal(locate(md + '\n\n' + md, -1, 4, 'willow', dom), undefined)
assert.equal(locate('Tree.\nOther.', 0, 6, 'willow', 'Tree.\nwillow'), undefined)
assert.equal(
  locate('**[[Words/VOC-one#^ctx-a|One]]** tree.', 0, 4, 'tree', 'One tree.').word,
  'tree',
)
assert.equal(locate('A willow. ^src-abc  ', 0, 2, 'willow', 'A willow. ^src-abc  ').col, 2)
assert.equal(locate('A willow.', 0, 2, 'willow').col, 2)
for (const label of ['*River News*', '**River News**', 'River *News*', '_River News_']) {
  const link = '[' + label + '](https://example.org/paper)'
  const source = 'willow near ' + link + ' and willow. ^existing-id'
  const visible = 'willow near River News and willow.'
  for (const row of [0, -1]) {
    for (const col of [0, visible.lastIndexOf('willow')]) {
      const hit = locate(source, row, col, 'willow', visible)
      assert.equal(hit.col, col ? source.lastIndexOf('willow') : 0)
      assert.equal(hit.sentence, visible)
    }
    assert.equal(locate(source, row, visible.indexOf('News'), 'News', visible), undefined)
  }
  assert.equal(locate(source, 0, source.indexOf('News'), 'News'), undefined)
  assert.equal(locate(source, 0, 0, 'willow', visible.replace('News', 'Bird')), undefined)
  assert.equal(locate(link + ' willow.', 0, 11, 'willow', 'River News willow.').col, link.length + 1)
}
assert.equal(locate('    [[note|River]] willow.', 0, 19, 'willow'), undefined)
console.log(
  'PASS: multiline reading, indentation, hard breaks, links, stale and ambiguous fallback',
)
const { parse, entryHeader } = load('entry-format')
const example = fs
  .readFileSync('docs/词条存储规范.md', 'utf8')
  .replaceAll('\r\n', '\n')
  .split('```markdown\n')[1]
  .split('```')[0]
const examplePath = 'Words/VOC-willow.md'
const sample = parse(example, examplePath)
assert.equal(sample.contexts[0].path, 'Reading/Walk.md')
assert.equal(sample.contexts[0].stamp, '00:42')
assert.equal(sample.senses[0].extra.常用搭配, 'weeping willow')
const split = example.indexOf('<!-- voc-sense')
const large =
  example.slice(0, split) +
  Array.from({ length: 1000 }, (_, i) => example.slice(split).replaceAll('a123', 'w' + i)).join(
    '\n',
  )
const startLarge = performance.now()
const data = parse(large, examplePath)
assert.equal(data.senses.length, 1000)
assert.equal(data.contexts.length, 1000)
assert.equal(data.contexts[999].senseId, 'w999')
assert.deepEqual(entryHeader(large), entryHeader(example))
console.log(
  'PASS: documented v3 sample, 1000 senses + contexts in ms:',
  (performance.now() - startLarge).toFixed(1),
)
const { Book } = load('book')
const book = Object.create(Book.prototype)
const cfg = { sources: ['Read', 'Read2'], folder: 'Words' }
book.l = {
  cfg,
  dir: (p) => ['Read', 'Read2', 'Words', 'Books'].includes(p),
  app: {
    vault: { getFileByPath: (path) => (path === 'Read2/00_Vocabulary.md' ? { path } : null) },
  },
}
assert.equal(book.destination().path, 'Read2/00_Vocabulary.md')
cfg.bookFolder = 'Books'
assert.equal(book.destination().path, 'Books/00_Vocabulary.md')
cfg.bookFolder = 'Missing'
assert.equal(book.destination(), undefined)
delete cfg.bookFolder
assert.equal(book.destination().path, 'Read2/00_Vocabulary.md')
console.log('PASS: automatic, explicit, missing and reset book folders')
const dir = new TFolder('Reading/Vocabulary'),
  source = new TFile(
    'Reading/Trial.md',
    'At the bank, the bank opened.\r\n\r\nThe river bank. ^old\r\n',
  )
const files = new Map([
  [source.path, source],
  [dir.path, dir],
])
let fail = true,
  permit = true
const leaves = []
const app = {
  fileManager: {},
  workspace: { getLeavesOfType: () => leaves },
  vault: {
    adapter: { exists: async p => files.has(p) },
    getAbstractFileByPath: (p) => files.get(p),
    read: async (f) => f.text,
    create: async (p, text) => {
      assert(!files.has(p))
      const f = new TFile(p, text)
      files.set(p, f)
      dir.children.push(f)
      return f
    },
    process: async (f, fn) => {
      if (f === source && fail) throw Error('offline')
      f.text = fn(f.text)
    },
  },
}
const store = new Store(
  app,
  (p) => permit && p === source.path,
  () => dir.path,
)
{
  let folder = new TFolder('Words')
  const preview = new Store({ vault: {getAbstractFileByPath: () => folder} }, () => true, () => folder.path)
  const check = () => assert.equal(preview.path('Café', true), preview.path('Café'))
  check()
  const child = new TFile('Words/VOC-cafe\u0301.md')
  folder.children.push(child)
  preview.invalidateNames(child.path)
  check()
  const duplicate = Object.assign(new TFolder('Words/VOC-Café.md'), {name:'VOC-Café.md'})
  folder.children.push(duplicate)
  assert.throws(() => preview.path('Café'))
  preview.invalidateNames(duplicate.path)
  assert.throws(() => preview.path('Café', true))
  folder.children.shift()
  preview.invalidateNames(child.path)
  check()
  folder = new TFolder('Words')
  check()
  folder.path = 'Other'
  check()
  folder.children.push(child)
  preview.invalidateNames('Other/VOC-test.md')
  check()
}
const job = {
  id: 'abc',
  path: source.path,
  row: 0,
  col: 17,
  line: source.text.split('\r')[0],
  word: 'bank',
  sentence: 'At the bank, the bank opened.',
  stamp: '00:00',
  lemma: 'bank',
  pos: 'noun',
  en: 'financial institution',
  zh: '银行',
  meaning: '营业',
  senseId: '',
}
;(async () => {
  const start = source.text
  await assert.rejects(store.save(job), /词条已保存/)
  assert.equal(source.text, start)
  fail = false
  const f = dir.children[0]
  const first = f.text.match(/^首次收录时间: (.+)$/m)[1]
  const format = load('entry-format')
  const v3 = f.text
  const entry = format.parse(v3, f.path)
  assert.equal(entry.entryId, job.id)
  assert.equal(entry.version, 3)
  assert.equal(entry.contexts[0].collectedAt, Date.parse(first))
  assert.equal(entry.collectedAt, Date.parse(first))
  assert.equal(entry.contexts[0].stamp, '00:00')
  for (const bad of [
    v3.slice(v3.indexOf('<!-- vocabulary-lab ')),
    v3.replace(first, '2025-02-31T00:00:00.000Z'),
    v3.replace('vocabulary-lab 3', 'vocabulary-lab 4'),
    v3.replace('voc-context abc abc', 'voc-context abc xyz'),
    v3.replace('voc-context abc abc ' + first, 'voc-context abc abc'),
    v3.replace('首次收录时间:', '首次收录时间: ' + first + '\n首次收录时间:'),
    v3 + '\n<!-- /voc-context -->',
  ]) {
    f.text = bad
    await assert.rejects(store.save(job))
    assert.equal(f.text, bad)
    assert.equal(source.text, start)
  }
  for (const version of [1, 2]) {
    let legacy = v3
      .slice(v3.indexOf('<!-- vocabulary-lab '))
      .replace('3 abc -->', version + ' ' + first + ' -->')
      .replace('abc abc ' + first, 'abc abc')
    if (version === 1) legacy = legacy.replace('## 银行', '## 旧标题\n\n**中文释义** 银行')
    const old = format.parse(legacy, f.path)
    assert.equal(old.version, version)
    assert.equal(old.senses[0].zh, '银行')
    const added = format.changeEntry(legacy, old, { ...job, id: 'next', senseId: 'abc' }, 'old')
    const reread = format.parse(format.addDateProperty(added), f.path)
    assert.equal(reread.contexts.length, 2)
    assert.equal(reread.collectedAt, entry.collectedAt)
    assert.equal(reread.contexts[1].collectedAt, undefined)
  }
  f.text = v3.replace(/\n/g, '\r\n')
  console.log('PASS: v3 UTC, IDs, malformed input protection and v1/v2 append')
  f.text += '\r\n手写内容\r\n'
  await Promise.all([store.save(job), store.save(job)])
  assert.equal((await store.lookup('Bank')).contexts.length, 1)
  assert.equal(
    source.text,
    'At the bank, the [[Reading/Vocabulary/VOC-bank#^ctx-abc|bank]] opened. ^src-abc\r\n\r\nThe river bank. ^old\r\n',
  )
  await store.save({ ...job, id: 'def', col: 7, senseId: 'abc' })
  await store.save({
    ...job,
    id: 'ghi',
    line: 'The river bank. ^old',
    row: 2,
    col: 10,
    zh: '河岸',
    en: 'riverside',
  })
  assert(!/(?<!\r)\n/.test(f.text))
  const saved = source.text
  const result = await store.save({ ...job, update: true, meaning: '更新', sentence: 'revised' })
  assert.equal(f.text.match(/^首次收录时间: (.+)$/m)[1], first)
  assert.equal(result.senses.length, 2)
  assert.equal(result.contexts.length, 3)
  assert.equal(result.contexts[0].meaning, '更新')
  assert.equal(result.contexts[2].block, 'old')
  assert.equal(source.text, saved)
  assert(f.text.includes('手写内容'))
  assert.equal(source.text.match(/\^src-abc/g).length, 1)
  const originalBody = f.text
  f.text = f.text
    .replace('## 银行', '## 银行\n\n**中文释义** 银行\n\n**音标** old\n\n保留我')
    .replace(/\r?\n/g, '\r\n')
  const card = await store.lookup('bank')
  const draft = structuredClone(card)
  Object.assign(draft.senses[0], {
    zh: '金融机构',
    pos: 'n.',
    en: '$1 lender',
    extra: { 音标: 'new', 用法: 'money' },
  })
  draft.contexts[1].sentence = 'another $1'
  draft.contexts[1].meaning = '第二处'
  draft.senses[1].zh = '堤岸'
  await store.editEntry(card, draft)
  assert.deepEqual(await store.lookup('bank'), draft)
  assert(f.text.includes('## 金融机构\r\n\r\n**中文释义** 金融机构'))
  assert(f.text.includes('保留我') && !/(?<!\r)\n/.test(f.text))
  assert.equal(source.text, saved)
  await assert.rejects(store.editEntry(card, draft), /变化/)
  f.text = originalBody
  console.log('PASS: entry editor, shared senses, legacy fields, extras, Markdown, stale edits')
  const snapshot = f.text
  await assert.rejects(store.save({ ...job, id: 'another' }))
  await assert.rejects(store.save({ ...job, id: 'another', line: 'changed' }))
  permit = false
  await assert.rejects(store.save(job))
  permit = true
  assert.equal(snapshot, f.text)
  await app.vault.create(dir.path + '/VOC-other.md', 'unmanaged')
  await assert.rejects(store.lookup('other'), /同名/)
  await assert.rejects(store.read('Outside/VOC-test.md'))
  let saves = 0
  const view = Object.assign(new MarkdownView(), {
    file: source,
    getMode: () => 'source',
    save: async () => {
      saves++
    },
    editor: {
      getValue: () => source.text,
      offsetToPos: (i) => i,
      transaction: ({ changes: [c] }) => {
        source.text = source.text.slice(0, c.from) + c.text + source.text.slice(c.to)
      },
    },
  })
  leaves.push({ view })
  await store.save({
    ...job,
    id: 'xyz',
    line: source.text.split('\r')[0],
    word: 'At',
    col: 0,
    lemma: 'at',
    stamp: '',
    pos: '',
    zh: '',
    meaning: '',
    en: '',
  })
  assert.equal(saves, 1)
  assert(source.text.startsWith('[[Reading/Vocabulary/VOC-at#^ctx-xyz|At]]'))
  const at = await store.lookup('at')
  app.fileManager.trashFile = async () => {
    throw Error('trash unavailable')
  }
  const intact = source.text
  const save = view.save
  view.save = async () => {
    view.save = save
    throw Error('editor failed')
  }
  await assert.rejects(store.withdraw(at, 'xyz'), /editor failed/)
  assert.equal(source.text, intact)
  await assert.rejects(store.withdraw(at, 'xyz'), /trash unavailable/)
  assert.equal(source.text, intact)
  for (const reason of ['rejected', null, { code: 1 }]) {
    app.fileManager.trashFile = () => Promise.reject(reason)
    await assert.rejects(store.withdraw(at, 'xyz'), e => e instanceof Error && e.message === '删除失败')
    assert.equal(source.text, intact)
  }
  for (const value of [false, undefined, true]) {
    app.fileManager.trashFile = async () => value
    await assert.rejects(store.withdraw(at, 'xyz'), /未删除/)
    assert.equal(source.text, intact)
  }
  const targetFile = files.get(at.path)
  app.fileManager.trashFile = async () => { files.delete(at.path); return false }
  await assert.rejects(store.withdraw(at, 'xyz'), /状态异常/)
  assert.equal(source.text, saved)
  files.set(at.path, targetFile)
  source.text = intact
  app.fileManager.trashFile = async (file) => {
    files.delete(file.path)
    dir.children = dir.children.filter((x) => x !== file)
  }
  await store.withdraw(at, 'xyz')
  assert.equal(source.text, saved)
  assert.equal(await store.lookup('at'), null)
  const original = source.text
  source.text += source.text
  await assert.rejects(store.withdraw(result, 'abc'), /重复/)
  assert.equal(f.text, snapshot)
  source.text = original
  await store.withdraw(result, 'abc')
  assert(source.text.includes('the bank opened. ^src-abc'))
  assert(source.text.includes('#^ctx-def'))
  await assert.rejects(store.withdraw(result, 'def'), /变化/)
  f.text = f.text
    .replace('<!-- voc-context ghi', '**个人笔记** 自定义字段\n\n<!-- voc-context ghi')
    .replace('<!-- /voc-sense ghi', '## 手写标题\n**备注** 不能丢\n<!-- /voc-sense ghi')
  const left = await store.lookup('bank')
  assert.equal(left.entryId, job.id)
  assert.equal(left.contexts.length, 2)
  assert.equal(left.senses.length, 2)
  await store.withdraw(left, 'ghi')
  assert.equal((await store.lookup('bank')).senses.length, 1)
  assert(f.text.includes('手写内容'))
  assert(source.text.endsWith('The river bank. ^old\r\n'))
  assert(
    f.text.includes('**个人笔记** 自定义字段') && f.text.includes('## 手写标题\n**备注** 不能丢'),
  )
  const another = new TFile('Reading/Another.md', 'A bank.')
  files.set(another.path, another)
  const bulk = new Store(
    app,
    (p) => p === source.path || p === another.path,
    () => dir.path,
  )
  await bulk.save({
    ...job,
    path: another.path,
    id: 'more',
    line: another.text,
    col: 2,
    senseId: 'abc',
  })
  const whole = await bulk.lookup('bank')
  const before = source.text,
    second = another.text
  another.text = 'changed'
  await assert.rejects(bulk.withdraw(whole, null), /缺失/)
  assert.equal(source.text, before)
  another.text = second
  const trash = app.fileManager.trashFile
  app.fileManager.trashFile = async () => {
    throw Error('blocked')
  }
  await assert.rejects(bulk.withdraw(whole, null), /blocked/)
  assert.equal(source.text, before)
  assert.equal(another.text, second)
  app.fileManager.trashFile = async () => { another.text = 'concurrent'; throw Error('blocked') }
  await assert.rejects(bulk.withdraw(whole, null), /撤回未完成/)
  assert.equal(another.text, 'concurrent')
  assert.equal(source.text, before)
  another.text = second
  app.fileManager.trashFile = trash
  await bulk.withdraw(whole, null)
  assert(!source.text.includes('#^ctx-') && another.text === 'A bank.')
  const external = await bulk.save({
    ...job,
    path: another.path,
    id: 'linked',
    line: another.text,
    col: 2,
  })
  app.metadataCache = {
    resolvedLinks: { 'Note.md': { [another.path]: 1 } },
    getCache: () => ({ embeds: [{ link: 'Reading/Another#^src-linked' }] }),
    getFileCache: () => null,
  }
  await bulk.withdraw(external, null)
  assert.equal(another.text, 'A bank. ^src-linked')
  console.log('PASS: orphan anchor removal and external embed protection')
  assert.equal(await bulk.lookup('bank'), null)
  console.log(
    'PASS: multi-file withdrawal, preflight, rollback, editor save failure, handwritten notes',
  )
  console.log('PASS: withdrawal, rollback, duplicate, stale, shared sense, last context')
  console.log(
    'PASS: partial save/retry, queue, repeats, two senses, three contexts, CRLF, blocks, permission, conflict, notes, editor transaction',
  )
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
