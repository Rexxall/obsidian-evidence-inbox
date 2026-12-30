<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/hero-dark.png">
  <img src="assets/readme/hero-light.png" width="100%" alt="Evidence Inbox: a made-up post saved as a note named after the post, opening with one source line (author, date, link to the original), in an evidence bag tagged Exhibit 01.">
</picture>

<p align="center"><a href="#features">Features</a> · <a href="#install">Install</a> · <a href="#network-use">Network use</a> · <a href="#privacy-and-safety">Privacy and safety</a> · <a href="#how-it-works">How it works</a> · <a href="#中文说明">中文说明</a> · <a href="#日本語">日本語</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/demo-dark.svg">
  <img src="assets/readme/demo-light.svg" width="100%" alt="Three steps with a made-up post. Paste share links: the import window numbers each link and flags one that is not from Xiaohongshu. Source kept: the note is named after the post and opens with one source line, author, date and link to the original. Images saved: the post's picture sits in the note.">
</picture>

<p align="center"><b>Interface:</b> the import window, quick start, ribbon and commands follow Obsidian's language (English, Chinese or Japanese). Settings, saved notes and the import report are in Chinese.</p>

## Why

Bookmarks inside an app are easy to collect and hard to use: the post may disappear, the link carries tracking parameters, and nothing separates what the author said from what you concluded. Evidence Inbox saves a public post into your vault with its source, keeps the author's content apart from your own notes, and lets you add a structured card for the part you want to act on.

## Features

- **Paste 1–10 share texts or links**: `xhslink` and `xhs.cn` short links, `xiaohongshu.com` or `rednote.com` note pages (`/explore/…`, `/discovery/item/…`, and notes opened from a profile or search page). Nothing is written until you have previewed them.
- **See it before Preview.** Every pasted link gets a numbered slip; links that cannot be imported say why (not Xiaohongshu, a profile page, a duplicate).
- **Clipboard offer.** When the import window opens and the clipboard holds supported links, a chip offers to add them. It never fills anything on its own.
- **Open from elsewhere.** `obsidian://evidence-inbox?url=<encoded link>` opens the import window with the link filled in, for Shortcuts, Raycast or a browser bookmarklet. Nothing is fetched until you press Preview.
- **Preview** title, author, excerpt, number of images, whether you already have it, and where it will be saved.
- **Save** each post as Markdown with YAML properties and, optionally, local copies of its images.
- **Knowledge cards:** raw archive only, research evidence (question, method, sample, conclusion, limits, evidence level), a Japan action card (Japanese name, place, price, booking, deadline, checked or not), or a creator insight card.
- **No duplicates.** The same post imported three times stays one note; only the plugin-managed part is refreshed, and your card and notes are never touched.
- **Honest failures.** Each link gets its own result (created, updated, partial, skipped, failed); one failure does not stop the batch, and a report is written for larger imports.
- **Optional AI**, off by default: OpenAI, Anthropic, Gemini, DeepSeek, Qwen and other services, a local model (Ollama, LM Studio), or Claude Code and Codex on this computer. The key lives in Obsidian's Keychain under a shared name, so a key saved for one of my plugins serves the others. Without AI, everything except the AI draft still works.
- **Notes that read like the post.** Named after the post title, opening with one source line (author, date, link to the original, when it was saved). *Tidy properties* (on by default) hides the source ID and import statuses from the properties panel.
- **Style the notes your way.** A *Note CSS class* setting adds a class to every note it writes, for your own CSS snippet.

**Looks at home on a Mac.** The import window is a translucent glass sheet over your note; lists and settings are solid grouped rows, like System Settings. It follows your theme, light or dark, and your accent colour. With *Reduce transparency* or *Increase contrast* turned on in macOS, the glass becomes solid; with *Reduce motion*, nothing animates.

<img src="docs/screenshots/note.jpg" width="860" alt="A saved post in reading view: named after the post, only the source properties shown, the plugin-managed source part labelled">

