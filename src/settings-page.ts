import { setIcon } from 'obsidian'

export type Page = {
  title: string
  icon: string
  summary: () => string
  render: (el: HTMLElement) => void
}

// Settings can live in a separate native sheet or desktop window. Render in
// the originating document and keep the previous page's controls mounted.
export function pageLink(el: HTMLElement, page: Page, searchOnly = false) {
  el.addClass('vl-link-row')
  const button = el.createEl('button', { cls: 'vl-page-link' })
  setIcon(button.createSpan('vl-nav-icon'), page.icon)
  const body = button.createSpan('vl-nav-body')
  body.createSpan({ text: page.title })
  const caption = body.createSpan('vl-nav-caption')
  setIcon(button.createSpan('vl-chevron'), 'chevron-right')
  const update = () => caption.setText(page.summary())
  if (!searchOnly) update()
  const transition = (node: HTMLElement, back = false) => {
    if (node.win.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    node.animate(
      [
        { opacity: 0.45, transform: 'translateX(' + (back ? -10 : 16) + 'px)' },
        { opacity: 1, transform: 'translateX(0)' },
      ],
      { duration: back ? 150 : 195, easing: 'cubic-bezier(.2,.75,.25,1)' },
    )
  }
  let current: HTMLElement | undefined
  const open = () => {
    const root = el.closest<HTMLElement>('.vertical-tab-content')
    if (!root || current) return
    if (!el.closest('.vl-page')) {
      // A new native search can target another section while a child is open.
      for (const back of [...root.querySelectorAll<HTMLButtonElement>('.vl-back')].reverse())
        back.click()
    }
    root.querySelector<HTMLButtonElement>('.vl-picker-close')?.click()
    const scroll = root.scrollTop
    root.addClass('vl-page-open')
    const view = (current = root.createDiv('vl-page'))
    const back = view.createEl('button', {
      cls: 'vl-back',
      attr: { 'aria-label': '返回上一级 · ' + page.title },
    })
    setIcon(back.createSpan(), 'arrow-left')
    back.createSpan({ text: page.title })
    const content = view.createDiv('vl-settings vl-section')
    page.render(content)
    root.scrollTop = 0
    transition(view)
    back.focus({ preventScroll: true })
    back.onclick = () => {
      view.remove()
      current = undefined
      if (!searchOnly) {
        update()
        button.focus({ preventScroll: true })
      }
      root.scrollTop = scroll
      const parent = root.querySelector<HTMLElement>(':scope > .vl-page:last-child')
      if (!parent) root.removeClass('vl-page-open')
      if (parent) transition(parent, true)
      else
        for (const group of root.querySelectorAll<HTMLElement>(':scope > .vl-settings'))
          transition(group, true)
    }
    view.onkeydown = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      e.stopPropagation()
      e.preventDefault()
      back.click()
    }
  }
  button.onclick = open
  if (searchOnly) el.addClass('vl-search-target')
  // Native settings search flashes the matching registered row.
  const reveal = () => {
    if (el.hasClass('is-flashing') && el.isConnected) open()
  }
  if (el.closest('.vl-page')) return
  const observer = new MutationObserver(reveal)
  observer.observe(el, { attributes: true, attributeFilter: ['class'] })
  reveal()
  return () => {
    observer.disconnect()
    if (current) {
      while (current.nextElementSibling?.hasClass('vl-page')) current.nextElementSibling.remove()
      const root = current.parentElement
      current.remove()
      if (!root?.querySelector(':scope > .vl-page')) root?.removeClass('vl-page-open')
    }
  }
}
