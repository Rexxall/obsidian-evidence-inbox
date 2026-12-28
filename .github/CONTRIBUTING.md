# Contributing

Node.js 20+ and pnpm 10 (`pnpm-lock.yaml`).

```bash
pnpm install --frozen-lockfile
pnpm run typecheck   # tsc --noEmit
pnpm run lint        # Obsidian's official ESLint rules on src/
pnpm test            # Vitest, with the Obsidian stub and synthetic page fixtures
pnpm run build       # styles.css from src/styles/, then src/ -> main.js
pnpm run check       # all four in that order
```

[AGENTS.md](../AGENTS.md) lists the constraints a change must keep (network, user notes, startup, interface, languages). [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) explains the modules.

`styles.css` is generated: edit `src/styles/plugin.css`, run `pnpm run styles` and commit both. AGENTS.md lists the other generated and shared files.

The README promises that nothing goes online unless you start it, and that AI receives only the selected note (*Network use*, *Privacy and safety*). Open an issue first for any change that would alter that. `README.md` holds English, Chinese and Japanese in one file; change all three parts together.

A pull request adds or updates a test in `tests/` for each behaviour change, uses made-up posts only, and passes `pnpm run check` with no change to `styles.css` afterwards.

CI runs typecheck, lint, tests and a build on every push to `main` and every pull request, and fails if the committed `styles.css` differs from the build. Versions are in [CHANGELOG.md](../CHANGELOG.md). Releases, version numbers and tags are made by the maintainer.

## Issues

Report bugs and ideas in [GitHub Issues](https://github.com/Rexxall/obsidian-evidence-inbox/issues/new/choose). For a bug, include the plugin and Obsidian versions and your OS. Do not paste private notes or real share links; a short made-up example that shows the problem is enough.
