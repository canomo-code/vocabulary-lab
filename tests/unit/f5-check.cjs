const fs = require('node:fs'),
  ts = require('typescript'),
  assert = require('node:assert/strict')
class TFile {}
class TFolder {}
const mock = { TFile, TFolder, MarkdownView: class {} }
const variants = require('./f5-variants.json')
let modules, variant
let folds = 0
function load(name) {
  if (modules[name]) return modules[name]
  const out = (modules[name] = {})
  let source = fs.readFileSync('src/' + name + '.ts', 'utf8').replace(/\r\n/g, '\n')
  if (name === 'store' && variant !== 'baseline') {
    assert.equal(source.split(variants.baseline).length, 2)
    source = source.replace(variants.baseline, variants[variant])
  }
  Function(
    'exports',
    'require',
    ts.transpile(source, {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    }),
  )(out, (id) => (id === 'obsidian' ? mock : load(id.slice(2))))
  if (name === 'entry-format') {
    const orig = out.fold
    out.fold = (s) => {
      folds++
      return orig(s)
    }
  }
  return out
}
async function test() {
  modules = {}
  console.log('F5.1 variant', variant)
  const { Store } = load('store')
  const rows = await require('./f5-safety.cjs')(Store, TFile, TFolder)
  console.log('F5.2', JSON.stringify(rows))
  const folder = Object.assign(new TFolder(), { path: 'Words', children: [] })
  const store = new Store(
    { vault: { getAbstractFileByPath: () => folder } },
    () => true,
    () => folder.path,
  )
  for (const [lemma, existing] of [
    ['bank', 'BANK'],
    ['café', 'cafe\u0301'],
    ['kelvin', '\u212Aelvin'],
    ['İ', 'i\u0307'],
    ['bank', 'bank'],
  ]) {
    const name = 'VOC-' + existing + '.md',
      path = 'Words/' + name
    folder.children = [{ name, path }]
    assert.equal(store.path(lemma), path)
    folder.children.push({ name: 'VOC-' + lemma + '.md', path: 'other' })
    assert.throws(() => store.path(lemma))
  }
  console.log('F5.2 exact, case, decomposed NFC, Kelvin and dotted I collisions 5/5')
  for (const n of [0, 1000, 10000]) {
    folder.children = Array.from({ length: n }, (_, i) => ({ name: 'VOC-unrelated' + i + '.md' }))
    folds = 0
    assert.equal(store.path('bank'), 'Words/VOC-bank.md')
    console.log('F5.1 path', n, 'fold calls', folds)
    if (variant === 'baseline') assert.equal(folds, n + 1)
    else assert.equal(folds, 1)
  }
}
async function run() {
  for (variant of ['baseline', 'trial1', 'trial2']) await test()
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
