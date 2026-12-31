const assert = require('node:assert/strict')
const { fixture, elements, api, tick } = require('./basket-recovery.cjs')

function setup() {
  const { f, drafts, disk, calls } = fixture(4)
  const [normal, partial, cleanup, denied] = drafts
  for (const [index, draft] of drafts.entries()) {
    draft.word = draft.lemma = ['one', 'bank', 'go', 'outside'][index]
    draft.path = ['Read/A.md', 'Read/B.md', 'Read/C.md', 'Other/A.md'][index]
    draft.status = '待确认'
  }
  Object.assign(partial, { partial: true, stage: 'targetVerified', receipt: {
    target: 'Words/VOC-bank.md', entryId: 'bankid', version: 3, block: 'src-bank', senseId: 'bank',
  } })
  Object.assign(cleanup, { partial: true, stage: 'sourceUnknown' })
  f.cleanup.add(cleanup)
  f.unsaved = true
  let permitted = true
  Object.assign(f.l, {
    enabled: true, cfg: { folder: 'Words' },
    permitted: path => permitted && path.startsWith('Read/'),
    selectable: path => permitted && path.startsWith('Read/'),
  })
  f.usable = api.Flow.prototype.usable
  const files = new Map(['Read/A.md', 'Read/B.md', 'Read/C.md', 'Words/VOC-bank.md', 'Words/VOC-go.md']
    .map(path => [path, { path }]))
  const opened = [], edited = [], writes = []
  f.app.vault = {
    getFileByPath: path => files.get(path) ?? null,
    getAbstractFileByPath: path => files.get(path) ?? null,
    create() { writes.push('create') }, modify() { writes.push('modify') },
    process() { writes.push('process') }, delete() { writes.push('delete') },
  }
  f.app.workspace = { getLeaf: () => ({ openFile: async (file, state) => opened.push({ file, state }) }) }
  f.store = { targetPath: lemma => 'Words/VOC-' + lemma + '.md' }
  f.edit = draft => edited.push(draft.id)
  function list() {
    if (f.active?.modalEl.isConnected) f.active.close()
    elements.length = 0
    f.list()
    return elements.filter(el => el.cls === 'vl-basket-state').map(el => el.textContent)
  }
  const buttons = cls => elements.filter(el => el.cls === cls)
  async function click(button) {
    assert(button && !button.hidden && !button.disabled, 'missing or hidden action')
    button.onclick()
    await tick()
  }
  return { f, drafts, partial, cleanup, disk, calls, files, opened, edited, writes, list, buttons, click,
    revoke: () => { permitted = false } }
}

async function main() {
  const x = setup()
  const before = JSON.stringify(x.drafts)
  const states = x.list()
  assert.equal(states.length, 3, 'source outside permission remains hidden')
  assert.equal(states[0], '待确认', 'ordinary AI state remains visible')
  await x.click(x.buttons('vl-basket-row')[0])
  assert.deepEqual(x.edited, ['0'], 'ordinary edit control')
  console.log('F6.1 control: ordinary state and edit passed, visible', states.length)
  console.log('F6.1 states:', states.join(' / '))
  assert.deepEqual(states, ['待确认', '待补链接', '本机未保存'])

  x.list()
  const basket = x.f.active
  await x.click(x.buttons('vl-basket-open-source').find(el => el['aria-label']?.includes('bank')))
  assert.equal(basket.modalEl.isConnected, false, 'source navigation closes the basket')
  assert.equal(x.f.active, undefined, 'source navigation does not reopen the basket')
  assert.equal(x.opened.length, 1)
  assert.equal(x.opened[0].file, x.files.get('Read/B.md'))
  assert.equal(x.opened[0].state.state.mode, 'preview')
  assert.deepEqual(x.list(), states, 'return to basket retains status')
  await x.click(x.buttons('vl-basket-open-target').find(el => el['aria-label']?.includes('bank')))
  assert.equal(x.opened[1].file, x.files.get('Words/VOC-bank.md'))

  // A button is bound to the exact file and scope displayed by the row.
  x.list()
  x.files.delete('Words/VOC-bank.md')
  await x.click(x.buttons('vl-basket-open-target').find(el => el['aria-label']?.includes('bank')))
  assert.equal(x.opened.length, 2)
  x.files.set('Words/VOC-bank.md', { path: 'Words/VOC-bank.md' })
  x.list()
  x.files.set('Words/VOC-bank.md', { path: 'Words/VOC-bank.md' })
  await x.click(x.buttons('vl-basket-open-target').find(el => el['aria-label']?.includes('bank')))
  assert.equal(x.opened.length, 2)
  x.list()
  x.revoke()
  await x.click(x.buttons('vl-basket-open-source').find(el => el['aria-label']?.includes('bank')))
  assert.equal(x.opened.length, 2)
  x.f.active.close()
  assert.equal(JSON.stringify(x.drafts), before)
  assert.deepEqual([x.disk.writes, x.writes.length, x.calls.length], [0, 0, 0])
  console.log('F6.1 inspect: source and target 2, removed/replaced/denied opens 0, draft saves 0, note writes 0, AI 0')

  for (const stage of ['prepared', 'targetUnknown', 'sourceUnknown', undefined]) {
    const y = setup()
    y.partial.stage = stage
    assert.equal(y.list()[1], '待核对')
    y.f.active.close()
  }
  const z = setup()
  z.partial.partial = false
  z.partial.stage = undefined
  delete z.partial.receipt
  z.f.legacy.add(z.partial)
  const legacyBefore = JSON.stringify(z.partial)
  assert.equal(z.list()[1], '待核对')
  z.f.active.close()
  assert.equal(JSON.stringify(z.partial), legacyBefore)
  assert.equal(z.disk.writes, 0)
  console.log('F6.1 uncertain stages 4, legacy status read-only 1, automatic migrations 0')
  const missing = setup()
  delete missing.partial.receipt
  delete missing.partial.stage
  missing.files.delete('Words/VOC-bank.md')
  missing.list()
  assert.equal(missing.buttons('vl-basket-open-target').filter(el=>el['aria-label'].includes('bank')).length,0,
    'do not offer a missing target')
  assert.equal(missing.buttons('vl-basket-discard').length,1,'pending draft can be discarded separately')
  assert.equal(missing.disk.writes,0)
  missing.f.active.close()
  console.log('I.1 missing target hidden, discard available, no auto-save')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
