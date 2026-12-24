import { afterEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import { command, parseStatus, readOutput, validPath } from "./cli.ts";
import { defaults, member, rubricVersion } from "./prompts.ts";
import { parseReply, validModel } from "./provider.ts";
import { store } from "./store.ts";

const dirs: string[] = [];
const directory = () => {
  const dir = mkdtempSync(join(tmpdir(), "np-cli-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
const sql = (name: string) =>
  readFileSync(new URL("./" + name, import.meta.url), "utf8");

it("upgrades an existing profile without losing users or the active choice", () => {
  const dir = directory();
  const db = new DatabaseSync(join(dir, "archive.sqlite"));
  db.exec(sql("001.sql"));
  db.exec(sql("002.sql"));
  const pat = randomUUID();
  db.prepare("INSERT INTO profiles VALUES(?,?,?,?,?,?)").run(
    pat,
    "claude",
    "ollama",
    "local",
    "",
    "Card",
  );
  db.exec("UPDATE preferences SET active='" + pat + "',inbox_read=7");
  db.close();
  const s = store(dir);
  try {
    expect(s.one("SELECT * FROM preferences")).toMatchObject({
      active: pat,
      inbox_read: 7,
    });
    expect(s.one("SELECT * FROM profiles WHERE id='openrouter'")).toMatchObject(
      { model: "openai/gpt-6-luna", route: "openai" },
    );
    // One voice did everything then, so it is the one that answers now.
    expect(s.answering()).toEqual([pat]);
    // Someone already used the name, so the built-in entry takes another.
    expect(s.one("SELECT name FROM profiles WHERE id='claude'")!.name).toBe(
      "Claude (installed app)",
    );
    expect(s.all("PRAGMA foreign_key_check")).toEqual([]);
    expect(() => s.run("UPDATE preferences SET active='missing'")).toThrow();
  } finally {
    s.db.close();
  }
});
it("keeps account details out of the reported status", () => {
  const out = JSON.stringify({
    loggedIn: true,
    authMethod: "claude.ai",
    email: "person@example.test",
    orgName: "Example Org",
  });
  const claude = parseStatus("claude", { code: 0, out, err: "" });
  expect(claude).toEqual({ auth: "ready", method: "Claude subscription" });
  const key = "Logged in using an API key - sk-proj-***ABCDE";
  expect(parseStatus("codex", { code: 0, out: "", err: key })).toEqual({
    auth: "ready",
    method: "API billing",
  });
  expect(
    parseStatus("codex", { code: 1, out: "", err: "Not logged in" }).auth,
  ).toBe("signed-out");
});
it("always starts the installed apps without tools, sessions or project files", () => {
  const claude = command("claude", "sonnet");
  expect(claude[claude.indexOf("--tools") + 1]).toBe("");
  expect(claude[claude.indexOf("--setting-sources") + 1]).toBe("");
  expect(claude).toEqual(
    expect.arrayContaining(["--strict-mcp-config", "--no-session-persistence"]),
  );
  const codex = command("codex", "gpt-6-luna");
  expect(codex[codex.indexOf("-s") + 1]).toBe("read-only");
  for (const f of ["shell_tool", "unified_exec", "apps", "code_mode_host"])
    expect(codex[codex.indexOf(f) - 1]).toBe("--disable");
  expect(codex).toEqual(
    expect.arrayContaining(["--ephemeral", "--ignore-user-config"]),
  );
  for (const args of [claude, codex])
    expect(args.join(" ")).not.toMatch(
      /dangerously|bypass|--bare|mcp__|mcp_servers/,
    );
  const url = "http://127.0.0.1:1/mcp";
  const visitor = command("claude", "sonnet", "high", url);
  expect(visitor[visitor.indexOf("--tools") + 1]).toBe("");
  expect(visitor[visitor.indexOf("--allowedTools") + 1]).toBe(
    "mcp__nullpointer",
  );
  expect(visitor[visitor.indexOf("--effort") + 1]).toBe("high");
  const guest = command("codex", "gpt-6-luna", "", url);
  expect(guest[guest.indexOf("-s") + 1]).toBe("read-only");
  for (const f of ["shell_tool", "unified_exec", "apps", "hooks"])
    expect(guest[guest.indexOf(f) - 1]).toBe("--disable");
  for (const model of ["--settings=x", "a b", ""])
    expect(validModel({ provider: "claude", model, route: "" })).toBe(false);
});
it("reads replies and reports failures without raw output", () => {
  const ok = {
    result: '{"a":1}',
    usage: { input_tokens: 2, output_tokens: 3 },
  };
  expect(
    readOutput("claude", { code: 0, out: JSON.stringify(ok), err: "" }),
  ).toEqual({
    text: '{"a":1}',
    usage: { prompt_tokens: 2, completion_tokens: 3 },
  });
  const lines = [
    { type: "item.completed", item: { type: "error", message: "warning" } },
    { type: "item.completed", item: { type: "agent_message", text: "{}" } },
    { type: "turn.completed", usage: { input_tokens: 5, output_tokens: 6 } },
  ];
  const out = lines.map((l) => JSON.stringify(l)).join("\n");
  expect(readOutput("codex", { code: 0, out, err: "" }).text).toBe("{}");
  expect(() =>
    readOutput("codex", { code: 1, out: "", err: "401 SECRET_SENTINEL" }),
  ).toThrow("Sign in to the installed app again.");
  // Its help goes on to mention limits and models, which is not the reason.
  expect(() =>
    readOutput("codex", {
      ...{ code: 2, out: "" },
      err: "error: unexpected argument '--no-subagents' found\n  --model  --rate-limit",
    }),
  ).toThrow("too old");
  expect(parseReply('```json\n{"b":2}\n```')).toEqual({ b: 2 });
  expect(parseReply('Here: {"b":"x {y}\n\\"z\\""} Done')).toEqual({
    b: 'x {y}\n"z"',
  });
  expect(() => parseReply("Sure! Here you go")).toThrow("expected format");
});
it("saves prompts, uses them and marks verdicts from an edited rubric", async () => {
  const dir = directory();
  const { app, s, session, host } = await api(dir, 4317, { serve: false });
  const send = (url: string, payload: object) =>
    app.inject({
      method: "POST",
      url: "/api/" + url,
      headers: { host, "x-nullpointer": session },
      payload,
    });
  try {
    expect(member(s)).toContain(defaults.boundaries);
    const saved = await send("settings", {
      prompts: { review: "Be picky.", judge: "Be fair." },
      about: "I run Debian",
    });
    expect(saved.json()).toMatchObject({ about: "I run Debian" });
    expect(member(s, "Pirate")).toContain("Be picky.");
    expect(member(s, "Pirate")).toContain("Pirate");
    // The steps that make the site work stay, whatever the prompts say.
    expect(member(s)).toContain("Use read_thread");
    expect(rubricVersion(s)).toMatch(/^custom-/);
    await send("settings", { prompts: { judge: "" } });
    expect(rubricVersion(s)).toBe("quality-3");

    const other = join(dir, "not-claude.exe");
    writeFileSync(other, "");
    expect(validPath("claude", other)).toBe(false);
    expect(
      (await send("settings", { paths: { claude: other } })).statusCode,
    ).toBe(400);
    expect(
      (await send("settings", { autodetect: false })).json().autodetect,
    ).toBe(false);
  } finally {
    await app.close();
  }
});
