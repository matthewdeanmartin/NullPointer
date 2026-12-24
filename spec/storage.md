# Storage and disclosure model

The source of truth is the private SQLite database. The [first migration](../server/001.sql) uses SQLite foreign keys and a versioned schema. The connection uses WAL, immediate write transactions and a five-second-or-shorter busy timeout. The server uses Node's built-in SQLite driver. Drizzle's proxy handles tag queries. The transactional paths use parameterized statements directly.

| Identity | Invariant |
| --- | --- |
| Question UUID | The URL never depends on the title. A mutable JSON draft carries one Pointer, a type, title, Markdown and normalized tags. An unfinished draft may have no Pointer. |
| Question UUID + version | Saves compare the previous version before incrementing. Posting a question, asking for review and self-posting pin the current content in revisions. Intermediate keystrokes are not historical revisions. |
| Run UUID | The idempotency key is also the run identity. Reusing it with different settings fails. An explicit retry has a new key and references its predecessor. |
| Turn | A run with purpose turn belongs to one voice and one question. Its result stores the instructions, every tool call and the posts it made. A random token opens the tool endpoint for that run only and stops working when the run ends. |
| Post UUID | An answer or comment carries its question, version and optional model run. A comment may refer to an answer on the same question. Personal edits retain previous text. The [fifth migration](../server/005.sql) records which voice wrote a post, so a voice can edit its own posts in later turns. The author cannot edit a voice's text. |
| Acceptance | A question has at most one accepted answer. A composite foreign key ensures the post belongs to that question. Only the author action can choose an answer. |
| Outcome | An append-only personal observation records result, environment, note and date. Verification means at least one answer's latest observation says it worked. Older observations remain searchable. |
| Evaluation | A judge sees numbered candidate bodies without author metadata. The stored permutation maps scores and a choice back to posts. Zero means abstention. |
| Model user | The [second migration](../server/002.sql) adds provider profiles, their character cards, the active user and an inbox watermark. Runs retain a snapshot of the chosen profile. Credentials stay outside SQLite. |
| Tag | A normalized tag has an optional private description. The directory counts current question links and orders new tags by initial insertion. |
| Publication | A site approval covers every latest submitted revision, its tags and all answers. Each question retains a random public slug. A single digest covers the destination, source set, edited copies and rendered files. Whole-site withdrawal retains the slugs and clears the public copies. |
| Deletion | The [fourth migration](../server/004.sql) adds a deleted date to questions and posts. The search, summary and publication queries skip them, and writes to a deleted question are refused. Permanent deletion requires an already deleted question that is not in the current export. |
| Vote | The author has one value per question or answer: up, down or none. The [seventh migration](../server/007.sql) adds the question's value and one upvote per voice for a question that passed its check. A later check that finds something removes that voice's vote. Votes affect order and reputation, and never count as verification. Reputation, tag scores and badges are counted on each request by [contracts/reputation.ts](../contracts/reputation.ts) and are not stored. |
| Closed answer | The [eighth migration](../server/008.sql) adds a reason and note to a post. A closed answer keeps its votes and outcomes. It does not count as an answer or as verification, cannot be accepted, judged or published, and can be reopened. |
| Duplicate | A question may point at one main question. The target is never itself a duplicate, so there are no chains. Repeats are counted from these pointers, including discarded drafts. |
| Bounty | An amount and, once won, the answer that won it. A question has at most one open bounty. The author's reputation is what they earned minus every bounty on a question that is not deleted. |
| Recall | One attempt to answer a verified question from memory, its score and the days until the next one. |
| Independent turn | A run with the blind flag cannot read other voices' answers, or comments from other blind runs, in its own question. |
| Peer review | The [ninth migration](../server/009.sql) keeps one set of scores per answer and voice, with the number of edits the answer had. A later edit makes it out of date, so it is hidden and may be replaced. The vote is derived in [contracts/review.ts](../contracts/review.ts), and earns no reputation. A reviewer has at most one comment per answer. |
| Close vote | One per voice and question, for one version. Only votes on the current version count. closed_final marks the author's own decision and ends voting. |
| Event | The [tenth migration](../server/010.sql) dates things that other tables overwrite or do not date, such as votes, acceptance and closing. The timeline joins these with revisions, posts, edits, outcomes, bounties and recalls. The mark on a comment is a private value on the post and is not an event. |
| Limit on voices | The [eleventh migration](../server/011.sql) counts turns and posts by voices on each question since the author last did something there. Triggers do the counting and refuse the 61st turn and the 41st post. The settings stop voices earlier. Every request the author makes on a question clears the counts, and voices cannot make one. |
| Site | A question belongs to the main site or to Meta. Lists, search, reputation, queues, links and publication never cross. |
| Accepted answers | The [twelfth migration](../server/012.sql) keeps acceptance on each answer, so several can be accepted. |
| Read marks and roles | The [thirteenth migration](../server/013.sql) marks each reply as read or not, which replaces the inbox watermark. Who answers is a list in `settings`. The old active user only fills it the first time. |
| Article | A post by the author. Its address comes from the first title and does not change. |
| Journey | One validated JSON setting. The published parts are copied into the export, and the last published copy is kept to show changes. |
| Token | A name and a SHA-256 hash of a random token for the read-only API. |
| Device | The [fourteenth migration](../server/014.sql) keeps a name and a SHA-256 hash of the secret for each paired browser. |
| Hat | Never stored. [contracts/hats.ts](../contracts/hats.ts) works it out from what happened during the season. |
| Synonym | A merged tag name points at one current tag. Merging rewrites drafts without a new version, so reviews stay valid. Submitted revisions keep the old name, and publication translates it. |
| Image | PNG, JPEG or WebP bytes in SQLite under a random name, so backups include them. The browser redraws each image first, which drops metadata. Requests and public copies contain only the description. |
| Suggested edit | The [sixth migration](../server/006.sql) stores a moderator's proposed changes for one version of a question. Using one only fills the editor. Rejected ones are kept, shown to voices and refused if repeated. A suggestion disappears when the question changes. |

