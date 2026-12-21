const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const api = {}
new Function(
  'exports',
  ts.transpileModule(fs.readFileSync('src/appearance-format.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText,
)(api)
const { parseLook, exportLook } = api
const sample = parseLook(fs.readFileSync('docs/jade.json', 'utf8'))
assert.equal(sample.style, 'custom')
assert.equal(sample.overrides['example-size'], 19)
assert.deepEqual(parseLook(exportLook(sample)), sample)
const data = JSON.parse(exportLook(sample))
const withFields = (patch) => parseLook(JSON.stringify({ ...data, ...patch }))
assert.deepEqual(withFields({ overrides: undefined }).overrides, {})
for (const patch of [
  { version: 2 },
  { format: 'css' },
  { color: 'red' },
  { size: '18' },
  { size: 25 },
  { space: 1.31 },
  { space: null },
  { font: 'url(x)' },
  { css: '*' },
  { overrides: null },
  { overrides: { 'head-size': 99 } },
  { overrides: { ink: 'url(https://example.com)' } },
  { overrides: { constructor: 'x' } },
  { overrides: { 'example-color': '#fff' } },
])
  assert.throws(() => withFields(patch))
for (const invalid of ['{', 'null', '[]', '{"__proto__":{}}', '字'.repeat(6000)])
  assert.throws(() => parseLook(invalid))
for (const key of api.accents)
  assert.equal(withFields({ overrides: { [key]: '#1100ff' } }).overrides[key], '#1100ff')
for (const key of api.sizes)
  assert.equal(withFields({ overrides: { [key]: 48 } }).overrides[key], 48)
console.log('Appearance format and sample passed')

// Exercise the production apply path without launching Obsidian.
const appearance = {}
const compiled = ts.transpileModule(fs.readFileSync('src/appearance.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
new Function('exports', 'require', compiled)(appearance, (id) =>
  id === './appearance-format' ? api : {},
)
const props = new Map()
const el = {
  dataset: {},
  style: {
    setProperty(key, value) {
      if (value) props.set(key, value)
      else props.delete(key)
    },
    getPropertyValue(key) {
      return props.get(key)
    },
    removeProperty(key) {
      props.delete(key)
    },
  },
}
const apply = (look) => appearance.Appearance.prototype.apply.call({ look }, el)
apply(sample)
assert.equal(props.get('--vl-head-size'), '32px')
assert.equal(props.get('--vl-example-size'), '19px')
assert.equal(props.get('--vl-line'), '#74998D')
apply(withFields({ overrides: {} }))
assert.equal(props.size, 4)
apply(sample)
apply({ style: 'classic' })
assert.equal(props.size, 0)
assert.equal(el.dataset.vlStyle, 'classic')
console.log('Appearance switching and cleanup passed')
