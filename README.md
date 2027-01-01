# Vocabulary Lab

[中文说明](#中文说明) · [Install in Obsidian](https://community.obsidian.md/plugins/vocabulary-lab) · [Download ZIP](https://github.com/canomo-code/vocabulary-lab/raw/0.19.78/downloads/vocabulary-lab-0.19.78.zip) · [Release notes](https://github.com/canomo-code/vocabulary-lab/releases/tag/0.19.78) · [Issues](https://github.com/canomo-code/vocabulary-lab/issues)

Vocabulary Lab helps you learn English from the notes you read in Obsidian. Save a word or phrase with its sentence, group examples by meaning, and follow each example back to its source paragraph. You can collect, edit, search, and review vocabulary offline without an account or API key.

**Version 0.19.78** · Obsidian 1.14.4 or later · Chinese interface · Tested on Windows and Android · iOS untested

<p align="center">
  <img src="docs/images/android/menu.png" width="300" alt="Tap bank in a reading note to look it up, edit it, or keep a draft">
  <img src="docs/images/android/book.png" width="300" alt="Review bank in the vocabulary book and return to its source paragraph">
</p>

*Android walkthrough · Select a word in a note, then review it in the vocabulary book. [See all ten screenshots](#手机图解).*

## Key features

- **Local Markdown library.** Each headword has its own note. Each sense groups its definitions and examples. Hover over or tap a saved link to read the meaning for that occurrence offline.
- **Quick lookup.** Check a word or phrase in place. By default, AI lookup shows the contextual meaning, base form, part of speech, and Chinese and English definitions. Choose which fields to request and carry the result into a draft.
- **Manual or AI-assisted collection.** Add your own definitions, request suggestions for a single word, or process blank drafts in sequence. Choose from five styles, including technical terminology and literary analysis. Review each entry before saving.
- **Searchable vocabulary book.** Find a word by its spelling, translation, or a fragment of the original sentence. Follow the source link back to the paragraph, with the timestamp retained for supported transcripts.

## Quick start

1. In **Settings → Community plugins → Browse**, search for **Vocabulary Lab**, then install and enable it.
2. Create two folders in your vault. Under **Settings → Vocabulary Lab → 目录与采集范围**, add `Reading` to **文稿来源** (sources) and choose `Words` for **词条保存到** (entry folder).
3. In `Reading/By the River.md`, write *They sat on the bank of the river.* In Reading view, click or tap **bank**. For a phrase, select the full text.
4. Choose **收集并编辑** (collect and edit), enter *河岸* as the Chinese definition, and select **确认保存** (save).
5. Run **打开词汇书** (open vocabulary book) from the command palette. Search for *河岸* and select **返回原文** (return to source) to revisit the paragraph. Short links that contain only the note name also work. If the source is outside the configured folders, check **文稿来源** and **包含子目录**.

**Saving changes the source note.** Vocabulary Lab creates `Words/VOC-bank.md`, links the original word to this particular example, and adds a block ID to the paragraph if needed. The link displays the original spelling.

When you read *The bank approved the loan*, save **bank** under a new sense, *银行*, in the same note. For *She works at a bank*, reuse *银行*. Editing that definition updates both examples. Editing one sentence or its contextual meaning affects only that occurrence.

<details>
<summary>Manual installation and updates</summary>

Extract the [installation ZIP](https://github.com/canomo-code/vocabulary-lab/raw/0.19.78/downloads/vocabulary-lab-0.19.78.zip) into your vault’s `.obsidian/plugins/` folder. Check that `main.js`, `manifest.json`, and `styles.css` sit directly inside `.obsidian/plugins/vocabulary-lab/`. Restart Obsidian and enable the plugin.

For manual updates, disable the plugin, replace those three files, and keep `data.json`. Update every device before editing shared notes. Versions earlier than 0.19.0 cannot read the v3 entry format.

</details>

## Collect and review

| Action | What happens |
| --- | --- |
| **查词** · Look up | Request an AI definition. Close the result without changing your notes, or transfer it to the editor or basket. |
| **收集并编辑** · Collect and edit | Check the headword, choose or create a sense, and review the sentence before saving. Automatic AI suggestions are off by default. |
| **放入词篓** · Add to basket | Keep a draft on this device without calling AI or editing the source. Run **词篓与草稿** to resume. |

In the basket, use **×** beside a word to remove a draft, or choose **管理** to select several. Tap **撤销** to undo the removal. Removing a draft leaves the source and saved entries intact. When you finish editing, the basket reopens at the same scroll position.

A source folder is enough for lookup and drafts. Choose an entry folder before saving. Enable **包含子目录** to include subfolders. Use **打开词汇助手** to review drafts in the sidebar or open the book.

The vocabulary book displays entries in order of first collection. Search headwords, Chinese and English definitions, custom fields, sentences, or contextual meanings. Select a result to highlight the match. Run **更新词汇书 Markdown 目录** in the nonempty book’s Reading view to create a static list of links you can use with the plugin disabled.

Under **字段管理**, configure AI lookup fields, extra fields for new senses, and the fields visible in the source popup separately. Under **阅读外观**, preview typography and colors or import a [JSON style](docs/jade.json).

> [!WARNING]
> **撤回收录** removes a saved example or entry and restores the source text. Removing the last example or the entire entry deletes the whole vocabulary note, including handwritten additions. Obsidian’s deletion preference may allow permanent deletion. Copy anything you want to keep first.

## Privacy and optional AI

Under **AI 释义**, configure DeepSeek or a compatible Chat Completions service. Use the final URL for custom services, as redirects are blocked for those requests. Obsidian SecretStorage stores your API key. Providers may require an account and charge for requests.

- Lookup, requested suggestions, and batch processing send the selection and the context you choose. The default is the paragraph. You can switch to the selection alone, its sentence, or the current article. When editing an existing entry, only the current example is used as context, including unsaved changes. Selection-only mode omits the example.
- Requests may include the proposed headword, existing senses, field names, and style preferences. **Any additional instructions are sent even in selection-only mode.** Review suggestions before saving.
- Entries are Markdown files in your vault. Drafts may contain source text and are local to this device and vault. The plugin collects no telemetry. Style import reads a file you select, including files outside the vault. **复制** copies the displayed JSON without reading your clipboard.

[Build from source](#build-from-source) · [Markdown format (Chinese)](docs/词条存储规范.md) · [Style guide (Chinese)](docs/样式导入.md)

---

## 中文说明

[社区安装](https://community.obsidian.md/plugins/vocabulary-lab) · [下载 0.19.78 安装包](https://github.com/canomo-code/vocabulary-lab/raw/0.19.78/downloads/vocabulary-lab-0.19.78.zip) · [版本说明](https://github.com/canomo-code/vocabulary-lab/releases/tag/0.19.78) · [安装与更新](#安装与更新) · [首次收录](#首次收录) · [AI 与隐私](#ai-与隐私) · [常见问题](#常见问题)

Vocabulary Lab 是一款用于英文阅读和听力文稿学习的 Obsidian 插件。你可以在原文中收录单词和短语，按义项整理例句，复习时从每条例句返回对应段落。词条以 Markdown 笔记保存在当前库中，手动收录、编辑、检索和复习均可离线完成。

**适用环境**　Obsidian 1.14.4 及以上版本，中文界面。已在 Windows 和 Android 上验证，iOS 尚未验证。

## 手机图解

[① 配置目录与选词](#首次收录) · [② 查词与保存](#从查词到保存) · [③ 词篓与回看](#选词和词篓) · [④ 检索与回跳](#词汇书与检索) · [⑤ 字段与样式](#字段与阅读外观)

下文的手机截图来自 Android 上的 Obsidian 1.16.2 和 Vocabulary Lab 0.19.38。示例文稿为 *By the River*，截图中的 `Reading` 和 `Words` 放在 `Reading Lab/` 下，教程为方便演示省略这层父目录。查词演示使用模拟响应，未向外部 AI 服务发送文稿。点击图片可查看大图。

## 核心功能

| 功能 | 阅读和复习时可以做什么 |
| --- | --- |
| [本地词汇库](#本地词汇库) | 每个词头对应一篇 Markdown 笔记。按义项归类不同文章中的例句，保留原词、原句、出处和收录时间。 |
| [快速查词](#快速查词) | 在原文旁查看 AI 给出的文中意思、原形、词性和中英文释义。看完即可关闭，也可以带着结果继续收录。 |
| [单词与短语收录](#首次收录) | 选中单词或完整短语，手动填写或采用 AI 建议。保存后，原文和例句可以双向跳转。 |
| [词篓与草稿](#选词和词篓) | 先在本机暂存生词，读完再逐条编辑。可为多条空白草稿批量获取释义。 |
| [AI 释义](#ai-释义) | 根据阅读材料选择释义风格，控制发送给服务商的原文范围，逐项核对建议。 |
| [词汇书与检索](#词汇书与检索) | 按首次收录顺序浏览。即使忘了单词拼写，也可以用中文释义或记得的一段例句找回原文。 |
| [字段与阅读外观](#字段与阅读外观) | 分别设置查词、收录和回看时的字段，调整排版与链接颜色，导入或导出阅读样式。 |

### 本地词汇库

词汇信息直接写入你指定的库内文件夹。以 `VOC-bank.md` 为例，一篇笔记可以同时保存「河岸」和「银行」两个义项。每个义项有自己的词性、释义和常用搭配，每条例句则单独记录这个词在当时的含义和出处。

**已收录的词可以离线回看。** 在原文中悬停或轻点词汇链接，释义小窗会显示对应例句的内容，无需再次请求 AI。词汇书直接读取这些笔记，无需另外维护一份词表。

## 安装与更新

在 **设置 → 第三方插件 → 浏览** 中搜索 **Vocabulary Lab**，安装并启用。后续可在「第三方插件」中检查更新。

<details>
<summary>手动安装与版本兼容性</summary>

1. 下载上方的插件安装包。GitHub 的 **Code → Download ZIP** 提供的是源码。
2. 解压后将 `vocabulary-lab` 文件夹放入当前库的 `.obsidian/plugins/`。如已更改配置目录，请使用实际路径。Android 设备可能需要开启「显示隐藏文件」。
3. 确认 `main.js`、`manifest.json` 和 `styles.css` 直接位于 `.obsidian/plugins/vocabulary-lab/` 下，重启 Obsidian 并启用插件。

手动更新时，先停用插件，替换上述三个文件，保留原有的 `data.json`，再重新启用。0.19.0 之前的版本无法识别 v3 词条。多端共用同一库时，请先更新所有设备。旧版词条可继续使用，插件不会批量改写旧笔记。

</details>

## 首次收录

以 **bank** 为例，先记录「河岸」这一义项。手动收录无需配置 AI 服务。

1. 在库中新建 `Reading` 和 `Words` 两个文件夹。打开 **设置 → Vocabulary Lab → 目录与采集范围**，在「文稿来源」中添加 `Reading`，将「词条保存到」设为 `Words`。
2. 在 `Reading/By the River.md` 中写入 *They sat on the bank of the river.*，切换到阅读视图。
3. 单击或轻点 **bank**，选择 **收集并编辑**。在「中文释义」中填入「河岸」，核对原形与例句，点击 **确认保存**。
4. 在命令面板运行 **打开词汇书**，搜索「河岸」。点击例句下的 **返回原文**，即可回到刚才的段落。只写笔记名的短链接也能识别。如果提示原文不在采集范围，请检查「文稿来源」和「包含子目录」。

<p align="center">
  <img src="docs/images/android/settings.png" width="300" alt="在设置首页将文稿来源设为 Reading Lab/Reading，词条目录设为 Reading Lab/Words">
  <img src="docs/images/android/menu.png" width="300" alt="轻点 bank，在原文旁选择查词、收集并编辑或放入词篓">
</p>

图中「文稿来源」决定哪些笔记可以选词，「词条保存到」决定新词条写入哪里。只想手动收录时，直接选 **收集并编辑** 即可。

### 从查词到保存

如果已经[配置 AI 服务](#ai-释义)，也可以先点 **查词**，看清这个词在句子里的意思，再决定是否收录。下面两张图展示同一次查词的模拟结果，以及将它带入收录卡片后的界面。

<p align="center">
  <img src="docs/images/android/lookup.png" width="300" alt="查词小窗显示 bank 的文中意思、原形、词性和双语释义，内容为模拟响应">
  <img src="docs/images/android/capture.png" width="300" alt="收录卡片带入查词结果，原句中高亮 bank，底部可留草稿或确认保存">
</p>

在收录卡片中，「中文释义」填 **河岸**，供同一义项的例句共用。「文中意思」填 **他们坐下的那段河岸**，只说明这一次出现。点击 **留草稿** 可稍后继续，点击 **确认保存** 才会写入笔记。

> [!IMPORTANT]
> **确认保存会修改原文。** 插件将选词替换为指向本条例句的内部链接，保留原来的显示文字。段落已有块 ID 时沿用，缺少时补充。仅查词或放入词篓不会改写文稿。

| 本例中的文件 | 用途 |
| --- | --- |
| `Reading/By the River.md` | 保留原句。悬停或轻点已收录的链接，可查看这一次出现对应的释义。 |
| `Words/VOC-bank.md` | 保存首次收录时间、各个义项、例句、文中意思及来源链接。可识别的行首时间码会随出处保留。 |
| `Reading/00_Vocabulary.md` | 首次打开词汇书时创建的入口。阅读视图动态汇总独立词条，也可通过「词汇书保存到」指定入口目录。 |

<details>
<summary>查看原文和词条之间的 Markdown 链接</summary>

保存后，原文中的链接指向词条内的具体例句。以下示例简写了块 ID。

```markdown
They sat on the [[Words/VOC-bank#^ctx-a123|bank]] of the river. ^src-a123
```

词条中的例句保留原句，并通过段落块 ID 链回原文。以下为词条节选。

```markdown
> They sat on the bank of the river.

**文中意思** 他们坐下休息的河岸 ^ctx-a123

[[Reading/By the River#^src-a123|返回原文]]
```

</details>

## 收录与整理

### 选词和词篓

在阅读视图中单击或轻点英文单词即可唤起菜单。收录短语时，选中完整短语，手机上可长按后调整选区。

| 菜单操作 | 使用方式 |
| --- | --- |
| **查词** | 使用已配置的 AI 服务查询所选字段。直接关闭不留草稿，也可将结果转入收录卡片或词篓。 |
| **收集并编辑** | 核对原形，选择已有义项或新增义项，确认后写入词条和原文。默认手动填写。 |
| **放入词篓** | 在本机暂存选词、原句及位置，不发起 AI 请求。适合读完一节后集中整理。 |

只设置「文稿来源」即可查词和暂存。保存前需指定词条目录。未绑定目录的草稿会关联到为该来源首次配置的有效词条目录，之后更换目录不会迁移已有草稿。

- 运行 **词篓与草稿** 可继续编辑。有多条草稿时，选择 **连续编辑** 即可逐条核对。运行 **打开词汇助手** 可在右侧栏查看草稿或打开词汇书。
- 点单词右侧的 **×** 可移出草稿，点 **管理** 可多选移出。误操作时点提示中的 **撤销**。移出草稿不会修改原文或已收录词条。编辑结束后会回到词篓原来的位置。
- 使用原生移动界面时，有草稿的文稿右下角会显示悬浮词篓，随导航栏收起和恢复。传统布局使用标题栏按钮。
- 在 **选词与词篓** 中可调整菜单位置和悬浮词篓，手机上还可关闭「轻点单词唤起」。关闭「显示选词菜单」后，仍可通过编辑器右键菜单或命令面板操作。

<p align="center">
  <img src="docs/images/android/basket.png" width="300" alt="词篓中有 willow 和 lantern 两条草稿，可连续编辑或批量获取释义">
  <img src="docs/images/android/popup.png" width="300" alt="轻点已保存的 bank 链接，离线查看文中意思，右下角词篓显示两条草稿">
</p>

图中的 **willow** 和 **lantern** 还在词篓里，右下角的数字 **2** 表示待处理的草稿数。**bank** 已保存，轻点带下划线的链接即可离线回看。选择「展开释义」查看更多字段，选择「打开词条」查看独立的 Markdown 笔记。

### 区分义项与例句

再次读到 *The bank approved the loan.* 时，为 **bank** 选择 **＋ 新增义项**，填入「银行」。下次遇到 *She works at a bank.*，选择已有的「银行」即可追加例句。三条例句都保存在 `VOC-bank.md`，每处原文链接分别指向自己的例句。

在原文小窗中点击 **编辑词条**，或在词条笔记中运行 **编辑当前词条**。用左右箭头切换例句，保存前核对影响范围。

| 修改内容 | 影响范围 |
| --- | --- |
| 例句、文中意思 | 仅当前这一次出现。例如可注明第二句中的银行是贷款审批方。 |
| 词性、中英文释义、附加字段 | 共用该义项的所有例句。修改「银行」的英文释义不会影响「河岸」。 |

<p align="center">
  <img src="docs/images/entry-editor.png" width="640" alt="词条编辑器显示当前例句的位置和共用该义项的例句数量">
</p>

> [!WARNING]
> **撤回收录** 可针对当前例句或整个词条。撤回会将对应的原文链接恢复为普通文字，只清理能确认由插件生成且未共用的块标识。**撤回最后一条例句或整个词条会删除整篇词条笔记，包括手写内容。** 删除遵循 Obsidian 的文件删除偏好，可能永久删除。请先另存需要保留的内容。

## 词汇书与检索

词汇书按首次收录时间排列，追加例句不会改变词条位置。点击词头可打开独立笔记。再次运行 **打开词汇书** 会复用已打开的书页，并保留固定的笔记标签页。

<p align="center">
  <img src="docs/images/android/book.png" width="300" alt="词汇书按收录时间展示 bank 和 ferry，原句下方有返回原文链接">
  <img src="docs/images/android/search.png" width="300" alt="搜索河岸，分别命中 bank 的中文释义与第一条例句的文中意思">
</p>

例如，输入 **河岸** 后，结果显示「共 2 项」。这两项来自同一个词条 **bank**。选择「中文释义」可定位到义项，选择「文中意思」可定位到具体例句。再点击例句下方的 **返回原文**，即可回到 *By the River* 中的原段落。

- **检索全文**　可搜索词头、中英文释义、自定义字段、原文例句和文中意思。首次检索正文时会在本机建立索引，尚未滚动到的词条也能搜到。
- **定位结果**　选择结果后，书页会跳到相应字段并短暂高亮。滚动正文会收起结果并保留关键词，滚动结果列表则可继续浏览。手机上向上滑动阅读时工具栏收起，向下滑动时恢复。
- **保留静态目录**　在非空词汇书的阅读视图运行 **更新词汇书 Markdown 目录**，生成普通内部链接列表。新增词条后可再次运行命令。手写内容请放在 `<!-- vl-index -->` 与 `<!-- /vl-index -->` 标记之外。

停用插件后，词条、例句、来源链接和已生成的静态目录仍可阅读。动态词汇书与释义小窗需要启用插件。

## 字段与阅读外观

在 **设置 → Vocabulary Lab** 首页可查看词汇书路径、搜索并选择目录。目录搜索会显示匹配数量并高亮关键词。也可在 Obsidian 设置中搜索「查词」「模型」等关键词，直接打开对应选项。

| 字段管理 | 控制内容 |
| --- | --- |
| 查词字段 | 即时查词向 AI 请求的字段及显示顺序。 |
| 收录字段 | 新义项的附加信息。可添加音标、常用搭配等预设或自定义字段。调整模板不会删除旧笔记中的字段。 |
| 原文小窗字段 | 回看已收录的词时，哪些字段直接显示、展开后显示或隐藏。 |

查词字段与收录字段均可拖动或使用箭头排序。在 **阅读外观** 中可展开预览，选择「双语研读」「简洁」「自定义」或「Obsidian 原样」。单词链接颜色同时应用于阅读视图和实时预览，清空后跟随主题。

<p align="center">
  <img src="docs/images/android/quick-fields.png" width="300" alt="查词字段设置显示五个默认字段，可拖动排序或用箭头移动">
  <img src="docs/images/android/appearance.png" width="300" alt="阅读外观页面以 willow 为例，预览双语研读样式和例句排版">
</p>

想先看句中含义，可将「文中意思」移到查词字段首位。想调整词汇书的排版，可在「阅读外观」中点 **查看完整预览**，用同一条例句比较不同样式。

如需导入样式，打开 **阅读外观 → 自定义样式文件 → 导入 / 导出**，选择 JSON 文件或粘贴[青玉示例](docs/jade.json)，点击 **应用**。应用后会替换本机当前库唯一的自定义样式，建议先导出备份。详见[样式导入手册](docs/样式导入.md)。

## AI 释义

在 **设置 → Vocabulary Lab → AI 释义 → 模型与接口设置** 中核对服务地址与模型，保存自己的 API Key。默认服务地址为 `https://api.deepseek.com`，也可使用兼容 Chat Completions 的服务。自定义地址需包含服务要求的路径前缀（如 `/v1`），插件会补齐 `/chat/completions`。第三方接口不跟随重定向，请填写可直接访问的地址。更换地址后需重新保存密钥。

### 快速查词

选中单词或短语，点击 **查词**，或运行命令 **AI 查词**。例如，在 *They sat on the bank of the river.* 中查询 **bank**，可通过「文中意思」判断这里指的是河岸。

默认查词字段包括文中意思、原形、词性、中文释义和英文释义。只想快速理解文章时，可在 **字段管理 → 查词字段** 中仅保留文中意思和中文释义。学习固定搭配时，可添加「相关短语」或自定义字段。

- **关闭** 后不会创建词条或草稿。
- **收集并编辑** 会带入已有结果，未请求的字段可自行补充。**放入词篓** 则保留结果供稍后整理。
- 选词、语境、字段和服务设置一致时，五分钟内可复用完整查词结果。「当前文章正文」模式不复用结果。

### 收录、批量释义与修订

| 场景 | 使用方法 |
| --- | --- |
| 收录新词 | 在收录卡片中手动获取建议。开启「采集时自动获取」后，直接编辑新词时自动请求建议。此选项默认关闭。 |
| 集中处理草稿 | 在词篓中点击「AI 批量释义」，按当前范围逐条处理未编辑的空白草稿。关闭词篓会停止后续请求。每条草稿仍需确认保存。 |
| 修改已有词条 | 在编辑卡片中获取建议，逐项选择要采用的内容。修改共享释义前，请核对受影响的例句数量。 |

可以选择 **标准（词典）**、**专业术语**、**文学赏析**、**通俗易懂** 或 **用法与搭配**。切换风格时显示本地示例，不调用模型，也不会改写已有词条。若有特定要求，可在「补充提示词」中填写，例如「请用简明中文解释物理术语，并注明常用单位」。

<p align="center">
  <img src="docs/images/ai-style.png" width="630" alt="文学赏析风格的本地预览，展示 banks 在原句中的含义">
</p>

AI 可能误判原形、义项或专业术语。请结合原文核对后再保存。

## AI 与隐私

在 **AI 释义 → 发送的原文范围** 中设置查词和采集时提供的上下文。处理敏感材料时，可关闭自动获取并全程手动收录。

| 发送范围 | 提供给模型的原文 |
| --- | --- |
| 仅选中的词或短语 | 不附带上下文。跳过「文中意思」和「相关短语」，建议保留「中文释义」。 |
| 所在句 | 选词所在的句子，最多 4,000 个字符。 |
| 所在段落（默认） | 当前自然段或时间戳段落，最多 4,000 个字符。 |
| 当前文章正文 | 当前文稿正文，排除开头的笔记属性，不展开其他笔记，最多 24,000 个字符。 |

编辑已有词条时，最多附带卡片中的当前例句，包括尚未保存的修改。选择「仅选中的词或短语」时不附带例句。

**原文范围只控制上下文。** 请求还可能包含候选原形、已有义项及其中英文释义、词性、字段名和释义风格。非空的补充提示词会随每次请求发送，即使选择了仅发送选词。请勿在提示词中写入密钥或私人信息。

- **服务与费用**　密钥由 Obsidian SecretStorage 保存。服务商可能要求注册账号并按用量收费。停止请求无法撤回已经发送的内容。
- **本机数据**　目录和字段等配置保存在插件的 `data.json` 中。草稿可能包含原文，草稿、阅读外观和 AI 服务偏好按设备和库保存。同步词条笔记时，请勿假定这些本机数据也会同步。
- **文件与剪贴板**　插件不收集使用情况遥测。导入样式可读取你主动选择的库外 JSON 文件。点击「复制」才会将样式文本写入剪贴板，插件不会读取剪贴板。

## 常见问题

**为什么选词后没有菜单？**

确认「显示选词菜单」已开启，文稿位于指定来源内。可添加多个来源，子文件夹需开启「包含子目录」。词条目录、`Backup` 目录、`VOC-*.md` 和 `00_Vocabulary.md` 均不参与采集。请在普通英文段落中选择未链接的文字，尝试运行「采集词汇」。

**为什么可以查词，却不能保存？**

确认「词条保存到」已指向现有文件夹。词条目录不能与来源目录相同，也不能是来源目录的上级。若更换目录后看不到旧草稿，请恢复原来的来源和词条目录再核对。

**词条已保存，原文链接尚未补齐怎么办？**

请保留原草稿，确认原文未被移动或改写，再点击「补齐链接」重试，避免重复收录。

**阅读视图中出现 `^src-…` 怎么办？**

在受影响的旧文稿中运行「修复当前文稿中显示的词汇块标识」。命令仅调整同段存在匹配词汇链接的段末标识周围的空白。源码模式中可见块 ID 属于正常现象。

**可以直接修改 Markdown 词条吗？**

可在插件管理的区块之外补充笔记。请保留结构化注释、固定标签、空行与块 ID，优先通过编辑卡片修改字段。修改词条中的例句不会改写来源文稿。多端同步冲突尚未验证，请避免在多台设备上同时编辑同一词条。详见[词条存储规范](docs/词条存储规范.md)。

## Build from source

With Node.js and npm installed, run the following commands at the repository root. The offline tests use fixtures and mock responses. No API key is required.

安装 Node.js 和 npm 后，在仓库根目录运行以下命令。离线测试使用虚构数据和模拟响应，无需真实密钥。

```sh
npm ci
npm test
npm run build
```

Copy `dist/vocabulary-lab/` into the plugin directory of a test vault.

将构建生成的 `dist/vocabulary-lab/` 复制到测试库的 `.obsidian/plugins/` 下即可。

## Support · 问题反馈

[Open an issue](https://github.com/canomo-code/vocabulary-lab/issues) with the plugin version, Obsidian version, operating system, steps to reproduce, and a minimal example with personal details removed.

[提交问题](https://github.com/canomo-code/vocabulary-lab/issues)时，请注明插件版本、Obsidian 版本、操作系统、复现步骤及脱敏示例。请勿上传 API Key、完整配置或私人笔记。

[MIT License](LICENSE) · Copyright © 2026 Canomo
