const gap = 8
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

// Reading navigation and the editing toolbar are separate overlays on Android.
export function readingBounds(pane: HTMLElement, mobile: boolean) {
  const vp = window.visualViewport
  const y = vp?.offsetTop ?? 0
  const bounds = pane.getBoundingClientRect()
  let top = Math.max(y, bounds.top)
  let bottom = Math.min(bounds.bottom, y + (vp?.height ?? innerHeight))
  if (mobile) {
    const header = pane
      .closest?.('.workspace-leaf-content')
      ?.querySelector('.view-header')
      ?.getBoundingClientRect()
    if (header?.height && header.bottom < bottom) top = Math.max(top, header.bottom)
    const doc = pane.ownerDocument
    for (const el of doc?.querySelectorAll('.mobile-navbar,.mobile-toolbar') ?? []) {
      const b = el.getBoundingClientRect()
      if (b.height && b.top > top && b.right > bounds.left && b.left < bounds.right)
        bottom = Math.min(bottom, b.top)
    }
    const style = doc && getComputedStyle(doc.body)
    const keyboard = parseFloat(style?.getPropertyValue('--keyboard-height') || '') || 0
    // The view header retracts on scroll, but the Android status bar remains.
    top = Math.max(top, parseFloat(style?.getPropertyValue('--safe-area-inset-top') || '') || 32)
    const nav = parseFloat(style?.getPropertyValue('--navbar-height') || '') || 52
    const safe = parseFloat(style?.getPropertyValue('--safe-area-inset-bottom') || '') || 44
    // Native navigation has no DOM rectangle. Its offset may be a CSS calc()
    // or max() expression, so let the host document resolve it in pixels.
    let reserved = nav + safe
    if (style?.getPropertyValue('--navbar-bottom-offset')) {
      const probe = doc.body.createDiv('vl-navbar-probe')
      try {
        reserved = probe.getBoundingClientRect().height || reserved
      } finally {
        probe.remove()
      }
    }
    bottom = Math.min(bottom, innerHeight - Math.max(reserved, keyboard))
  }
  return { top: top + gap, bottom: bottom - gap }
}

