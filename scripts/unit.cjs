const { execFileSync } = require('node:child_process')
const path = require('node:path')
const cwd = require('./paths.cjs').root
for (const test of [
  'assistant-view.cjs',
  'mobile-basket.cjs',
  'book-navigation.cjs',
  'store-check.cjs',
  'appearance-check.cjs',
  'custom-check.cjs',
  'lookup-check.cjs',
  'card-check.cjs',
]) {
  execFileSync(process.execPath, [path.join(__dirname, '../tests/unit', test)], {
    cwd,
    stdio: 'inherit',
  })
}

execFileSync(process.execPath, ['tests/card-position.cjs'], { cwd, stdio: 'inherit' })
