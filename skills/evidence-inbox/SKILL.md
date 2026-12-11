---
name: evidence-inbox
description: Preview user-supplied public Xiaohongshu (RedNote) links and save posts with source metadata and images to Obsidian. Use when asked to import a shared post, refresh an existing capture, or add notes to an evidence card.
---

# Evidence Inbox

Evidence Inbox imports public share links through a preview dialog. The source excerpt is managed by the plugin, while the knowledge card and personal notes remain editable.

## Before you start

Use a running Obsidian desktop app with the 1.12.7+ installer. This plugin requires Obsidian 1.13.0 or later. Enable **Settings → General → Command line interface** and install and enable Evidence Inbox in the target vault.

Run `obsidian commands filter=evidence-inbox` first. Look for the full command ID in the output. A CLI error can still return exit code 0. With multiple vaults, put `vault="Workshop"` immediately after `obsidian` in each call, substituting the intended vault.

Neither command needs an active note. Have the user’s public share links or share text ready. A capture can be saved without configuring AI.

## Commands

| CLI command                                           | Open first | What happens                                                                                          |
| ----------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------- |
| `obsidian command id=evidence-inbox:import-xhs-links` | Any view   | Opens the import dialog. Paste links or share text, preview, choose options and confirm import there. |
| `obsidian command id=evidence-inbox:quick-start`      | Any view   | Opens the quick-start dialog.                                                                         |

## Links

`obsidian://evidence-inbox?url=https%3A%2F%2Fwww.xiaohongshu.com%2Fexplore%2F0123456789abcdef01234567` illustrates the shape with a fictional post ID. The optional `url` and `text` string parameters are joined with a newline. Encode each value. This prefills the import dialog; Preview starts the fetch.

## Files and formats

Use public share text or links as input, up to ten links per batch. An agent can prepare the text and fill the dialog. An existing or fabricated Markdown file does not trigger a fetch.

A new capture is named after the post title, e.g. `Evidence Inbox/小红书/Paper folds.md`; a different post with the same title gets `Paper folds-2.md`. Notes saved by 0.4.1 or earlier keep their `<title>--<ID>.md` name, so find a note by `evidence_source_id`, not by its file name. With default folders its first successfully downloaded JPEG would be `Evidence Inbox/Assets/0123456789abcdef01234567-01.jpg`. The post note embeds the local file or retains a remote reference with a warning if downloading fails.

The following excerpt shows the identity and status fields of a fictional raw capture:

```yaml
evidence_inbox_version: "1"
platform: xiaohongshu
evidence_source_id: "0123456789abcdef01234567"
source_url: "https://www.xiaohongshu.com/explore/0123456789abcdef01234567"
capture_status: complete
media_status: skipped
ai_status: not_requested
knowledge_template: raw
```

Other managed properties include `source_title`, `source_author`, `source_kind`, `extraction_method`, `captured_at` (local `2026-12-07T10:34:36`), optional `published_at` (local `2026-12-06`), `source_tags`, `tags` and optional `cssclasses`. Notes from 0.4.1 or earlier keep both dates as full ISO UTC when refreshed, and a refresh never replaces an existing `source_title`. Card templates are `research`, `japan` and `creator`; `raw` omits the generated card. Re-import finds the same source ID and refreshes the `evidence-inbox:managed` region. With approval, edit the existing user-owned knowledge region or add personal text inside the existing comment pair:

```markdown
<!-- evidence-inbox:user:start -->

## 我的笔记

Compare the pictured fold with the workshop sample.

<!-- evidence-inbox:user:end -->
```

When a report is written, look in the configured reports folder (default `Evidence Inbox/Reports/`) for `导入报告-<timestamp>.md`. Its frontmatter includes `generated_by: "evidence-inbox"`, `generated_at` and `total`.

## Safety

Use the specific public links the user supplied. Confirm the preview, destination, image downloads and optional AI processing before saving. Do not access login cookies, API keys, plugin `data.json` or private posts. Keep IDs and ownership markers intact. Do not delete or recreate user notes to force a re-import.

## Check it worked

Use the output path from the import result. Match `evidence_source_id` and `source_url` to the requested post. Check `capture_status`, `media_status` and `ai_status` separately, then verify a local image embed if downloads were requested. On refresh, confirm the same note was updated and its personal text survived. A partial report can mean that the note exists while an image or AI card is missing.