// The source pane owns scrolling and dismissal. Keep one edge attached to the
// selected line so expanding a definition grows away from the reading position.
export function positionCard(
  card: HTMLElement,
  pane: HTMLElement,
  anchor: Element | Range | DOMRect,
  y?: number,
  mobile = false,
  paragraph?: Element | null,
) {
  const viewport = window.visualViewport
  const x0 = viewport?.offsetLeft ?? 0
  const bounds = pane.getBoundingClientRect()
  const left = Math.max(x0, bounds.left) + gap
  const right = Math.min(x0 + (viewport?.width ?? innerWidth), bounds.right) - gap
  const { top, bottom } = readingBounds(pane, mobile)
  const height = Math.max(0, bottom - top)
  const width = clamp(right - left, 0, mobile ? 440 : 355)
  const style = card.style
  style.width = width + 'px'
  style.top = style.bottom = ''
  style.maxHeight = 'none'
  style.overflowY = ''
  const max = height * 0.72
  const desired = Math.min(card.offsetHeight || 280, 300, max)
  const line =
    'getClientRects' in anchor
      ? (Array.from(anchor.getClientRects()).find(
          (r) => y === undefined || (r.top <= y && y <= r.bottom),
        ) ?? anchor.getBoundingClientRect())
      : anchor
  const el =
    'closest' in anchor
      ? anchor
      : 'commonAncestorContainer' in anchor
        ? anchor.commonAncestorContainer.nodeType === 1
          ? (anchor.commonAncestorContainer as Element)
          : anchor.commonAncestorContainer.parentElement
        : null
  const block =
    (
      paragraph ?? el?.closest('p,.cm-line,li,blockquote,td,th,h1,h2,h3,h4,h5,h6')
    )?.getBoundingClientRect() ?? line
  const center = (line.top + line.bottom) / 2
  style.left = clamp(line.left, left, right - width) + 'px'
  const edges = (rect: DOMRect) => [
    {
      down: true,
      edge: rect.bottom + gap,
      room: bottom - rect.bottom - gap,
      distance: rect.bottom - line.bottom,
    },
    {
      down: false,
      edge: rect.top - gap,
      room: rect.top - gap - top,
      distance: line.top - rect.top,
    },
  ]
  // Consider the actual collapsed height, then choose the nearest usable edge.
  // Very distant edges are harder to reach than a popup beside the current line.
  const nearby = Math.min(180, height * 0.28)
  const footer = card.querySelector<HTMLElement>('.vl-actions')
  const minSummary = (footer?.offsetHeight ?? 0) + 88
  const outside = edges(block)
    .filter(
      (p) =>
        p.room >= (mobile ? desired : Math.min(desired, minSummary)) &&
        p.distance >= 0 &&
        p.distance <= nearby,
    )
    .sort(
      (a, b) =>
        Number(b.room >= desired) - Number(a.room >= desired) ||
        a.distance - b.distance ||
        b.room - a.room,
    )[0]
  let available = max
  if (outside) {
    if (outside.down) style.top = outside.edge + 'px'
    else style.bottom = innerHeight - outside.edge + 'px'
    available = Math.min(max, outside.room)
  } else {
    // Use a real reading gutter when it can accommodate the full card.
    const gutter = [
      { x: block.right + gap, distance: block.right - line.right },
      { x: block.left - gap - width, distance: line.left - block.left },
    ]
      .filter((p) => p.x >= left && p.x + width <= right && p.distance >= 0 && p.distance <= nearby)
      .sort((a, b) => a.distance - b.distance)[0]
    if (gutter) {
      style.left = gutter.x + 'px'
      const start = clamp(center - desired / 2, top, bottom - desired)
      if (center <= (top + bottom) / 2) {
        style.top = start + 'px'
        available = Math.min(max, bottom - start)
      } else {
        style.bottom = innerHeight - start - desired + 'px'
        available = Math.min(max, start + desired - top)
      }
    } else {
      const [down, up] = edges(line)
      const best = down.room >= up.room ? down : up
      // Preserve one extra line of context if the summary still fits.
      const buffer = clamp(best.room - desired, 0, Math.min(40, (line.bottom - line.top) * 1.4))
      if (best.down) style.top = Math.max(top, best.edge + buffer) + 'px'
      else style.bottom = innerHeight - Math.min(bottom, best.edge - buffer) + 'px'
      available = Math.min(max, Math.max(0, best.room - buffer))
    }
  }
  style.maxHeight = available + 'px'
  // In landscape or a shallow split, even the action bar can exceed the space.
  // Let the whole sheet scroll instead of collapsing its body to zero.
  const body = card.querySelector<HTMLElement>('.vl-card-body')
  if (body) {
    const compact = available < minSummary
    body.style.flex = compact ? 'none' : ''
    if (compact) style.overflowY = 'auto'
  }
}

export function wordMenuPosition(
  word: DOMRect,
  block: DOMRect | undefined,
  pane: DOMRect,
  bounds: { top: number; bottom: number },
  width: number,
  height: number,
  handles: boolean,
) {
  const { top, bottom } = bounds
  if (word.bottom < top || word.top > bottom || bottom - top < height) return
  const min = pane.left + gap
  const max = pane.right - width - gap
  const left = clamp((word.left + word.right - width) / 2, min, max)
  const fits = (y: number) => y >= top && y + height <= bottom
  const below = word.bottom + (handles ? 34 : 10)
  const above = word.top - height - (handles ? 72 : 10)
  if (block?.height) {
    const after = Math.max(block.bottom + gap, handles ? below : word.bottom + gap)
    const before = Math.min(block.top - gap - height, handles ? above : word.top - gap - height)
    const nearEnd = block.bottom - word.bottom <= word.top - block.top
    const y = (nearEnd ? [after, before] : [before, after]).find(fits)
    if (y !== undefined) return { left, top: y }
    const side = [block.right + gap, block.left - width - gap].find((x) => x >= min && x <= max)
    if (side !== undefined)
      return { left: side, top: clamp((word.top + word.bottom - height) / 2, top, bottom - height) }
  }
  const y = [below, above, word.bottom + gap, word.top - height - gap].find(fits)
  if (y !== undefined) return { left, top: y }
}
