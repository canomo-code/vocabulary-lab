const assert = require('node:assert/strict')
const js = require('esbuild').buildSync({
  entryPoints: ['src/assistant-view.ts'],
  bundle: true,
  write: false,
  format: 'cjs',
  external: ['obsidian'],
}).outputFiles[0].text
const mod = {}
const notices = []
new Function('module', 'require', js)(mod, () => ({
  ItemView: class {},
  Notice: class {
    constructor(text) {
      notices.push(text)
    }
  },
}))
let native = false,
  change
global.document = { body: {} }
global.MutationObserver = class {
  constructor(cb) {
    change = cb
  }
  observe() {}
}
const leaves = []
let revealed = 0,
  command,
  ready,
  seen = false
const workspace = {
  containerEl: { ownerDocument: document },
  detachLeavesOfType(type) {
    assert.equal(type, 'vocabulary-lab-assistant')
    leaves.length = 0
  },
  on() {},
  getLeavesOfType: (type) => (type === 'outline' ? [] : leaves),
  getRightLeaf(split) {
    assert.equal(split, false)
    return {
      getRoot() {
        return null
      },
      async setViewState(state) {
        assert.deepEqual(state, { type: 'vocabulary-lab-assistant', active: false })
        await Promise.resolve()
        leaves.push(this)
      },
    }
  },
  async revealLeaf(leaf) {
    assert.equal(leaf, leaves[0])
    revealed++
  },
  onLayoutReady(cb) {
    ready = cb
  },
}
const lab = {
  current: () => ({}),
  ok: () => true,
  register() {},
  registerEvent() {},
  enabled: true,
  flow: {},
  app: {
    workspace,
    loadLocalStorage: () => seen,
    saveLocalStorage: (_, value) => {
      seen = value
    },
  },
  registerView(type, create) {
    this.makeView = create
    assert.equal(type, 'vocabulary-lab-assistant')
  },
  removeCommand(id) {
    assert.equal(id, 'show-assistant')
    command = undefined
  },
  addCommand(c) {
    command = c.callback
  },
}
const tick = () => new Promise((resolve) => setImmediate(resolve))
;(async () => {
  mod.exports.registerAssistant(lab, () => native)
  ready()
  assert.equal(command, undefined)
  assert.equal(lab.makeView, undefined)
  native = true
  change()
  const view = lab.makeView({})
  const sidebar = {}
  view.contentEl = { ownerDocument: sidebar }
  view.app = lab.app
  let opened
  lab.flow.list = (doc) => {
    opened = doc
  }
  await view.launch(false)
  assert.equal(opened, sidebar)

  ready()
  command()
  await tick()
  assert.equal(leaves.length, 1)
  assert.equal(revealed, 1)
  ready()
  await tick()
  assert.equal(leaves.length, 1)
  assert.equal(notices.length, 1)
  leaves.pop()
  command()
  await tick()
  assert.equal(leaves.length, 1)
  assert.equal(revealed, 2)
  native = false
  change()
  assert.equal(command, undefined)
  assert.equal(leaves.length, 0)
  native = true
  change()
  await tick()
  assert.equal(leaves.length, 1)
  console.log('PASS assistant: single right leaf, simultaneous open, restore, one-time notice')
})()