<img src="docs/screenshots/picker.jpg" width="860" alt="The preview step: a new post, one already saved that will only have its source refreshed, a deleted post left out with the reason, and the knowledge card menu">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/settings-dark.jpg">
  <img src="docs/screenshots/settings.jpg" width="860" alt="Settings as grouped rows: where notes are saved, note CSS class, tidy properties, serif numbers, opening from elsewhere">
</picture>

## Install

1. Download `main.js`, `manifest.json` and `styles.css` (or the zip) from the latest release.
2. Put them into `<your vault>/.obsidian/plugins/evidence-inbox/`.
3. **Settings → Community plugins**, reload, enable **Evidence Inbox**. Requires Obsidian desktop 1.13.0 or later.
4. Click the inbox icon in the ribbon, or run the import command: **Import public Xiaohongshu links** in English Obsidian (**导入小红书公开链接** in Chinese Obsidian, and in every language up to 0.5.0).
5. No link at hand? Press the sample button (**Try the sample** in English Obsidian; **用示例试试** in Chinese Obsidian and up to 0.5.0) in the import window or the quick start to preview a made-up post offline. A saved sample is marked `sample: true` and has no link, since there is no real post behind it.

Nothing opens on its own at startup. The quick start opens from a button in the import window, a command, or the first row in settings. From 0.6.0 they follow Obsidian's language: **How it works** and **Open the quick start guide** in English. Up to 0.5.0 they are in Chinese only: **使用说明** and **打开快速开始说明**.

## Network use

Evidence Inbox only goes online when you press **Preview** or **Import**, and only to these places:

| Service | Why |
| --- | --- |
| `xiaohongshu.com`, `rednote.com`, `xhslink.com`, `xhslink.cn`, `xhs.cn` | Read the public page of each link you pasted, and follow its short-link redirect. Pages are read one at a time, about a second apart. |
| `*.xhscdn.com` | Download the post's images, only if you keep **Save images locally** on. |
| The AI service you choose | Only if you turn AI on and pick an AI card. Off by default. With Claude Code or Codex, the request goes through that program on this computer. |

There is no telemetry, no account, no payment and no background sync. Nothing is read from outside your vault.

## Privacy and safety

- **No login.** It never scans a QR code, reads your account, favourites, followers or albums, and never stores cookies, `xsec_token` or page signatures. Links pasted inside a post lose their share token before the note is saved or sent to AI.
- **No background activity.** It only fetches when you press import.
- **Only Xiaohongshu, only HTTPS.** Every redirect is checked again for the host and path; addresses are resolved first and private or reserved IPs are refused; the connection is pinned to the checked address so DNS cannot be switched in between.
- **Size and type limits** on pages and images (MIME type, file signature, 15 MB).
- **AI** receives only the selected note's title, author, tags, text and your goal, never images or other notes. The key is kept in Obsidian's Keychain (SecretStorage), not in `data.json`; a user name, password or parameter you type into the AI address itself is saved there with the address, and the settings say so. The AI address must use HTTPS; plain HTTP works only for this computer (`localhost`, `127.0.0.1`), so a server elsewhere on your network needs HTTPS.

Only archive content you are entitled to keep, and keep the source link.

**Platform terms.** This is an unofficial tool, not affiliated with Xiaohongshu. Xiaohongshu's user agreement restricts copying and automated collection of platform content without its permission. Evidence Inbox is built for a person keeping their own reading notes: it handles only links you paste yourself, at most ten at a time, never logs in and never works around access limits. Whether a given use is allowed is up to you and the platform's terms; do not use it to collect content in bulk or for commercial reuse.

## How it works

- Page data comes from the public page's embedded state, parsed as data (page scripts are never run); if that is missing, Open Graph tags are used and the note is marked `partial`. A post whose full text could not be read is `partial` too.
- Each note carries a stable 24-character source ID (`evidence_source_id`), used for duplicate detection. The file is named after the post title; a different post with the same title gets `-2`.
- The note body has three regions: plugin-managed source text, a knowledge card that becomes yours once created, and **My notes**, which is always yours.
- Highlights, block IDs and other formatting you add to the source text stay on the same line after a refresh. If that line is gone from the post, the earlier text is kept below the source region under `刷新前的来源区`. Plain words typed into the source region are still replaced; write those in **My notes**.
- If an image download fails, the import is marked `partial`. The note keeps the local image already linked in the source region if it still exists. Otherwise it keeps the remote link without query parameters. Import again with image downloads on to retry.
- If the number of pictures changed and they were not all downloaded again, the saved pictures stay together and the import is `partial`, because they cannot be matched one by one.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/PRD.md](docs/PRD.md).

