import { App } from 'obsidian'
import { usableHeader, type Shell } from './layout'

export type BasketMode = 'auto' | 'float' | 'hidden'
const modeKey = 'vl-basket-mode'

export function basketTarget(
  mode: BasketMode,
  count: number,
  layout: Shell,
  actions: HTMLElement | null,
) {
  if (layout === 'native') return count && mode !== 'hidden' ? 'float' : 'none'
  // Mobile navigation fades the header without changing its dimensions or its owner.
  if (layout === 'dock' && count && !usableHeader(actions)) return 'pane'
  return actions ? 'header' : 'none'
}

export function basketMode(app: App): BasketMode {
  const value: unknown = app.loadLocalStorage(modeKey)
  return value === 'hidden' || value === 'float' ? value : 'auto'
}

export function saveBasketMode(app: App, mode: string) {
  app.saveLocalStorage(modeKey, mode)
}

export function floatBasket(button: HTMLElement) {
  const doc = button.ownerDocument
  const win = doc.defaultView!
  const area = doc.body.createDiv({ cls: 'vl-basket-area vl-native-basket' })
  area.appendChild(button)
  // Use the host's timing, including theme overrides. Obsidian owns the scroll state.
  const navbar = doc.querySelector('.mobile-navbar')
  if (navbar) area.setCssProps({ '--vl-navbar-transition': win.getComputedStyle(navbar).transition })
  const viewport = win.visualViewport
  const resize = () => {
    const inset = viewport ? Math.max(0, win.innerHeight - viewport.height - viewport.offsetTop) : 0
    area.style.setProperty('--vl-inset', inset + 'px')
  }
  resize()
  viewport?.addEventListener('resize', resize)
  viewport?.addEventListener('scroll', resize)
  return () => {
    viewport?.removeEventListener('resize', resize)
    viewport?.removeEventListener('scroll', resize)
    area.remove()
  }
}
