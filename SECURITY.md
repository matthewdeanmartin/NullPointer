# Security

## Report a problem

Please report it privately with [GitHub's form](https://github.com/matthewdeanmartin/NullPointer/security/advisories/new), not in a public issue. Say what you did, what happened and which version you used. Leave out your own questions, keys and database file. A made-up example is enough.

One person maintains NullPointer in spare time, so there is no guaranteed response time and no bounty. You are welcome to be credited in the advisory.

Only the latest release and the `main` branch get fixes.

## What NullPointer protects

NullPointer is for one person, on their own computer or on several at home. It keeps questions, answers, notes, images and your profile in a SQLite file in `~/.nullpointer`.

| Threat                                                                 | What stops it                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Another website reads or changes your NullPointer through your browser | The server listens only on this computer, unless you turn on the [hub](#the-hub). Every request needs a session value that other sites cannot read, and the server rejects foreign `Host` and `Origin` headers. It never sends CORS permission.                                                                                                                                                                                         |
| Text from a model or an import runs as code                            | Markdown allows no HTML, and the page's policy blocks inline scripts. Remote images are not loaded.                                                                                                                                                                                                                                                                                                                                     |
| A model reads or changes too much                                      | A voice gets a few NullPointer tools and nothing else. It can read posted questions and your profile. It cannot see drafts, deleted posts or images. It can edit only its own posts. Claude Code and Codex start without file, shell or web tools. In Meta, if you allow it, voices can also read NullPointer's own source: files tracked by git and nothing else. Each turn has its own token, which stops working when the turn ends. |
| Code that a model tries does damage                                    | `try_js` runs in a separate JavaScript engine inside WebAssembly. It has no files, network, process or modules, 32 MB of memory and one second.                                                                                                                                                                                                                                                                                         |
| Another program reads your questions                                   | `/rest` and `/graphql` need a token that you made. They only read, and only a hash of the token is stored. The pages' own session does not open them.                                                                                                                                                                                                                                                                                   |
| Models keep each other busy and use up your account                    | Only something you do can start a chain, and reviews and close votes cannot start another turn. If that ever fails, limits per turn, per question and per day stop it. The last limit is in the database, where no setting or restart changes it.                                                                                                                                                                                       |
| A `js` snippet steals or damages something                             | It runs only when you select **Run**, in a worker inside a frame with no access to the page. It has no network and stops after 10 seconds.                                                                                                                                                                                                                                                                                              |
| A private question is published by accident                            | You see and approve every generated file. Approval covers that exact text and address. NullPointer never pushes to Git.                                                                                                                                                                                                                                                                                                                 |
| A key leaks from the database                                          | Your OpenRouter key stays in the operating system's credential store. NullPointer never handles your Claude or Codex sign-in.                                                                                                                                                                                                                                                                                                           |

## What it does not protect against

- **Programs and people on the same computer.** The database is not encrypted. A program running as you can read it. While the website version runs, other accounts on the computer can also connect to it and read everything. On a shared computer, use the desktop app, which opens no web server. It opens a local port only for Claude Code and Codex tools, and that port requires a turn's token.
- **Windows folder permissions.** On Linux, only your account can open the data folder. On Windows, the folder takes its permissions from your user folder, and other tools may have added themselves there. See [below](#check-who-can-read-your-nullpointer-windows).
- **The model provider.** What a voice reads goes to its provider. Ollama is the exception if your copy runs only local models. The scan for secrets misses things, so do not post real ones.
- **Misleading text.** A question or answer can contain instructions that steer a model. The limits above bound what it can do, but it can still give a wrong answer or a bad link. Read code before you run it outside NullPointer.
- **GitHub.** Once a day NullPointer asks GitHub for new projects under your tags. That sends up to three tag names and nothing else. **Settings → Fun** turns it off.
- **Old copies.** **Delete permanently** does not reach backups, exported sites or Git history. NullPointer also makes a backup before each database upgrade. Delete old `backup-*.sqlite` files yourself.
- **Unsigned installers.** Windows shows a warning. Check a download with `gh attestation verify FILE --repo matthewdeanmartin/NullPointer`.

Do not open NullPointer to the internet, and do not point a proxy or a tunnel at port 4317. Whoever reaches that port is treated as you. For your other computers, use the hub.

## The hub

`npm run local:hub` adds a second listener on one home network, over HTTPS. It is off until you run it. Windows gets firewall rules for that port and for the name (mDNS), for that program, private networks and your own subnet only.

- An unknown browser gets the pairing page and the public certificate, and nothing else.
- A code comes from **Settings → Other computers** on the computer that runs NullPointer. It works once, for five minutes and five tries.
- The paired browser keeps a random secret in a cookie that scripts cannot read. The database keeps only a hash. **Revoke** works from the next request.
- A paired browser can do nearly everything you can, including spending turns of your Claude or Codex plan. It cannot pair others, sign in to an app, choose which program runs, or stop NullPointer.
- Ports 4317 and 443 on this computer refuse forwarded requests, so a proxy set up there by mistake does not let anyone in. A proxy that hides that it is one would.
- The other computer has to trust your mkcert authority. Its first visit cannot be verified by the browser, so compare the number on both screens before you install the certificate, and type no code while there is a warning. NullPointer hands out only the public certificate. Never copy `rootCA-key.pem`: whoever has it can pretend to be any website to every computer that trusts it.

## Check who can read your NullPointer (Windows)

```powershell
icacls "$HOME\.nullpointer"
```

**Help → Doctor** checks this too, under **Who can read it**. You should see your account, `SYSTEM` and `Administrators`. To remove everyone else, close NullPointer and run:

```powershell
icacls "$HOME\.nullpointer" /inheritance:r /grant:r "${env:USERNAME}:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F"
```

This drops access that came from your user folder. Run the first command again. If another name is still listed, it was added directly, so remove it with `icacls "$HOME\.nullpointer" /remove NAME`.

Afterwards, tools that relied on the old permission can no longer read the folder. To undo it, run `icacls "$HOME\.nullpointer" /reset /T`.

## For contributors

- Every `/api/` route needs the session. A test calls each one without it.
- Only `/sandbox.html` may have the looser script policy. It is set in `server/api.ts` and `src-tauri/src/main.rs`, and both have tests.
- Do not bypass Angular's sanitizer, or add CORS headers. Listen on loopback, except in `server/hub.ts`, where every request has to be paired.
- Read [the terms findings](legal_and_tos/README.md) before changing how Claude Code or Codex is started.
- `npm run lint` must pass. It includes type-aware rules for forgotten promises and unhandled cases.
- CI pins every action to a commit and checks the workflows with zizmor.
