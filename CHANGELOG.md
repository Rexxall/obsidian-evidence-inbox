# Changelog

## 0.4.2

- **Pages and images download again.** Since 0.4.1, Obsidian versions with a newer Node could fail to download pages and images with *Invalid IP address*. The plugin still checks that each address is public; it now answers Node in the form it asks for.
- **The import window looks right again.** 0.4.1 lost its styles when the feedback links were added, so the steps, the paste box and the preview list showed up unstyled. They are back.
- **Try it with a sample** (*用示例试试* in the import window): a made-up post is previewed offline, with no link, no network and no AI, so you can see the preview and the note before pasting anything.
- The first and last rows of the import options keep their spacing instead of touching the edge of the group.
- When Xiaohongshu sends the request to its login or verification page, the preview says the platform did not let the anonymous visit through, with its numeric code, instead of *the redirect target is not allowed*. The plugin still does not log in or work around the check.
- The preview names a post's type in Chinese (视频 or 图文) instead of showing `image`, `video` or `unknown`.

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
