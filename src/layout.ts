import { Platform, type Workspace } from 'obsidian'

// Event targets may also be Window or another non-DOM object.
export function isNode(target: EventTarget | null): target is Node {
  return !!(target as Node | null)?.instanceOf?.(Node)
}

export function isElement(target: EventTarget | null): target is Element {
  return !!(target as Node | null)?.instanceOf?.(Element)
}

export type Shell = 'native' | 'drawer' | 'dock'

export function shell(ws: Workspace): Shell {
  // WorkspaceMobileDrawer is declared in the typings but absent at runtime on Android 1.16.2.
  // Only the main workspace owns the chrome. Sidebar markers can outlive a mode switch.
  if (!Platform.isMobile) return 'dock'
  return ws.containerEl.ownerDocument.body.classList.contains('has-native-chrome')
    ? 'native'
    : 'drawer'
}

export function usableHeader(actions: HTMLElement | null) {
  const header = actions?.closest<HTMLElement>('.view-header')
  if (!header || !actions || !header.getClientRects().length || !actions.getClientRects().length)
    return false
  const win = actions.ownerDocument.defaultView
  if (!win || header.getBoundingClientRect().height < 1) return false
  return [header, actions].every((el) => {
    const style = win.getComputedStyle(el)
    return style.visibility === 'visible' && style.opacity !== '0' && style.pointerEvents !== 'none'
  })
}
