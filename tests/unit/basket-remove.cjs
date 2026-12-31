const assert = require('node:assert/strict')
const { fixture, elements, modules, El, tick } = require('./basket-recovery.cjs')
const last = (cls) => elements.findLast((e) => e.cls === cls)
const button = (text) => elements.findLast((e) => e.text === text)
const setup = (n, fail) => {
  const x = fixture(n, fail)
  const modal = x.f.createModal
  x.f.createModal = () => ({ onClose() {}, ...modal() })
  x.f.l.enabled = true
  x.f.active.contentEl.scrollTop = 75
  return x
}
async function test() {
  const x = setup(3)
  let edited
  x.f.edit = (d) => (edited = d)
  last('vl-basket-row').onclick()
  assert.equal(edited, x.drafts[2])
  console.log('H.0 normal edit OK')
  x.f.list()
  assert(last('vl-basket-remove'), 'missing direct remove')
  const doc = new EventTarget()
  let hidden = 0
  El.prototype.addEventListener = () => {}
  global.createFragment = () => new El()
  modules.obsidian.Notice = class {
    constructor() {
      this.messageEl = new El()
      this.containerEl = new El({ ownerDocument: doc, contains: () => false })
    }
    hide() {
      hidden++
    }
  }
  const drop = () => last('vl-basket-remove').onclick()
  const undo = () => button('撤销').onclick()
  const ids = (f) => f.drafts.map((d) => d.id)
  x.f.active.contentEl.scrollTop = 75
  x.drafts[2].extra.note = 'manual'
  drop()
  assert.deepEqual(ids(x.f), ['0', '1'])
  assert.equal(x.f.active.contentEl.scrollTop, 75)
  const stale = button('撤销')
  drop()
  stale.onclick()
  assert.deepEqual(ids(x.f), ['0'])
  undo()
  assert.deepEqual(ids(x.f), ['0', '1'])
  assert.equal(x.disk.writes, 3)
  assert.equal(hidden, 2)
  doc.dispatchEvent(new Event('pointerdown'))
  assert.equal(x.f.resultNotice, undefined)
  drop()
  last('clickable-icon vl-dismiss').onclick()
  undo()
  assert.deepEqual(ids(x.f), ['0'])
  drop()
  assert.equal(x.f.drafts.length, 0)
  x.f.active.close()
  undo()
  assert.equal(x.f.drafts.length, 0)
  console.log('H.1 last only, scroll, outside, close and empty OK')

  const y = setup(5)
  y.drafts[0].extra.note = 'manual'
  y.drafts[1].partial = true
  y.f.legacy.add(y.drafts[2])
  y.f.cleanup.add(y.drafts[3])
  y.f.usable = (d) => d.id !== '4'
  y.f.list()
  await y.click('vl-manage')
  await y.click('vl-select-all')
  assert.equal(last('vl-drop-selected').textContent, '移出词篓 · 1')
  await y.click('vl-drop-selected')
  assert.equal(y.disk.writes, 0)
  button('确认移出').onclick()
  assert.deepEqual(ids(y.f), ['1', '2', '3', '4'])
  assert.equal(y.disk.writes, 1)
  undo()
  assert.deepEqual(y.disk.data, y.drafts)
  assert.equal(y.disk.writes, 2)
  y.f.active.close()
  console.log('H.2 protected 3, denied 1, raw order and data preserved')

  const z = setup(2, (n) => n === 1)
  drop()
  assert.deepEqual(ids(z.f), ['0', '1'])
  assert.equal(z.f.resultNotice, undefined)
  assert.equal(z.f.cleanup.size, 0)
  z.f.persist()
  assert.equal(z.disk.data.length, 2)
  z.drafts[1].update = true
  drop()
  assert.equal(z.disk.writes, 2)
  button('确认移出').onclick()
  assert.equal(z.disk.writes, 3)
  z.f.usable = () => false
  undo()
  assert.deepEqual(ids(z.f), ['0'])
  console.log('H.3 failed save, edit confirmation, revoked undo OK')

  const retry = setup(1, (n) => n === 2)
  drop()
  undo()
  assert.equal(retry.f.unsaved, true)
  assert.equal(retry.f.drafts.length, 1)
  await retry.click('vl-retry-storage')
  assert.deepEqual(retry.disk.data, retry.drafts)
  retry.f.active.close()
  const a = setup(4)
  await a.batch()
  const request = a.f.running.get('0')
  const rows = elements.filter((e) => e.cls === 'vl-basket-remove')
  rows[0].onclick()
  assert(request.signal.aborted)
  undo()
  elements
    .filter((e) => e.cls === 'vl-basket-remove')
    .slice(-4)[2]
    .onclick()
  undo()
  a.calls[0].reply('late')
  await tick()
  assert.equal(a.f.drafts[0].zh, '')
  assert.match(a.f.drafts[0].status, /中断/)
  a.calls[1].reply()
  await tick()
  assert.deepEqual(
    a.calls.map((c) => c.id),
    ['0', '1', '3'],
  )
  a.calls[2].reply()
  await tick()
  assert.equal(a.f.running.size, 0)
  assert.equal(a.f.drafts[2].zh, '')
  a.f.active.close()
  console.log('H.4 aborted 1, late applied 0, queue 0,1,3; no replay')
  const b = setup(3)
  await b.click('vl-manage')
  await b.click('vl-select-all')
  last('vl-basket-row').onclick()
  await b.click('vl-drop-selected')
  assert.deepEqual(ids(b.f), ['2'])
  undo()
  assert.deepEqual(b.disk.data, b.drafts)
  assert.equal(b.disk.writes, 2)
  b.f.active.close()
  console.log('H.5 batch remove 2, undo 2, writes 1+1')
  const pending = setup(1)
  const old = pending.drafts[0]
  delete old.stage
  pending.f.legacy.add(old)
  pending.f.store = {
    reviewDraft: async () => {
      throw Error('EIO')
    },
  }
  pending.f.list()
  await tick()
  assert.match(last('vl-review-detail').textContent, /暂时无法读取.*重新检查/)
  await pending.click('vl-basket-discard')
  button('取消').onclick()
  assert.equal(pending.disk.writes, 0)
  await pending.click('vl-basket-discard')
  button('确认移出').onclick()
  assert.equal(pending.f.drafts.length, 0)
  undo()
  assert(pending.f.legacy.has(pending.f.drafts[0]))
  assert.deepEqual(pending.disk.data, [old])
  pending.f.active.close()
  console.log('I.3 read failure hint, cancel 0 writes, legacy identity preserved on undo')
  const race = setup(1)
  race.drafts[0].partial = true
  let checks = 0
  race.f.store = {
    reviewDraft: async () =>
      ++checks === 1
        ? { status: '未完成收录', detail: '可重新编辑', hit: race.drafts[0] }
        : { status: '待核对', detail: '文件已变化' },
  }
  race.f.list()
  await tick()
  await race.click('vl-review-action')
  assert.equal(race.disk.writes, 0)
  assert.equal(last('vl-basket-state').textContent, '待核对')
  assert(race.drafts[0].partial)
  race.f.active.close()
  console.log('I.4 stale re-edit blocked, 0 writes')
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
