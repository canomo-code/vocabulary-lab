## 0.19.14 · 移动端释义卡定位维护更新

修复了 Obsidian 社区检查在 0.19.13 中报告的两处直接样式赋值错误。移动端释义卡现在通过 Obsidian 的 `createDiv` 创建临时元素，由 CSS 类测量底部导航栏占用的空间。测量结束后即移除该元素。

卡片避让导航栏和键盘的规则保持不变。新增回归测试覆盖导航栏高度测量、测量值为零时的回退、键盘避让和临时元素清理。

支持 Obsidian 1.14.4 及以上版本，无需迁移笔记或更改设置。手动更新时请同时替换 `main.js`、`manifest.json` 和 `styles.css`，保留 `data.json`。

[下载安装包 / Download ZIP](https://github.com/canomo-code/vocabulary-lab/raw/0.19.14/downloads/vocabulary-lab-0.19.14.zip) · [SHA-256](https://github.com/canomo-code/vocabulary-lab/blob/0.19.14/downloads/SHA256SUMS.txt) · [使用说明 / README](https://github.com/canomo-code/vocabulary-lab/tree/0.19.14#readme)

## 0.19.14 · Mobile definition card maintenance

This patch addresses both direct style assignments flagged by the Obsidian community review of 0.19.13. Mobile definition cards now use Obsidian’s `createDiv` helper and a CSS class to measure the space reserved for the bottom navigation bar. The temporary element is removed after measurement.

Card placement still accounts for the navigation bar and keyboard. New regression tests cover the measured height, the fallback for a zero reading, keyboard clearance, and cleanup.

Requires Obsidian 1.14.4 or later. No note migration or settings changes are needed. For manual updates, replace `main.js`, `manifest.json`, and `styles.css` together and keep `data.json`.
