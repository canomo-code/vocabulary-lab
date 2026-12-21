// The label is also the Markdown key. Keep established labels stable.
export const presets = [
  ['音标', 'ipa', '/ˈwɪləʊ/', '填写国际音标'],
  ['常用搭配', 'phrase', 'weeping willow', '常见搭配，多个用分号分隔'],
  ['近义词', 'related', '近义表达', '填写近义词'],
  ['反义词', 'related', '相反含义的词', '填写反义词'],
  ['词形变化', 'phrase', 'willows', '填写复数、时态等变化'],
  ['词根词缀', 'note', '词根与构词说明', '拆分词根或词缀'],
  ['派生词', 'related', 'willowy', '填写派生词'],
  ['常用短语', 'phrase', 'under the willow', '填写常用短语'],
  ['语法用法', 'note', '可数名词', '填写语法和句型'],
  ['易混词辨析', 'note', 'willow 指柳树，willowy 形容修长。', '说明容易混淆的用法'],
  ['语域', 'note', '日常用语', '如 正式、口语、书面语'],
  ['记忆提示', 'note', '想象枝条垂到水面。', '填写记忆线索'],
] as const
export const presetFor = (name: string) => presets.find((p) => p[0] === name)
export function decorateField(el: HTMLElement, name: string) {
  el.dataset.vlField = name
  el.dataset.vlFormat = presetFor(name)?.[1] ?? 'text'
}
