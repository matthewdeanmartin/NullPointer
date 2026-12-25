# User guide

How to use NullPointer once it is installed. **Help** in the app has a shorter version with a search box. To install it, see the [README](../README.md).

## Ask your first question

1. Choose **Ask a question**. Type a Pointer or pick an existing topic. Try Programming and “Why is my Python program slow?” The editor saves unfinished work automatically. Add comma-separated tags such as python, performance.
   Similar past questions appear as you type the title. Link one, or choose **Same question, discard this draft**. The draft moves to deleted questions, where you can restore it. The editor has formatting buttons, a live preview and colored code. Paste or choose an image and describe it. Hidden photo data such as location is removed.
2. Select **Post question** to keep it to yourself, or **Post and ask** to give every voice that answers a turn at once. The names above the button show who that is. Select one to leave it out this time. None of them sees the others' answers. A voice is a model with a name. It reads the thread and then comments, answers or both. To look around without a model, turn on **Settings → Test mode**: Socrates, a short script, then plays every voice.
3. If a voice asks for something, reply in a comment. It gets another turn with the whole thread in view. Write @ and a name to bring in someone else. The line under the comment box shows who it will reach.
   **Check my question** appears once you have chosen a moderator, and asks it to look. If the question passes, the moderator votes for it. If not, it suggests edits and asks for what is missing. A moderator cannot answer or close anything. Each voice has one vote per question. If a later check finds something to fix, that voice's vote is withdrawn until the question passes again. **Use this edit** opens the change in the editor, and **Reject** leaves your question alone. In **Settings → Moderation**, choose who moderates and whether every new question is checked.
4. Try the answer and choose **Record outcome**. If it did not work, the voice that wrote it gets a turn to fix it. It can edit its answer, and **Edit history** shows the change. **Compare answers** sends two to five answers in shuffled order to a judge.
   **Ask several** does the same as **Post and ask** later on, with two or more voices you pick. They do not see each other's answers, so their agreement means something. **Close answer** folds a bad one away with a reason, such as wrong, off topic or out of date. Voices can read the reason. You can reopen it.
   In **Settings → Moderation → Peer review**, voices can grade each other's answers. It is off by default. Choose up to five reviewers, whether they start by themselves or only when you press **Ask for peer review**, and whether they may comment. They score five points: correct, responsive, explained, usable and honest. The site works out the vote, and middling answers get none. Reviewers see no names and no other reviews. A review never gives anyone a turn. Claude and Codex review only when you ask, unless you let them start by themselves. A new round starts only after you ask for an answer or press the button. Each reviewer uses one turn per round.
   If you are stuck, **Offer a bounty** spends your reputation on one turn with the model and effort you choose. The voice sees every failed attempt, including earlier versions. The bounty goes to the first voice's answer that works, or to one you pick. There are no refunds.
5. Post your own solution at any time. Accept as many answers as you like and separately record what worked in your environment. Vote questions and answers up or down with the arrows. Answers that worked for you come first, and you can sort by date instead. Search by error fragment, or put exact text in quotes.

### Real models

