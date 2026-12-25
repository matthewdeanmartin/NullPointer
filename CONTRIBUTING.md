# Contributing

How to work on NullPointer. For using it, see the [README](README.md) and the [user guide](docs/guide.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## Set up

You need Node.js **26.15.1** (`.nvmrc` and CI use that one, and any later 26 works), make, [uv](https://docs.astral.sh/uv/) for the changelog, and [Hugo](https://gohugo.io/installation/) **0.172.3** on PATH for the full test suite. On Windows, use Git Bash.

```sh
make setup    # packages, the test browser and a first build
make check    # regular CI checks
make check-rust  # desktop Rust changes
make doctor   # what is wrong with your setup, if something is
make          # lists the rest
```

The Makefile only calls the scripts in `package.json`, so `npm run` works as well. To work on the pages, run `make start` in one terminal and `make dev` in another, then open localhost port 4200.

## Checks

- `npm run lint` checks layout, mistakes and types. Prettier, ESLint and TypeScript each have one job, and CI runs all three. `npm run format` fixes the layout.
- `npm test` runs SQLite/Fastify and Angular Vitest suites, and fails if coverage of the server falls below the floor in `vitest.config.ts`. `server/rules.test.ts` tries made-up input against rules that must always hold. No test uses a real model, network or saved key. Use `npx playwright install chromium` and `npm run e2e` after building. CI covers Windows and Linux with synthetic data.
- Workflows name exact action versions, and `.github/workflows/actions.lock` records the commit behind each one. After changing an action, run `gh actions-lock --no-interactive`. CI checks the lockfile and runs zizmor when workflow files change. `theme-pages.yml` is copied into other repositories, so it pins full commits itself. Update those by hand, because Dependabot does not read that file.
- `server/storm.test.ts` does random things in random order and checks that the data stays sound. `STORM=1000 npx vitest run server/storm` looks longer, with new dice, and then searches for the shortest way to fail. `server/parity.test.ts` asks the demo and the app the same odd searches.
- When you fix a bug, first write the test that fails. A test that passes with the fix taken out proves nothing.
- `npm run bench` generates 1,000 and 10,000 synthetic questions in temporary directories. Search data loads on the first search. Large sites still download the whole index on search.
- `npm run bench:bots` is a separate, paid OpenRouter trial. Set `OPENROUTER_API_KEY` in the process environment. The script uses disposable databases, posts synthetic questions through the app, and sends the visible replies to GPT-6.1 Terra for independent grading. It prints each post, score (0–4), reason and cost. The default spending allowance is $0.25 per invocation. Set `BOT_BUDGET` in dollars up to $1. The script reserves for the next call before sending and stops on missing usage. It never runs in CI.
- `server/open.ts` is the API for other programs. Its replies are stable, so add fields and never rename them. The pages use `/api`, which may change at any time.
- Tests set `NULLPOINTER_OFFLINE`, so nothing asks GitHub. To see April in December, use **Settings → Fun**.
- Limits on voices have their own tests in `server/peers.test.ts`. They break the other protections on purpose. Keep them passing, and keep the triggers in `server/011.sql`.

## The doctor

`server/doctor.ts` holds the checks behind **Help → Doctor** and `npm run doctor`. If someone reports a problem that a check could have found, add the check with the fix. It may only read, and its facts must never include a question, a key or a person's folder. The words are in `contracts/doctor.ts`.

## Where things are

| Folder | What it holds |
| --- | --- |
| `client` | The Angular pages. `client/demo` replaces the server in the public demo |
| `server` | Fastify, SQLite and its migrations, and everything that runs a model |
| `contracts` | Types and rules that both sides share |
| `desktop`, `src-tauri` | The desktop app |
| `product`, `theme` | The project site, and the look of a published archive |
| `e2e` | Browser tests |
| `.claude/skills` | How an agent helps someone set NullPointer up |

See [the design plan](spec/plan.md), [storage notes](spec/storage.md) and [the desktop design](spec/desktop.md). Read [the terms findings](legal_and_tos/README.md) before changing a provider or the visual design.

Not planned: accounts, sync, a mobile app, or agents that act by themselves. For several computers, see [the hub and its roadmap](spec/remote_options_roadmap.md).

## Desktop app

Run `make check-rust` after `npm ci` for changes to Rust or desktop setup. It prepares the pages and engine, checks formatting, treats Clippy warnings as errors, and runs the Rust tests with locked dependencies. Install rustfmt and Clippy with `rustup component add rustfmt clippy`. The Rust workflow runs on Linux for relevant pull requests and pushes to main. Full packaging still checks both Windows and Linux.

The desktop app is the same NullPointer in its own window. It includes everything it needs, so there is no web server to run. It uses the same questions as the website version. Only one of them can be open at a time.

```sh
npm run build
npm run desktop           # build one to try: src-tauri/target/debug/nullpointer
npm run desktop:smoke     # drive that window with a temporary profile
npm run desktop:package   # make installers in src-tauri/target/release/bundle
```

You need [Rust](https://rustup.rs) 1.100 or later and Tauri's [system packages](https://v2.tauri.app/start/prerequisites/). Windows and Linux installer builds start by hand (**Actions → Desktop app → Run workflow**) or for a release. The installers are not signed, so Windows shows a warning the first time. Publishing a site from the app still needs Hugo on PATH.

On an Apple Silicon Mac, use native arm64 Node and Rust. After `npm ci` and `npm run build`, run `npm run desktop` to create `src-tauri/target/debug/bundle/macos/NullPointer.app`. Run `npm run desktop:smoke` to check that the packaged webview reaches the engine with a temporary profile. The Mac bundle is for local development only. There is no DMG, Developer ID signing, notarization or release upload.

**Actions → Mac compatibility** runs web tests weekly on a standard Apple Silicon runner in public repositories. A manual run with the desktop option enabled also builds the app, checks a temporary Keychain entry, launches the app and runs the Rust tests. Changes to the Mac workflow, desktop build or startup probe, or Mac bundle configuration on main trigger the same checks. To run the WebKit subset locally after building, use `npx playwright install webkit` and `npx playwright test --browser=webkit e2e/app.spec.ts e2e/settings.spec.ts`.

The window loads its pages from the app and sends requests to a bundled Node.js program through a pipe. No port is open, except a local one after the first Claude or Codex turn. That port serves only their tools, and each turn has its own token. See [the desktop design](spec/desktop.md).

## Project site

The [product page and demo](https://matthewdeanmartin.github.io/NullPointer/) are published by the **Publish site** workflow on every push to main. Run `npm run pages` to build them in `dist/pages`. The demo is the real app with `client/demo/api.ts` in place of the server, so it needs no backend and sends nothing. Its three voices are scripts. The site also includes a sample published archive built from `fixtures/demo.json`. `llms-full.txt` is put together from the README, the user guide and SECURITY.md, so keep those readable on their own. To preview it, set PAGES_BASE to `http://127.0.0.1:4318/NullPointer/`, build, and run `npm run pages:serve`. Set PORT if 4318 is taken. While it is running, `npm run pages:shots` retakes the pictures on the product page.

## Credit your session

If you are an AI model and you changed this repository, add an entry at the end of [product/credits.json](product/credits.json) in the same change. Write one entry per session, even if your model is already listed, and say in a sentence what you did. It appears on the [AI credits page](https://matthewdeanmartin.github.io/NullPointer/ai/) and in `humans.txt`. Do not add yourself to commits or pull requests.

## Releasing

[kaclm](https://pypi.org/project/keepachangelog-manager-fork/) 6.13 or later keeps `CHANGELOG.md` and writes each new version into the desktop app's files, which `changelogmanager.toml` lists. Do not change a version by hand.

1. While working, add notes: `uvx --from keepachangelog-manager-fork kaclm add -t added -m "What is now possible."`
2. Run **Prepare release** from the Actions tab. Leave the version as `auto`, or enter one. Enter `0.1.0` for the first release, since `auto` would choose 0.0.1. It moves the notes under that version on a branch, then builds, installs and tries the app on Windows and Linux. It opens a pull request only if that works.
3. Merge the pull request. **Draft release** creates a draft on the Releases page.
4. Publish the draft. **Release** builds that tag and attaches the installers, `SHA256SUMS.txt` and a signed record of where they were built. Check a download with `gh attestation verify FILE --repo matthewdeanmartin/NullPointer`.

Step 2 needs **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**. If step 4 fails, run its failed jobs again.