`styles.css` is generated. Edit `src/styles/plugin.css` (or the shared `src/styles/apple-kit.css`, the same in all of my plugins) and run `pnpm run styles`.

## Changelog

**0.7.1**

- Settings that cannot be read are never overwritten, saved pictures survive a moved image folder, and the shared AI key is never used for a custom address. See *0.7.1* in [CHANGELOG.md](CHANGELOG.md).

**0.7.0**

- Refreshing a note keeps your writing and formatting in place, incomplete posts are marked `partial`, and AI requests need HTTPS unless they stay on this computer. See *0.7.0* in [CHANGELOG.md](CHANGELOG.md).

**0.6.1**

- An error or verification page never replaces a saved post, a failed picture refresh keeps the old picture, and only the post's own pictures are embedded. See *0.6.1* in [CHANGELOG.md](CHANGELOG.md).

**0.6.0**

- The import window, the quick start, the ribbon and the commands follow Obsidian's language (English, Japanese or Chinese).
- Refreshing a note keeps what it already has: a `source_title` you wrote, ISO dates in full, and a 0.4.1 note's `# title` heading. Post text keeps its indentation, and the sample never replaces a file or goes online. See *0.6.0* in [CHANGELOG.md](CHANGELOG.md).

**0.5.0**

- Pages and images download again on Obsidian versions with a newer Node (0.4.1 failed with *Invalid IP address*).
- The import window has its styles back, and *用示例试试* previews a made-up post offline.
- No window opens by itself at startup any more; the quick start is a smaller sheet.
- When Xiaohongshu sends a request to its login or verification page, the preview says so, with the platform's code, instead of reporting a disallowed redirect.
- The AI model menu saves only the model you pick; with none chosen, local CLIs keep their own default.
- **Note format change.** New notes are named `<title>.md` instead of `<title>--<ID>.md`, list the properties you read first, write `published_at` and `captured_at` as local dates (`2026-12-06`, `2026-12-07T10:34:36`) instead of ISO UTC, and add `source_title`. New vaults start on the plain archive; a vault that already has settings keeps its card. **Notes you already have are not renamed or reordered**; importing one again refreshes only its source region and property values. Property names are unchanged, so Dataview and Bases queries keep working; compare the two date properties as dates rather than text, and match notes by `evidence_source_id` rather than by a `--<ID>` file name. Details in [CHANGELOG.md](CHANGELOG.md).

**0.4.1**

- Settings end with *Report a problem* and *Suggest a feature* links; modals keep readable text in dark themes.

**0.4.0**

- Twelve AI services built in, with one Keychain key shared across plugins; errors name the service and the next step; old settings move over on first start.
- *Note CSS class* setting for the notes and reports the plugin writes.
- Duplicate check reads the metadata cache, so the first import in a large vault no longer stalls.
- Serif progress count (can be turned off); clearer segmented controls in dark themes.

Full notes in [CHANGELOG.md](CHANGELOG.md).

**0.3.0**

- More links accepted: `rednote.com` note pages, `xhs.cn` short links, and notes opened from a profile or search page (rewritten to the `/explore/<id>` form).
- Clipboard offer in the import window, and an `obsidian://evidence-inbox?url=` link to open it from Shortcuts, Raycast or a bookmarklet.
- Public pages are now read one at a time, about a second apart, instead of three at once.
- Settings regrouped under native headings (Saved to, Appearance, Open from elsewhere, Optional AI); folder checks also refuse a custom config folder.
- README lists every remote service the plugin contacts, and the platform-terms note.
- Code passes the official `eslint-plugin-obsidianmd` checks with no errors.
- New look in the current Apple glass style: the import window is a glass sheet, lists and settings are grouped rows, round checks, capsule buttons and segmented controls. Follows your theme and accent colour, and turns solid with Reduce transparency or Increase contrast.
- The optional paper & ink style from 0.2.0 is removed; the windows always follow your theme.

