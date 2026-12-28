const fs = require('node:fs')
const path = require('node:path')
const { root } = require('./paths.cjs')
const out = path.join(root, 'dist', 'vocabulary-lab')
fs.mkdirSync(out, { recursive: true })
require('esbuild').buildSync({
  entryPoints: ['src/main.ts'],
  bundle: true,
  external: ['obsidian', '@codemirror/view'],
  format: 'cjs',
  target: 'es2020',
  define: { INSTALL_BUILD: 'true' },
  outfile: path.join(out, 'main.js'),
})
for (const name of ['styles.css', 'manifest.json']) {
  fs.copyFileSync(path.join(root, name), path.join(out, name))
}
