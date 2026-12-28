const assert = require('node:assert/strict')
const code = require('esbuild').buildSync({
  entryPoints: ['src/book-navigation.ts'],
  bundle: true,
  write: false,
  format: 'cjs',
}).outputFiles[0].text
const mod = {}
new Function('module', code)(mod)
const { bookNavigation } = mod.exports
const classes = new Set()
const body = {
  classList: {
    contains: (name) => classes.has(name),
    toggle: (name, state) => (state ? classes.add(name) : classes.delete(name)),
  },
}
const hidden = 'is-hidden-nav'
for (const mode of ['native', 'classic', 'missing', 'partial', 'throws']) {
  const app = {}
  const calls = []
  if (mode !== 'missing') {
    app.mobileNavbar = {
      hideNavigation() {
        if (mode === 'throws') throw Error('unavailable')
        calls.push('hide')
        classes.add(hidden)
      },
      restoreNavigation() {
        if (mode === 'throws') throw Error('unavailable')
        calls.push('restore')
        classes.delete(hidden)
      },
    }
    if (mode === 'partial') delete app.mobileNavbar.restoreNavigation
  }
  const show = bookNavigation(app, body)
  classes.add(hidden)
  show(false)
  show(true)
  assert(classes.has(hidden), 'preserve navigation hidden by another view')
  classes.clear()
  show(false)
  show(false)
  assert(classes.has(hidden))
  show(true)
  show(true)
  assert(!classes.has(hidden))
  assert.deepEqual(calls, ['native', 'classic'].includes(mode) ? ['hide', 'restore'] : [])
  if (app.mobileNavbar) {
    app.mobileNavbar.hiddenForKeyboard = true
    show(false)
    assert(!classes.has(hidden))
  }
}
console.log('PASS book navigation: paired calls, older shells, keyboard, ownership and cleanup')