## Running snippets

A js block runs in [client/sandbox.html](../client/sandbox.html). The frame has `sandbox="allow-scripts"`, so it has no origin and cannot read the page, its storage or the API. The page's own policy blocks every request. The code runs in a worker inside that frame, so an endless loop does not stop the interface and removing the frame ends it. The server and the desktop app send a looser script policy for that one address and never for another. Only a click starts a snippet.

## Request lifecycle

A turn starts when the author asks a voice, replies to it, names it or records that its answer failed. The server creates the run, then starts the voice with the instructions and a one-line reason. Claude Code and Codex connect back to the tool endpoint on the loopback address. For OpenRouter and Ollama the server runs the same tools itself. Each tool call reads or writes current data, so a reply that arrives during a turn is not lost: it queues one more turn. A voice that writes a reply without posting it is reminded once.

Reviews and close votes run in the background. They start only when fewer than three turns are active, so they do not crowd out turns the author asked for. Only a member's turn that wrote or edited an answer can start a review round, and every member turn is started by the author. A reviewer or closer has no tool that starts a turn, so a chain is never longer than one round.

A judge request still shows an exact preview and is confirmed by digest.

The UI reads status events and refreshes the thread at completion. Interrupted work becomes eligible for manual retry after restart. A local idempotency key cannot prevent an external service from charging for an interrupted call.

## Search and publication

The documents view projects current titles, question text, labels, answers and personal observations. Mutations refresh the question's FTS5 rows in the same transaction. A title match has higher ranking weight than a body match. Filters such as [tag] and is:verified are parsed once in [contracts/query.ts](../contracts/query.ts). Similar questions are ranked by how many of the title's uncommon words they share, using the same index. Literal mode compares Unicode-lowercased text directly. Viewing changes only the viewed timestamp. Filtering and pagination run in the client, so very large private archives still have a transfer cost.

Public builds receive a map of random slugs to validated copies, with a strict allowlist of title, Markdown, tags and answer strings. Hugo runs in fresh staging. All files are reviewed together because a change can alter feeds, listings, tags and search. Approval rebuilds the site and compares the digest. A changed destination, copy, source version, selected answers or generated output requires a new preview. The separate Pages workflow uploads the already rendered site so the reviewed bytes are the deployment input.

## Windows benchmark

A local run with Node 26.15.1 and Hugo 0.172.3 used copies of the synthetic Python discussion. Times include staging, rendering, reading output and cleanup. Node peak memory excludes the separate Hugo process.

| Questions | Seconds | Output bytes | Search bytes | Home bytes | Node peak KiB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 12.92 | 7,478,573 | 1,037,783 | 10,789 | 98,196 |
| 10,000 | 141.08 | 75,012,979 | 10,397,783 | 10,822 | 281,736 |

The home page stays small. Splitting the public search index and incrementally reviewing large exports remain future work. A preview of an existing archive builds both the previous and proposed sites. Approval builds the proposed site again.
