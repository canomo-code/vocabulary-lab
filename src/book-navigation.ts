import type { App } from 'obsidian'

// The mobile navigation controller isn't part of the public typings. Use its
// paired operations when available so Android also updates the native bars.
type Navigation = {
  hideNavigation?: () => void
  restoreNavigation?: () => void
  hiddenForKeyboard?: boolean
}

export function bookNavigation(app: App, body: HTMLElement) {
  const hidden = 'is-hidden-nav'
  let owned = false
  return (show: boolean) => {
    const nav = (app as App & { mobileNavbar?: Navigation }).mobileNavbar
    if (show && !owned) return
    if (!show && body.classList.contains(hidden)) return
    if (show) owned = false
    if (nav?.hiddenForKeyboard || (show && !body.classList.contains(hidden))) return
    if (typeof nav?.hideNavigation === 'function' && typeof nav.restoreNavigation === 'function') {
      try {
        if (show) nav.restoreNavigation()
        else nav.hideNavigation()
      } catch {
        // A changed host API must never leave the book unable to restore navigation.
        body.classList.toggle(hidden, !show)
      }
    } else {
      // Older WebView layouts drive both bars from the body class.
      body.classList.toggle(hidden, !show)
    }
    owned = !show && body.classList.contains(hidden)
  }
}
