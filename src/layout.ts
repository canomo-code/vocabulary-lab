import { WorkspaceMobileDrawer, type Workspace } from 'obsidian'

export type Shell = 'native' | 'drawer' | 'dock'

export function classify(
  drawer: boolean,
  separate: boolean,
  bottomBar: boolean,
  chrome: boolean,
  inset: boolean,
): Shell {
  if (separate || (bottomBar && (drawer || chrome)) || (chrome && inset)) return 'native'
  return drawer ? 'drawer' : 'dock'
}

export function shell(ws: Workspace): Shell {
  const right = ws.rightSplit
  const root = ws.containerEl.ownerDocument
  // A separate sidebar document is distinct from a detached editor window.
  const side = (right as { containerEl?: HTMLElement })?.containerEl
  const separate = !!side && side.ownerDocument !== root && !!side.ownerDocument.defaultView
  return classify(
    typeof WorkspaceMobileDrawer === 'function' && right instanceof WorkspaceMobileDrawer,
    separate,
    !!side?.classList.contains('has-native-bottom-bar'),
    root.body.classList.contains('has-native-chrome'),
    !!root.body.style.getPropertyValue('--native-header-actions-width'),
  )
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
