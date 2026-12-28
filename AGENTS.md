# Notes for coding agents

CI (`.github/workflows/ci.yml`) runs the checks below on every push to `main` and every pull request; run them locally before you push. [CONTRIBUTING.md](.github/CONTRIBUTING.md) covers setup and pull requests. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the modules and [docs/PRD.md](docs/PRD.md) the scope. This page lists the rules a change must keep that the code does not make obvious.

Keep the repository root to what a visitor or a tool needs there: source in `src/`, tests in `tests/`, scripts and tool configuration in `tools/`, documents in `docs/`.

## Before you call a change done

The package manager is pnpm (`pnpm-lock.yaml`). Get exit code 0 from:

```bash
pnpm install --frozen-lockfile
pnpm run check      # tsc --noEmit, eslint src (official obsidianmd rules), vitest run, production build
git diff --exit-code -- styles.css
```

Add or update a test in `tests/` for every behaviour change. Tests run in Node with the stub in `tests/support/obsidian.ts` and synthetic page fixtures; they never reach Xiaohongshu.

## Generated or shared files: do not edit by hand

- `styles.css` is built by `src/styles/build.mjs` (part of `pnpm run build`). Edit `src/styles/plugin.css`, run `pnpm run styles`, commit both.
- `src/styles/apple-kit.css` and `src/styles/ap-signature.css` are the same file in several plugins. Put plugin rules in `src/styles/plugin.css`.
- `src/vendor/rex-ai-kit/` is generated from the upstream rex-ai-kit library ("Do not edit here"). Describe a needed change in an issue instead.
- `main.js` is a build output and is not committed.

## Releases belong to the maintainer

Do not change `version` in `manifest.json`, `package.json` or `versions.json`, and do not create or push tags.

## Network: the core promise

- Nothing goes online on load, from a vault event, or in the background. Requests start only from **Preview**, **Import**, a retry the user presses, or the AI **Check** / **Refresh** buttons.
- Xiaohongshu pages and images are fetched only through `src/network/http.ts`, which uses `safeNetworkGet` in `src/network/safe-get.ts`: HTTPS only, host and path allowlists, every redirect checked again, private and reserved IPs refused, DNS pinned, MIME, file-signature and 15 MB limits. Do not call `requestUrl` or `fetch` for them directly, and do not loosen these checks.
- At most ten links per batch, read one at a time about a second apart. Never log in, never store cookies, `xsec_token` or page signatures, never work around a login or verification page.
- The sample post is answered from memory and is never sent to Xiaohongshu or to AI.
- AI is off by default and receives only the selected note's title, author, tags, text and the user's goal. A change that sends more must update the *Network use* and *Privacy and safety* sections of the README in all three languages.

## User notes

- A note has three regions: the plugin-managed source region, a knowledge card that becomes the user's once created, and `## 我的笔记`, which is always the user's. Importing the same post again replaces only the managed region (`mergeManagedBlock` in `src/core/markdown.ts`, written by `src/vault/vault-writer.ts` with `vault.process` and `fileManager.processFrontMatter`). Keep that guarantee; `tests/import-service.test.ts` and `tests/markdown.test.ts` cover it.
- Existing notes are never renamed or reordered. Images are written with `vault.createBinary` only to a free path; an existing file is never replaced.
- Duplicates are found by `evidence_source_id` through the metadata cache, not by reading every note.
- API keys live in Obsidian's Keychain (`app.secretStorage`). Never write a key to `data.json`, a note or a report. The one exception is an AI address the user typed with a user name, password or parameters in it: it is saved and used as typed, with a warning, never cut silently.

## Speed and interface

- `onload` only reads settings and registers things; keep it that way. The reading-view post-processor (`decorateNoteZones`) returns at once for notes without `evidence_inbox_version` and only reads the section it is given.
- Nothing opens on startup. The quick start opens from the import window, a command or settings; do not add a startup or update modal.
- `:has()` is used once, scoped to the small properties list and keyed on one attribute (see the comment in `src/styles/plugin.css`). Do not add `:has()` on large containers.
- Colours come from Obsidian's variables; the glass kit turns solid under *Reduce transparency* and *Increase contrast*, and motion stops under `prefers-reduced-motion`. Keep all three.

## Languages

- The import window, quick start, ribbon and commands follow Obsidian's language: Chinese, Japanese or English (`src/ui/i18n.ts`, each string as `{ zh, ja, en }`). Settings, saved notes and the import report stay in Chinese on purpose, so a vault's notes do not change language with the app.
- `README.md` holds English, Chinese and Japanese in one file. Change all three parts together.

## Never commit

`data.json`, real posts, real share links or API keys. Use made-up posts in tests and screenshots.