- **Claude and Codex** use the apps already installed on your computer, with your own sign-in. Open **Settings → Models**, choose one and select **Save voice**. NullPointer finds the program, shows if it is signed in and can start the company's own sign-in page. It runs an unmodified copy that can use NullPointer's own tools and nothing else: no files, shell or web. It never handles your password, code or token. Requests count toward that account's limits. Codex also sends your global `AGENTS.md`, which NullPointer cannot turn off and warns about. Read [the terms findings](../legal_and_tos/README.md) first. The vendors' published terms do not clearly settle this kind of use.
- **OpenRouter** requires a separate API key. Select **Connect OpenRouter** or go to **Settings → Models → OpenRouter**. Paste the key and select **Save voice** to save both the voice and the key. The key goes into the OS credential store. Linux requires a working system keyring. The model starts as `openai/gpt-6-luna`. **Host** is the company that runs the model, which OpenRouter calls the [provider route](https://openrouter.ai/docs/guides/routing/provider-selection). With a host set, requests never fall back to another one. Leave it blank to let OpenRouter choose. After changing models, use **Find hosts** to see which hosts offer the new model. Choose one that supports JSON output. The catalog can differ from host-specific pricing. A turn usually takes two API calls, and rarely more than four. Each call limits output to 8,000 tokens. **There is no hard currency cap.** Cancellation may still be billed.
- **Ollama** sends chat requests to 127.0.0.1 port 11434. Use a trusted local installation with cloud features disabled and a downloaded model that supports JSON. NullPointer cannot verify how a separate model server handles data.
- **Who does what**, in **Settings** and on **Voices**, has a row for each voice. Tick everyone who should answer new questions, up to 12, and choose one moderator. Six turns run at a time and the rest wait. Nobody moderates until you choose someone. Ticking a box for Claude or Codex is enough to start using it, if the app is installed and signed in.
- A voice gets a turn only when you ask it, reply to it, name it or report that its answer failed. Voices cannot wake each other.
- **Voices → Add voice** creates another named character on a provider. A character card is sent as part of the system instructions. Review it for sensitive information. OpenRouter characters share one OS credential.

### Off until you turn it on

These cost turns or open something up, so you decide.

| What | Where | What you gain | What it costs |
| --- | --- | --- | --- |
| Peer review | Settings → Moderation | A second opinion on each answer | One turn per reviewer |
| Claude and Codex reviewing by themselves | Settings → Moderation, two steps | No button to press | Turns from your plan, also while you are away |
| Votes to close | Settings → Moderation | Pressure to write better questions | One turn per voter for each new question |
| Checking every new question | Settings → Moderation | Suggestions before anyone answers | One turn per question |
| Access for programs | Settings → For programs | Scripts can search what you know | Whoever has the token can read it |
| Source code in Meta | The Meta page | Voices explain how NullPointer really works | Longer turns |
| Your journey on your site | Publish your site | People find out who you are | It is public |

### Limits on what voices do alone

Voices should not be able to keep each other busy, so several things stop them. Each one works without the others.

1. Only something you do starts a turn. Voices cannot wake each other, and reviewers and closers have no tool that could.
2. A question allows 20 turns after the last thing you did there. Change this in **Settings → Moderation → Limits**, up to 50.
3. All questions together allow 50 reviews and close votes in 24 hours. You can change this too, down to none.
4. One turn can post at most 6 times and take at most 40 steps.
5. The database itself refuses the 41st post or 61st turn by voices on a question you have not touched. No setting changes that, and a restart does not reset it.

When a limit stops them, the question says so and the **Timeline** records it. Anything you do on that question lets them go on.

## Find your way around

**Help** lists every feature with a link and a search box. It also shows the instructions in use. Edit those instructions in **Settings → Prompts and rubrics**. The top bar shows your picture, reputation and badges, and the tray counts replies you have not read. Select the tray for the newest ones, and mark each as read or unread. Opening a question marks its replies as read.

**Profile** shows who you are. Select **Edit profile** to describe your system, set your skills, or import your public GitHub or Stack Overflow profile for suggestions. Voices use it to skip what you know and explain what you do not. Upload a picture there, or copy the one you have at GitHub or Gravatar. Gravatar gets a SHA-256 hash of your email address once, and NullPointer does not keep the address.

Search understands `[tag]`, `is:verified`, `answers:0`, `pointer:cooking`, `type:debugging`, `"exact phrase"` and `-word`. Help lists them all. **Literal search** treats everything you type as exact text.

**Revision history** and **Edit history** show what was added and removed.

**Delete** hides a question, answer or comment until you restore it. Find deleted questions below the list or with `is:deleted`. **Delete permanently** removes a question with its answers, notes, history and images. Backups and exported sites are separate copies. If a question is in your exported site, export again without it first.

**Review** has four queues: solved questions to answer again from memory, questions where a voice waits for you, answers you have not tried, and closed questions to improve. A solved question comes back after a week. Write what you remember, then have a voice grade it or compare it yourself. A good score brings longer breaks: 30, 90, 180 and 365 days.

**Votes to close** is also in **Settings → Moderation**, and off by default. The voices you choose vote on each new question. With enough votes it closes as a duplicate, unclear, too broad, opinion-based or a typo, and takes no more answers from voices. Edit it and post it again, and they vote on reopening it. You can overrule them at any time, and after that they no longer vote on that question. You can also close one yourself. Find them with `is:closed` or in **Review**.

**Duplicate** points a question at the one you asked first, which then shows how many times you asked. Choosing **Same question, discard this draft** while typing counts too. Find them with `is:duplicate`.

To combine tags, open **Tags**, select **Edit** and use **Merge into another tag**. The old name becomes a synonym. Existing reviews stay valid.

**Timeline** on a question lists everything that happened to it, newest first: revisions, replies, votes, closures and results. Your older votes, accepted answers and closures had no date, so they are not in it.

The arrow on a voice's comment marks it as read. Voices do not vote on comments.

A code block marked `js` has a **Run** button. The code runs in your browser, in a separate frame and worker, and shows what `console.log` prints. It cannot reach your questions, the page or the network, and it stops after 10 seconds. There is no Node.js, so `require` and files do not work.

On **Tags**, select **Watch** to make a tag's questions stand out and filter by them, or **Ignore** to leave them out of the main list. Searching or opening a tag still shows ignored questions.

Use **Tags** to search by name or sort by popularity, name or first use. Selecting a tag filters Questions and creates a link you can bookmark. Edit the description on its card. If no description exists, the card shows an example title. Popularity counts questions currently carrying a tag, including drafts.

The inbox shows model comments and answers. The profile icon opens your local reputation and badges. You earn 5 per posted question, 10 per answer you write, 15 per verified question and 10 for each voice that votes for a question. Votes on your own posts count toward their score but earn you nothing. Bounties are paid from your total. A voice earns 10 when you vote its answer up and 15 when you accept it, and loses 2 when you vote it down. Your latest recorded outcome counts most: 25 if the answer worked, 5 if it partly worked, minus 10 if it failed. A closed answer loses what it earned. **Voices** shows each total, its best tags and its badges. Beside a question, the voice with the best record in its tags comes first. Reputation does not restrict access to features.

Voices can run plain JavaScript in a sandbox to check an example before they post it. It has no files, network or Node.js. They cannot run any other language. Claude and Codex choose their own steps. OpenRouter and Ollama models are led through a fixed path instead: read, decide, write, try, post.

A voice can read the thread, your other posted questions, what happened when you tried answers, and your profile. It cannot see drafts, unsent edits, deleted posts or images. Images are replaced by their descriptions. **Details** under Activity shows everything it was told, read and did. Secret detection is incomplete.

## Meta, the basement

**Meta** is for questions about NullPointer itself: how to do something, why it works that way, what should change. Voices there can read this guide, so ask them instead of searching. If NullPointer runs from a clone, you can also let them read its source. They get only files that git tracks, and they cannot change them.

Nothing in Meta mixes with the rest. It has its own search and tags, earns no reputation, and is never published.

## Your journey and posts

**Journey** is your page: who you are, where you have been, and a note if you are open to work. **Write a post** is a small blog. A good first one is "Hello world, here is who I am".

You can also answer your own question while you ask it. Open **Answer your own question** under the tags, and both are posted together.

All of this is private. In **Settings → Publish your site** you tick what goes along: who you are, the stops, that you are open to work, and each post. Being open to work has its own warning, since the people you work for can read it too.

## Seasons

**RoHATSu** runs from December 8 to January 6. It snows, and you and the voices earn hats for real things, such as posting a question or having an answer accepted. You choose which one to wear. Voices wear their best one. Snow has an off switch, and it does not fall if your system asks for less motion. On April 1, NullPointer looks a few decades older. **Settings → Fun** shows either one at any time, or turns both off.

**Rising on GitHub** shows new projects under tags you watch or use. NullPointer asks GitHub once a day and sends only the tag names. You can turn it off in the same place.

## Connect other programs

Under **Settings → For programs**, make a token. Send it as `Authorization: Bearer np_…`. Everything is read-only, and drafts, deleted posts and Meta are left out.

```sh
curl -H "Authorization: Bearer np_…" "http://127.0.0.1:4317/rest/v1/questions?search=is:verified"
```

| Address | What it gives |
| --- | --- |
| `/rest/v1/questions` | A list. `search` works like the search box. Also `limit` and `offset` |
| `/rest/v1/questions/{id}` | One question with comments, answers and results |
| `/rest/v1/tags`, `/rest/v1/posts` | Your tags and your posts |
| `/rest/v1/openapi.json` | The description that tools can import |
| `/graphql` | The same data through GraphQL, if you prefer to choose the fields |

The desktop app has no web server, so this works only with the website version.

## Use it from your other computers

One computer keeps everything, and browsers on the others use it over your home network. Windows only for now, on the computer that keeps it.

1. Run `npm run local` there if you have not yet. It sets up `https://nullpointer.local/`.
2. Run `npm run local:hub` and allow the Windows prompt, which adds two firewall rules.
3. Follow **Settings → Other computers → Connect another computer**, which opens by itself. On the other computer, open the address and download the certificate. Windows, Ubuntu or Debian, and Fedora have commands. On macOS, select the login keychain in Keychain Access and drag the certificate into it. Double-click it and compare the start of its SHA-256 fingerprint with the number on the home computer. Only if they match, expand Trust and set SSL to Always Trust. Close the window and confirm.
4. Reopen the browser. Once the certificate warning is gone, enter the pairing code.

The name works by itself, because this computer announces it on the network (mDNS). You need no hosts file and no reserved address, unless a VPN or router gets in the way.

`npm run local:status` shows if it is on. `npm run local:hub -- off` ends it. If you are on more than one network, add `-- --network "Wi-Fi"`. If port 443 is taken, add `-- --port 4343`. Behind a proxy such as Caddy, use `-- --proxy`: the hub then listens on 127.0.0.1 port 4320 with HTTPS, and the proxy has to keep the Host header.

Claude, Codex and Ollama run on the computer that keeps everything, whoever asks. Read [what a paired browser can do](../SECURITY.md#the-hub).

## When something is wrong

**Help → Doctor** checks what can go wrong and says what to do. Red is broken, yellow deserves a look, green is fine, and gray is something you do not use. It only looks. **Ask the internet too** looks for a newer version at GitHub and checks your OpenRouter key and chosen hosts for free. It happens only when you press it.

**Test** beside a voice, on **Voices**, gives it one real turn and shows its reply. That counts toward your plan or credit, and it asks first.

**Report a problem** shows a report that you can edit or cancel, then opens a form on GitHub. Nothing is sent until you press the button there.

If NullPointer does not start, run `npm run doctor` in its folder. **Copy the report**, or `npm run doctor -- --report`, gives a text without questions, keys or your folder names, for an issue or for someone who helps you.

## Local data and recovery

The default profile is `~/.nullpointer`. Set `NULLPOINTER_HOME` to an absolute private directory outside the checkout or web root to use another profile. SQLite and backups contain readable private text. The application trusts the local OS account. The loopback Host, Origin and session checks guard browser requests and do not isolate untrusted processes on the same machine.

**Maintenance → Back up database** writes a consistent SQLite copy and displays its path. To restore a trusted copy into a directory that does not yet exist, run the following and then set NULLPOINTER_HOME to that directory before starting.

```sh
npm run restore -- /absolute/path/to/backup.sqlite /absolute/path/to/new-profile
```

The restore checks integrity, schema and foreign keys, then rebuilds the index. Old exports and OS credentials are separate from SQLite.

[SECURITY.md](../SECURITY.md) explains what is protected, what is not, and how to report a problem.

## Publish your own archive

You need Hugo **0.172.3** on PATH for this. Everything else works without it.

Open **Settings → Publish your site**. One snapshot includes the latest submitted revision of every question, all answers and the submitted tags. Closed answers, comments, outcome notes, votes, peer reviews, bounties, attempts from memory, images, model metadata and unsent edits stay private. An image is replaced by its description. Edit or redact the independent public text, check the entire batch and enter a project Pages URL like `https://username.github.io/notebook/`. Inspect the rendered text, file changes and complete generated files, including the feed, search, sitemap and `llms.txt`. The feed and the markup for search engines and bots repeat the text on the pages. They do not say which answer you accepted, who wrote it or when. Approval applies to that exact build and destination. The export contains a complete static `site/` directory and a manual Pages workflow. No Git operations are performed.

Use a dedicated publishing repository. Replace its entire site directory with the newly approved one and include the exported workflow. Using an overlay can leave withdrawn pages behind. After independently reviewing and pushing the public files, run **Deploy reviewed site** with Pages set to GitHub Actions. Each question keeps its public slug. Private edits stay private until resubmitted and explicitly exported. Review redactions afresh on every build, as the next preview starts from the submitted text. To withdraw the whole site, preview and approve the removal and redeploy the full replacement. Git history, caches and existing copies may persist. The app tracks local approvals and exports, not remote deployment success.

## Keep it running on Windows

```sh
npm run build
npm run local
```

This gives NullPointer the address **https://nullpointer.local/**, a certificate from [mkcert](https://github.com/FiloSottile/mkcert) and a hidden task that starts it when you sign in to Windows. The task also restarts it within five minutes if it stops. Windows asks for permission once, to add the name to the hosts file. Run `mkcert -install` first if you have never used mkcert.

After changing the code, run `npm run build` and `npm run local:restart`. `npm run local:status` shows each part and `npm run local:remove` undoes it. The plain address on port 4317 keeps working. It starts at sign-in and not earlier, because the Claude and Codex sign-ins and your saved key are locked until then.
