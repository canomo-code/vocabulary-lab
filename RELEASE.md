## 0.19.10 · 词篓跟随导航栏，草稿可在侧栏编辑

本次更新解决了 Obsidian 原生移动界面中找不到标题栏词篓的问题。从 0.19.4 升级后，插件会根据当前布局自动选择入口。

### 阅读时查看词篓

- **原生移动界面**　在采集范围内的文稿中选词，点「放入词篓」，右下角就会显示词篓和草稿数量。空篓时按钮自动隐藏。
- **跟随导航栏**　词篓固定在右下角，和 Obsidian 导航栏一起收起、恢复。收起后不占用正文触控区域。如果关闭了导航栏自动隐藏，词篓也会保持显示。可在插件设置的「悬浮词篓显示方式」中选择「隐藏」。
- **传统布局与电脑端**　原有标题栏入口保留。电脑上隐藏标题栏后，有草稿时会在当前文稿右下角显示小词篓。恢复标题栏后，入口自动移回。

### 在右侧栏整理草稿

在原生移动界面展开右侧栏，点底部的视图名称，选择「词汇助手」。也可以在命令面板运行「打开词汇助手」。

- 点 **词篓** 可直接在侧栏查看草稿、编辑单个词或连续编辑多个词。关闭后仍停留在词汇助手。
- 点 **打开词汇书** 会收起侧栏，在正文区打开词汇书。
- 两个按钮靠右下方排列。通过 Obsidian 自带的视图菜单切回大纲、出链或反向链接。

### 升级说明

最低要求为 Obsidian 1.14.4，已在 Android 1.16.2 和 Windows 1.14.4 上测试。手动更新时请保留 `data.json`，只替换 `main.js`、`manifest.json` 和 `styles.css`。

[下载安装包 / Download ZIP](https://github.com/canomo-code/vocabulary-lab/raw/0.19.10/downloads/vocabulary-lab-0.19.10.zip) · [SHA-256](https://github.com/canomo-code/vocabulary-lab/blob/0.19.10/downloads/SHA256SUMS.txt) · [使用说明](https://github.com/canomo-code/vocabulary-lab#中文说明)

## English release notes

Version 0.19.10 restores access to the basket on Obsidian’s native mobile interface. The plugin adapts to your current layout automatically.

- **While reading**, choose **放入词篓** to add a selection. The lower-right basket shows the draft count and disappears when empty. It follows Obsidian’s navigation bar and lets touches pass through while hidden. To hide it entirely, choose **隐藏** under **悬浮词篓显示方式**.
- **In the right sidebar**, tap the current view name and select **词汇助手**, or run **打开词汇助手**. Choose **词篓** to review and edit drafts individually or in sequence without leaving the sidebar. **打开词汇书** opens the vocabulary book in the main pane. Use the native view menu to return to Outline or other views.
- **Classic layouts** keep the header button. On desktop, hiding the header moves the basket to the lower right of the active note when drafts are available. Restoring the header moves it back.

Requires Obsidian 1.14.4 or later. Tested on Android with Obsidian 1.16.2 and Windows with Obsidian 1.14.4. For manual updates, keep `data.json` and replace only the three plugin files listed above.
