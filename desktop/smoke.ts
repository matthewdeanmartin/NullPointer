import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { lock } from "../server/lock.ts";

/**
 * Drives the real desktop app, with a temporary profile: npm run desktop:smoke,
 * Uses WebView2 on Windows and WebKitGTK, through WebKitWebDriver, on Linux.
 * On Linux it can also take the path of an installed copy. On Windows that has
 * no debugging door, so desktop/try-installers.ts looks at it from outside.
 */
const windows = process.platform === "win32";
if (process.platform === "darwin") {
  const { boot } = await import("./boot.ts");
  await boot();
  process.exit(0);
}
const program =
  process.argv[2] ??
  fileURLToPath(
    new URL(
      "../src-tauri/target/debug/nullpointer" + (windows ? ".exe" : ""),
      import.meta.url,
    ),
  );
assert(existsSync(program), program + " is missing. Run npm run desktop.");
const home = mkdtempSync(join(tmpdir(), "np-smoke-"));
const env = {
  ...process.env,
  NULLPOINTER_HOME: join(home, "profile"),
  WEBVIEW2_USER_DATA_FOLDER: join(home, "webview"),
  XDG_DATA_HOME: join(home, "data"),
  XDG_CACHE_HOME: join(home, "cache"),
};
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until<T>(what: string, fn: () => Promise<T>, seconds = 40) {
  const limit = Date.now() + seconds * 1000;
  let last: unknown;
  while (Date.now() < limit) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (e) {
      last = e;
    }
    await wait(200);
  }
  throw Error(`Timed out: ${what}.`, { cause: last });
}
async function freePort() {
  const s = createServer().listen(0, "127.0.0.1");
  await new Promise((done) => s.once("listening", done));
  const { port } = s.address() as AddressInfo;
  await new Promise((done) => s.close(done));
  return port;
}
/** Runs a function body in the page and returns its result. */
interface View {
  run: <T>(body: string, ...args: unknown[]) => Promise<T>;
  close: () => Promise<void>;
}
let child: ChildProcess | undefined;
async function webview2(): Promise<View> {
  const port = await freePort();
  const app = (child = spawn(program, [], {
    env: {
      ...env,
      NULLPOINTER_DEBUG_ARGS: "--remote-debugging-port=" + port,
    },
    stdio: ["ignore", "inherit", "inherit"],
  }));
  const browser = await until("the window", () =>
    chromium.connectOverCDP("http://127.0.0.1:" + port, { timeout: 1500 }),
  );
  const page = await until(
    "a page",
    async () => browser.contexts()[0]?.pages()[0],
  );
  return {
    run: (body, ...args) =>
      page.evaluate(
        ([body, args]) =>
          // Runs in the app's page, where this file's functions do not exist.
          // eslint-disable-next-line @typescript-eslint/no-implied-eval
          new Function("args", `return (async () => {${body}})()`)(args),
        [body, args] as const,
      ) as Promise<never>,
    close: async () => {
      const gone = new Promise((done) => app.once("exit", done));
      // Without /F this asks the window to close, as its button does.
      execFileSync("taskkill", ["/PID", String(app.pid)], { stdio: "ignore" });
      await Promise.race([gone, wait(15_000)]);
      await browser.close().catch(() => {});
      assert.equal(app.exitCode, 0, "the app did not leave");
    },
  };
}
async function webkit(): Promise<View> {
  const port = await freePort();
  const driver = (child = spawn("WebKitWebDriver", ["--port=" + port], {
    env: { ...env, TAURI_AUTOMATION: "true", TAURI_WEBVIEW_AUTOMATION: "true" },
    stdio: ["ignore", "inherit", "inherit"],
  }));
  const call = async (method: string, path: string, body?: object) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      body: body && JSON.stringify(body),
    });
    const { value } = (await r.json()) as { value: any };
    if (!r.ok) throw Error(JSON.stringify(value));
    return value;
  };
  await until("the driver", () => call("GET", "/status"));
  const { sessionId } = await call("POST", "/session", {
    capabilities: {
      alwaysMatch: { "webkitgtk:browserOptions": { binary: program } },
    },
  });
  const session = "/session/" + sessionId;
  await call("POST", session + "/timeouts", { script: 60_000 });
  return {
    run: (body, ...args) =>
      call("POST", session + "/execute/async", {
        script: `const done = arguments[arguments.length - 1]; const args = [...arguments].slice(0, -1);
          (async () => {${body}})().then((v) => done({ v: v ?? null }), (e) => done({ e: String(e) }));`,
        args,
      }).then((r: { v?: never; e?: string }) => {
        if (r.e) throw Error(r.e);
        return r.v as never;
      }),
    close: async () => {
      // The message a desktop sends when someone clicks the close button.
      // Ending the session instead would kill only an AppImage's wrapper.
      execFileSync("wmctrl", ["-c", "NullPointer"]);
      await wait(1000);
      driver.kill();
    },
  };
}
const helpers = `
  const find = async (test, what) => {
    for (let i = 0; i < 100; i++) { const x = test(); if (x) return x; await new Promise((r) => setTimeout(r, 100)); }
    throw Error("not found: " + what + " in " + document.body.innerText.slice(0, 600));
  };
  const button = (name) => find(() => [...document.querySelectorAll("button")].find((b) => b.innerText.trim() === name && !b.disabled), name);
  const text = (words) => find(() => document.body.innerText.includes(words), words);
  const type = async (selector, value) => {
    const el = await find(() => document.querySelector(selector), selector);
    el.focus(); el.value = value; el.dispatchEvent(new Event("input", { bubbles: true }));
  };
`;
let outside = 0;
const probe = createServer((_, res) => {
  outside++;
  res.setHeader("access-control-allow-origin", "*").end("reached");
}).listen(0, "127.0.0.1");
await new Promise((done) => probe.once("listening", done));
const away = `http://127.0.0.1:${(probe.address() as AddressInfo).port}/`;
const passed = (what: string) => console.log("ok  " + what);
try {
  const open = windows ? webview2 : webkit;
  let view = await open();
  const run = (body: string, ...args: unknown[]) =>
    view.run<any>(helpers + body, ...args);
  /** Pages may still be changing, so a lost page is only a reason to look again. */
  const shown = (words: string) =>
    until(words, () => run(`await text(args[0]); return true;`, words));
  /** The engine holds the profile, so it has left once we can take it. */
  const leave = async () => {
    await view.close();
    await until("the engine to leave", async () => {
      lock(env.NULLPOINTER_HOME)();
      return true;
    });
    // The window belongs to another process, which goes a moment later.
    if (!windows)
      await until("the program to leave", async () => {
        try {
          execFileSync("pgrep", ["-x", "nullpointer"], { stdio: "ignore" });
          return false;
        } catch {
          return true;
        }
      });
  };
  await shown("No questions here yet");
  passed("opens an empty archive");

  const facts = await run(
    `return {
    address: location.href, secure: isSecureContext,
    tauri: await (async () => { try { return await window.__TAURI_INTERNALS__.invoke("plugin:opener|open_url", { url: "https://example.com" }) ?? "allowed"; } catch { return "refused"; } })(),
    session: await (await fetch("/api/session", { headers: { "x-nullpointer": "start" } })).json(),
    stranger: (await fetch("/api/archive")).status,
    away: await fetch(args[0]).then(() => "reached", () => "blocked"),
  };`,
    away,
  );
  assert.equal(facts.secure, true);
  assert.equal(facts.tauri, "refused");
  assert.equal(facts.stranger, 403);
  assert.equal(facts.away, "blocked");
  assert.equal(outside, 0);
  assert(facts.session.desktop);
  passed(`${facts.address} is isolated, version ${facts.session.desktop}`);

  await run(`
    const { session } = await (await fetch("/api/session", { headers: { "x-nullpointer": "start" } })).json();
    await fetch("/api/settings", { method: "POST", headers: { "x-nullpointer": session, "content-type": "application/json" }, body: '{"testing":true}' });
    location.reload();
  `);
  await shown("Test mode is on");
  await run(`
    (await button("Ask a question")).click();
    await type("#pointer", "Programming");
    await type("#title", "Why is my nightly export slow?");
    (await button("Post and ask Socrates")).click();
    await text("what number would be fast enough?");
    await type(".comments textarea", "Compression: 60 minutes, I expected 10.");
    await new Promise((r) => setTimeout(r, 200));
    (await button("Comment")).click();
    await text("You wrote");
  `);
  passed("asks, replies and gets an answer through the pipe");

  const image = await run(`
    const { session } = await (await fetch("/api/session", { headers: { "x-nullpointer": "start" } })).json();
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 900;
    const g = canvas.getContext("2d");
    for (let i = 0; i < 9000; i++) { g.fillStyle = "#" + (Math.random() * 0xffffff | 0).toString(16).padStart(6, "0"); g.fillRect(Math.random() * 900, Math.random() * 900, 9, 9); }
    const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
    const sent = await fetch("/api/images", { method: "POST", headers: { "x-nullpointer": session, "content-type": "image/png" }, body: await blob.arrayBuffer() });
    const { url } = await sent.json();
    const img = new Image(); img.src = url; await img.decode();
    const back = await (await fetch(url)).blob();
    return { sent: blob.size, back: back.size, width: img.naturalWidth };
  `);
  assert.equal(image.width, 900);
  assert.equal(image.sent, image.back);
  passed(`stores and shows an image of ${image.sent} bytes`);

  const doctor = await run(`
    const { session } = await (await fetch("/api/session", { headers: { "x-nullpointer": "start" } })).json();
    return (await fetch("/api/doctor", { headers: { "x-nullpointer": session } })).json();
  `);
  const light = (id: string) =>
    doctor.checks.find((c: { id: string }) => c.id === id)?.light;
  assert.equal(light("node"), "green");
  assert.equal(light("database"), "green");
  assert.equal(light("packages"), undefined);
  passed("the doctor finds the app healthy");

  await leave();
  const files = readdirSync(env.NULLPOINTER_HOME);
  assert(files.includes("archive.sqlite"));
  passed("closes, and its engine leaves");

  view = await open();
  await shown("Why is my nightly export slow?");
  await leave();
  passed("opens again with the question saved");

  const release = lock(env.NULLPOINTER_HOME);
  view = await open();
  await shown("could not start");
  await shown("already running");
  release();
  await run(`document.querySelector("a").click();`).catch(() => {});
  await shown("Why is my nightly export slow?");
  await leave();
  passed("explains a profile in use, and recovers");
} finally {
  child?.kill();
  probe.close();
  await wait(500);
  rmSync(home, {
    ...{ recursive: true, force: true },
    ...{ maxRetries: 10, retryDelay: 300 },
  });
}
