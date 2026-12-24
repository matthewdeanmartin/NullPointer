# Legal and terms-of-service findings

Research notes for whoever (or whatever) works on NullPointer next. Checked 2026-12-22.
This is an engineer's reading, not legal advice. Policies change, so re-fetch the source
before relying on a quote. **Quoted** text is verbatim. **Reading** is interpretation.

Who decided this: earlier AI sessions wrote these notes and the rules in them. They are advice to weigh,
not decisions by the owner. The owner has since chosen vote arrows with a score, several accepted answers,
hats in December under a name of our own, RoHATSu,
reputation and badge counts beside the avatar in the top bar, and vendor logos as avatars where the vendor permits it.

Contents: [rules to keep](#rules-to-keep) · [Anthropic](#anthropic) · [OpenAI](#openai) ·
[what t3code does](#what-t3code-does-and-does-not-prove) · [CLI isolation](#cli-isolation-test-results) ·
[Stack Overflow trade dress](#stack-overflow-trade-dress) · [logos as avatars](#logos-as-avatars) · [USWDS](#uswds) · [open questions](#open-questions)

## Rules to keep

1. Run the user's own installed, unmodified `claude` or `codex`. Do not bundle, patch or wrap a copy.
2. Never read, copy, store, log or forward vendor credentials. That covers `~/.claude`,
   `~/.codex/auth.json`, keychain entries, OAuth tokens and one-time sign-in codes.
3. Sign-in happens in the vendor's own flow. NullPointer may start the vendor's login command.
   It must not show its own Claude or ChatGPT login form or relay the code.
4. Never call the Anthropic or OpenAI API directly with a subscription token.
5. One person, their own account. A turn starts only from something the person just did: asking,
   replying, naming a voice or reporting a failure. Voices cannot start each other. Reviews by Claude or
   Codex wait for a button unless the user allows them to follow new answers. That setting is off, and
   hard limits apply either way. No schedules, no account
   rotation or pooling, no hosted or shared mode on subscription credentials.
6. Keep API keys available as an equal choice. Do not hide a vendor's authentication methods.
7. No vendor names in product or feature names. A vendor's logo only where
   [its own rules allow it](#logos-as-avatars), and otherwise a robot head.
8. Do not reuse Stack Overflow's name, logo, wordmark treatment, palette or copy.

## Anthropic

Source: [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance),
"Authentication and credential use".

> **OAuth authentication** is intended exclusively for purchasers of Claude Free, Pro, Max, Ultra,
> Team, and Enterprise subscription plans and is designed to support ordinary use of Claude Code
> and other native Anthropic applications.

> Anthropic does not permit third-party developers to offer Claude.ai login into their own
> applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of
> their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or
> session tokens — sign-in to a Claude account must complete through Anthropic's own flow.

> Nor does it prevent an end user from signing in to the unmodified Claude Code binary with their own
> Claude subscription, including where a platform hosts Claude Code [...]

> Anthropic reserves the right to take measures to enforce these restrictions and may do so without
> prior notice.

Same page, other sections:

> The Claude Code binary must not be modified. [...] customers may not remove, disable, or restrict
> any authentication method built into it

> Advertised usage limits for Pro, Max, and Ultra plans assume ordinary, individual usage of Claude
> Code and the Agent SDK.

> You can accurately say, in plain text, that your product has Claude Code preinstalled or that it
> runs Claude Code. But you can't use the Claude Code or Anthropic names or logos as part of your own
> product, feature, or company name

[Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview):

> Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login
> or rate limits for their products, including agents built on the Claude Agent SDK.

[Consumer terms](https://www.anthropic.com/legal/consumer-terms), prohibited uses:

> Except when you are accessing our Services via an Anthropic API Key or where we otherwise explicitly
> permit it, to access the Services through automated or non-human means, whether through a bot,
> script, or otherwise.

**Reading.** An end user signing in to the unmodified binary is expressly not restricted. "Route
requests through [...] plan credentials on behalf of their users" is expressly not permitted. **No page
checked says which side a local app that spawns the user's own `claude -p` falls on.** The
[headless docs](https://code.claude.com/docs/en/headless) describe `claude -p` for scripts and are
silent about subscriptions, apart from noting that `--bare` does not use the subscription login.
The rules above are the conservative position: they lower the risk and do not remove it. An API key
is the route the policy recommends to developers.

## OpenAI

Sources: [Codex authentication](https://learn.chatgpt.com/docs/auth) and
[non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode).

> `codex exec` reuses saved CLI authentication by default.

> Use API key authentication for programmatic Codex CLI workflows, such as CI/CD jobs. Don't expose
> Codex execution in untrusted or public environments.

> API keys are the right default for automation because they are simpler to provision and rotate.

> Treat `~/.codex/auth.json` like a password: it contains access tokens.

[Terms of use](https://openai.com/policies/row-terms-of-use/) (effective January 1, 2026) list these
among the prohibited uses:

> Automatically or programmatically extract data or Output

They also prohibit circumventing rate limits and sharing account credentials.

**Reading.** Nothing checked bans or approves a local app spawning `codex exec`. Reusing the saved
login is documented behaviour. The programmatic extraction clause is broad and is not reconciled with
`codex exec` on the pages checked. This is why every turn follows a human action.

**Easy to misread.** The non-interactive page says "Do not use this workflow for public or open-source
repositories." In context that is about copying a ChatGPT `auth.json` onto CI runners. It is not about
open-source apps. It does mean this public repository's CI must never hold a subscription login.

## What t3code does and does not prove

Checked at commit `a9964d7d` of the sibling checkout. Licence: MIT, code only. `TRADEMARK.md` reserves
T3 names, logos and trade dress.

- `ClaudeAuth.ts` runs the unmodified `claude auth login` and checks `claude auth status`. Its comment
  says it never reads, stores or sends credentials. It **does** relay the one-time code from claude.ai
  to the CLI's stdin.
- `CodexCliAuth.ts` drives `account/login/*` through `codex app-server`, so the CLI owns `auth.json`.
- `textGeneration/` is the closest match to NullPointer: one-shot `claude -p --tools ""` and
  `codex exec --ephemeral -s read-only` calls, not agent sessions.
- Its FAQ omits an automatic account switcher "to avoid risking provider TOS bans".
- Its FAQ also says "T3 Code stays within the TOS". That is T3's claim about T3. It is not a statement
  from Anthropic or OpenAI and does not transfer to NullPointer.

NullPointer is deliberately stricter in one place: it does not relay the sign-in code. "Intermediate
Claude.ai credentials" is close enough to that behaviour to avoid it.

## CLI isolation test results

> **Updated 2026-12-23.** Voices now use NullPointer's own tools over MCP. Built-in tools stay off. The
> judge request still runs with no tools at all, as described below.

**Turns, Claude Code.** `--tools "" --strict-mcp-config --mcp-config <file> --allowedTools mcp__nullpointer
--permission-mode dontAsk` gave it our tools only.

**Turns, Codex.** MCP tools are reached through its JavaScript host, so `code_mode_host` must stay on.
With it off, every tool call fails. A direct attempt to break out was made in codex-cli 0.179.0:
`apply_patch` was "blocked by read-only sandbox", `fetch`, `require` and `process` were undefined, and
`import("node:fs")` was refused. No file was written. Repeat this after CLI upgrades.

Tested on Windows with Claude Code 2.1.356 and codex-cli 0.179.0. `spec/plan.md` requires text-only
operation. Re-test after CLI upgrades.

**Claude Code: text-only is achievable.** `--tools "" --strict-mcp-config --setting-sources ""
--disable-slash-commands --no-session-persistence --no-chrome --system-prompt …` reported `tools: []`,
`mcp_servers: []` and `skills: []`. The model said it saw no CLAUDE.md. The CLI still adds an environment
note with the OS, shell and working directory. A temp path can contain the OS account name. Do not use
`--bare` for subscription users, because it ignores their login.

**Codex: close, with one gap.** Inspect it offline with `codex debug prompt-input`.

- `model_instructions_file` replaces the system prompt. `--disable shell_tool` and similar flags remove
  shell, apps, plugins, hooks, browser and image tools. `--no-subagents` removes sub-agents.
- **Gap:** a global `$CODEX_HOME/AGENTS.md` is always sent. `project_doc_max_bytes=0` does not stop it
  and no override was found. Tell the user before sending.
- A JavaScript `exec` tool is still listed to the model. With `--disable code_mode_host` Codex reports that
  it "will fail closed". `-s read-only`, `--ignore-user-config` (no MCP servers) and an empty working
  directory are kept as further limits.

Both were checked with live one-shot review and answer requests through NullPointer. Neither claimed to
open a link or run a benchmark when the question asked it to. The flags live in `server/cli.ts`.

## Stack Overflow trade dress

Source: [Stack Exchange trademark guidance](https://stackoverflow.com/legal/trademark-guidance)
(last updated November 1, 2023).

> DO design your product with unique branding and logos.

> DO NOT copy the look and feel of our products.

> DO NOT use any name or logo that is similar to or might be confused with our name or logo.

That page is guidance, mostly aimed at API users. It is not the legal test.

**Reading.** Trade dress generally protects distinctive, non-functional presentation that identifies a
source. Question lists, tags, accepted answers and a sidebar are functional and common. The risk is the
combination of distinctive choices. The first NullPointer UI combined several of them:

| Avoid | Use |
| --- | --- |
| Orange glyph with a light/bold two-part wordmark | Own mark and a single-weight wordmark |
| Charcoal dark theme with orange actions and light blue links | Navy, paper and teal on USWDS tokens |
| Reputation number and coloured badge dots by the avatar | The number and one count with our own sign, no gold, silver and bronze dots (the owner chose to show them) |
| Home / Questions / Tags / Users / Saved in the same order with similar icons | Own names and grouping |
| Vote arrows, green tick and owner card in the same positions | "Verified by you" evidence as the main signal |
| Vote arrows with a score between them | The words "Helped" and "Didn't help" below the answer |
| Their icons, illustrations, help text, badge names or close-reason wording | Original writing and USWDS icons |

User posts on Stack Exchange are licensed under Creative Commons BY-SA. Any future import feature must
keep attribution and share-alike terms, and must not mix imported text into published pages silently.

## Logos as avatars

Checked 2026-12-24. The question was whether an independent open source app may show a vendor's logo as
the avatar of a voice, without asking.

| Vendor | Reading | In the app |
| --- | --- | --- |
| OpenRouter | Offered for this use | Their mark, unchanged |
| OpenAI | Permission needed | Robot head |
| Anthropic | Permission needed | Robot head |
| Ollama | Permission needed | Robot head |

[OpenRouter brand page](https://openrouter.ai/brand):

> The mark alone — avatars, favicons, small sizes.

> Please don’t stretch, recolor, or remix the marks.

The app uses `glyph-grape.svg` on white. Keep its colour and proportions. Characters that run through
OpenRouter get robots, because they are the owner's own creations.

[OpenAI brand guidelines](https://openai.com/brand/):

> Don’t use the logo without permission or outside OpenAI’s terms.

[Anthropic trademark guidelines](https://www.anthropic.com/legal/trademark-guidelines):

> You may only use our trademarks as specifically permitted by us and only in materials we approve
> beforehand.

[Ollama terms](https://ollama.com/terms):

> These Terms do not grant you any rights to use our branding without permission.

If one of them says yes later, add its mark to `client/avatar.ts`, a row here and a line under Pictures in
`product/colophon.html`.

## Copying a picture of the author

**Profile → Your picture** asks GitHub or Gravatar once, only when the author selects it, and keeps the
copy. Gravatar gets a SHA-256 hash of the email address. A hash of a known address can be recognized, so it
is optional and the page says what is sent. The address itself is neither sent nor kept.

## Importing profiles

**Profile → Profiles elsewhere** reads public pages through GitHub's REST API and the Stack Exchange API, without a sign-in or key. It runs only when the author selects **Import** or **Update**.

- It leaves out the email, location and company fields. A bio is copied as written, so it can still contain them. The author sees it and can remove the import.
- Each copy links to its source. Text on Stack Exchange is licensed under Creative Commons BY-SA.
- Both services limit anonymous use: 60 requests an hour at GitHub, 300 a day at Stack Exchange. An import takes 2 to 4.
- The site names appear as plain text only. The Stack Exchange API terms were not readable by script on 2026-12-23. Read [them](https://stackoverflow.com/legal/api-terms-of-use) before adding more than this.

## USWDS

The installed package's `LICENSE.md` says GSA's work is public domain (CC0 worldwide), while the bundled
fonts (SIL OFL), Material Icons (Apache 2.0) and some code (MIT) keep their own licences. Ship those
notices if those assets ship. Do not use the government banner, a flag, a seal or an "official website"
line. NullPointer is not a government site.

## Open questions

- Written confirmation from Anthropic on a local, open-source front end that spawns the user's own
  `claude -p`. Only the owner should ask. Do not contact a vendor in the owner's name.
- The same question for OpenAI and `codex exec`.
- Gemini, OpenCode, Cursor and other CLIs have not been reviewed. Do not add one before reading its terms.
- A trademark search for "NullPointer" has not been done.
