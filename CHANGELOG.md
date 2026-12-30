# Changelog

## 0.7.1

- Settings that cannot be read are never overwritten: the file is copied before the first save, or left alone, and your settings come back when the file is whole again.
- Pictures: a replaced picture is stored once, a picture-only post fetches its pictures again after a first failure, and saved pictures are kept when the image folder moves or cannot be made.
- Cancelling an import during the last picture no longer starts AI, and a note deleted after its preview is not sent.
- The shared AI key is never used for a custom address, and a key name you chose stays. An AI address with a user name, password or parameter in it is kept as typed, with a warning.
- Error and captcha boxes inside a hidden part of the page no longer stop an import.
- Recommended models are up to date: Claude Sonnet 5.6, Claude Opus 5.6 and GPT-6.2 Sol. When a service lists a newer version of a recommended model, that one is recommended instead. A model you already chose stays as it is.

## 0.7.0

- Refreshing a note no longer removes your own writing between two source markers quoted as inline code.
- Highlights, block IDs and other formatting you add to the source text stay on the same line after a refresh. If that line is gone from the post, the earlier text is kept below the source region.
- If a sync replaces the note with another post's just before saving, nothing is written.
- More error, sign-in and verification notices are recognised, so they no longer replace a saved post.
- A post whose full text could not be read is marked `partial`, not `complete`.
- If the number of pictures changed and they were not all downloaded again, the saved pictures are kept together and the import is marked `partial`.
- AI requests are sent only over HTTPS, or to this computer. A plain `http://` address elsewhere on your network no longer works.
- `xsec_token` and other share parameters are removed from links inside a post before it is saved or sent to AI.

## 0.6.1

- **An error or verification page never replaces a saved post.** Importing a post again while Xiaohongshu shows such a page leaves its text and pictures alone, and such a page is not saved as a new post.
- **A failed picture refresh keeps the old picture** and is reported as partial, with the retry button, instead of as a success. A picture you annotated is not replaced; the report says the picture on the page differs.
- **Only the post's own pictures are embedded.** With picture downloads off, a file of yours with a similar name is no longer picked up.
- The source region is not replaced when its markers sit inside a quote, a code block or your own notes.
- A publication time already in the note is kept when the page leaves it out. Spaces at the start of the first line are kept.
- The quick start's button goes back to your draft in Japanese too.
- **Errors from Claude Code, Codex and Antigravity (agy) no longer show keys or passwords** that the program printed. An agy run that ends without a full answer now fails with a clear message instead of being used.

## 0.6.0

