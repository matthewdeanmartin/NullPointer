# NullPointer implementation plan

> **Changed December 2026.** Models are now members of the site, called voices. Each turn a voice reads the thread through a small set of site tools and may comment, answer or edit its own posts. The review step no longer blocks answers, and there is no request preview before a turn. The author can inspect each turn afterwards. Where the sections below describe moderation, approval or text-only calls, this note wins. The author can close an answer or mark a question as a duplicate, and both can be undone. Voices can close a question only if the author turns that on, and the author's decision is final. Reputation is a game and never limits a feature other than bounties. The desktop app follows [its own design](desktop.md) and replaces milestone 6. The tools are in [server/tools.ts](../server/tools.ts) and the wake rule is in [contracts/wake.ts](../contracts/wake.ts).

Planning draft · December 2026

NullPointer is a single-user, local-first Q&A application. The measure of success is finding a solution you verified eight months ago from a fragment of an error message, without spending another token.

## 1. Product commitments

- Open on the user's searchable question archive. Give every question a durable URL, editable history, tags and individually addressable answers.
- Save rough drafts immediately. Require a clear question before AI answer generation. No closed state, reputation requirements or duplicate vetoes.
- Make the author decide what to share. Typed or pasted text, plus images the author pastes or picks one at a time. Images stay local and are never sent to a model or published. No other file or folder attachments, drag-and-drop imports, clipboard monitoring, repository indexing or automatic link fetching.
- Keep reading, search, drafting and self-answers available offline.
- Distinguish AI recommendations, human acceptance and evidence that a solution worked.
- Publish only reviewed public copies. Keep private edits independent of publication.
- Leave accounts, remote access, cloud synchronization, community voting and bulk imports outside the initial scope.

## 2. Architecture and toolchain

| Area | Decision |
| --- | --- |
| Private UI | Angular CLI, standalone components, router, reactive forms, signals for view state and strict templates |
| Design | USWDS Sass, tokens and component markup with a shared NullPointer theme |
| Runtime | Node.js LTS and strict TypeScript. Fastify provides Express-style HTTP routing, hooks and plugins |
| Contracts | Zod for request, response, model output and export validation. Infer shared types from schemas |
| Storage | SQLite, Drizzle ORM, reviewed SQL migrations and FTS5 |
| Markdown | CommonMark with selected GFM extensions, markdown-it in Angular and Goldmark in Hugo |
| Testing | Angular CLI with Vitest and jsdom, Vitest for Node and Playwright for browser journeys |
| Publishing | Hugo, GitHub Actions and GitHub Pages |
| Desktop | Tauri prototype after the browser release |

