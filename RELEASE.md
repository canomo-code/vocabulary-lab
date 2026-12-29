## 0.19.33 · 轻点选词，随时回到阅读

只需设置「文稿来源」，就能在阅读视图中点词查义或暂存草稿。未设置来源时，或在来源以外的笔记中，点词和划选都不会弹出菜单或配置提示。

### 按需要配置查词和收录

- **查词**　需要 AI 时才检查服务和 API Key。直接关闭查词卡不会留下草稿，也可以把结果带到编辑卡或词篓。
- **收集并编辑**　直接打开编辑卡，手动填写无需密钥。确认保存时若还没选「词条保存到」，插件会提示选择目录，并把已填内容留在词篓。
- **放入词篓**　只在本机暂存，不请求 AI，也不改写原文。没有保存目录的草稿会绑定到为该来源首次设置的有效目录。以后更换目录不会转移已有草稿。

### 看清选中了哪个词

手机默认轻点英文词显示菜单，已明确关闭的设置会保留。需要选短语时仍可长按划选。电脑可直接单击英文词。

点中的词会显示金色底纹和下划线。同一段里多次出现的词只标出点到的那一个，跨行词会逐行标记。换词、滚动或关闭菜单时，标记随之更新或清除。手机悬浮布局沿用 Obsidian 原生按钮组的背景、模糊、阴影和圆角，桌面和非悬浮布局保留基础外观。

### 搜索后继续读

搜索框和字段选择器始终分开，输入时保持原有底色和宽度。手机键盘弹出时，结果列表会为正文留出滑动空间。

- 滚动词汇书正文可收起结果并保留关键词。点回搜索框即可继续。只滚动结果列表时，搜索保持展开。
- 点击结果或按 Enter 跳转，正文会用与结果列表一致的暖色标出匹配文字，约两秒后自动清除。无法精确标记时会提示对应字段。按 Esc 可清空搜索。

支持 Obsidian 1.14.4 及以上版本，无需迁移笔记。已在 Windows 和 Android 上验证，iOS 尚未实测。手动更新请同时替换 `main.js`、`manifest.json` 和 `styles.css`，保留 `data.json`。

[下载安装包 / Download ZIP](https://github.com/canomo-code/vocabulary-lab/raw/0.19.33/downloads/vocabulary-lab-0.19.33.zip) · [SHA-256](https://github.com/canomo-code/vocabulary-lab/blob/0.19.33/downloads/SHA256SUMS.txt) · [使用说明 / README](https://github.com/canomo-code/vocabulary-lab/tree/0.19.33#readme)

## 0.19.33 · Tap a word and get back to reading

Choose a source folder (文稿来源) to start looking up words or keeping drafts in Reading view. With no source configured, or in notes outside your sources, tapping or selecting text leaves the menu and setup prompts hidden.

### Set up each action when you need it

- **Look up (查词)** checks your AI service and API key when you request a definition. Close the card without leaving a draft, or send the result to the editor or basket.
- **Collect and edit (收集并编辑)** opens the editor. You can fill it in by hand without a key. If you save before choosing a destination (词条保存到), the plugin prompts you to choose one and keeps your work in the basket.
- **Add to basket (放入词篓)** keeps a draft on this device without calling AI or editing the source note. Drafts without a destination bind to the first valid folder you configure for that source. Changing folders later leaves existing drafts in place.

### See exactly what you picked

Tap a word on mobile or click it on desktop. Single tap is now on by default and stays off if you previously disabled it. Long-press on mobile to select a phrase.

A gold highlight and underline identify the exact occurrence, even when the word repeats or wraps across lines. The mark follows your next pick and disappears when you scroll or close the menu. On phones with floating navigation, the menu inherits the background, blur, shadow and corners of Obsidian’s native controls. Desktop and non-floating layouts keep the standard appearance.

### Resume reading after a search

The search box and field selector stay separate and keep their size and background as you type. On mobile, the results leave room to swipe the page when the keyboard is open.

- Scroll the book to dismiss results and keep your query. Tap the search box to resume. Scrolling inside the results keeps them open.
- Choose a result or press Enter to jump to the match. The same warm highlight appears in the text for about two seconds. When exact highlighting is unavailable, the matching field is marked instead. Press Esc to clear the search.

Requires Obsidian 1.14.4 or later. No note migration is needed. Tested on Windows and Android. iOS remains untested. For manual updates, replace `main.js`, `manifest.json` and `styles.css` together and keep `data.json`.