- **Antigravity (agy) answers come back whole, and leftovers are shown.** The full answer from agy's final line is used instead of the pieces streamed before it; an answer that arrives just before the time limit is kept even if cleanup runs past it; and when agy keeps a copy of a request (no conversation id came back, or deleting it failed), a notice says so with the command to remove it, instead of only the developer console.
- **Antigravity (agy) on this computer, safer:** only agy's own cleanup command removes the conversation a request made, so the plans and other files agy keeps are no longer deleted; pressing Cancel while that cleanup runs now cancels; and a run that stops early (an error exit, or no final answer) is reported as a failure instead of being used as a complete answer. Picking a listed model also closes the box of a model typed earlier, so typing there can no longer change it.
- **The import window speaks your Obsidian language.** In English or Japanese Obsidian, the import window, the quick start, the ribbon tooltip and the two commands are now in English or Japanese instead of Chinese. Chinese Obsidian looks the same as before. Settings, saved notes and the import report stay in Chinese, and the README says so.
- **The preview names the whole folder.** *Saves to* now shows the full path from the vault root (`Evidence Inbox/小红书/`), not only the last folder.
- **The sample note has no dead link.** The made-up sample used to link to a post that does not exist; its source line now says it is a sample with no post to open, and it has no `source_url`. Real posts keep both.
- **Trying the sample never replaces a file.** The sample saves its pictures only as new files. A file or folder already at that path (also one that arrives while the picture is drawn) is left alone; the note embeds it only when the note already showed it (pictures saved by 0.5.0 included) or it is a picture the sample drew itself, and otherwise says the picture was not saved. Only pictures in the note's source region count, not ones you embed under *我的笔记*. A picture the note does not show yet and that cannot be read is not reused; it no longer fails the note. Other files with the same name, such as a `.jpg`, are never taken for the sample's pictures.
- **The sample stays offline everywhere.** With *本地化图片* off, or when the picture folder cannot be written, the sample note says its pictures were not saved instead of pointing at made-up addresses on Xiaohongshu's image host. *重试失败项* and a pasted sample link are also answered from memory, never from Xiaohongshu, and the sample is never sent to AI, however it was reached. Refreshing a sample saved by 0.5.0 removes its made-up `source_url`.
- **A refresh keeps more of what the note already has.** A `source_title` already in a note, text or list, is no longer replaced (in a 0.4.1 note it may be one you wrote), so it now keeps the post's first title when the author renames the post. Notes saved with ISO UTC dates keep `captured_at` and `published_at` in that full form. A 0.4.1 note keeps its `# title` heading, so links to that heading still land.
- **Post text keeps its indentation again**, as in 0.4.1: code and nested steps in a tutorial are no longer pulled to the line start. A block indented after an empty line shows as plain code text.
- **A refresh never replaces a saved post with a page that has no post data.** A saved post's text is replaced only by real text from the page's post data. When the page brings none (a picture-only post, a summary-only page, or a sign-in, deleted or error page, whatever pictures or video fields it carries), the preview marks the note *Will skip* and leaves it unticked, and the import leaves its text and pictures as they are. A new post is still saved from such a page when it has real words or real post pictures or video and does not say it is a notice, so a post with only pictures or a video, or one titled “404”, is saved in full. A post whose title or summary merely mentions deletion, a missing page or 404 (《如何恢复已删除的照片》, 《网页显示页面不存在时怎么办》) is imported again; a page that is only a deletion notice is reported as deleted.
- A post titled `CON`, `NUL`, `COM1` or another Windows device name is saved as `CON_.md`, so it can be created on Windows.
- **The preview names the file the note is saved as.** When a note of that title already exists, or two posts in one batch share a title, *Saves to* shows the `-2`/`-3` name the save uses. Titles that differ only in case (or in letters the file system folds, such as `ſ` and `s`) count as the same name, and a link repeated in the batch does not take a number. When the title and all hundred numbered names are taken, the note is saved as `<title>--<ID>.md` instead of failing.
- *使用说明* in the import window no longer clears the box: links you pasted are there again after *开始导入* or the sample.
- A post that has pictures the plugin cannot read no longer says the page had none; it says, as in 0.4.1, that the page offered no picture to keep.
- As in 0.5.0, a note is refreshed only when it has exactly one pair of source markers. If the markers also appear elsewhere in it (quoted in a code block or a callout, say), the refresh is skipped with that reason and the note is kept as it is; nothing you wrote is ever written over.
- A repeat of a link that is over the batch limit is marked as left out, not as *read once*.
- Knowledge cards from Claude Code, Codex or Antigravity on this computer get five minutes instead of 90 seconds, enough for the slower models in the list; online services keep 90 seconds. When a card is done, the plugin asks Antigravity to delete the conversation it saved for that card (with the post text and your goal); if agy gives no conversation ID or its delete fails, the copy stays in agy's folder.
- In English and Japanese Obsidian, the link slips, the reasons and next steps for a failed preview (with the platform's error code) and the reasons in the results are in the window's language.
- The AI switch follows the posts you are about to import: with real posts it explains what is sent, also when the sample is in the same batch; only real posts are sent, never the sample.

## 0.5.0

- **AI model picker.** A model you pick from the list is saved, so Test and requests use the model the menu shows. With no model chosen the menu says *Choose a model*; for Claude Code, Codex and Antigravity on this computer it says *Use the CLI's default*, and the program keeps choosing its own model as before. Opening settings never changes a saved model. Gemini through Antigravity (agy) on this computer is now one of the services that need no key (desktop only).
- **Pages and images download again.** Since 0.4.1, Obsidian versions with a newer Node could fail to download pages and images with *Invalid IP address*. The plugin still checks that each address is public; it now answers Node in the form it asks for.
- **The import window looks right again.** 0.4.1 lost its styles when the feedback links were added, so the steps, the paste box and the preview list showed up unstyled. They are back.
- **Try it with a sample** (*用示例试试* in the import window): a made-up post is previewed offline, with no link, no network and no AI, so you can see the preview and the note before pasting anything.
- The first and last rows of the import options keep their spacing instead of touching the edge of the group.
- When Xiaohongshu sends the request to its login or verification page, the preview says the platform did not let the anonymous visit through, with its numeric code, instead of *the redirect target is not allowed*. The plugin still does not log in or work around the check.
- The preview names a post's type in Chinese (视频 or 图文) instead of showing `image`, `video` or `unknown`.
- **No window opens by itself.** The quick start no longer appears on startup; open it from *使用说明* in the import window, the command palette or settings. It is also a smaller sheet.

**Note format change.** Notes saved from this version on use a new layout. Notes you already have are not renamed, moved or rewritten; importing the same post again refreshes only its source region and the property values, and keeps its file name, its property order, your card and your notes.

What changes in new notes:

| | Up to 0.4.1 | From this version |
| --- | --- | --- |
| File name | `<title>--<24-character ID>.md` | `<title>.md`; a different post with the same title gets `-2`. Duplicates are still found by `evidence_source_id`. |
| Property order | Plugin bookkeeping first | What you read first: `source_url`, `source_author`, `published_at`, `captured_at`, `tags`, then `source_title` and the bookkeeping properties |
| Dates | `captured_at` and `published_at` as ISO UTC (`2026-12-07T01:34:36.453Z`) | Local time Obsidian shows as a date: `published_at: 2026-12-06`, `captured_at: 2026-12-07T10:34:36` |
| New property | — | `source_title`, the post title (the file name may be shortened or get `-2`) |
| Default card in new vaults | Creator insight card | **仅原始归档** (plain archive). A vault that already has settings keeps its choice. |

If you query these notes with Dataview or Bases: property names are unchanged, so queries keep working. Sorting or filtering on `captured_at` or `published_at` as text mixes the two date forms; compare them as dates (Dataview's `date(captured_at)`, Bases' date type) instead. A query on `file.name` that relied on the `--<ID>` suffix should use `evidence_source_id`. Obsidian picks a property's type from the first value it sees, so in a vault with older notes the properties panel may keep showing `captured_at` as text; right-click the property name and set its type to *Date & time* if you want the date picker.

- **See what you pasted before Preview.** Each link in the paste box gets a numbered slip: a note, a short link, a duplicate, or left out with the reason (not a Xiaohongshu link, a profile page, a search page, over the batch limit). Preview shows how many it will read.
- **Saved notes read like the post.** The note opens with one source line (author, published date, link to the original, when it was saved) instead of a repeated title and an ISO timestamp. Post text keeps its own punctuation instead of backslashes, and the repeated tag line is gone.
- **Tidy properties** (on by default): the properties panel of an imported note shows the source, author, dates and tags; the source ID and import statuses stay in the file and in source mode.
- Images that could not be saved are listed in one note with the reason for each and what happens next, instead of one warning per image.
- A deleted or private post is reported as such, instead of a generic parsing error.
- A refresh is skipped when the source region's end marker was moved below your card or notes, so they can no longer be overwritten.
- The sample post has two pictures, so the first note shows saved images.
- Text in the plugin's windows follows the window's own colour, so themes that paint modals like paper stay readable in dark mode.
- The import window stays readable in narrow windows, with long pastes and under Blue Topaz.
- The paste box has a height limit, so themes that make text boxes very tall no longer push *Preview* out of view.

## 0.4.1

- Settings end with two links, *Report a problem* and *Suggest a feature*. They open the GitHub issue form with the plugin version, Obsidian version and system filled in; nothing from your vault or settings is sent.
- Modals set their own text colour so dark themes keep them readable.

## 0.4.0

- **Twelve AI services, one key for every plugin.** The AI service is rebuilt on the shared AI layer. OpenAI, Anthropic and Gemini come first, then DeepSeek, OpenRouter, Qwen, Kimi, Zhipu, SiliconFlow, Ollama, LM Studio, Claude Code and Codex on this computer, and any OpenAI-compatible server. The key is picked from Obsidian's Keychain under a shared name (`openai-api-key` …), so a key saved once serves every plugin. **Check** lists the models the key can use and shows the balance where the provider offers one; the model menu puts recommended picks first. New setups start on OpenAI `gpt-6-luna`. AI stays off until you switch it on.
- Knowledge cards still send only the note's title, author, tags, text and your goal, never images, so Claude Code and Codex on this computer can write them too.
- When a knowledge card fails, the note says which service failed and what to do next: no key, key rejected, out of quota, model missing, timed out, offline, or a reply that could not be read.
- Your settings move over on first start: the service is read from the old address, the model is kept, and the key saved under the old name keeps working. A setup that never had a key starts on the new default.
- **Note CSS class** setting: a class added to the `cssclasses` of every note and report the plugin writes, so a CSS snippet in your vault can style them. Classes already in a note are kept. Empty by default.
- Finding a post you already saved reads Obsidian's metadata cache instead of opening every note, so the first import in a large vault no longer stalls. A note Obsidian has not indexed yet is still found.
- **Serif numbers** (on by default): the import progress count is set in Didot italic, Georgia where Didot is not installed.
- Segmented controls show the chosen segment clearly in dark themes, and themes that ring every button no longer make the other segment look chosen.
- Settings groups are marked without CSS `:has()`, and the watcher stops when the settings tab closes.