At kickoff select and lock a compatible Angular, Node LTS and TypeScript combination using the [Angular compatibility table](https://angular.dev/reference/versions). Angular 22 lists TypeScript 6.0.x. Leave compiler checks enabled. Revisit TypeScript 7 when supported and compare clean build and incremental edit times.

Use one npm workspace with an Angular client, Fastify backend, shared contracts, a Hugo theme and synthetic fixtures. Keep database drivers, credentials and provider SDKs out of the browser. Use Angular's development proxy. For ordinary use a single local process serves the compiled client and API and opens the browser. No separate database service, Docker or reverse proxy required.

Bind only to loopback, validate Host and Origin, require a local session for private endpoints and protect mutations against cross-site requests. Keep application data outside the checkout, web root and publishing directories. Include an explicit shutdown path.

### Lessons from sibling projects

- [Askless](../../askless) illustrates tags and multiple answers. Its tag-overlap rule can divert a new question into an old answer. Show suggestions while preserving the new draft.
- Study [T3 Code](../../t3code/packages/provider-core/src/server) for provider selection, authentication state and usage limits. Keep generation text-only.
- Use [USWDS](../../uswds/packages) as a reference. Install released packages so builds work without sibling checkouts.

## 3. User journeys

### Find an old solution

Show title, excerpt, tags, answer count, acceptance, verification and date. Separate last viewed from last changed so opening a result does not reorder the archive. Filter by tag, drafts, needs revision, unanswered, bookmarks, verified and published. Preserve filters and scroll position on return.

Index titles, question bodies, answers, tags and personal outcome notes. Prefer title matches and jump directly to matching answers. Offer literal substring search for punctuation-heavy terms such as C++, node:sqlite and dotted identifiers. Test realistic code queries before considering embeddings.

### Ask deliberately

1. Enter a title and Markdown body. Autosave locally and make any save failure visible.
2. Choose an optional question type. Debugging benefits from expected behavior, actual behavior and a minimal example. Conceptual questions can pass without code. Comparisons need decision criteria.
3. Suggest related local questions. Offer to open one, link a follow-up or continue independently.
4. Validate locally and scan for sensitive text. Before remote moderation show the exact fields leaving the machine, the recipient and known costs. Allow edits or cancellation.
5. Review the submitted revision for intent, sufficient context, answerability and relevant constraints. Return a structured verdict with specific requests. Suggested rewrites require author acceptance and another review.
6. After approval choose an answering provider. Show the outbound content and start generation only on request. Support progress, cancellation and retry.

For “Why is my Python program slow?” ask which operation is slow, how long it takes, what was expected and whether a small snippet illustrates it. “Why does SQLite use dynamic typing?” can pass as written. Avoid arbitrary length rules. Keep feedback constructive.

### Revisit and improve

Display source revision, model, date and usage with each answer. Support personal answers, comments, bookmarks and one accepted answer. Record worked, failed or partly worked with date and environment. Keep outcome notes private by default.

“Ask again” appends a fresh answer. “What changed?” explicitly includes a selected old answer for comparison. Show earlier answers alongside the revision they addressed. Branch a new topic into a linked question. Never erase history when regenerating. Deleting hides material until it is restored. Only an explicit permanent deletion removes it.

### Presentation

Use USWDS search, collection, tag, alert, summary box, textarea and pagination patterns. Favor dense desktop listings and one readable column on narrow screens. Use navy headings, restrained orange actions and teal success indicators with text labels. Omit government branding. Let Angular own interactive state to avoid competing JS controllers. Test focus after validation, screen reader announcements, zoom and long code blocks.

## 4. Persistence and API behavior

| Records | Rules |
| --- | --- |
| Questions and revisions | Stable question ID, mutable draft and immutable submitted snapshots |
| Moderation reviews | Revision, rubric version, reviewer, verdict and requested edits |
| Answers and comments | Authorship, question revision, optional run reference and edit history |
| Acceptance and outcomes | One accepted answer per question, independent personal observations |
| Tags, links and bookmarks | Many-to-many links, normalized tags and no self-links |
| Generation runs | Purpose, provider, model, state, timestamps, usage, cost, sanitized error and retry lineage |
| Evaluations | Anonymous candidate order, rubric, judge, scores, rationale and abstentions |
| Publications | Public ID, stable slug, approved copy, digest, target and deployment history. Keep source references local |

Keep review, answer and publication states independent. A question can have three historical answers, a draft needing revision and an older public snapshot simultaneously.

Enforce approval in Fastify, including direct API requests. Any change to submitted content requires a fresh review. A timeout or malformed verdict leaves the review pending with a retry option. Never interpret a provider failure as a pass or a bad question.

Use transactions for state changes and run creation. Deduplicate submissions using idempotency keys. Keep network calls outside transactions. Stream progress over server-sent events and provide a normal read endpoint for reconnects. Mark interrupted runs after restart and require explicit retry for billable work.

Verify the SQLite driver supports FTS5 and Windows installation. Enable foreign keys. Use SQL migrations for virtual tables and synchronize search entries on insert, edit and deletion. Provide an index rebuild and consistent SQLite backups before migrations. Test restoration into a clean profile. Backups are private.

## 5. Subscriptions and model selection

Build a deterministic fake provider first. The adapter contract covers availability, authentication status, model discovery, generation, cancellation, usage and errors. Keep credentials in vendor-managed sign-in or the OS credential store.

1. Investigate Codex as the first subscription integration. Validate supported usage, tool restrictions and actual outbound context on Windows with synthetic questions.
2. Add OpenRouter with an explicit API key, model selection and visible routing constraints. Disable automatic fallback to other providers.
3. Evaluate Claude Code, a local endpoint such as Ollama and compatible text APIs. Never extract web session cookies or assume a chat subscription includes API credits.

Require text-only operation. Disable tools, shell, project instructions, MCP, file access and inherited conversations. An empty working directory alone is insufficient. If a client cannot enforce these boundaries, defer that adapter and use a text-only API or local model. Never silently switch from local to remote.

### Optional panel mode

Default to a single answer. For comparison mode show recipients and proposed spending before sending. Generate independent answers. For panel mode remove model labels, randomize order per judge and ask inexpensive judges to assess correctness, relevance, completeness and unsupported claims. Allow abstention. Preserve disagreements and partial results. Treat candidate text as untrusted input. Judges cannot accept, publish or verify answers.

Include moderation, retries and judging in cost estimates. Bound call counts and output tokens, reserve funds for concurrent calls and stop before launching work beyond the budget. Exclude models with unknown pricing from strictly capped runs. Report subscription usage independently.

## 6. Markdown and disclosure controls

Store UTF-8 Markdown source. Support paragraphs, headings, lists, links, quotations, fenced code and tables. Disable raw HTML, embedded media, remote images and unsafe URL schemes. Show only images stored in the notebook. Highlight code when its language is named. Keep shared rendering fixtures for nested lists, escaping, tables, malformed fences, Unicode and literal Hugo shortcodes. Preview the final public copy with Hugo.

| Boundary | Default |
| --- | --- |
| Drafting and search | Local only, no telemetry or remote assets |
| Remote review | Show outbound fields before sending. Exclude unrelated history and notes |
| Answering and judging | Identify every recipient and any included previous answers. Repeat disclosure if recipients or content change |
| Publication | Start from selected question and answers only. Inspect the entire public output |

Scan locally for likely credentials, email addresses, private domains, paths, tokens and identifying logs. Offer redaction and explain that scanners miss secrets. Check generated answers too. Avoid logging bodies or raw provider responses. Permission to consult a provider never implies permission to publish.

## 7. Two GitHub Pages sites

Share the Hugo theme and keep deployment inputs isolated.

| Target | Source | Proposed destination |
| --- | --- | --- |
| Project demo | Versioned synthetic questions and answers | NullPointer project Pages site with a demo label and read-only examples |
| Personal archive | Explicitly approved snapshots only | Separate publishing repository and Pages site controlled by the publisher |

Demonstrate search, tags, answer presentation and a worked moderation example without a live provider or private API. Give each site independent configuration, canonical base URL, sitemap and search index. Test both under repository subpaths. Keep real personal content out of the demo repository.

### Publication lifecycle

1. Select a question revision and individual answers. Exclude notes, comments, prompts, usernames, timestamps and model metadata by default. Select public tags explicitly.
2. Edit an independent public copy. Compare it with the selected source and scan for leakage. Assign a stable public URL unrelated to local IDs.
3. Generate Hugo content in clean staging using a fixed schema, serialized front matter and safe filenames. Neutralize shortcodes. Prevent user content from selecting layouts, output paths or templates.
4. Build with a pinned Hugo release. Preview actual pages, tags, excerpts, feeds, sitemap, metadata and search data. Show files added, changed or removed.
5. Approve the exact snapshot and destination. Invalidate approval on changes. Export only approved records. Keep Git commits, pushes and deployment under explicit user control.
6. On authorized publication, GitHub Actions builds from public inputs only and deploys only the generated site artifact. Never send private drafts, backups or databases to CI.
7. Record published URL and revision locally. New private edits leave the site unchanged. Withdrawal removes the page and its references during a rebuild. Warn that Git history, caches and third-party copies may persist.

Generate semantic HTML, descriptive titles, stable canonical links, pagination, tag archives, internal links and sitemap entries. Make pages readable without JavaScript. Skip [Google QAPage markup](https://developers.google.com/search/docs/appearance/structured-data/qapage) because visitors cannot submit answers. Indexing is possible and cannot be guaranteed.

Benchmark 1,000 and 10,000 synthetic pages. Measure clean build duration, memory, artifact size and browser downloads. Avoid loading the entire archive on every page. Split search data if necessary. Consult the [Hugo deployment guide](https://gohugo.io/host-and-deploy/host-on-github-pages/) and [Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) before rollout.

## 8. Verification

Use [Angular CLI's Vitest setup](https://angular.dev/guide/testing) with TestBed for forms, routing, review state and errors. Use Fastify injection and real temporary SQLite databases for integration tests. Run Playwright against production builds and locally served Hugo output. CI uses fake providers without credentials or billable calls.

Release scenarios

- Restart offline, recover a draft and find an answer by an error fragment.
- Reject a vague question, block a direct answer request, approve a revision and verify an edit invalidates approval.
- Suggest a duplicate, continue independently and record a verified answer.
- Cancel a response, interrupt a run and retry without duplicating completed work.
- Simulate a failed judge, split vote and exhausted budget.
- Restore a backup and rebuild search. Compare results and revision links.
- Seed unique synthetic secrets in excluded fields. Inspect outbound payloads, staged sources and every generated file, including feeds and indexes.
- Verify hostile Markdown cannot execute scripts, load remote images, invoke Hugo shortcodes or escape staging.
- Build both sites separately, crawl links under different base paths and verify withdrawn pages disappear from generated indexes.
- Run keyboard, accessibility and Windows installation smoke tests.

## 9. Delivery roadmap

| Milestone | Exit condition |
| --- | --- |
| 0. Feasibility | Verify Angular and USWDS integration, Windows SQLite FTS5, text-only provider isolation and hostile Markdown rendering |
| 1. Local notebook | Draft, edit, self-answer, accept, bookmark, search, back up and restore offline |
| 2. Moderated Q&A | Complete review and answer flow with a fake and one live provider. Demonstrate revision, refusal and retry |
| 3. Providers | Deliver OpenRouter and a subscription adapter where isolation checks pass. Show usage, cost and recipient controls |
| 4. Publishing | Build demo and personal sites independently, pass disclosure checks and document deployment and withdrawal |
| 5. Comparison | Add optional panels, judging, budgets and reassessment of older answers |
| 6. Tauri | Prototype Angular with the Node backend as a managed sidecar. Verify lifecycle, local authentication, SQLite packaging, data paths, signing and upgrades |

The first useful private release ends at milestone 2. Both publication targets arrive by milestone 4. Revisit an interactive demo, embeddings and desktop distribution after measuring real use and maintenance costs.
