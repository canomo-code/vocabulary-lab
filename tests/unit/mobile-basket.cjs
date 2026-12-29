const assert = require('node:assert/strict')
const Platform = { isMobile: true }
function load(name) {
  const code = require('esbuild').buildSync({
    entryPoints: ['src/' + name + '.ts'],
    bundle: true,
    write: false,
    format: 'cjs',
    external: ['obsidian'],
  }).outputFiles[0].text
  const output = {}
  // Android 1.16.2 does not export WorkspaceMobileDrawer at runtime.
  new Function('module', 'require', code)(output, () => ({ Platform }))
  return output.exports
}
const { basketTarget, basketMode } = load('mobile-basket')
const { shell } = load('layout')
const classes = new Set()
const body = { classList: { contains: (name) => classes.has(name) } }
const ws = { containerEl: { ownerDocument: { body } } }
const header = {
  getClientRects: () => [1],
  getBoundingClientRect: () => ({ height: 36 }),
  style: { visibility: 'visible', opacity: '1', pointerEvents: 'auto' },
}
const actions = {
  ...header,
  ownerDocument: { defaultView: { getComputedStyle: (el) => el.style } },
  closest: () => header,
}
for (const value of [null, undefined, {}, [], 'invalid', 'auto', 'hidden', 'float']) {
  assert.equal(basketMode({ loadLocalStorage: () => value }),
    value === 'hidden' || value === 'float' ? value : 'auto')
}
for (const host of [null, actions]) {
  for (const mode of ['auto', 'hidden', 'float']) {
    for (const count of [0, 1, 100]) {
      classes.add('has-native-chrome')
      assert.equal(shell(ws), 'native')
      assert.equal(
        basketTarget(mode, count, shell(ws), host),
        count && mode !== 'hidden' ? 'float' : 'none',
      )
      classes.clear()
      assert.equal(shell(ws), 'drawer')
      for (const opacity of ['1', '0', '1']) {
        header.style.opacity = opacity
        assert.equal(basketTarget(mode, count, shell(ws), host), host ? 'header' : 'none')
      }
    }
  }
}
Platform.isMobile = false
classes.add('has-native-chrome')
assert.equal(shell(ws), 'dock')
assert.equal(basketTarget('auto', 1, shell(ws), actions), 'header')
header.style.visibility = 'hidden'
assert.equal(basketTarget('auto', 1, shell(ws), actions), 'pane')
assert.equal(basketTarget('auto', 1, shell(ws), null), 'pane')
assert.equal(basketTarget('auto', 0, shell(ws), null), 'none')
console.log('PASS basket: native switch, mobile header fade, desktop pane, empty and hidden')
