import { WorkspaceMobileDrawer, type Workspace } from 'obsidian'

export type Shell = 'native' | 'drawer' | 'dock'

export function shell(ws: Workspace): Shell {
  const right = ws.rightSplit
  const root = ws.containerEl.ownerDocument
  // A separate sidebar document is distinct from a detached editor window.
  const side = (right as { containerEl?: HTMLElement })?.containerEl
  const separate = !!side && side.ownerDocument !== root && !!side.ownerDocument.defaultView
  const drawer =
    typeof WorkspaceMobileDrawer === 'function' && right instanceof WorkspaceMobileDrawer
  // On Android the drawer flag and action width survive disabling native UI.
  // The main document owns the current chrome, even while sidebars are moving.
  if (
    root.body.classList.contains('has-native-chrome') &&
    (drawer ||
      separate ||
      side?.classList.contains('has-native-bottom-bar') ||
      root.body.style.getPropertyValue('--native-header-actions-width'))
  )
    return 'native'
  return drawer ? 'drawer' : 'dock'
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
