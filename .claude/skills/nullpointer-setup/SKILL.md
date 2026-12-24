---
name: nullpointer-setup
description: Install, set up or repair NullPointer (the private Q&A site in this repository) for the person who uses it. Use when it does not install, build, start or open, when nobody answers a question, when Claude Code, Codex, OpenRouter or Ollama does not work in it, or when another computer cannot connect.
---

# Help someone set up NullPointer

## Start with the doctor

In the repository folder:

```sh
node server/doctor.mjs            # lights, and what to do about each
node server/doctor.mjs --json     # the same for you: id, light, say, facts, command
node server/doctor.mjs --online   # also looks for updates and tries the OpenRouter key, for free
```

It works when NullPointer is not running, when nothing is installed and with a wrong Node.js. It only reads. The exit code is 1 if something is red. If NullPointer is running, the same checks are at **Help → Doctor**, with a few about the browser.

Fix red first, one at a time, and run it again after each. Yellow is worth a look. Gray is something this person does not use, so leave it alone. What each `say` means is in `contracts/doctor.ts`, and how it was found is in `server/doctor.ts`.

## Install from nothing

Git and Node.js 26.13.1 or a later 26 are needed. Another major version does not work.

```sh
npm ci
npm run build
npm start        # http://127.0.0.1:4317/
```

`make` lists the rest. Hugo 0.172.3 is only for publishing and the full tests, and Rust only for the desktop app.

After an update: `npm ci`, `npm run build`, then restart. That is `npm run local:restart` if `npm run local:status` says it starts with Windows. Otherwise stop it and run `npm start`.

## What people report

| They say                              | Look at                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| I post a question and nothing happens | `answers`. Someone has to be ticked under **Settings → Who does what**. Post question asks nobody, and Post and ask does |
| It only asks questions back           | `answers` says `testing`. Socrates is a script. Turn off **Settings → Test mode**                                        |
| Claude or Codex fails                 | `claude`, `codex` and `turns`. A second, older copy earlier on the PATH is common                                        |
| My change does not show               | `build` and `running`                                                                                                    |
| It says it is already open            | The website version and the desktop app share one folder, so only one can run                                            |
| Another computer cannot open it       | `hub`, `announced`, `firewall`, then the page **Settings → Other computers**                                             |
| The name takes long to open           | A VPN or router holds up `.local` names. That page has a line for the hosts file                                         |

## Be careful

- `~/.nullpointer` (or `NULLPOINTER_HOME`) holds everything they ever asked. Never delete, move or edit it to fix something. Before anything that touches it, copy the whole folder while NullPointer is stopped.
- Do not read their questions. The doctor tells you what you need without them.
- Never read, print or copy keys, tokens, `tls/key.pem`, `rootCA-key.pem` or the sign-in files of Claude Code and Codex. Sign-in is theirs to do, in the vendor's own window.
- Ask before you change permissions, the firewall, the hosts file or startup. `npm run local` and `npm run local:hub` do these, and Windows asks for permission.
- Asking a real voice something to test it uses their plan or credit. **Voices → Test** does it with one turn and cleans up after itself, so ask them to press it. Test mode is free, but proves nothing about a real voice.
- Do not open port 4317 to a network or point a proxy at it. Whoever reaches it is treated as the owner. The hub is made for that.

## If you cannot fix it

`node server/doctor.mjs --report` prints a report without questions, keys or folder names of the person. Show it to them, and let them decide whether to post it at https://github.com/matthewdeanmartin/NullPointer/issues.
