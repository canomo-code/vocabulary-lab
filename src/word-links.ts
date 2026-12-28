import { Decoration, EditorView, MatchDecorator, ViewPlugin, ViewUpdate } from '@codemirror/view'

// Live Preview hides the destination. Mark only the visible alias, leaving
// Obsidian in charge of link handling, selection and the underlying Markdown.
const alias = Decoration.mark({ class: 'vl-word-link' })
const links = new MatchDecorator({
  regexp: /\[\[[^\]\n|]+\/VOC-[^\]\n|]+#\^ctx-[a-z0-9]+\|([^\]\n|]+)\]\]/g,
  decorate(add, _from, to, match) {
    add(to - 2 - match[1].length, to - 2, alias)
  },
})
export const wordLinks = ViewPlugin.fromClass(
  class {
    decorations
    constructor(view: EditorView) {
      this.decorations = links.createDeco(view)
    }
    update(update: ViewUpdate) {
      this.decorations = links.updateDeco(update, this.decorations)
    }
  },
  { decorations: (plugin) => plugin.decorations },
)
