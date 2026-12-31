// Exercise the real per-modal lookup helper with deterministic in-flight reads.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  ts = require('typescript')
class MarkdownView {
  getMode() {
    return 'source'
  }
}
function load(file, extra = '') {
  const out = {}
  const src = fs.readFileSync('src/' + file + '.ts', 'utf8') + extra
  Function(
    'exports',
    'require',
    ts.transpile(src, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }),
  )(out, (k) =>
    k === 'obsidian' ? { MarkdownView, Platform: {} } : k === './core' ? load('core') : {},
  )
  return out
}
const { captureLookup } = load('flow', '\nexport {captureLookup}')
const listeners = new Map()
const directories = { Words: {}, Other: {} }
function makeFile(parent) {
  return { parent, stat: { mtime: 1, size: 10 } }
}
const files = { Words: makeFile(directories.Words), Other: makeFile(directories.Other) }
const leaves = []
const app = {
  vault: {
    on(k, cb) {
      const ref = { k, cb }
      listeners.set(ref, cb)
      return ref
    },
    offref(r) {
      listeners.delete(r)
    },
    getFileByPath(p) {
      const [dir, name] = p.split('/')
      return name === 'VOC-bank.md' ? files[dir] : null
    },
    getFolderByPath: (p) => directories[p],
  },
  workspace: { getLeavesOfType: () => leaves },
}
async function run() {
  for (const mode of [
    'same',
    'folder',
    'replace',
    'mtime',
    'size',
    'modify',
    'rename',
    'delete',
    'create',
    'editor',
    'fail',
    'settled',
    'missing',
  ]) {
    const jobs = []
    const store = { lookup: () => new Promise((resolve, reject) => jobs.push({ resolve, reject })) }
    const session = captureLookup(app, store)
    const read = () =>
      session.lookup(
        mode === 'missing' ? 'no-file' : 'bank',
        mode === 'folder' && jobs.length ? 'Other' : 'Words',
      )
    const a = read()
    if (mode === 'replace') files.Words = makeFile(directories.Words)
    if (mode === 'mtime' || mode === 'size') files.Words.stat[mode]++
    for (const { k, cb } of listeners.keys()) if (k === mode) cb(files.Words)
    if (mode === 'editor')
      leaves.push({ view: Object.assign(new MarkdownView(), { file: files.Words }) })
    if (mode === 'fail') {
      jobs[0].reject(Error('fixture'))
      await assert.rejects(a, /fixture/)
    }
    if (mode === 'settled') {
      jobs[0].resolve(1)
      await a
    }
    const b = read()
    assert.equal(jobs.length, mode === 'same' ? 1 : 2, mode)
    assert.equal(a === b, mode === 'same', mode)
    jobs[0].resolve(1)
    if (mode !== 'fail') assert.equal(await a, 1)
    if (mode === 'modify') assert.equal(read(), b, 'old completion cleared a newer task')
    jobs[1]?.resolve(2)
    assert.equal(await b, mode === 'same' ? 1 : 2)
    leaves.length = 0
    session.close()
    assert.equal(listeners.size, 0)
    console.log('F4.1', mode, 'queries', jobs.length, 'listeners', listeners.size)
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
