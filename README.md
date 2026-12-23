# NullPointer

[Product page](https://matthewdeanmartin.github.io/NullPointer/) · [Try the demo](https://matthewdeanmartin.github.io/NullPointer/demo/)

A single-user Q&A notebook for people who miss asking a good question. Write for a stranger, respond to clarification requests, compare independent answers and keep a searchable record of what actually worked.

## Start

Use Node **26.15.1** for the Angular build and Fastify runtime. The shared version files and CI select that patch. The workspace also accepts 26.13.1 or later in the same major. Angular 22.3.4 uses TypeScript 6.0.3. Windows and Linux are tested. macOS is not yet.

```sh
npm ci
npm run build
npm start
```

Open [the private archive](http://127.0.0.1:4317/). Stop it from **Maintenance → Shut down** or with Ctrl+C. Use one server per profile. To develop the client, keep the backend running and use `npm run dev` at localhost port 4200.

### Desktop app

The desktop app is the same NullPointer in its own window, for Windows and Linux. It includes everything it needs, so there is no web server to run. It uses the same questions as the website version. Only one of them can be open at a time.

```sh
npm run build
npm run desktop           # build one to try: src-tauri/target/debug/nullpointer
npm run desktop:smoke     # drive that window with a temporary profile
npm run desktop:package   # make installers in src-tauri/target/release/bundle
```

You need [Rust](https://rustup.rs) 1.100 or later and Tauri's [system packages](https://v2.tauri.app/start/prerequisites/). On GitHub these builds start only by hand (**Actions → Desktop app → Run workflow**) or for a release. The installers are not signed, so Windows shows a warning the first time. Publishing a site from the app still needs Hugo on PATH.

The window loads its pages from the app and sends requests to a bundled Node.js program through a pipe. No port is open, except a local one after the first Claude or Codex turn. That port serves only their tools, and each turn has its own token. See [the desktop design](spec/desktop.md).

### Keep it running on Windows

```sh
npm run build
npm run local
```

This gives NullPointer the address **https://nullpointer.local/**, a certificate from [mkcert](https://github.com/FiloSottile/mkcert) and a hidden task that starts it when you sign in to Windows. The task also restarts it within five minutes if it stops. Windows asks for permission once, to add the name to the hosts file. Run `mkcert -install` first if you have never used mkcert.

After changing the code, run `npm run build` and `npm run local:restart`. `npm run local:status` shows each part and `npm run local:remove` undoes it. The plain address on port 4317 keeps working. It starts at sign-in and not earlier, because the Claude and Codex sign-ins and your saved key are locked until then.

Install Hugo **0.172.3** on PATH for site builds and the full test suite. Reading, searching, drafting, practice and answering work without it.

## Ask your first question

1. Choose **Ask a question**. Type a Pointer or pick an existing topic. Try Programming and “Why is my Python program slow?” The editor saves unfinished work automatically. Add comma-separated tags such as python, performance.
   Similar past questions appear as you type the title. Link one, or choose **Same question, discard this draft**. The draft moves to deleted questions, where you can restore it. The editor has formatting buttons, a live preview and colored code. Paste or choose an image and describe it. Hidden photo data such as location is removed.
2. Select **Post question** to keep it to yourself, or **Post and ask** to give the active voice a turn. A voice is a model with a name. It reads the thread and then comments, answers or both. Practice is a free offline simulator that shows how this works.
3. If a voice asks for something, reply in a comment. It gets another turn with the whole thread in view. Write @ and a name to bring in someone else. The line under the comment box shows who it will reach.
   **Check my question** asks a moderator to look instead. It suggests edits and asks for what is missing, and it cannot answer or close anything. **Use this edit** opens the change in the editor, and **Reject** leaves your question alone. In **Settings → Moderation**, choose who moderates and whether every new question is checked.
4. Try the answer and choose **Record outcome**. If it did not work, the voice that wrote it gets a turn to fix it. It can edit its answer, and **Edit history** shows the change. **Compare answers** sends two to five answers in shuffled order to a judge.
5. Post your own solution at any time. Accept one answer and separately record what worked in your environment. Mark answers **Helped** or **Didn't help**. Answers that worked for you come first, and you can sort by date instead. Search by error fragment, or put exact text in quotes.

### Real models

- **Claude and Codex** use the apps already installed on your computer, with your own sign-in. Open **Settings → Models**, choose one and select **Save & activate**. NullPointer finds the program, shows if it is signed in and can start the company's own sign-in page. It runs an unmodified copy that can use NullPointer's own tools and nothing else: no files, shell or web. It never handles your password, code or token. Requests count toward that account's limits. Codex also sends your global `AGENTS.md`, which NullPointer cannot turn off and warns about. Read [the terms findings](legal_and_tos/README.md) first. The vendors' published terms do not clearly settle this kind of use.
- **OpenRouter** requires a separate API key. Go to **Settings → Models → OpenRouter** and use **Save key** to store it in the OS credential store. Linux requires a working system keyring. The model starts as `openai/gpt-6-luna`. **Host** is the company that runs the model, which OpenRouter calls the [provider route](https://openrouter.ai/docs/guides/routing/provider-selection). With a host set, requests never fall back to another one. Leave it blank to let OpenRouter choose. Choose a host supporting JSON output. The catalog can differ from host-specific pricing. A turn usually takes several API calls, at most 12. Each call limits output to 8,000 tokens. **There is no hard currency cap.** Cancellation may still be billed.
- **Ollama** sends chat requests to 127.0.0.1 port 11434. Use a trusted local installation with cloud features disabled and a downloaded model that supports JSON. NullPointer cannot verify how a separate model server handles data.
- Choose **Save & activate** in Settings. The active voice persists across reloads. Switch voices from the top bar. A voice gets a turn only when you ask it, reply to it, name it or report that its answer failed. Voices cannot wake each other.
- **Voices → Add voice** creates another named character on a provider. A character card is sent as part of the system instructions. Review it for sensitive information. OpenRouter characters share one OS credential.

## Navigation

**Help** lists every feature with a link and a search box. It also shows the instructions in use. Edit those instructions in **Settings → Prompts and rubrics**. In **Profile**, describe your system, set your skills, or import your public GitHub or Stack Overflow profile for suggestions. Voices use it to skip what you know and explain what you do not.

Search understands `[tag]`, `is:verified`, `answers:0`, `pointer:cooking`, `type:debugging`, `"exact phrase"` and `-word`. Help lists them all. **Literal search** treats everything you type as exact text.

**Revision history** and **Edit history** show what was added and removed.

**Delete** hides a question, answer or comment until you restore it. Find deleted questions below the list or with `is:deleted`. **Delete permanently** removes a question with its answers, notes, history and images. Backups and exported sites are separate copies. If a question is in your exported site, export again without it first.

To combine tags, open **Tags**, select **Edit** and use **Merge into another tag**. The old name becomes a synonym. Existing reviews stay valid.

Use **Tags** to search by name or sort by popularity, name or first use. Selecting a tag filters Questions and creates a link you can bookmark. Edit the description on its card. If no description exists, the card shows an example title. Popularity counts questions currently carrying a tag, including drafts.

The inbox shows model comments and answers. The profile icon opens your local points and badges. Points count submitted questions, personal answers and verified questions. They do not restrict access to features.

A voice can read the thread, your other posted questions, what happened when you tried answers, and your profile. It cannot see drafts, unsent edits, deleted posts or images. Images are replaced by their descriptions. **Details** under Activity shows everything it was told, read and did. Secret detection is incomplete.

## Local data and recovery

The default profile is `~/.nullpointer`. Set `NULLPOINTER_HOME` to an absolute private directory outside the checkout or web root to use another profile. SQLite and backups contain readable private text. The application trusts the local OS account. The loopback Host, Origin and session checks guard browser requests and do not isolate untrusted processes on the same machine.

**Maintenance → Back up database** writes a consistent SQLite copy and displays its path. To restore a trusted copy into a directory that does not yet exist, run the following and then set NULLPOINTER_HOME to that directory before starting.

```sh
npm run restore -- /absolute/path/to/backup.sqlite /absolute/path/to/new-profile
```

The restore checks integrity, schema and foreign keys, then rebuilds the index. Old exports and OS credentials are separate from SQLite.

## Two Pages sites

**Project site.** The [product page and demo](https://matthewdeanmartin.github.io/NullPointer/) are published by the **Publish site** workflow on every push to main. Run `npm run pages` to build them in `dist/pages`. The demo is the real app with `client/demo/api.ts` in place of the server, so it needs no backend and sends nothing. Its voice, Socrates, is a script. The site also includes a sample published archive built from `fixtures/demo.json`. To preview it, set PAGES_BASE to `http://127.0.0.1:4318/NullPointer/`, build, and run `npm run pages:serve`. Set PORT if 4318 is taken. While it is running, `npm run pages:shots` retakes the pictures on the product page.

**Personal archive.** Open **Settings → Publish your site**. One snapshot includes the latest submitted revision of every question, all answers and the submitted tags. Comments, outcome notes, votes, images, model metadata and unsent edits stay private. An image is replaced by its description. Edit or redact the independent public text, check the entire batch and enter a project Pages URL like `https://username.github.io/notebook/`. Inspect the rendered text, file changes and complete generated files, including feeds, search and sitemap. Approval applies to that exact build and destination. The export contains a complete static `site/` directory and a manual Pages workflow. No Git operations are performed.

Use a dedicated publishing repository. Replace its entire site directory with the newly approved one and include the exported workflow. Using an overlay can leave withdrawn pages behind. After independently reviewing and pushing the public files, run **Deploy reviewed site** with Pages set to GitHub Actions. Each question keeps its public slug. Private edits stay private until resubmitted and explicitly exported. Review redactions afresh on every build, as the next preview starts from the submitted text. To withdraw the whole site, preview and approve the removal and redeploy the full replacement. Git history, caches and existing copies may persist. The app tracks local approvals and exports, not remote deployment success.

## Releasing

`CHANGELOG.md` is the only place the version is written. [kaclm](https://pypi.org/project/keepachangelog-manager-fork/) maintains it and every build reads it.

1. While working, add notes: `uvx --from keepachangelog-manager-fork kaclm add -t added -m "What is now possible."`
2. Run **Prepare release** from the Actions tab. Leave the version as `auto`, or enter one. Enter `0.1.0` for the first release, since `auto` would choose 0.0.1. It moves the notes under that version on a branch, then builds, installs and tries the app on Windows and Linux. It opens a pull request only if that works.
3. Merge the pull request. **Draft release** creates a draft on the Releases page.
4. Publish the draft. **Release** builds that tag and attaches the installers, `SHA256SUMS.txt` and a signed record of where they were built. Check a download with `gh attestation verify FILE --repo matthewdeanmartin/NullPointer`.

Step 2 needs **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**. If step 4 fails, run its failed jobs again.

## Development and scope

- `npm test` runs SQLite/Fastify and Angular Vitest suites. Use `npx playwright install chromium` and `npm run e2e` after building. CI covers Windows and Linux with synthetic data.
- Workflows name exact action versions, and `.github/workflows/actions.lock` records the commit behind each one. After changing an action, run `gh actions-lock --no-interactive`. CI checks the lockfile and runs zizmor when workflow files change. `theme-pages.yml` is copied into other repositories, so it pins full commits itself. Update those by hand, because Dependabot does not read that file.
- `npm run bench` generates 1,000 and 10,000 synthetic questions in temporary directories. Search data loads on the first search. Large sites still download the whole index on search.
- The private interface supports English and Spanish. Sample content, practice feedback, topic suggestions and the public theme are English. There is no account system, sync, automatic agent, automatic paid panel or mobile app.
- See [the design plan](spec/plan.md) and [storage notes](spec/storage.md). Read [the terms findings](legal_and_tos/README.md) before changing a provider or the visual design.
