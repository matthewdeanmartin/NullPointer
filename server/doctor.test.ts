import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { api } from "./api.ts";
import {
  examine,
  homeless,
  newer,
  outdated,
  strangers,
  type Patient,
} from "./doctor.ts";
import { report, worst, type Check } from "../contracts/doctor.ts";
import { blank } from "../contracts/index.ts";

let key: string | null = null;
let locked = false;
vi.mock("@napi-rs/keyring", () => ({
  AsyncEntry: class {
    async getPassword() {
      if (locked) throw Error("no keyring");
      return key;
    }
  },
}));
let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-doctor-test-"));
  ctx = await api(dir, 4317, { serve: false, offline: true });
  key = null;
  locked = false;
  // No test may reach a service, not even on this computer.
  vi.stubGlobal("fetch", async () => {
    throw Error("offline");
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await ctx.app.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
const ask = async (more: Partial<Patient> = {}) => {
  const { checks } = await examine({
    ...{ dir, db: ctx.s.db, started: Date.now() + 60_000 },
    ...more,
  });
  return Object.fromEntries(checks.map((c) => [c.id, c])) as Record<
    string,
    Check
  >;
};
const seen = (c: Check | undefined) => [c?.light, c?.say];
const use = (id: string, model = "m") => {
  ctx.s.run("UPDATE profiles SET model=? WHERE id=?", model, id);
  ctx.s.put("answering", JSON.stringify([id]));
};
const post = () => {
  const q = crypto.randomUUID();
  ctx.s.tx(() => {
    ctx.s.create(q, { ...blank, pointer: "P", title: "PRIVATE_TITLE" });
    ctx.s.snapshot(q, 1);
  });
  return q;
};

it("finds nothing broken in a new install, and says that nobody answers", async () => {
  const checks = await ask();
  expect(Object.values(checks).filter((c) => c.light === "red")).toEqual([]);
  expect(seen(checks["database"])).toEqual(["green", "ok"]);
  expect(seen(checks["answers"])).toEqual(["yellow", "answers-nobody"]);
  // Things that nobody chose are not problems.
  for (const id of ["openrouter", "ollama", "hub", "limits"])
    expect([id, checks[id]?.light]).toEqual([id, "gray"]);
  ctx.s.put("testing", "1");
  expect(seen((await ask())["answers"])).toEqual(["yellow", "testing"]);
});
it("says what a chosen voice is missing", async () => {
  use("openrouter");
  expect(seen((await ask())["openrouter"])).toEqual(["red", "key-missing"]);
  locked = true;
  expect(seen((await ask())["keys"])).toEqual(["red", "keys-closed"]);
  locked = false;
  key = "sk-or-SECRET";
  expect(seen((await ask())["openrouter"])).toEqual(["gray", "key-saved"]);
  use("ollama", "llama3");
  expect(seen((await ask())["ollama"])).toEqual(["red", "ollama-away"]);
  vi.stubGlobal("fetch", async () =>
    Response.json({ models: [{ name: "other:latest" }] }),
  );
  expect((await ask())["ollama"]).toMatchObject({
    ...{ light: "red", say: "ollama-model", command: "ollama pull llama3" },
  });
  vi.stubGlobal("fetch", async () =>
    Response.json({ models: [{ name: "llama3:latest" }] }),
  );
  expect(seen((await ask())["ollama"])).toEqual(["green", "ok"]);
  use("claude");
  ctx.s.put("path.claude", join(dir, "gone"));
  expect(seen((await ask())["claude"])).toEqual(["red", "app-missing"]);
});
it("tells an old app, a signed-out one and one that is fine apart", async () => {
  use("codex");
  const path = join(dir, "codex.js");
  const install = (flags: string, login: string) => {
    // What a real one says to the four questions it is asked.
    writeFileSync(
      path,
      `const a = process.argv.slice(2).join(" ");
       if (a === "--version") console.log("codex-cli 0.150.0");
       else if (a === "exec --help") console.log(${JSON.stringify(flags)});
       else if (a === "features list") console.log("");
       else if (a === "login status") console.log(${JSON.stringify(login)});`,
    );
    ctx.s.put("path.codex", path);
  };
  const all = [
    ...["--ephemeral --ignore-user-config --ignore-rules --json --disable"],
    "--skip-git-repo-check --color --output-schema --no-subagents",
  ].join(" ");
  install("--json", "Logged in using ChatGPT");
  const old = (await ask())["codex"]!;
  expect(seen(old)).toEqual(["red", "app-old"]);
  expect(old.facts).toContain("0.150.0");
  expect(old.facts).toContain("--ephemeral");
  install(all, "Not logged in");
  expect((await ask())["codex"]).toMatchObject({
    ...{ light: "red", say: "app-signed-out", command: "codex login" },
  });
  install(all, "What?");
  expect(seen((await ask())["codex"])).toEqual(["yellow", "app-unknown"]);
  install(all, "Logged in using ChatGPT");
  expect(seen((await ask())["codex"])).toEqual(["green", "ok"]);
  // The same app without a job is no problem, whatever its state.
  install("--json", "Not logged in");
  ctx.s.put("answering", "[]");
  expect(seen((await ask())["codex"])).toEqual(["gray", "app-unused"]);
});
it("reports the daily limit, the moderator and the last startup problem", async () => {
  const q = post();
  use("claude");
  ctx.s.put("moderation.voice", "claude");
  ctx.s.put("limits", JSON.stringify({ perQuestion: 20, perDay: 1 }));
  ctx.s.run(
    "INSERT INTO runs(key,q,version,purpose,spec,state) VALUES('r',?,1,'turn',?,'done')",
    ...[q, JSON.stringify({ role: "reviewer", persona: { id: "claude" } })],
  );
  writeFileSync(join(dir, "service.log"), "old line\nThe port is taken\n");
  const checks = await ask();
  expect(checks["limits"]).toMatchObject({
    ...{ light: "yellow", say: "limit-reached", facts: "1 / 1" },
  });
  expect(checks["moderates"]).toMatchObject({
    light: "green",
    facts: "Claude",
  });
  expect(checks["log"]).toMatchObject({
    ...{ say: "log-recent", facts: "The port is taken" },
  });
  // The desktop app brings its own programs and has no other computers.
  const desktop = await ask({ desktop: "0.1.0" });
  for (const id of ["packages", "build", "running", "hub"])
    expect(desktop[id]).toBeUndefined();
});
it("distinguishes a valid key from a host that does not run the model", async () => {
  use("openrouter", "openai/gpt-5-nano");
  key = "sk-or-SECRET";
  ctx.s.run("UPDATE profiles SET route='openai' WHERE id='openrouter'");
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json({
      data:
        url ===
        "https://openrouter.ai/api/v1/models/openai/gpt-5-nano/endpoints"
          ? { endpoints: [{ tag: "azure" }] }
          : {},
    }),
  );
  const check = (await ask({ online: true }))["openrouter"];
  expect(seen(check)).toEqual(["yellow", "openrouter-host"]);
  expect(check?.facts).toBe("openai/gpt-5-nano · azure");
  ctx.s.run("UPDATE profiles SET route='azure' WHERE id='openrouter'");
  expect(seen((await ask({ online: true }))["openrouter"])).toEqual([
    "green",
    "ok",
  ]);
});
it("tries the key only when told to, and never repeats it", async () => {
  use("openrouter", "example/model");
  ctx.s.run("UPDATE profiles SET route='' WHERE id='openrouter'");
  key = "sk-or-SECRET";
  let status = 200;
  let data: object = {};
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    if (url.includes("11434")) throw Error("offline");
    return Response.json({ data }, { status });
  });
  await ask();
  expect(asked.join()).not.toContain("openrouter");
  const online = async () => seen((await ask({ online: true }))["openrouter"]);
  expect(await online()).toEqual(["green", "ok"]);
  data = { limit_remaining: 0 };
  expect(await online()).toEqual(["red", "key-empty"]);
  status = 401;
  expect(await online()).toEqual(["red", "key-refused"]);
  expect(JSON.stringify(await ask({ online: true }))).not.toContain("SECRET");
});
it("notices damage, a stale index, old backups and a failed turn", async () => {
  const q = post();
  expect(seen((await ask())["backup"])).toEqual(["yellow", "backup-none"]);
  const old = join(dir, "backup-x.sqlite");
  writeFileSync(old, "");
  expect(seen((await ask())["backup"])).toEqual(["green", "ok"]);
  utimesSync(old, 1_700_000_000, 1_700_000_000);
  expect(seen((await ask())["backup"])).toEqual(["yellow", "backup-old"]);
  ctx.s.run("DELETE FROM search");
  expect(seen((await ask())["search"])).toEqual(["yellow", "search-off"]);
  use("claude");
  ctx.s.run(
    "INSERT INTO runs(key,q,version,purpose,spec,state,error) VALUES('r',?,1,'turn',?,'failed','It said no.')",
    ...[q, JSON.stringify({ persona: { id: "claude", name: "Claude" } })],
  );
  const { turns, ...rest } = await ask();
  expect(seen(turns)).toEqual(["yellow", "turns-failed"]);
  expect(turns!.facts).toContain("It said no.");
  // Nobody has to read their report before they share it.
  const text = report({
    ...{ at: "now", online: false },
    checks: Object.values({ turns, ...rest }) as Check[],
  });
  expect(text).not.toContain("PRIVATE_TITLE");
  expect(text).not.toContain(homedir());
  expect(text).toContain("[Look at this] Latest turns: The newest turn");
});
it("reads a database it cannot open for long, and does not change it", async () => {
  const other = mkdtempSync(join(tmpdir(), "np-doctor-old-"));
  try {
    const file = join(other, "archive.sqlite");
    const look = async () => {
      const { checks } = await examine({ dir: other });
      return checks.find((c) => c.id === "database")!;
    };
    expect(seen(await look())).toEqual(["gray", "folder-missing"]);
    const db = new DatabaseSync(file);
    db.exec("CREATE TABLE x(y); PRAGMA user_version=3");
    db.close();
    const before = readFileSync(file);
    expect(seen(await look())).toEqual(["gray", "database-older"]);
    expect(readFileSync(file).equals(before)).toBe(true);
    const newer = new DatabaseSync(file);
    newer.exec("PRAGMA user_version=999");
    newer.close();
    expect(seen(await look())).toEqual(["red", "database-newer"]);
    writeFileSync(file, "This is not a database, whatever its name says.");
    expect(seen(await look())).toEqual(["red", "database-broken"]);
  } finally {
    rmSync(other, { recursive: true, force: true, maxRetries: 5 });
  }
});
it("knows when the running copy is old and when the hub is down", async () => {
  expect(seen((await ask({ started: 1 }))["running"])).toEqual([
    ...["yellow", "running-old"],
  ]);
  writeFileSync(
    join(dir, "hub.json"),
    JSON.stringify({ network: "proxy", port: 1, shown: 443 }),
  );
  const hub = { url: "https://x/", address: "", announced: false };
  const down = await ask({ hub: { ...hub, problem: "No network." } });
  expect(down["hub"]).toMatchObject({ light: "red", facts: "No network." });
  const up = await ask({ hub: { ...hub, address: "x", problem: "" } });
  expect(seen(up["announced"])).toEqual(["yellow", "announced-not"]);
});
it("leaves the home folder out, however it is written", () => {
  const home = homedir();
  for (const path of [home, home.replaceAll("\\", "/")])
    expect(homeless(`at ${path}/x`, "~")).toBe("at ~/x");
  expect(homeless("/srv/data", "~", "/home/ada")).toBe("/srv/data");
});
it("looks for a newer version only when asked, and knows its limits", async () => {
  let reply = () => Response.json({ ahead_by: 0 });
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    if (!url.includes("api.github.com")) throw Error("offline");
    asked.push(url);
    return reply();
  });
  const update = async (more = {}) =>
    (await ask({ online: true, ...more }))["update"]!;
  expect(seen((await ask())["update"])).toEqual(["gray", "update-unasked"]);
  expect(asked).toEqual([]);
  expect(seen(await update())).toEqual(["green", "ok"]);
  // Only a commit goes along, and a public one at that.
  expect(asked[0]).toMatch(/\/compare\/[0-9a-f]{10}\.\.\.main$/);
  reply = () => Response.json({ ahead_by: 3 });
  expect(await update()).toMatchObject({
    ...{ light: "yellow", say: "update-behind" },
    command: expect.stringContaining("git pull"),
  });
  reply = () => new Response("{}", { status: 404 });
  expect(seen(await update())).toEqual(["gray", "update-own"]);
  expect(seen(await update({ desktop: "0.1.0" }))).toEqual(["green", "ok"]);
  reply = () => new Response("{}", { status: 403 });
  expect(seen(await update())).toEqual(["gray", "update-away"]);
  reply = () => Response.json({ tag_name: "v0.10.0" });
  expect(await update({ desktop: "0.9.0" })).toMatchObject({
    ...{ say: "update-release", facts: "0.9.0 → 0.10.0" },
  });
  expect(newer("1.0.0", "1.0.0")).toBe(false);
  expect(newer("0.9.9", "1.0.0")).toBe(false);
  expect(newer("latest", "1.0.0")).toBe(false);
});
it("compares packages and reads who has access", () => {
  const lock = (packages: object) => JSON.stringify({ packages });
  const wanted = lock({ "": {}, a: { version: "1" }, b: { version: "2" } });
  // One for another system is in the lockfile only.
  expect(outdated(wanted, lock({ a: { version: "1" } }))).toEqual([]);
  expect(outdated(wanted, lock({ b: { version: "1" } }))).toEqual(["b"]);
  expect(outdated(wanted, lock({ c: { version: "1" } }))).toEqual(["c"]);
  const me = "S-1-5-21-1-2-3-1001";
  const rules = `x\nD:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;;FA;;;${me})`;
  expect(strangers(rules, me)).toEqual([]);
  expect(strangers(rules + "(A;ID;FR;;;BU)(D;;FA;;;WD)", me)).toEqual(["BU"]);
  expect(worst([])).toBe("gray");
});
it("answers through the app and in a terminal", async () => {
  const res = await ctx.app.inject({
    url: "/api/doctor",
    headers: { host: ctx.host, "x-nullpointer": ctx.session },
  });
  expect(res.json().checks.length).toBeGreaterThan(20);
  const script = new URL("./doctor.mjs", import.meta.url);
  // A port that nothing listens on, so it looks at the folder by itself.
  const out = spawnSync(
    process.execPath,
    [script.pathname.replace(/^\/(\w:)/, "$1"), "--report"],
    {
      encoding: "utf8",
      env: { ...process.env, PORT: "4", NULLPOINTER_HOME: dir },
    },
  );
  expect(out.stderr).toBe("");
  expect(out.stdout).toContain("NullPointer doctor");
  expect(out.stdout).toContain("Database: Fine.");
});
