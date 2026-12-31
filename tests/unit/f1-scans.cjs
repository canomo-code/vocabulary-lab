module.exports = async function scans({ book, file, folder, note, el, bodies }) {
  const results = []
  for (const mode of ['single', 'double', 'different', 'close']) {
    const jobs = [],
      active = [],
      stats = { mode, heads: 0, bodies: 0, peak: 0, saves: 0 }
    let pending = 0,
      body = false
    const start = performance.now()
    for (let i = 0; i < (mode === 'single' ? 1 : 2); i++) {
      // A Lab owns one current folder. Distinct directories use independent instances.
      let b = active[0]?.b
      if (!b || mode === 'different') {
        const path = 'Words-F' + i
        const clone = (obj, props) =>
          Object.create(
            Object.getPrototypeOf(obj),
            Object.fromEntries(
              Object.entries(props).map(([k, value]) => [k, { value, writable: true }]),
            ),
          )
        const entries = bodies.map((text, j) =>
          clone(file, {
            path: path + '/VOC-test' + j + '.md',
            name: 'VOC-test' + j + '.md',
            basename: 'VOC-test' + j,
            stat: { mtime: 1, size: text.length },
            text,
          }),
        )
        const dir = clone(folder, { path, children: entries })
        const vault = {
          getAbstractFileByPath: (p) => [note, dir, ...entries].find((f) => f.path === p),
          async cachedRead(f) {
            const head = !body
            if (head) {
              stats.heads++
              stats.peak = Math.max(stats.peak, ++pending)
            } else stats.bodies++
            await new Promise((r) => setTimeout(r, 0))
            if (head) pending--
            return f.text
          },
        }
        const app = {
          vault,
          workspace: { getLeavesOfType: () => [] },
          loadLocalStorage: () => [],
          saveLocalStorage(k, rows) {
            if (k !== 'vl-book-times' || rows.length !== 40) throw Error('partial')
            stats.saves++
          },
        }
        const store = new book.l.flow.store.constructor(
          app,
          () => true,
          () => path,
        )
        const read = store.read.bind(store)
        store.read = (...args) => {
          body = true
          try {
            return read(...args)
          } finally {
            body = false
          }
        }
        b = Object.assign(Object.create(book), {
          pages: new Map(),
          positions: new Map(),
          identities: new Map(),
          dates: new WeakMap(),
          parsed: new WeakMap(),
          revisions: new WeakMap(),
          reading: new WeakMap(),
          l: {
            app,
            enabled: true,
            cfg: { folder: path },
            appearance: { managed: (p) => p.startsWith(path + '/VOC-') },
            flow: { store },
            current: () => null,
          },
          article: (frag) => frag.createEl('article'),
        })
      }
      const view = { file: note, contentEl: el(), containerEl: el(), getMode: () => 'preview' }
      const page = { root: el(), path: note.path, count: 0, chunks: [] }
      page.root.dataset.folder = b.l.cfg.folder
      b.pages.set(view, page)
      active.push({ b, view, page })
      jobs.push(Object.getPrototypeOf(book).load.call(b, view, page))
    }
    try {
      if (mode === 'close') active[0].b.close(active[0].view)
      await Promise.all(jobs)
      stats.ms = +(performance.now() - start).toFixed(2)
      stats.pages = active
        .filter(({ b, view }) => b.pages.has(view))
        .map(({ page }) => [
          page.files.length,
          page.count,
          page.scan.ready,
          page.root.all?.filter((e) => e.tag === 'article').length ??
            page.root.querySelectorAll('article').length,
        ])
      results.push(stats)
      if (
        stats.pages.length !== (mode === 'double' || mode === 'different' ? 2 : 1) ||
        stats.pages.some((p) => String(p) !== '40,3,true,3')
      )
        throw Error(JSON.stringify(stats))
    } finally {
      for (const { b, view } of active) b.close(view)
      stats.livePages = active.reduce((n, { b }) => n + b.pages.size, 0)
      stats.pending = pending
    }
  }
  return results
}
