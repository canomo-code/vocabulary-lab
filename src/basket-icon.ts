export function basketIcon(badge: HTMLElement) {
  // A loose vocabulary card tucked into an open pocket, on Obsidian's 24px grid.
  const icon = badge.createSvg('svg', {
    cls: 'svg-icon',
    attr: {
      viewBox: '0 0 24 24',
      width: '24',
      height: '24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
  })
  icon.createSvg('path', {
    cls: 'vl-basket-card',
    attr: {
      d: 'M5 9 4.1 5.7a1.5 1.5 0 0 1 1.06-1.84l6.7-1.8a1.5 1.5 0 0 1 1.84 1.06L15.3 9',
    },
  })
  icon.createSvg('path', {
    attr: {
      d: 'M3.8 9h16.4a1.3 1.3 0 0 1 1.28 1.52l-1.42 8.1A2.9 2.9 0 0 1 17.2 21H6.8a2.9 2.9 0 0 1-2.86-2.38l-1.42-8.1A1.3 1.3 0 0 1 3.8 9Z M9.5 13.5h5',
    },
  })
}
