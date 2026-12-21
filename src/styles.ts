/** Stable IDs are persisted per device and become data-vl-style. See docs/样式维护.md. */
export const styleOptions = {
  classic: '双语研读',
  light: '简洁',
  custom: '自定义',
  plain: 'Obsidian 原样',
} as const

export type StyleId = keyof typeof styleOptions

export function resolveStyle(value: unknown): StyleId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(styleOptions, value)
    ? (value as StyleId)
    : 'classic'
}
