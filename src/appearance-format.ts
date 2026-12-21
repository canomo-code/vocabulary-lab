import type { StyleId } from './styles'

export const accents = [
  'ink',
  'wash',
  'line',
  'head-color',
  'definition-color',
  'example-color',
] as const
export const sizes = ['head-size', 'definition-size', 'example-size'] as const
export const variables = ['color', 'face', 'size', 'space', ...accents, ...sizes]
export const maxBytes = 16384

type Overrides = Partial<
  Record<(typeof accents)[number], string> & Record<(typeof sizes)[number], number>
>
export type Look = {
  style: StyleId
  color: string
  font: string
  size: number
  space: number
  overrides?: Overrides
}

function hex(v: unknown): v is string {
  return typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v)
}
function pixels(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
}
function fields(v: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('需要 JSON 对象')
  for (const k of Object.keys(v))
    if (!keys.includes(k)) throw Error('未知样式字段 ' + k.slice(0, 40))
  return v as Record<string, unknown>
}

export function parseLook(text: string): Look {
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes)
    throw Error('样式文件不能超过 16 KiB')
  let data: unknown
  try {
    data = JSON.parse(text.trim())
  } catch {
    throw Error('JSON 格式错误，请检查引号、逗号和括号')
  }
  const { format, version, color, font, size, space, overrides } = fields(data, [
    'format',
    'version',
    'color',
    'font',
    'size',
    'space',
    'overrides',
  ])
  if (format !== 'vocabulary-lab-style' || version !== 1) throw Error('需要 Vocabulary Lab 样式 v1')
  if (!hex(color)) throw Error('color 需要 #RRGGBB 色值')
  if (font !== 'serif' && font !== 'sans') throw Error('font 需要 serif 或 sans')
  if (!pixels(size, 14, 24)) throw Error('size 需要 14 到 24 的整数')
  if (
    typeof space !== 'number' ||
    space < 1.3 ||
    space > 2.2 ||
    Math.abs(Math.round(space * 20) - space * 20) > 1e-8
  )
    throw Error('space 需要 1.30 到 2.20，步长 0.05')
  const extra = fields(overrides === undefined ? {} : overrides, [...accents, ...sizes])
  const safe: Overrides = {}
  for (const k of accents) {
    const value = extra[k]
    if (value === undefined) continue
    if (!hex(value)) throw Error(k + ' 需要 #RRGGBB 色值')
    safe[k] = value
  }
  for (const k of sizes) {
    const value = extra[k]
    if (value === undefined) continue
    if (!pixels(value, 12, 48)) throw Error(k + ' 需要 12 到 48 的整数')
    safe[k] = value
  }
  return { style: 'custom', color, font, size, space, overrides: safe }
}

export function exportLook({ color, font, size, space, overrides = {} }: Look) {
  return JSON.stringify(
    { format: 'vocabulary-lab-style', version: 1, color, font, size, space, overrides },
    null,
    2,
  )
}
