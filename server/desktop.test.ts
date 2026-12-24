import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { InUse, lock } from "./lock.ts";

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "np-desktop-"))));
afterEach(() =>
  rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 200 }),
);
function engine() {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("desktop.ts", import.meta.url))],
    {
      env: {
        ...process.env,
        NULLPOINTER_HOME: dir,
        NULLPOINTER_VERSION: "9.9.9",
      },
    },
  );
  const lines: any[] = [];
  const waiting: { test: (l: any) => boolean; done: (l: any) => void }[] = [];
  createInterface({ input: child.stdout }).on("line", (text) => {
    const line = JSON.parse(text);
    lines.push(line);
    for (const w of waiting) if (w.test(line)) w.done(line);
  });
  const next = (test: (l: any) => boolean) =>
    new Promise<any>((done) => {
      const seen = lines.find(test);
      if (seen) done(seen);
      else waiting.push({ test, done });
    });
  let id = 0;
  return {
    next,
    ask: async (method: string, url: string, headers = {}, body?: unknown) => {
      const mine = ++id;
      const sent = body === undefined ? "" : JSON.stringify(body);
      child.stdin.write(
        JSON.stringify({
          ...{ id: mine, method, url, headers },
          body: Buffer.from(sent).toString("base64"),
        }) + "\n",
      );
      const r = await next((l) => l.id === mine);
      const text = Buffer.from(r.body, "base64").toString();
      return { status: r.status, json: text ? JSON.parse(text) : undefined };
    },
    close: () =>
      new Promise((done) => {
        child.once("exit", done);
        child.stdin.end();
      }),
  };
}
describe("desktop engine", () => {
  it("answers through the pipe, keeps the session rule and lets go of the profile", async () => {
    const e = engine();
    await e.next((l) => l.ready);
    const start = await e.ask("GET", "/api/session", {
      "x-nullpointer": "start",
    });
    expect(start.json).toMatchObject({ desktop: "9.9.9", service: false });
    expect((await e.ask("GET", "/api/archive")).status).toBe(403);
    const headers = {
      "x-nullpointer": start.json.session,
      "content-type": "application/json",
    };
    // Answers may arrive in any order, so each must find its own question.
    const all = await Promise.all(
      ["a", "b", "c"].map((about) =>
        e.ask("POST", "/api/settings", headers, { about }),
      ),
    );
    expect(all.map((r) => r.json.about)).toEqual(["a", "b", "c"]);
    expect(() => lock(dir)).toThrow(InUse);
    expect(await e.close()).toBe(0);
    lock(dir)();
  });
  it("says when the profile is in use", async () => {
    const release = lock(dir);
    const e = engine();
    expect((await e.next((l) => l.failed)).failed).toBe("in-use");
    release();
  });
});
it("gives every part of the desktop app the same version", () => {
  const read = (name: string) =>
    readFileSync(new URL("../" + name, import.meta.url), "utf8");
  const { version } = JSON.parse(read("src-tauri/tauri.conf.json"));
  expect(read("src-tauri/Cargo.toml")).toContain(`\nversion = "${version}"`);
  expect(read("src-tauri/Cargo.lock").replaceAll("\r", "")).toContain(
    `name = "nullpointer"\nversion = "${version}"`,
  );
  // A release writes a new version into the files listed here.
  for (const name of ["Cargo.toml", "tauri.conf.json"])
    expect(read("changelogmanager.toml")).toContain("src-tauri/" + name);
});
