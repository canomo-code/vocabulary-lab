## 0.19.17 · 修复含格式链接的段落查词失败

过去，段落中只要有一个带斜体的期刊链接，查找同段其他单词也可能提示“无法唯一定位”。现在可以在链接前后正常查词和收录，无需改动原文。一个词出现多次时，插件会核对选中的那一次。

- 改进了对嵌套强调、高亮、删除线、行内代码、带括号的网址和常见 HTML 实体的识别。链接文字、地址和行内代码仍受保护。
- 定位失败时，提示会说明原因和下一步操作，并在能确定位置时显示原文行号。例如，阅读视图缺少行号且有多段相同正文时，切到编辑模式重新选词即可。无法确认位置时不会写入笔记。

支持 Obsidian 1.14.4 及以上版本，无需迁移笔记或更改设置。手动更新时请同时替换 `main.js`、`manifest.json` 和 `styles.css`，保留 `data.json`。

[下载安装包 / Download ZIP](https://github.com/canomo-code/vocabulary-lab/raw/0.19.17/downloads/vocabulary-lab-0.19.17.zip) · [SHA-256](https://github.com/canomo-code/vocabulary-lab/blob/0.19.17/downloads/SHA256SUMS.txt) · [使用说明 / README](https://github.com/canomo-code/vocabulary-lab/tree/0.19.17#readme)

## 0.19.17 · Fixed lookups in paragraphs with formatted links

An italicized journal title inside a link could prevent lookups anywhere in the same paragraph. You can now look up and save words on either side of the link without editing the note. When a word appears more than once, Vocabulary Lab checks which occurrence you selected.

- Improved recognition of nested emphasis, highlights, strikethrough, inline code, URLs containing parentheses, and common HTML entities. Link labels, destinations, and inline code remain protected.
- If a selection cannot be matched, the notice explains why, suggests a next step, and includes the source line number when available. For example, if Reading view provides no line number and several paragraphs match, switch to Editing view and select the word again. The note stays unchanged until the location can be verified.

Requires Obsidian 1.14.4 or later. No note migration or settings changes are needed. For manual updates, replace `main.js`, `manifest.json`, and `styles.css` together and keep `data.json`.
