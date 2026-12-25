import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { lock } from "../server/lock.ts";

// The Mac webview has no WebKitGTK driver. A fresh archive gets its portrait
// seed only after the frontend reaches the engine through the app's protocol.
function loaded(file: string) {
  if (!existsSync(file)) return false;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='settings'").get())
      return false;
    return !!db
      .prepare("SELECT 1 FROM settings WHERE key='portrait.seed'")
      .get();
  } finally {
    db.close();
  }
}

export async function boot() {
  const debug = fileURLToPath(
    new URL("../src-tauri/target/debug/", import.meta.url),
  );
  const mac = process.platform === "darwin";
  const contents = join(debug, "bundle/macos/NullPointer.app/Contents");
  const bin = mac ? join(contents, "MacOS") : debug;
  const resources = mac ? join(contents, "Resources") : debug;
  const suffix = process.platform === "win32" ? ".exe" : "";
  const engine = join(bin, "nullpointer-engine" + suffix);
  const program = join(bin, "nullpointer" + suffix);
  assert(existsSync(program), "Run npm run desktop first.");
  // Load the native module with the bundled Node, without touching user credentials.
  execFileSync(
    engine,
    [
      "-e",
      `
    const assert=require("node:assert/strict");
    assert.equal(process.arch,process.argv[1]);
    const { AsyncEntry }=require("@napi-rs/keyring");
    assert.equal(typeof AsyncEntry,"function");
    if(process.platform==="darwin" && process.env.GITHUB_ACTIONS==="true"){
      const entry=new AsyncEntry("NullPointer CI",crypto.randomUUID());
      (async()=>{
        await entry.setPassword("temporary");
        try { assert.equal(await entry.getPassword(),"temporary"); }
        finally { await entry.deletePassword(); }
      })().catch(e=>{console.error(e);process.exitCode=1});
    }
  `,
      mac ? "arm64" : process.arch,
    ],
    { cwd: join(resources, "engine/server"), stdio: "inherit", timeout: 30000 },
  );
  const home = mkdtempSync(join(tmpdir(), "np-boot-"));
  const profile = join(home, "profile");
  const child = spawn(program, [], {
    env: {
      ...process.env,
      NULLPOINTER_HOME: profile,
      NULLPOINTER_OFFLINE: "1",
      WEBVIEW2_USER_DATA_FOLDER: join(home, "webview"),
    },
    stdio: "inherit",
  });
  const exited = once(child, "exit");
  try {
    const limit = Date.now() + 60000;
    while (!loaded(join(profile, "archive.sqlite"))) {
      assert(
        child.exitCode === null && child.signalCode === null,
        "The desktop app quit during startup",
      );
      assert(Date.now() < limit, "The webview never requested its profile");
      await delay(250);
    }
    console.log(
      "ok  the bundled webview reached the engine and loaded a fresh profile",
    );
  } finally {
    child.kill();
    const kill = setTimeout(() => child.kill("SIGKILL"), 5000);
    await exited;
    clearTimeout(kill);
    // The child engine sees EOF and releases the database.
    lock(profile)();
    rmSync(home, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 300,
    });
  }
}
if (import.meta.main) await boot();
