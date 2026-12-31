const { execFileSync } = require('node:child_process')
const path = require('node:path')
const cwd = require('./paths.cjs').root
for (const test of [
  'assistant-view.cjs',
  'mobile-basket.cjs',
  'basket-recovery.cjs',
  'basket-render.cjs',
  'f6-basket.cjs',
  'basket-remove.cjs',
  'f7-local.cjs',
  'f9-audit.cjs',
  'settings-order.cjs',
  'book-navigation.cjs',
  'book-index.cjs',
  'book-search.cjs',
  'book-mount.cjs',
  'store-check.cjs',
  'f5-check.cjs',
  'withdraw-ui.cjs',
  'selection-check.cjs',
  'appearance-check.cjs',
  'appearance-preview.cjs',
  'custom-check.cjs',
  'ai-range.cjs',
  'ai-budget.cjs',
  'ai-source.cjs',
  'lookup-check.cjs',
  'transport-check.cjs',
  'capture-lookup.cjs',
  'back-check.cjs',
  'card-check.cjs',
  'card-position.cjs',
]) {
  execFileSync(process.execPath, [path.join(__dirname, '../tests/unit', test)], {
    cwd,
    stdio: 'inherit',
  })
}
