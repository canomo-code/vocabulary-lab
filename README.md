# Vocabulary Lab

[Install from Obsidian](https://community.obsidian.md/plugins/vocabulary-lab) · [中文说明](#中文说明) · [Download 0.19.38](https://github.com/canomo-code/vocabulary-lab/raw/0.19.38/downloads/vocabulary-lab-0.19.38.zip) · [Report an issue](https://github.com/canomo-code/vocabulary-lab/issues)

Vocabulary Lab is an **Obsidian plugin for learning English while reading**. Save a word or phrase with its original sentence, group examples by meaning, and jump back to the paragraph where you found it. Search your vocabulary across notes or collect words in a basket to review later. The interface is in Chinese. Tested on Windows and Android.

**[What’s new in 0.19.38](https://github.com/canomo-code/vocabulary-lab/releases/tag/0.19.38)** · Manage folders on the settings home page and customize selection, AI, fields, and appearance in separate sections.

## Installation

Requires Obsidian 1.14.4 or later. Open the [community listing](https://community.obsidian.md/plugins/vocabulary-lab) and select **Add to Obsidian**, or go to **Settings → Community plugins → Browse** and search for **Vocabulary Lab**. Select **Install**, then **Enable**.

To update, check for updates under **Community plugins** and select **Update** next to Vocabulary Lab. Update all devices before editing shared vocabulary notes.

### Manual installation

1. Download the [plugin ZIP](https://github.com/canomo-code/vocabulary-lab/raw/0.19.38/downloads/vocabulary-lab-0.19.38.zip) and extract the `vocabulary-lab` folder into `.obsidian/plugins/` inside your vault.
2. Check that `main.js`, `styles.css` and `manifest.json` are directly inside `.obsidian/plugins/vocabulary-lab/`.
3. Restart Obsidian and enable Vocabulary Lab under **Settings → Community plugins**. When updating, keep your existing `data.json`.

## Usage

1. Create two folders in your vault, such as `Reading` and `Words`. Under **Settings → Vocabulary Lab → 目录与采集范围**, add `Reading` as a source (文稿来源) and select `Words` as the destination (词条保存到).
2. In a note under `Reading`, write “A willow stood beside the river.” Select **willow**, choose **收集并编辑** (collect and edit), enter a definition, and click **确认保存** (save). In Reading view, tap a word on mobile or click it on desktop. Long-press to select a phrase on mobile.
3. Saving creates `Words/VOC-willow.md` and turns the selected text into an internal link. The plugin adds a block ID to the source paragraph if needed. Choose **放入词篓** (add to basket) to defer editing without changing the source note.
4. Run **打开词汇书** (open vocabulary book) from the command palette. Search for *willow* and click **返回原文** to revisit the original passage.

Under **选词与词篓 → 菜单位置**, choose **选区旁** (near the selection) or **所选段落旁** (outside the paragraph). If there is no room around the paragraph, the menu stays near the selection. Turn off **显示选词菜单** to use commands or the context menu instead.

Only notes in your configured source folders show the selection menu. You can start with a source folder alone. **查词** (AI lookup) checks your AI settings when requested. **收集并编辑** opens the editor, and **放入词篓** keeps a draft on this device without calling AI. Choose a destination before saving a vocabulary note. Drafts made without a destination bind to the first valid folder you configure for that source.

If an older source note shows a block ID in Reading view, run **修复当前文稿中显示的词汇块标识** to move trailing spaces before matching Vocabulary Lab block IDs in that note.

**Removing an entry or its last example deletes the entire vocabulary note, including any handwritten additions.** Vocabulary Lab follows your Obsidian file deletion preference, which may permanently delete the file. Check the affected notes and copy any text you want to keep before confirming.

### Reading the vocabulary book

Run **打开词汇书** from the command palette on desktop or mobile. On a phone, swipe up to continue reading and hide the toolbars. Swipe down toward earlier entries to bring back the controls and search box. The command reuses an open book and keeps pinned notes in place. Scroll the book to dismiss results and keep the query, or scroll inside the results to keep browsing them. Select a result to briefly highlight the matching text.

Under **Settings → Vocabulary Lab → 阅读外观 → 单词链接颜色**, use the color picker or paste a hex code such as `#278A93` or `#39C`. Clear the field to follow the theme. Reading view and Live Preview share this preference on this device and vault.

### Finding the basket

On Obsidian’s native mobile interface, a basket appears at the lower right when you have drafts. It hides and returns with the navigation bar. In the right sidebar, select **词汇助手** to open the vocabulary book or review drafts without leaving the sidebar. You can also run **打开词汇助手** from the command palette.

The classic layout keeps its header button. On desktop, if the header is unavailable, a small basket appears in the active note when you have drafts.

## Privacy and external services

Manual collection, search and review work offline without an account. Optional AI lookup sends selected text, configured context (a paragraph by default), relevant definitions and any custom instructions to DeepSeek or the compatible endpoint you configure. The provider may require an account and charge for requests. Keys are stored using Obsidian SecretStorage. For custom services, use the final endpoint URL. Vocabulary Lab blocks redirects for these requests.

You can choose a JSON style file outside the vault. Clicking **复制** in the style dialog writes the displayed JSON to your clipboard. The plugin does not read your clipboard or collect telemetry.

## 中文说明

**在 Obsidian 里读英文、收生词，复习时回到第一次读到它的那句话。**

[社区安装](https://community.obsidian.md/plugins/vocabulary-lab) · [下载 0.19.38 安装包](https://github.com/canomo-code/vocabulary-lab/raw/0.19.38/downloads/vocabulary-lab-0.19.38.zip) · [安装](#安装) · [第一次收词](#第一次收词) · [样式手册](docs/样式导入.md) · [反馈问题](https://github.com/canomo-code/vocabulary-lab/issues)

**Obsidian 1.14.4+** · Windows / Android · 中文界面 · 作者 [Canomo](https://github.com/canomo-code)

Vocabulary Lab 是一款用于英文精读和听力文稿学习的 **[Obsidian](https://obsidian.md/) 第三方插件**。在 Markdown 笔记中选中单词或短语，保存原句、词义和出处。再次读到这个词时，悬停或轻点链接，就能看到它在这句话里的意思。

**[0.19.38 更新说明](https://github.com/canomo-code/vocabulary-lab/releases/tag/0.19.38)** · 优化插件设置页面，可直接管理目录，分组调整选词、AI 释义、字段与阅读外观。

手动收录、编辑、搜索和回看都可以离线使用。需要自动查词时，再接入自己的 AI 服务。

<p align="center">
  <img src="docs/images/card-switch.png" width="430" alt="在原文中展开 river 释义小窗，查看词性、文中意思和英文定义">
</p>

## 适合哪些场景

| 你在做什么 | 可以怎样用 |
| --- | --- |
| 精读英文小说或外刊 | 读到陌生搭配时先放进词篓，读完一节再集中整理，保留每次出现的原句。 |
| 复习听力、播客或字幕文稿 | 将文字稿放入 Obsidian，收集短语。词条保留识别到的行首时间码，点「返回原文」跳回对应段落。 |
| 阅读论文、教材或技术文档 | 把术语的通用定义和当前文献中的含义分开记录，添加音标、常用搭配或专业备注。 |
| 整理一词多义 | 在同一篇词条下分别保存不同义项。同义项可关联多条例句，复习时比较不同出处。 |

例如，你在两篇文章里读到 **bank**。第一次是 *She went to the bank to deposit a check.*，第二次是 *They sat on the bank of the river.*。两次都收进 `VOC-bank.md`，分别建立「银行」和「河岸」两个义项。以后再遇到 *a bank account*，选择已有的「银行」义项即可追加例句。每处原文都能打开对应的解释。

## 安装

打开 [Obsidian 社区插件页](https://community.obsidian.md/plugins/vocabulary-lab)，点击 **Add to Obsidian**，或在 **设置 → 第三方插件 → 浏览** 搜索 **Vocabulary Lab**，安装并启用。以后在 **第三方插件** 中检查更新，找到 Vocabulary Lab 后点击更新。

### 手动安装与更新

1. 下载 [vocabulary-lab-0.19.38.zip](https://github.com/canomo-code/vocabulary-lab/raw/0.19.38/downloads/vocabulary-lab-0.19.38.zip)。GitHub 的 **Code → Download ZIP** 下载的是源码。
2. 解压，把整个 `vocabulary-lab` 文件夹放进目标库的 `.obsidian/plugins/`。Android 文件管理器可能需要先开启「显示隐藏文件」。更改过 Obsidian 配置目录的用户请使用实际路径。
3. 重新加载 Obsidian，在 **设置 → 第三方插件** 中启用 **Vocabulary Lab**。若插件未出现，请检查是否多套了一层同名目录。

```text
你的仓库/
└── .obsidian/
    └── plugins/
        └── vocabulary-lab/
            ├── main.js
            ├── manifest.json
            └── styles.css
```

**手动更新**时先停用，替换上面三个文件后重新启用。保留原来的 `data.json`。多设备用户请先更新所有设备，0.19.0 之前的版本无法识别新版 v3 词条。旧版词条仍可继续使用，不会自动批量改写。

## 阅读词汇书

在命令面板搜索 **打开词汇书**。桌面和手机均可使用。已打开的词汇书会复用原标签页，固定的笔记会保留。手机上手指向上滑继续阅读时，上下栏自动收起。手指向下滑回看前文时，导航和搜索栏回到屏幕上。

在 **设置 → Vocabulary Lab → 阅读外观 → 单词链接颜色** 使用选色器，或粘贴 `#278A93`、`#39C` 等十六进制色值。清空或重置即可跟随主题。阅读模式和实时预览共用本机当前库的配色。

## 第一次收词

从一篇练习笔记开始，不需要配置 API Key。

1. 在库内新建两个文件夹 `Reading` 和 `Words`。打开 **设置 → Vocabulary Lab → 目录与采集范围**，把「文稿来源」设为 `Reading`，「词条保存到」设为 `Words`。
2. 在 `Reading/Walk.md` 写下 *A willow stood beside the river.*，切换到阅读视图。
3. 在电脑上单击 **willow**，或在手机上轻点这个词。选择 **收集并编辑**，填入中文释义「柳树」、词性「noun」和文中意思「河边的一棵柳树」，点 **确认保存**。
4. 打开命令面板，运行 **Vocabulary Lab: 打开词汇书**。也可以在插件设置顶部点「创建并打开」。找到 *willow*，点「返回原文」检查出处。

保存后，库中会出现这些笔记。

| 文件 | 内容 |
| --- | --- |
| `Reading/Walk.md` | 选中的词变成指向本次语境的内部链接，显示文字仍为 willow。段落缺少块 ID 时会补一个。 |
| `Words/VOC-willow.md` | 词条正文，含首次收录时间、释义、原句、文中意思和来源链接。 |
| `Reading/00_Vocabulary.md` | 第一次打开词汇书时创建的入口。在阅读模式中动态汇总词条。可另选保存目录。 |

> **保存会修改原文。** 如果只想临时查看释义，可用「查词」。如果想读完再决定，可用「放入词篓」。这两种操作本身都不会改写文稿。

## 阅读、整理与复习

### 选择合适的收集方式

| 操作 | 会发生什么 | 何时使用 |
| --- | --- | --- |
| 查词 | 调用已配置的 AI，显示所选字段。可把结果带到收录卡片或词篓。直接关闭不留下草稿。 | 只想弄懂眼前这句话 |
| 收集并编辑 | 打开卡片，核对原形、义项和例句。确认后写入词条和原文。 | 想马上记下一条用法 |
| 放入词篓 | 在本机保存选词、原句和位置，不触发 AI 请求。打开词篓可连续编辑。 | 想保持阅读节奏，稍后批量整理 |

在「选词与词篓 → 菜单位置」中选择「选区旁」或「所选段落旁」。段落周围空间不足时，菜单会回到选区旁。关闭「显示选词菜单」后，仍可通过命令或右键菜单采集。

只有指定来源内的文稿会显示选词菜单。只选来源即可查词和暂存草稿。确认保存词条前需选择「词条保存到」。未指定目录时留下的草稿会绑定到为该来源首次设置的有效目录，之后更换目录不会转移已有草稿。

手机默认轻点英文词显示菜单，可在「选词与词篓 → 轻点单词唤起」关闭。短语请选中完整范围。电脑还可以使用右键菜单或命令面板。文稿来源支持多个目录，子文件夹需开启「包含子目录」。

### 打开词篓

- 使用原生移动界面时，有草稿的文稿会在右下角显示词篓，随导航栏一起收起和恢复。可在插件设置中隐藏该按钮。
- 在右侧栏的视图菜单选择「词汇助手」，或运行「打开词汇助手」。点击「词篓」可在侧栏查看和编辑草稿，点击「打开词汇书」可在正文区阅读词汇书。
- 传统布局沿用文稿标题栏的词篓。电脑上若标题栏不可用，有草稿时会在当前文稿右下角显示小词篓。

### 修改释义与例句

点小窗里的「编辑词条」或词头旁的铅笔，用左右箭头切换例句。**文中意思和例句**只影响这一次出现，**词性、中英文释义和附加字段**会影响共用该义项的例句。保存前可查看受影响数量。

<p align="center">
  <img src="docs/images/entry-editor.png" width="640" alt="willow 词条编辑器，当前为第 2 条例句，共享释义会影响 3 条例句">
</p>

「撤回收录」可选择当前例句或整个词条。撤回时原文链接恢复为普通文字，仅清理能确认由本次收录生成且未被共用的块标识。**撤回最后一条例句或整个词条时，整篇词条笔记（含手写内容）会按 Obsidian 的删除偏好处理，可能永久删除。** 请先核对确认框列出的文稿和次数，另存需要保留的手写内容。

### 修复旧文稿中的块标识

如果阅读视图里露出旧版写入的 `^src-…`，请在该文稿运行命令「Vocabulary Lab: 修复当前文稿中显示的词汇块标识」。命令只调整段末标识后的空白，并要求同段有匹配的词条链接。打开或导入文稿不会触发修复。源码模式仍可看到用于返回原文的块 ID。

### 翻阅词汇书

- 词汇书按首次收录顺序排列，追加例句不改变位置。点击词头可打开独立词条。
- 可搜索词头、中文释义、英文释义、自定义字段、例句和文中意思。首次正文搜索在本机建立索引，尚未滚动到的词也能搜到。
- 滚动正文会收起搜索结果并保留关键词，点回搜索框即可继续。滚动结果列表不会退出搜索。选择结果后，正文会短暂标出匹配文字。
- 在非空词汇书的阅读视图运行「更新词汇书 Markdown 目录」，可以生成原生链接列表，停用插件后仍能浏览。手写内容请放在 `vl-index` 标记之外。

## 个性化设置

在 Obsidian 设置中搜索「模型」「采集范围」「词条」或「查词」，点击搜索结果即可定位对应选项。

- **字段管理 → 收录字段**支持添加音标、语域、常用搭配等预设，也可创建自己的标签。调整模板不会删除旧笔记中的字段。
- **查词字段**决定向 AI 请求哪些字段及其显示顺序。**原文小窗字段**则决定已收录词条中哪些字段直接显示、展开后显示或隐藏。
- **阅读外观**提供双语研读、简洁、自定义和 Obsidian 原样。可单独调整词头、释义、例句的颜色与字号。

想试试自定义样式？打开[青玉示例](docs/jade.json)，复制 JSON 到「设置 → Vocabulary Lab → 阅读外观 → 自定义样式文件 → 导入 / 导出」，点击「应用」。也可以选择 JSON 文件导入。每台设备有一个自定义槽位，替换前可先导出备份。详见[样式开发与导入手册](docs/样式导入.md)。

## 网络、费用和文件访问

- 手动收录、编辑和复习可离线使用，无需注册插件账号。插件不含广告或使用情况遥测。
- AI 查词及释义建议会向你配置的服务发送请求。默认地址为 `https://api.deepseek.com`，也可指定兼容 Chat Completions 的服务。服务商可能要求注册账号、提供 API 密钥并按用量收费。发送内容和范围见下文。
- 词条和来源文稿保存在当前库内。导入样式时可读取你主动选择的库外 JSON 文件，导出时由系统处理下载或复制到剪贴板。样式文件无需上传。只有点击「复制」才将编辑框中的样式文本写入剪贴板，插件不会读取剪贴板。

## AI 查词与隐私

AI 功能可选。在「AI 释义」中核对服务地址和模型，保存自己的 API Key。支持兼容 Chat Completions 的服务。密钥交给 Obsidian SecretStorage 保存，接口用量及费用由所选服务决定。自定义服务不跟随重定向，请填写可直接访问的最终地址。

可选择词典、简明、用法、专业或文学方向的释义风格，也可补充个人要求。切换风格时看到的是本地示例。收录时可逐项采用 AI 建议，核对后再保存。

<p align="center">
  <img src="docs/images/ai-style.png" width="630" alt="文学赏析风格示例，结合河流溢出河岸的句子解释 banks">
</p>

| 发送范围 | 适用情况 |
| --- | --- |
| 仅选中的词或短语 | 不发送原文上下文，需自行判断文中意思。 |
| 所在句或所在段落 | 默认使用所在段落。希望缩小范围时可以改为所在句。 |
| 当前文章正文 | 适合依赖全文理解的内容，发送前请检查全文是否适合交给第三方服务。 |

请求还可能包含候选原形、已有义项、字段名和补充提示词。**即使选择仅发送选词，非空补充提示词也会发送。** 请勿在其中填写密钥或私人信息。自动获取默认关闭。使用敏感文稿时，可以完全手动收录。

## 数据与常见问题

**停用插件后还能看到单词吗？** 可以。词条保存在本地 Markdown 文件中，普通链接和例句仍可阅读。动态词汇书和悬浮卡片需要插件运行。草稿、外观、服务配置等按设备保存。详见[词条存储规范](docs/词条存储规范.md)。

**为什么选中单词没有菜单？** 请确认文稿位于已配置的来源目录，词条目录存在，且没有选到链接或代码。先在普通英文段落试用「采集词汇」命令。词条目录不能等于文稿来源或包含文稿来源。

**提示词条已保存，原文链接尚未补齐怎么办？** 保留原草稿，确认原文没有被移动或改写，再用「补齐链接」重试。不要重新创建同一笔记录。

**可以手动编辑词条吗？** 可以补充笔记。请保留受管区块的注释、固定标签、空行与块 ID，建议用编辑卡片修改结构化字段。多端使用时请避免同时修改同一词条，跨设备同步冲突尚未验证。

## 从源码构建

安装 Node.js 和 npm 后，在仓库根目录运行以下命令。

```sh
npm ci
npm test
npm run build
```

构建产物位于 `dist/vocabulary-lab/`，将该目录复制到测试库的插件目录即可。单元测试使用虚构数据和模拟响应，不需要真实 API Key。

如需[提交问题](https://github.com/canomo-code/vocabulary-lab/issues)，请附上 Obsidian 版本、插件版本、操作系统、复现步骤和脱敏后的示例。请勿上传密钥、完整配置或私人笔记。

## 许可协议

[MIT License](LICENSE) · Copyright © 2026 Canomo
