## 0.19.13 · 手机词汇书沉浸阅读与单词链接配色

本次更新汇总了 0.19.10 之后的阅读体验改进。原有词条和文稿无需迁移。

### 词汇书

- **给正文腾出空间。** 在手机上，手指向上滑继续阅读时，顶部工具栏、搜索栏和底部导航栏自动收起。向下滑回看前文时恢复。收放时保持当前阅读位置，搜索定位和退出词汇书时恢复导航。
- **修复顶部遮挡。** 按标题栏与正文的实际重叠高度留白，避开 Android 系统按键区。标题、收录数和搜索框随可用宽度排列。阅读词汇书时隐藏重复的文件路径、书签和编辑按钮，桌面端也隐藏与书中词条无关的文件统计。
- **从命令面板打开。** 搜索「打开词汇书」，无论是否开启原生界面都能使用。优先复用已打开的书页，保留固定笔记。

### 原文阅读与界面切换

- **区分单词和普通链接。** 在「设置 → Vocabulary Lab → 阅读外观 → 单词链接颜色」使用原生选色器，或输入 `#278A93`、`#39C` 等色值。阅读模式和实时预览共用本机当前库的设置，清空或重置即可跟随主题。
- **释义卡片更易读。** 手机优先选择能放下完整摘要的位置，避开标题栏、底部导航和键盘。长释义仍可滚动。
- **切换原生界面后及时更新入口。** 修复关闭原生界面后仍按原生布局显示的问题。原生界面使用悬浮词篓和右侧词汇助手，传统界面恢复标题栏词篓。

最低 Obsidian 版本为 1.14.4。已在 Windows 1.14.4、1.16.2 和 Android 1.16.2 的原生与传统界面验证。旧版 Android 的导航回退仅做模拟测试，未在 iOS 上实测。

[下载安装包 / Download ZIP](https://github.com/canomo-code/vocabulary-lab/raw/0.19.13/downloads/vocabulary-lab-0.19.13.zip) · [SHA-256](https://github.com/canomo-code/vocabulary-lab/blob/0.19.13/downloads/SHA256SUMS.txt) · [使用说明 / README](https://github.com/canomo-code/vocabulary-lab/tree/0.19.13#readme)

## English · More reading space and custom word link colors

- **Read with fewer distractions.** Swipe up to continue reading on mobile. The header, search controls and bottom navigation slide away. Swipe down toward earlier entries to bring them back without losing your place.
- **See the whole book header.** The book measures the space occupied by Obsidian’s header, respects Android navigation keys and adapts search controls to the available width. Redundant Markdown controls and desktop file statistics disappear while reading the book.
- **Open the book from any layout.** Run **打开词汇书** in the command palette. The command reuses an open book and protects pinned notes.
- **Choose a word link color.** Under **Settings → Vocabulary Lab → 阅读外观 → 单词链接颜色**, use the native picker or paste a hex code. Reading view and Live Preview share the color for this vault on this device. Clear or reset the field to follow the theme.
- **Read definitions more easily.** Mobile cards prefer a position that fits the summary and avoids the header, navigation controls and keyboard.
- **Switch layouts without restarting.** Turning off native UI now restores the classic header basket. Native UI uses the floating basket and right sidebar assistant.

Requires Obsidian 1.14.4 or later. Tested on Windows 1.14.4 and 1.16.2, and on Android 1.16.2 with native UI on and off. Older Android navigation was simulated. iOS was not tested. No note migration is required.