**0.2.0**

- Import window redesigned: three steps (paste, preview, import), one row per link with its status, and the reason when a link is left out. The card type is a one-click choice.
- Generated notes show in reading view which part the plugin refreshes, which part is yours once created, and which part it never touches.
- Optional **纸墨风格 (Paper & ink style)** in settings. Off by default, so the windows follow your theme.
- Styles rewritten from scratch on a small shared style kit.

**0.1.0** — First public alpha.

## Status

`0.7.1 beta`. CI runs the automated tests (synthetic page fixtures) and the official Obsidian ESLint rules on every push and pull request. The 30-sample check on real public posts described in [docs/TEST_SAMPLES.md](docs/TEST_SAMPLES.md) has not been run yet, so real-world success rates are not claimed. Mobile is untested.

<details>
<summary><b>Use it from your AI agent</b></summary>

[`skills/evidence-inbox/`](skills/evidence-inbox/) contains instructions for using this plugin from an agent.
Copy the whole folder into `~/.claude/skills/` for Claude Code or `~/.codex/skills/` for Codex.
In Obsidian desktop, enable **Settings → General → Command line interface**.

</details>

<details>
<summary><b>Something not working?</b></summary>

Something not working? [Open an issue](https://github.com/Rexxall/obsidian-evidence-inbox/issues/new/choose) on GitHub.

</details>

## License

MIT

---

## 中文说明

## 现在能做什么

- 接受分享文本、`xhslink.cn` / `xhslink.com` / `xhs.cn` 短链接，`xiaohongshu.com` 与 `rednote.com` 的 `/explore/<id>`、`/discovery/item/<id>` 公开笔记链接，以及从主页、搜索页点开的笔记链接（自动改写为 `/explore/<id>`）；
- 粘贴后每条链接下面立刻出现一张编号签：能预览的标“可预览”，不能导入的写明原因（不是小红书链接、个人主页、重复等）；
- 笔记以帖子标题命名，开头一行来源：作者、发布日期、原帖链接、保存时间；“只显示来源属性”（默认开）把来源 ID 和导入状态从属性栏收起；
- 打开导入窗口时，如果剪贴板里有受支持的链接，会出现“填入”提示，不会自动填；
- `obsidian://evidence-inbox?url=<编码后的链接>` 可从快捷指令、Raycast、浏览器书签唤起导入窗口并填好链接，仍需点“预览”才联网；
- 页面逐条读取，每条之间停约一秒；
- 界面是苹果的玻璃风格：导入窗口是半透明玻璃，列表和设置是分组行；跟随主题和强调色，系统开了“降低透明度”“增强对比度”时自动变实底；
- 一次预览和导入 1–10 条，预览阶段不写 Vault；
- 显示标题、作者、正文摘要、图片数量、重复状态和目标路径；
- 保存 Markdown + YAML，并可把公开图片本地化；
- 以 `evidence_source_id` 去重，同一来源重复导入只刷新插件来源管理区；
- 永远保留可手填知识卡、`## 我的笔记` 和管理区之外的用户内容；
- 一条失败不影响同批其他链接，并生成逐条报告；
- 提供“仅原始归档”、研究证据卡、日本行动卡、创作者洞察卡；
- 可选 BYOK AI；AI 关闭、未配置或失败时，基础归档仍能完成。

## 明确不做什么

- 不扫码或网页登录小红书；
- 不读取账号收藏、点赞、关注、主页或专辑列表；
- 不保存或输出 Cookie、`xsec_token`、验证码、页面签名；分享参数只用于当次公开页面请求，正文里贴的链接也会先去掉分享参数再保存或发给 AI；
- 不绕过访问限制、风控或反自动化机制；
- 不后台轮询或定时同步；
- 不下载视频，不做图片 OCR 或视频转写。

请只归档你主动提交、公开可见且有权保存的内容，并保留原始来源链接。

**平台条款：** 本插件是非官方工具，与小红书无关联。《小红书用户服务协议》（2026-03-23 版）限制未经许可复制、读取平台内容和以抓取等方式获取内容。插件只为个人整理阅读笔记而设计：只处理你亲手粘贴的链接、每批最多 10 条、不登录、不绕过任何访问限制。具体用途是否被允许由你自己对照平台条款判断；请勿用于批量采集或商业再利用。

## 安装

需要 Obsidian 桌面版 `1.13.0+`（使用 SecretStorage、桌面端网络读取和新版声明式设置页）。从最新 release 下载 zip，解压到 `<你的库>/.obsidian/plugins/evidence-inbox/`（里面应有 `main.js`、`manifest.json`、`styles.css`），在“设置 → 第三方插件”里刷新并启用。

从源码构建需要 Node.js 20+ 与 pnpm：

```bash
pnpm install
pnpm run check   # 类型检查、lint、测试、生产构建
```

## 第一次导入

手边没有链接时，在导入窗口或快速开始说明里点“用示例试试”，离线预览一篇虚构笔记；保存后带 `sample: true`，方便删除；示例没有真实原帖，所以笔记里不放原帖链接。

导入窗口、快速开始说明、功能区图标和命令跟着 Obsidian 的语言显示中文、英文或日文；设置页、保存的笔记和导入报告都是中文。

启动时什么都不会自己弹出来。快速开始说明在导入窗口的“使用说明”、命令“打开快速开始说明”或设置第一行里打开。

1. 从小红书复制一条公开笔记的分享文本；
2. 打开 Evidence Inbox，粘贴分享文本并点“预览”；
3. 核对标题、作者、图片数量和保存路径；
4. 选择知识卡：
   - `仅原始归档`：完全不调用 AI（新库的默认选项）；
   - `研究证据卡`：研究问题、方法、样本、结论、局限、证据等级；
   - `日本行动卡`：日文名称、地点、价格、预约、截止日期、核验状态；
   - `创作者洞察卡`：用户痛点、选题价值、产品功能、内容素材；
5. 确认是否本地化图片；
6. 点“导入已选”；完成后可逐条打开笔记或报告。

主页、专辑、私密/已删除笔记不在支持范围内。插件会如实报告失败，不会把“页面读取失败”伪装成成功的零条结果。

## 输出结构

默认目录：

```text
Evidence Inbox/
├── 小红书/        # Markdown 来源笔记
├── Assets/        # 本地化图片
└── Reports/       # 多条或异常导入报告
```

笔记以帖子标题命名（`小红书/<标题>.md`；标题相同的另一篇帖子加 `-2`），属性按“人看的在前”排列：

```yaml
source_url: "无查询参数的公开来源链接"
source_author: "作者"
published_at: "2026-12-06"            # 发布日期，本地时区
captured_at: "2026-12-07T10:34:36"    # 保存时间，本地时区
tags: ["evidence-inbox", "source/xiaohongshu", "来源话题"]
source_title: "帖子原标题"
evidence_inbox_version: "1"
platform: "xiaohongshu"
evidence_source_id: "公开笔记 ID"
source_kind: "image | video | unknown"
extraction_method: "initial_state | open_graph"
capture_status: "complete | partial"
media_status: "complete | partial | skipped"
ai_status: "complete | failed | disabled | not_requested"
knowledge_template: "raw | research | japan | creator"
source_tags: ["来源原始标签"]
```

“只显示来源属性”开着时，`source_title` 及以下这些插件自用的属性在属性栏里收起，文件里照常保留。

### 笔记格式变化（0.5.0 起）

从 0.5.0 起新存的笔记换了格式；**已有的笔记不改名、不重排属性、不改写**。再次导入同一篇时，只刷新来源区和属性的值，文件名、属性顺序、知识卡和“我的笔记”都不动。

| | 0.4.1 及以前 | 0.5.0 起 |
| --- | --- | --- |
| 文件名 | `<标题>--<24 位 ID>.md` | `<标题>.md`，同名不同帖加 `-2`；去重仍按 `evidence_source_id` |
| 属性顺序 | 插件自用的在前 | 人看的在前（见上） |
| 日期 | `captured_at`、`published_at` 为 ISO UTC（`2026-12-07T01:34:36.453Z`） | 本地时区，Obsidian 认得的日期：`2026-12-06`、`2026-12-07T10:34:36` |
| 新增属性 | 无 | `source_title`：帖子原标题（文件名可能被截短或带 `-2`） |
| 新库默认知识卡 | 创作者洞察卡 | 仅原始归档；已有设置的库保持原来的选择 |

用 Dataview 或 Bases 查这些笔记的：属性名没变，查询照常能用。按 `captured_at`、`published_at` 排序或筛选时，新旧两种日期写法混在一起，请当日期比较（Dataview 用 `date(captured_at)`，Bases 把属性类型设为日期），不要当文本比较（0.6.0 起，旧笔记重新导入时日期按原来的 ISO UTC 写法完整保留，已有的 `source_title` 也不再被改写；0.5.0 会把它们改写）；靠文件名里 `--<ID>` 找笔记的，改用 `evidence_source_id`。Obsidian 按最先见到的值决定属性类型，库里有旧笔记时，属性栏可能仍把 `captured_at` 显示成文本；想要日期选择器的，在属性名上右键把类型改成“日期和时间”。

正文分成三个边界：

```text
<!-- evidence-inbox:managed:start -->
插件可安全刷新的来源正文与图片
<!-- evidence-inbox:managed:end -->

<!-- evidence-inbox:knowledge:user-owned:start -->
可手填的知识卡；创建后由用户拥有
<!-- evidence-inbox:knowledge:user-owned:end -->

<!-- evidence-inbox:user:start -->
## 我的笔记
这里永远由用户拥有
<!-- evidence-inbox:user:end -->
```

如果发现同源旧笔记却没有管理标记，预览会标为冲突并默认排除；插件不会下载图片、调用 AI 或修改文件。重复导入受管笔记时，知识卡与用户笔记保持原样，知识卡/AI 选项只对新建笔记生效。

你在来源区加的高亮、块编号等标注，刷新后跟着原句保留；原句已经不在新正文里时，刷新前的原文会留在来源区下面的“刷新前的来源区”。直接在来源区里打的普通文字仍会被替换，请写在“我的笔记”里。

## 可选 AI 与隐私

AI 默认关闭。可选 OpenAI、Anthropic、Gemini、DeepSeek、通义千问、Kimi、智谱、硅基流动、OpenRouter、本机的 Ollama 和 LM Studio、任意 OpenAI 兼容服务，以及本机装好的 Claude Code 和 Codex。在设置里打开 AI、选好服务并有可用的密钥后，导入弹窗才允许启用 AI。“检查”会列出这把密钥能用的模型，服务商提供时还显示余额。

启用后只发送所选笔记的标题、作者、标签、正文和你填写的“当前目标”；不会发送图片、Cookie、分享参数或 Vault 其他笔记。API Key 存在 Obsidian 钥匙串（`SecretStorage`）里，用共享名称（如 `openai-api-key`），在我的其他插件里存过一次就能直接用；不写入插件 `data.json`；直接写在 AI 地址里的用户名、密码或参数会随地址存进去，设置页会提示。AI 地址必须用 HTTPS，只有本机（`localhost`、`127.0.0.1`）可以用 HTTP；局域网里别的机器也要配 HTTPS。插件因此要求 Obsidian `1.13.0+`（设置页用 1.13 的声明式写法，能在 Obsidian 设置搜索里搜到）。

AI 输出始终标为“待核验”。它不是事实核验，也不会把平台内容自动伪装成你的个人结论。

## 失败语义

| 结果 | 含义 |
| --- | --- |
| `created` | 新建来源笔记，所选必需步骤完成 |
| `updated` | 安全刷新已有笔记的管理区 |
| `partial` | 已保存，但没读到完整正文，或图片、AI 等步骤没完成 |
| `skipped` | 为保护现有用户内容而没有写入 |
| `failed` | 该条没有形成可用来源笔记；同批其他条目继续 |

图片下载失败时，导入结果为 `partial`。来源区原先引用的本地图片仍在时，笔记会继续显示旧图，否则保留去掉查询参数的远程链接。开启“本地化图片”后再次导入即可重试。原帖图片数量变了、又没有全部重新下载时，上次存的图整组保留并标为 `partial`，因为没法逐张核对。AI 失败会留下受保护的可手填模板。

预览和导入进度页都可取消。取消或停用插件会中止页面/媒体请求并阻止后续条目开始；对 Obsidian 原生接口无法撤销的在途 AI 请求会立即停止等待并忽略结果。已经完成写入的条目不会回滚。

## 开发验证

```bash
pnpm run typecheck
pnpm run lint    # 官方 eslint-plugin-obsidianmd
pnpm test
pnpm run build
```

每次推送到 `main` 和每个 PR 都由 CI 跑这四步，并检查提交的 `styles.css` 与构建结果一致。贡献方式见 [CONTRIBUTING.md](.github/CONTRIBUTING.md)。

自动化测试覆盖：

- URL/路径白名单、重定向逐跳校验、公开 IP 检查、批内去重与最大 10 条；
- `window.__INITIAL_STATE__` 安全解析，不执行页面脚本；
- 一致的 24 位公开来源 ID；Open Graph 回退明确标记为 `partial`；
- 文件名就是帖子标题，同名不同帖加 `-2`；已有笔记再次导入不改名、不重排属性；
- 只有全新安装默认“仅原始归档”，已有设置的库保持原来的知识卡；
- 媒体域名、HTTPS、MIME、文件魔数和 15 MB 限制；
- AI/网络错误脱敏；
- 同一来源连续导入三次仍只有一份；
- 重复更新只替换来源管理区，手填知识卡、用户标签和用户笔记保留；
- 单条失败不阻塞同批其他条目；
- 图片或 AI 失败时基础归档降级完成。

真实样本验收方法见 [docs/TEST_SAMPLES.md](docs/TEST_SAMPLES.md)，产品范围见 [docs/PRD.md](docs/PRD.md)，模块讲解见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 已知限制

- 小红书公开页面结构可能变化；解析失败时需要更新兼容层；
- 小红书有时会把匿名访问转到登录或验证页（例如代码 300011），这时该条无法预览；插件会如实说明，不登录、不绕过，隔一段时间再试；
- 公开页面与媒体只允许 HTTPS；每一跳重定向都会重新检查域名、路径与公开 IP，并固定已验证的 DNS 地址；
- 页面与图片采用流式大小限制；AI API 响应仍由 Obsidian 网络接口读取；
- 本地单元测试不能证明 90% 真实页面成功率；必须完成 30 条合法样本验收；
- Obsidian 移动端未验证，`manifest.json` 暂时标记为桌面插件。

## 卸载

1. 在 Obsidian `1.13.0+` 中禁用 Evidence Inbox；
2. 如使用过 AI，且其他插件不再用这把密钥，到“设置 → 钥匙串”里删除它；
3. 删除 `.obsidian/plugins/evidence-inbox/`；
4. `Evidence Inbox/` 下的 Markdown、图片和报告不会自动删除，由你自行保留或整理。

<details>
<summary><b>让你的 AI agent 调用</b></summary>

[`skills/evidence-inbox/`](skills/evidence-inbox/) 是给 agent 使用本插件的说明。
把整个文件夹复制到 Claude Code 的 `~/.claude/skills/` 或 Codex 的 `~/.codex/skills/`。
在 Obsidian 桌面版的「设置 → 常规」中启用「命令行界面」。

</details>

<details>
<summary><b>遇到问题？</b></summary>

遇到问题？[在 GitHub 上提一个 issue](https://github.com/Rexxall/obsidian-evidence-inbox/issues/new/choose)。

</details>

## 日本語

小紅書（RED）の公開投稿のリンクを貼ると、本文・画像・出典を Obsidian のノートとして保存するプラグインです。ログインはせず、アカウントの保存一覧も読みません。

- 1〜10 件をまとめて貼り、保存前にプレビューで確認します。貼ったリンクごとに、取り込めるか・取り込めない理由がすぐ表示されます。
- ノートは投稿のタイトルを名前にし、冒頭に出典 1 行（投稿者・日付・元の投稿へのリンク・保存日時）を置きます。
- **0.5.0 からノートの形式が変わりました**：ファイル名から ID がなくなり、プロパティは読む順に並び、日付はローカル時刻（`2026-12-06`）になり、`source_title` が加わります。新しい保管庫の既定は「仅原始归档」（原文のみ）です。**すでにあるノートは名前もプロパティの順も変えません。** 0.6.0 からは、更新しても既存ノートの ISO 形式の日付と `source_title` はそのまま残ります。 Dataview や Bases では、日付を文字列ではなく日付として比べてください。
- 同じ投稿を何度取り込んでも 1 つのノートのままで、自分で書いたカードやメモは上書きしません。出典の欄に付けたハイライトやブロック ID は同じ文に残り、その文が投稿からなくなったときは、以前の本文を欄の下の「刷新前的来源区」に残します。欄に直接書いた普通の文字は置き換わるので、メモは「我的笔记」に書いてください。
- 画像のダウンロードに失敗すると、取り込み結果は「一部完了」（`partial`）になります。出典欄で参照していた画像が保管庫に残っていれば、その画像を引き続き表示します。なければ、元のリンクからクエリパラメーターを除いて保存します。「画像を保管庫に保存」をオンにしてもう一度取り込むと、再試行できます。画像の枚数が変わり、すべてをダウンロードし直せなかったときは、以前の画像をまとめて残し「一部完了」にします。本文全体を読めなかったときも「一部完了」です。
- 手元にリンクがなくても、取り込み画面かクイックスタートの「サンプルで試す」で架空の投稿をオフラインで試せます。起動時に勝手に開くウィンドウはありません。クイックスタートは取り込み画面の「使い方」、コマンド「クイックスタートを開く」、設定の最初の行から開けます。
- 取り込み画面、クイックスタート、リボン、コマンドは Obsidian の言語（日本語・中国語・英語）に合わせて表示します。設定、保存されるノート、取り込みレポートは中国語です。
- 研究の根拠カード、日本での行動カード（名前・場所・料金・予約・締切・確認済みか）などのテンプレートつき。
- 通信は、貼ったリンクの小紅書ページ（1 件ずつ、約 1 秒おき）、画像、任意で設定した AI だけです。小紅書の HTTPS だけに限り、リダイレクトのたびに宛先を確認し、内部ネットワークへの接続を拒否します。
- AI は任意で、初期設定ではオフです。OpenAI、Anthropic、Gemini、DeepSeek などのほか、この PC の Claude Code や Codex も使えます。キーは Obsidian のキーチェーンに共通の名前で保存し、ほかのプラグインと共有できます。AI のアドレスに直接書いたユーザー名、パスワード、パラメーターは、アドレスと一緒に `data.json` に保存され、設定画面に注意が出ます。AI のアドレスは HTTPS が必要で、HTTP はこの PC（`localhost`、`127.0.0.1`）だけで使えます。投稿の本文に貼られたリンクの共有用パラメーターは、保存や AI への送信の前に取り除きます。
- 小紅書とは無関係の非公式ツールです。小紅書の利用規約はコンテンツの無断複製や自動収集を制限しています。自分で貼ったリンクを個人のメモとして残す用途に限り、大量収集や商用には使わないでください。

<details>
<summary><b>AI エージェントから使う</b></summary>

[`skills/evidence-inbox/`](skills/evidence-inbox/) に、エージェントからこのプラグインを操作する手順があります。
フォルダーごと、Claude Code なら `~/.claude/skills/`、Codex なら `~/.codex/skills/` にコピーしてください。
Obsidian デスクトップ版の「設定 → 一般」でコマンドラインインターフェースを有効にしてください。

</details>

<details>
<summary><b>うまく動かないときは</b></summary>

うまく動かないときは、[GitHub の Issues](https://github.com/Rexxall/obsidian-evidence-inbox/issues/new/choose) からお知らせください。

</details>
