const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const api = {}
const win = {}
Function(
  'exports',
  'window',
  'innerHeight',
  'innerWidth',
  ts.transpile(fs.readFileSync(require.resolve('../../src/card-position.ts'), 'utf8'), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  }),
)(api, win, 900, 1400)
const rect = (left, top, right, bottom) => ({ left, top, right, bottom })
const element = (box) => ({ getBoundingClientRect: () => box })
const pane = rect(80, 40, 780, 850)
function place(line, paragraph, bounds = pane, mobile = false, height = 260, y) {
  const body = { style: {} }
  const card = {
    offsetHeight: height,
    style: { top: '7px', bottom: '33px' },
    querySelector: (selector) => (selector === '.vl-card-body' ? body : { offsetHeight: 98 }),
  }
  api.positionCard(card, element(bounds), line, y, mobile, element(paragraph))
  const s = card.style
  const h = Math.min(height, parseFloat(s.maxHeight))
  const top = s.top ? parseFloat(s.top) : 900 - parseFloat(s.bottom) - h
  const left = parseFloat(s.left)
  assert(Boolean(s.top) !== Boolean(s.bottom))
  assert(left >= bounds.left && left + parseFloat(s.width) <= bounds.right)
  assert(top >= bounds.top - 0.001 && top + h <= bounds.bottom + 0.001)
  return { ...rect(left, top, left + parseFloat(s.width), top + h), body, s }
}
// A short card can use a nearby paragraph edge even when a fixed 280px cannot.
assert.equal(place(rect(190, 550, 240, 570), rect(100, 320, 700, 680), pane, false, 120).top, 688)
assert.equal(place(rect(150, 475, 200, 495), rect(120, 410, 720, 610)).bottom, 402)
// A tall paragraph next to a wide gutter leaves all its lines readable.
const side = place(rect(770, 420, 825, 440), rect(380, 15, 850, 1020), rect(60, 40, 1300, 880))
assert.equal(side.left, 858)
assert(side.top <= 420 && side.bottom >= 440)
// Wrapped links use the fragment under the pointer.
const multi = { getClientRects: () => [rect(690, 380, 720, 400), rect(110, 405, 155, 425)] }
assert.equal(place(multi, rect(100, 360, 750, 430), pane, false, 150, 418).left, 110)
const mobilePane = rect(0, 0, 330, 900)
win.visualViewport = { offsetLeft: 10, offsetTop: 55, width: 305, height: 410 }
const narrow = place(rect(275, 320, 320, 340), rect(20, 0, 315, 800), mobilePane, true)
assert(narrow.left >= 18 && narrow.right <= 307 && narrow.top >= 63 && narrow.bottom <= 312)
win.visualViewport = undefined
const tiny = place(rect(170, 150, 220, 175), rect(80, 0, 700, 950), rect(70, 50, 710, 270))
assert.equal(tiny.s.overflowY, 'auto')
assert.equal(tiny.body.style.flex, 'none')
for (let y = 12; y < 780; y += 13) {
  const card = place(rect(120, y, 195, y + 20), rect(10, -120, 320, 1000), mobilePane, true)
  assert(card.bottom <= 796.001)
  assert(card.top >= y + 28 || card.bottom <= y - 8)
}
console.log(
  'PASS: card paragraph, gutter, split, wrapped link, viewport, compact scroll and mobile line clearance',
)

// Android raised navigation and header with the long paragraph at scrollTop 285.
win.visualViewport = { offsetLeft: 0, offsetTop: 0, width: 354, height: 792 }
const mobileView = {
  ...element(rect(0, 0, 354, 792)),
  closest: () => ({ querySelector: () => element({ ...rect(0, 30, 354, 84), height: 54 }) }),
  ownerDocument: {
    body: {},
    querySelectorAll: () => [element({ ...rect(20, 698, 330, 746), height: 48 })],
  },
}
global.getComputedStyle = () => ({ getPropertyValue: () => '' })
assert.deepEqual(api.readingBounds(mobileView, true), { top: 92, bottom: 690 })
const compactCard = {
  style: {},
  offsetHeight: 275,
  querySelector: () => ({ offsetHeight: 46, style: {} }),
}
api.positionCard(
  compactCard,
  mobileView,
  rect(246, 353, 311, 377),
  undefined,
  true,
  element(rect(24, 268, 325, 516)),
)
// Neither paragraph edge fits the summary. Use the space below the selected line.
assert.equal(parseFloat(compactCard.style.maxHeight), 275)
assert.equal(parseFloat(compactCard.style.top), 415)
assert.equal(compactCard.style.width, '338px')

// Native navigation has no visible toolbar. The host resolves CSS expressions.
mobileView.ownerDocument.querySelectorAll = () => []
const props = { '--navbar-bottom-offset': 'max(12px, 10vh)' }
global.getComputedStyle = () => ({ getPropertyValue: (key) => props[key] || '' })
let measured = 152
let removed = 0
mobileView.ownerDocument.body.createDiv = (cls) => {
  assert.equal(cls, 'vl-navbar-probe')
  return {
    getBoundingClientRect: () => ({ height: measured }),
    remove: () => removed++,
  }
}
assert.equal(api.readingBounds(mobileView, true).bottom, 740)
measured = 0
assert.equal(api.readingBounds(mobileView, true).bottom, 784)
props['--keyboard-height'] = '320px'
assert.equal(api.readingBounds(mobileView, true).bottom, 572)
assert.equal(removed, 3)
delete global.getComputedStyle
console.log('PASS: raised mobile navigation, header and compact long paragraph')
const menu = (block, word = rect(140, 300, 200, 320), handles = false) =>
  api.wordMenuPosition(word, block, rect(0, 0, 400, 800), { top: 80, bottom: 700 }, 180, 44, handles)
const paragraph = { ...rect(20, 110, 380, 550), height: 440 }
assert.deepEqual(menu(), { left: 80, top: 330 })
assert.equal(menu(paragraph).top, 558)
assert.equal(menu({ ...paragraph, top: 160, bottom: 680 }).top, 108)
assert.equal(menu({ ...paragraph, bottom: 720 }).top, 330)
assert.equal(menu({ ...paragraph, bottom: 720, right: 190 }).left, 198)
assert.equal(menu(undefined, undefined, true).top, 354)
assert.equal(menu(undefined, rect(350, 650, 390, 670)).top, 596)
assert.equal(menu(undefined, rect(350, 650, 390, 670)).left, 212)
assert.equal(menu(paragraph, rect(130, 710, 190, 730)), undefined)
console.log('PASS: word menu selection, paragraph, gutters, handles and viewport edges')
