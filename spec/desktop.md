# Desktop app

Tauri 2 around the existing Node.js server code. Release builds target Windows and Linux on x64. Apple Silicon Macs have an experimental development bundle.

## Shape

```text
window (WebView2, WebKitGTK or WKWebView)
  │  nullpointer://localhost/…
main.rs ── pages: compiled into the program
  │  one JSON line per request, on stdin and stdout
nullpointer-engine (Node.js running server/desktop.ts)
  │  SQLite, key store, OpenRouter, Ollama, Hugo
  └─ starts Claude Code and Codex
```

| Decision | Why |
| --- | --- |
| Keep the server in TypeScript | One set of rules for the website and the app. A Rust port would be a second copy to keep correct |
| Ship Node.js inside | Nothing for people to install. The version is pinned and its hash is checked in `desktop/build.ts` |
| A pipe, not a local web server | No port to choose, clash with or protect. Other programs and web pages cannot reach it |
| One custom address for pages and requests | The client is unchanged. To the page it is one ordinary site |
| No Tauri commands or permissions | The page cannot ask the system for anything. The smoke test checks that it is refused |
| Version only in `CHANGELOG.md` | Nothing to keep in step. `Cargo.toml` stays at 0.0.0 |

## The one port

Claude Code and Codex can only use tools over HTTP. The first turn by either opens a port on 127.0.0.1 that answers `/mcp` and nothing else. It stays open until the app closes. Every turn has a random token that stops working when the turn ends. OpenRouter, Ollama and the practice voice never open it.

## Rules worth keeping

- `server/lock.ts` lets one program use a profile at a time. A second one would mark the first one's running turns as interrupted.
- The engine leaves when its input closes. That covers a crash of the window too.
- Only our own address may load in a window. Other links open in the normal browser.
- Send bytes, not a `Blob`, to our address. WebKitGTK crashes the page otherwise.
- The engine is one file, so `import.meta.main` is forced to false there. Otherwise every script inside it would run.
- An AppImage changes the library path. `engine.rs` removes that before starting other programs.
- `NULLPOINTER_DEBUG_ARGS` exists only in debug builds.

## Tested

`desktop/smoke.ts` drives a real window: an empty archive, isolation, a conversation, an image, saving, closing, and a profile in use. On 2026-12-23 it passed on Windows 11 with a debug build, and on Ubuntu 24.04 with the installed .deb and the AppImage. The Windows release build was checked from outside, by reading its window. Claude and Codex turns were tried through the packaged engine on Windows.

The **Desktop app** workflow passed on GitHub the same day. It installed and ran the Windows installer, the .deb and the AppImage on clean machines.

Not tested yet: installing the .rpm, Wayland, a Claude or Codex turn on Linux, and preparing and publishing a release.

## Mac development

The Mac compatibility workflow runs WebKit tests against the web app. For desktop runs it bundles arm64 Node and the native keyring module in a local .app. The startup probe watches for the webview's first profile request in a fresh database. It does not drive the whole native window. Mac builds stay out of release workflows.

## Later

- Sign the Windows installer.
- Tell people when there is a new version.
- Mac distribution, including Developer ID signing and notarization.
