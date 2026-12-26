const assert = require('node:assert/strict')
module.exports = async (p) => {
  const result = await p.evaluate(async () => {
    const v = app.vault,
      lab = app.plugins.plugins['vocabulary-lab']
    if (
      v.getName() !== 'VocabularyLab' ||
      [...app.plugins.enabledPlugins].some((k) => /sync/i.test(k))
    )
      throw Error('wrong vault')
    const base = 'ReadingProbe-' + Date.now(),
      folder = base + '/Words'
    const old = lab.cfg,
      flow = lab.flow,
      start = flow.start,
      leaf = app.workspace.getLeaf()
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const expect = (ok, msg) => {
      if (!ok) throw Error(msg)
    }
    const original = 'First willow.\\\r\n  Next **willow** and willow.  \r\n~~~\r\ncode\r\n~~~'
    await v.createFolder(base)
    await v.createFolder(folder)
    try {
      let hit
      flow.start = async (_, h) => {
        hit = h
      }
      const open = async (f) => {
        await leaf.openFile(f, { state: { mode: 'preview' } })
        await wait(550)
      }
      const select = async (word, fallback = false) => {
        const el = lab.current().contentEl.querySelector('.markdown-preview-view .el-p p')
        expect(el, 'no paragraph')
        if (fallback) lab.sections.delete(el.parentElement)
        const node = el.lastChild,
          i = node.data.lastIndexOf(word),
          range = document.createRange()
        range.setStart(node, i)
        range.setEnd(node, i + word.length)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
        await wait(160)
        expect(
          lab.button?.getBoundingClientRect().width && lab.last?.raw === word,
          'missing menu: ' + el.outerHTML,
        )
        hit = null
        await lab.show(lab.last, 'edit')
        expect(hit?.word === word, 'missing hit: ' + el.outerHTML)
        return hit
      }
      const file = await v.create(base + '/Imported.md', original)
      await open(file)
      lab.cfg = { ...old, folder, sources: [base], button: 'float' }
      const h = await select('willow')
      expect(h.row === 1 && h.col === 22, 'wrong position ' + JSON.stringify(h))
      const entry = await flow.store.save({
        ...h,
        id: 'probeabc',
        path: file.path,
        lemma: 'willow',
        pos: '',
        en: '',
        zh: '树',
        meaning: '树',
        senseId: '',
      })
      await wait(750)
      const text = await v.read(file)
      expect(
        text.includes('and [[') && text.includes('   ^src-probeabc\r\n~~~'),
        'wrong source ' + JSON.stringify(text),
      )
      expect(
        app.metadataCache.getFileCache(file)?.blocks?.['src-probeabc']?.position.end.line === 1,
        'block not indexed',
      )
      expect(
        !lab.current().contentEl.querySelector('.el-p p').textContent.includes('^src-'),
        'visible ID',
      )
      await v.modify(file, text.replace('   ^src-probeabc', ' ^src-probeabc  '))
      await wait(650)
      expect((await flow.store.repairBlocks(file)) === 1, 'repair failed')
      expect((await v.read(file)) === text, 'repair changed source')
      await wait(500)
      await flow.store.withdraw(entry, null)
      const restored = await v.read(file)
      const mixed = await v.create(
        base + '/Mixed.md',
        '![[missing-fixture.png]]\nAn [old](note) maple grows.',
      )
      await open(mixed)
      await select('maple')
      const next = await v.create(base + '/New.md', 'A maple grows.')
      await open(next)
      await select('maple')
      await select('maple', true)
      return {
        base,
        menu: true,
        hit: [h.row, h.col],
        indexed: true,
        restored: restored === original,
        fallback: true,
      }
    } finally {
      lab.cfg = old
      flow.start = start
      lab.reset()
    }
  })
  console.log(result)
  assert.equal(result.restored, true)
}
