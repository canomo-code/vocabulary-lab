// Same Store and in-memory Vault gates in Node and the isolated Windows renderer.
module.exports = async function safety(Store, TFile, TFolder) {
  const make = (C, values) =>
    Object.create(
      C.prototype,
      Object.fromEntries(
        Object.entries(values).map(([k, value]) => [k, { value, writable: true }]),
      ),
    )
  const file = (path, text) => make(TFile, { path, name: path.split('/').pop(), text })
  const check = (v, k) => {
    if (!v) throw Error('F5 ' + k)
  }
  const results = []
  for (const mode of [
    'control',
    'same',
    'case',
    'nfc',
    'replace',
    'source',
    'permission',
    'withdraw',
  ]) {
    const folder = make(TFolder, { path: 'Words', children: [] })
    const files = new Map([['Words', folder]])
    let allowed = true,
      writes = 0,
      trash = 0,
      release,
      entered,
      gate,
      held = false
    const put = (f) => {
      files.set(f.path, f)
      if (f.path.startsWith('Words/')) folder.children.push(f)
      return f
    }
    const a = put(file('Read/A.md', 'A bank.')),
      b = put(file('Read/B.md', 'A bank.'))
    const lemma = mode === 'nfc' ? 'café' : 'bank'
    const job = (f, id) => ({
      id,
      word: 'bank',
      lemma,
      path: f.path,
      row: 0,
      col: 2,
      line: f.text,
      sentence: f.text,
      stamp: '',
      pos: 'noun',
      zh: 'bank',
      meaning: 'bank',
      en: '',
      senseId: '',
    })
    const vault = {
      getAbstractFileByPath: (p) => files.get(p),
      async read(f) {
        if (f === gate && !held) {
          held = true
          entered()
          await new Promise((r) => (release = r))
        }
        return f.text
      },
      async create(p, t) {
        check(!files.has(p), 'create conflict')
        writes++
        return put(file(p, t))
      },
      async process(f, fn) {
        const next = fn(f.text)
        writes++
        f.text = next
      },
      adapter: { exists: async (p) => files.has(p) },
    }
    const app = {
      vault,
      workspace: { getLeavesOfType: () => [] },
      fileManager: {
        trashFile: async (f) => {
          trash++
          files.delete(f.path)
          folder.children.splice(folder.children.indexOf(f), 1)
        },
      },
    }
    const store = new Store(
      app,
      (p) => allowed && p.startsWith('Read/'),
      () => folder.path,
    )
    const first = await store.save(job(a, 'aa'))
    const target = files.get(first.path),
      old = target.text,
      original = b.text
    check((await store.lookup(lemma)).contexts.length === 1, 'preview')
    writes = 0
    if (mode === 'withdraw') {
      const both = await store.save(job(b, 'bb'))
      app.metadataCache = {
        resolvedLinks: { 'Read/Ref.md': { [a.path]: 1, [b.path]: 1 } },
        getCache: () => ({ embeds: [{ link: 'Read/A#^src-aa' }] }),
      }
      writes = 0
      await store.withdraw(both, null, await store.previewWithdrawal(both, null))
      check(
        a.text === 'A bank. ^src-aa' &&
          b.text === 'A bank.' &&
          trash === 1 &&
          writes === 2 &&
          !files.has(first.path),
        'external',
      )
      results.push({ mode, writes, trash, externalKept: true, orphanRemoved: true })
      continue
    }
    gate = mode === 'replace' ? target : b
    const at = new Promise((r) => (entered = r))
    const task = store.save(job(b, 'bb')).then(
      () => true,
      () => false,
    )
    await Promise.race([
      at,
      task.then(() => {
        throw Error('missing gate')
      }),
    ])
    if (mode === 'same') folder.children.push(file(first.path, 'conflict'))
    if (mode === 'case') put(file('Words/VOC-BANK.md', 'conflict'))
    if (mode === 'nfc') put(file('Words/VOC-cafe\u0301.md', 'conflict'))
    if (mode === 'replace') {
      const f = file(first.path, old)
      files.set(f.path, f)
      folder.children[0] = f
    }
    if (mode === 'source') files.set(b.path, file(b.path, b.text))
    if (mode === 'permission') allowed = false
    release()
    const success = await task
    check(held && success === (mode === 'control') && !trash, mode)
    if (success)
      check(
        writes === 2 && b.text.includes('#^ctx-bb|') && target.text.includes('^ctx-bb'),
        'control',
      )
    else
      check(
        !writes &&
          target.text === old &&
          b.text === original &&
          files.get(b.path).text === original &&
          files.get(first.path).text === old,
        mode + ' stale',
      )
    results.push({ mode, entered: held, released: true, finished: true, success, writes, trash })
  }
  return results
}
