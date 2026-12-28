## 0.19.15 · 修复移动端词篓位置和弹窗焦点

在 Android 版 Obsidian 1.16.2 中，关闭「原生界面」后，词篓现在会跟随标题栏一起收起和恢复，避免在滚动后停留在右下角。开启「原生界面」时，有草稿的词篓仍按本机设置悬浮显示。

修复了切换界面后点按词篓，草稿列表可能在隐藏的侧栏中打开的问题。桌面端保留原有行为，隐藏标题栏后可从窗格右下角打开草稿，恢复标题栏后入口随之归位。

支持 Obsidian 1.14.4 及以上版本，无需迁移笔记或更改设置。手动更新时请同时替换 `main.js`、`manifest.json` 和 `styles.css`，保留 `data.json`。

[下载安装包 / Download ZIP](https://github.com/canomo-code/vocabulary-lab/raw/0.19.15/downloads/vocabulary-lab-0.19.15.zip) · [SHA-256](https://github.com/canomo-code/vocabulary-lab/blob/0.19.15/downloads/SHA256SUMS.txt) · [使用说明 / README](https://github.com/canomo-code/vocabulary-lab/tree/0.19.15#readme)

## 0.19.15 · Mobile basket placement and focus fixes

With the native interface turned off in Obsidian 1.16.2 for Android, the basket now hides and returns with the title bar. It no longer gets stuck in the bottom-right corner after scrolling. With the native interface enabled, the floating basket still follows your device settings when you have drafts.

Fixed a focus issue that could open the draft list in a hidden sidebar after switching interfaces. On desktop, hiding the title bar still moves the basket to the bottom-right corner of the pane when you have drafts. Restoring the title bar brings the basket back.

Requires Obsidian 1.14.4 or later. No note migration or settings changes are needed. For manual updates, replace `main.js`, `manifest.json`, and `styles.css` together and keep `data.json`.
