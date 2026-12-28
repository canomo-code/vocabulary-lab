const assert = require('node:assert/strict')
const code = require('esbuild').buildSync({
  entryPoints: ['src/mobile-basket.ts'],
  bundle: true,
  write: false,
  format: 'cjs',
}).outputFiles[0].text
const output = {}
new Function('module', code)(output)
const { basketTarget, basketMode } = output.exports
for (const header of [false, true]) {
  for (const mode of ['auto', 'hidden', 'float']) {
    for (const count of [0, 1, 100]) {
      assert.equal(basketTarget(mode, count, false, header), header ? 'header' : 'none')
      assert.equal(
        basketTarget(mode, count, true, header),
        count && mode !== 'hidden' ? 'float' : 'none',
      )
    }
  }
}
assert.equal(basketMode({ loadLocalStorage: () => null }), 'auto')
console.log('PASS mobile basket: native and legacy headers, empty, hidden, float, default')

const layoutCode = require('esbuild').buildSync({
  entryPoints: ['src/layout.ts'],
  bundle: true,
  write: false,
  format: 'cjs',
  external: ['obsidian'],
}).outputFiles[0].text
const layout = {}
class Drawer {}
new Function('module', 'require', layoutCode)(layout, () => ({ WorkspaceMobileDrawer: Drawer }))
const { shell, usableHeader } = layout.exports
const root = { body: { classList: new Set(), style: { getPropertyValue: () => '' } } }
const side = { ownerDocument: root, classList: new Set() }
const ws = { containerEl: { ownerDocument: root }, rightSplit: { containerEl: side } }
root.body.classList.contains = root.body.classList.has
side.classList.contains = side.classList.has
root.body.classList.add('has-native-chrome')
assert.equal(shell(ws), 'dock')
root.body.classList.clear()
ws.rightSplit = Object.assign(new Drawer(), { containerEl: side })
assert.equal(shell(ws), 'drawer')
side.classList.add('has-native-bottom-bar')
root.body.style.getPropertyValue = () => '96px'
assert.equal(shell(ws), 'drawer')
root.body.classList.add('has-native-chrome')
assert.equal(shell(ws), 'native')
side.classList.clear()
side.ownerDocument = { defaultView: {} }
assert.equal(shell(ws), 'native')
root.body.classList.clear()
assert.equal(shell(ws), 'drawer')
const ownerDocument = { defaultView: { getComputedStyle: (el) => el.style } }
const header = {
  getClientRects: () => [1],
  getBoundingClientRect: () => ({ height: 36 }),
  style: { visibility: 'visible', opacity: '1', pointerEvents: 'auto' },
}
const actions = { ...header, ownerDocument, closest: () => header }
assert.equal(usableHeader(actions), true)
header.style.visibility = 'hidden'
assert.equal(usableHeader(actions), false)
assert.equal(usableHeader(null), false)
console.log(
  'PASS layout: classic drawer, dock, independent sidebar, native controls, header visibility',
)
