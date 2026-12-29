const { execFileSync } = require('node:child_process')
const path = require('node:path')
const cwd = require('./paths.cjs').root
for (const test of [
  'assistant-view.cjs',
  'mobile-basket.cjs',
  'book-navigation.cjs',
  'store-check.cjs',
  'selection-check.cjs',
  'appearance-check.cjs',
  'custom-check.cjs',
  'lookup-check.cjs',
  'transport-check.cjs',
  'card-check.cjs',
  'card-position.cjs',
]) {
  execFileSync(process.execPath, [path.join(__dirname, '../tests/unit', test)], {
    cwd,
    stdio: 'inherit',
  })
}
