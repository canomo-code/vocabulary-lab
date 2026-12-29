## 0.19.29 · 更快地搜索词汇书，编辑后继续阅读

在词汇书里搜索时，词头匹配可以先显示，正文索引完成后再补齐释义和例句。继续输入时，插件会在已有结果中缩小范围。修改释义后，只要词条的排序位置不变，词汇书就会在原处更新，保留搜索和阅读位置。

- **手机阅读**　回到词汇书顶部时直接显示首批词条。手机每次滚动加载的词条更少，减少快速翻阅时的卡顿。修复了 Android 收录卡偶尔在隐藏侧栏打开的问题。
- **设置搜索**　在 Obsidian 设置中搜索「模型」「采集范围」「词条」或「查词」，点击结果即可定位对应选项。
- **AI 查词**　停止请求、切换服务或更换密钥后，迟到的结果不会再填入卡片或缓存。自定义服务不跟随重定向，请使用最终地址。

**撤回前请检查删除偏好。** 撤回整个词条或最后一条例句时，插件会按 Obsidian 的文件删除偏好处理整篇词条笔记，包括手写内容。如果选择了永久删除，请先另存需要保留的内容。

支持 Obsidian 1.14.4 及以上版本，无需迁移笔记。手动更新时请同时替换 `main.js`、`manifest.json` 和 `styles.css`，保留 `data.json`。

[下载安装包 / Download ZIP](https://github.com/canomo-code/vocabulary-lab/raw/0.19.29/downloads/vocabulary-lab-0.19.29.zip) · [SHA-256](https://github.com/canomo-code/vocabulary-lab/blob/0.19.29/downloads/SHA256SUMS.txt) · [使用说明 / README](https://github.com/canomo-code/vocabulary-lab/tree/0.19.29#readme)

## 0.19.29 · Faster vocabulary search and in-place editing

Headword matches can appear while Vocabulary Lab indexes definitions and examples. As you keep typing, the plugin narrows the previous results. When you edit a definition without changing the entry’s sort position, the book updates that entry in place and keeps your search and reading position.

- **Mobile reading** — The first entries appear directly when you reopen the book at the top. Smaller batches help keep scrolling smooth. On Android, the collection card now opens in the note instead of occasionally appearing in a hidden sidebar.
- **Settings search** — Search Obsidian’s settings for 模型 (model), 采集范围 (source folders), 词条 (entries), or 查词 (lookup). Select a result to jump to the corresponding control.
- **AI lookup** — After you stop a request, switch services, or change your key, late responses can no longer populate the card or cache. Custom services must use the final endpoint URL because the plugin blocks redirects for these requests.

**Check your file deletion preference before removing entries.** Removing an entry or its last example deletes the entire vocabulary note, including handwritten additions. Vocabulary Lab now follows Obsidian’s file deletion preference. If you use permanent deletion, copy anything you want to keep before confirming.

Requires Obsidian 1.14.4 or later. No note migration is needed. For manual updates, replace `main.js`, `manifest.json`, and `styles.css` together and keep `data.json`.
