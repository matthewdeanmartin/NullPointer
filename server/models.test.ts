import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import { blank, type Draft, type Profile } from "../contracts/index.ts";

// Never the real credential store of whoever runs the tests.
let key: string | undefined;
vi.mock("@napi-rs/keyring", () => ({
  AsyncEntry: class {
    getPassword = async () => key;
    setPassword = async (value: string) => void (key = value);
    deletePassword = async () => void (key = undefined);
  },
}));
const realFetch = globalThis.fetch;
let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "np-models-"));
  key = "sk-test";
});
afterEach(async () => {
  vi.stubGlobal("fetch", realFetch);
  await ctx.app.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
function add(d: Partial<Draft> = {}) {
  const q = randomUUID();
  ctx.s.tx(() => {
    ctx.s.create(q, { ...blank, pointer: "P", title: "Why?", ...d });
    ctx.s.snapshot(q, 1);
  });
  return q;
}
async function send(url: string, payload?: object, status = 200) {
  const res = await ctx.app.inject({
    method: payload ? "POST" : "GET",
    url: "/api/" + url,
    headers: { host: ctx.host, "x-nullpointer": ctx.session },
    payload,
  });
  expect(res.statusCode).toBe(status);
  return res.json();
}
function voice(p: Partial<Profile>) {
  const { id, name, provider, model, route, effort } = {
    ...{ id: randomUUID(), name: "Pat", model: "test", route: "", effort: "" },
    ...p,
  };
  ctx.s.run(
    "INSERT INTO profiles VALUES(?,?,?,?,?,'',?)",
    ...[id, name, provider!, model, route, effort],
  );
  return id;
}
/** Waits for the newest run on a question to end. */
async function ended(q: string) {
  return vi.waitFor(
    () => {
      const [run] = ctx.s.thread(q).runs;
      expect(run?.state).not.toBe("running");
      return run!;
    },
    { timeout: 15_000 },
  );
}

describe("models reached over the network", () => {
  type Reply = { status?: number; body?: unknown };
  let calls: { url: string; headers: any; body: any }[];
  /** Plays the provider: one reply per call, and the last one repeats. */
  function provider(...replies: (Reply | Error)[]) {
    calls = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const reply = replies[Math.min(calls.length, replies.length - 1)]!;
      const { headers } = init;
      calls.push({ url, headers, body: JSON.parse(init.body as string) });
      init.signal?.throwIfAborted();
      if (reply instanceof Error) throw reply;
      return new Response(JSON.stringify(reply.body ?? {}), {
        status: reply.status ?? 200,
      });
    });
  }
  const says = (content: string, usage: object = {}) => ({
    body: { choices: [{ message: { role: "assistant", content } }], usage },
  });
  const uses = (name: string, input: unknown, usage: object = {}) => ({
    body: {
      choices: [
        {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                ...{ id: "call-" + name, type: "function" },
                function: {
                  name,
                  arguments:
                    typeof input === "string" ? input : JSON.stringify(input),
                },
              },
            ],
          },
        },
      ],
      usage,
    },
  });
  beforeEach(async () => {
    ctx = await api(dir, 4317, { serve: false });
  });
  const router = (p: Partial<Profile> = {}) =>
    voice({ provider: "openrouter", model: "openai/gpt-x", ...p });

  it("lets an OpenRouter model read, answer and stop, and adds up the cost", async () => {
    const used = (cost: number) => ({
      ...{ prompt_tokens: 10, completion_tokens: 2, cost },
    });
    provider(
      uses("read_thread", {}, used(0.5)),
      uses("post_answer", { text: "Because." }, used(0.25)),
      says("done", used(0.25)),
    );
    const who = router({ route: "openai", effort: "high" });
    const q = add();
    await send(`q/${q}/turn`, { who });
    const run = await ended(q);
    expect(run).toMatchObject({ state: "done", error: null });
    expect(JSON.parse(run.usage!)).toEqual({
      ...{ prompt_tokens: 30, completion_tokens: 6, cost: 1, calls: 3 },
    });
    expect(ctx.s.thread(q).posts[0]).toMatchObject({
      ...{ type: "answer", body: "Because.", bot: who },
    });
    const [first, second] = calls;
    expect(first).toMatchObject({
      url: "https://openrouter.ai/api/v1/chat/completions",
      headers: { authorization: "Bearer sk-test" },
      body: {
        ...{ model: "openai/gpt-x", max_tokens: 8000 },
        reasoning: { effort: "high" },
        // A chosen host is never swapped for another one.
        provider: { only: ["openai"], allow_fallbacks: false },
      },
    });
    const offered = first!.body.tools.map((t: any) => t.function.name);
    expect(offered).toContain("post_answer");
    expect(offered).not.toContain("vote_close");
    expect(second!.body.messages.at(-1)).toMatchObject({
      ...{ role: "tool", tool_call_id: "call-read_thread" },
      content: expect.stringContaining('"title":"Why?"'),
    });
  });
  it("speaks Ollama's dialect and stays on this computer", async () => {
    const call = (name: string, input: object) => ({
      body: {
        message: { tool_calls: [{ function: { name, arguments: input } }] },
        ...{ prompt_eval_count: 7, eval_count: 3 },
      },
    });
    provider(call("post_comment", { text: "Which?" }), {
      body: { message: { content: "done" } },
    });
    const q = add();
    await send(`q/${q}/turn`, { who: voice({ provider: "ollama" }) });
    const run = await ended(q);
    expect(JSON.parse(run.usage!)).toMatchObject({ prompt_tokens: 7 });
    expect(calls[0]).toMatchObject({
      url: "http://127.0.0.1:11434/api/chat",
      body: { stream: false },
    });
    expect(calls[0]!.headers).not.toHaveProperty("authorization");
    expect(calls[1]!.body.messages.at(-1)).toMatchObject({
      ...{ role: "tool", tool_name: "post_comment" },
    });
  });
  it("reminds a model once when it writes where nobody looks", async () => {
    const text = "The answer is that lists are searched one item at a time.";
    provider(says(text), uses("post_answer", { text }), says("done"));
    const who = router();
    const q = add();
    await send(`q/${q}/turn`, { who });
    await ended(q);
    expect(calls[1]!.body.messages.at(-1).content).toContain(text);
    expect(ctx.s.thread(q).posts).toHaveLength(1);
    // One reminder. After that, silence is taken as the answer.
    provider(says(text));
    await send(`q/${q}/turn`, { who });
    await ended(q);
    expect(calls).toHaveLength(2);
    provider(says("done"));
    await send(`q/${q}/turn`, { who });
    await ended(q);
    expect(calls).toHaveLength(1);
  });
  it("lets a model recover from its own bad calls, but not go on forever", async () => {
    provider(
      uses("post_answer", "{not json"),
      uses("delete_everything", {}),
      uses("post_answer", { text: "Fixed" }),
      says("done"),
    );
    const who = router();
    const q = add();
    await send(`q/${q}/turn`, { who });
    await ended(q);
    const told = (i: number) => calls[i]!.body.messages.at(-1).content;
    expect(told(1)).toContain("Check the input");
    expect(told(2)).toBe("No such tool.");
    expect(ctx.s.thread(q).posts).toHaveLength(1);
    provider(uses("read_thread", {}));
    await send(`q/${q}/turn`, { who });
    expect((await ended(q)).state).toBe("done");
    expect(calls).toHaveLength(12);
  });
  it("explains each failure without repeating what the provider said", async () => {
    const body = { error: "SECRET_SENTINEL" };
    const q = add();
    const fails = async (reply: Reply | Error, who: string) => {
      provider(reply);
      await send(`q/${q}/turn`, { who });
      const run = await ended(q);
      expect(run.state).toBe("failed");
      expect(JSON.stringify(run)).not.toContain("SECRET_SENTINEL");
      return run.error;
    };
    const who = router();
    const errors: [number, RegExp][] = [
      ...([[401, /key was rejected/]] as [number, RegExp][]),
      ...([[402, /no credit/]] as [number, RegExp][]),
      ...([[404, /not found/]] as [number, RegExp][]),
      ...([[429, /rate limiting/]] as [number, RegExp][]),
      ...([[500, /error \(500\)/]] as [number, RegExp][]),
    ];
    for (const [status, reason] of errors)
      expect(await fails({ status, body }, who)).toMatch(reason);
    expect(await fails({ body: {} }, who)).toMatch(/empty reply/);
    expect(await fails(Error("SECRET_SENTINEL"), who)).toBe(
      "Could not reach the provider.",
    );
    const local = voice({ provider: "ollama", name: "Local" });
    expect(await fails({ status: 400, body }, local)).toMatch(/tools/);
    key = undefined;
    expect(await fails({}, who)).toMatch(/Save an OpenRouter API key/);
    expect(calls).toHaveLength(0);
  });
  it("stops a model when asked, and runs nothing it says afterwards", async () => {
    const q = add();
    let release = () => {};
    vi.stubGlobal(
      "fetch",
      (_: string, { signal }: RequestInit) =>
        new Promise((done, fail) => {
          release = () => {
            done(
              new Response(
                JSON.stringify(uses("post_answer", { text: "Late" }).body),
              ),
            );
          };
          signal!.addEventListener("abort", () => {
            fail(Error("aborted"));
          });
        }),
    );
    const { runs } = await send(`q/${q}/turn`, { who: router() });
    await send("cancel", { key: runs[0].key });
    release();
    expect((await ended(q)).state).toBe("cancelled");
    expect(ctx.s.thread(q).posts).toEqual([]);
  });
  it("judges answers over the network and keeps only a valid verdict", async () => {
    const q = add();
    const [a, b] = ["One", "Two"].map((text) =>
      ctx.s.tx(() => ctx.s.post(q, 1, "answer", text)),
    );
    const judge = async (
      name: "openrouter" | "ollama",
      model: string,
      reply: Reply,
    ) => {
      provider(reply);
      const spec = {
        ...{ version: 1, key: randomUUID(), purpose: "judge" },
        ...{ provider: name, model, route: "", candidates: [a, b] },
      };
      const seen = await send(`q/${q}/preview`, spec);
      await send(`q/${q}/run`, { spec: seen.spec, digest: seen.digest });
      return ended(q);
    };
    const verdict = (choice: number) =>
      JSON.stringify({ choice, scores: [9, 2], rationale: "Clear" });
    const good = await judge("openrouter", "openai/x", says(verdict(1)));
    expect(good.state).toBe("done");
    expect(calls[0]!.body.messages[1].content).toContain("One");
    const wrong = await judge("openrouter", "openai/x", says(verdict(7)));
    expect(wrong.state).toBe("failed");
    const local = await judge("ollama", "small", {
      body: { message: { content: "```json\n" + verdict(2) + "\n```" } },
    });
    expect(local.state).toBe("done");
    expect((await judge("ollama", "small", { status: 500 })).error).toMatch(
      /500/,
    );
  });
  it("lists models and keeps the key out of every reply", async () => {
    const pages: Record<string, unknown> = {
      "https://openrouter.ai/api/v1/models": {
        data: [{ id: "a/b", pricing: { prompt: "1", completion: "2" } }],
      },
      "http://127.0.0.1:11434/api/tags": { models: [{ name: "small" }] },
    };
    vi.stubGlobal(
      "fetch",
      async (url: string) => new Response(JSON.stringify(pages[url])),
    );
    expect(await send("models/openrouter")).toEqual([
      { id: "a/b", input: "1", output: "2" },
    ]);
    expect(await send("models/ollama")).toEqual([{ id: "small" }]);
    expect(await send("models/claude")).toContainEqual({ id: "sonnet" });
    expect(await send("key")).toEqual({ configured: true });
    expect(await send("key", { key: "" })).toEqual({ ok: true });
    expect(await send("key")).toEqual({ configured: false });
    await send("key", { key: "sk-new" });
    expect(key).toBe("sk-new");
  });
});

describe("practice", () => {
  beforeEach(async () => {
    ctx = await api(dir, 4317, { serve: false });
  });
  it("shows each part a voice can play", async () => {
    const say = (q: string, body: string) =>
      send(`q/${q}/action`, {
        ...{ action: "post", version: 1, type: "comment", parent: null, body },
      });
    const vague = add({ title: "It is broken" });
    await send(`q/${vague}/moderate`, {});
    await ended(vague);
    expect(ctx.s.get(vague).status).toBe("revise");
    await say(vague, "KeyError: id");
    await ended(vague);
    expect(ctx.s.thread(vague).suggestions[0]!.content).toEqual({
      body: "KeyError: id",
    });
    const clear = add({ title: "Why is the sky blue?" });
    await send(`q/${clear}/moderate`, {});
    await ended(clear);
    expect(ctx.s.thread(clear).voters).toEqual(["Practice"]);
    await send(`q/${clear}/turn`, { who: "practice" });
    await ended(clear);
    // The same words twice are refused, and the reason is the real one.
    await send(`q/${clear}/turn`, { who: "practice" });
    expect((await ended(clear)).error).toBe("You already posted exactly this.");
    await say(clear, "@Practice and at dusk?");
    await ended(clear);
    expect(ctx.s.thread(clear).posts.at(-1)!.body).toContain("at dusk?");
  });
});

describe("installed apps", () => {
  /**
   * Stands in for a vendor's program. It gets the real command line, and
   * reaches the real tools with the address and token it was given.
   */
  function install(name: "claude" | "codex", body: string) {
    const folder = join(dir, "bin");
    const script = `
const fs = require("fs");
const args = process.argv.slice(2);
const after = (flag) => args[args.indexOf(flag) + 1];
const input = () => fs.readFileSync(0, "utf8");
const tool = async (url, token, name, input = {}) => {
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } }),
  });
  return (await res.json()).result;
};
const claude = async (name, input) => {
  const { url, headers } = JSON.parse(fs.readFileSync(after("--mcp-config"), "utf8")).mcpServers.nullpointer;
  return tool(url, headers.Authorization.slice(7), name, input);
};
const codex = async (name, input) => {
  const url = JSON.parse(args.find((a) => a.startsWith("mcp_servers.nullpointer.url=")).split("=").slice(1).join("="));
  return tool(url, process.env.NULLPOINTER_TURN, name, input);
};
(async () => { ${body} })();`;
    if (process.platform === "win32") {
      const entry = join(
        ...[folder, "node_modules"],
        name === "claude"
          ? "@anthropic-ai/claude-code/cli.js"
          : "@openai/codex/bin/codex.js",
      );
      mkdirSync(join(entry, ".."), { recursive: true });
      writeFileSync(entry, script);
      writeFileSync(join(folder, name + ".cmd"), "");
      return join(folder, name + ".cmd");
    }
    mkdirSync(folder, { recursive: true });
    const path = join(folder, name);
    writeFileSync(path, "#!/usr/bin/env node\n" + script);
    chmodSync(path, 0o755);
    return path;
  }
  async function open() {
    const port = await new Promise<number>((done) => {
      const probe = createServer().listen(0, "127.0.0.1", () => {
        const { port } = probe.address() as { port: number };
        probe.close(() => {
          done(port);
        });
      });
    });
    ctx = await api(dir, port, { serve: false });
    await ctx.app.listen({ host: "127.0.0.1", port });
  }
  const use = async (name: "claude" | "codex", body: string) => {
    await send("settings", { paths: { [name]: install(name, body) } });
    ctx.s.run("UPDATE profiles SET model='test' WHERE id=?", name);
  };
  const claudeSays = (result: string) =>
    `console.log(JSON.stringify({ result: ${JSON.stringify(result)}, usage: { input_tokens: 4, output_tokens: 1 } }));`;
  beforeEach(open);

  it("gives Claude Code the site's tools and nothing it did not need", async () => {
    await use(
      "claude",
      `const opening = input();
       const thread = JSON.parse((await claude("read_thread")).content[0].text);
       await claude("post_answer", { text: JSON.stringify({
         opening, title: thread.title, cwd: fs.readdirSync("."),
         system: fs.readFileSync(after("--system-prompt-file"), "utf8").length > 500,
         nested: process.env.CLAUDECODE ?? null, tools: after("--tools"),
       }) });
       ${claudeSays("done")}`,
    );
    vi.stubEnv("CLAUDECODE", "1");
    const q = add({ title: "Hello" });
    await send(`q/${q}/turn`, { who: "claude" });
    const run = await ended(q);
    expect(run).toMatchObject({ state: "done", error: null });
    expect(JSON.parse(run.usage!)).toEqual({
      ...{ prompt_tokens: 4, completion_tokens: 1 },
    });
    expect(JSON.parse(ctx.s.thread(q).posts[0]!.body)).toEqual({
      ...{ opening: expect.stringContaining('"Hello"'), title: "Hello" },
      // An empty folder, a full set of instructions, and no nesting.
      ...{ cwd: [], system: true, nested: null, tools: "" },
    });
    vi.unstubAllEnvs();
  });
  it("runs Codex the same way, with the token kept off the command line", async () => {
    await use(
      "codex",
      `input();
       const leaked = args.join(" ").includes(process.env.NULLPOINTER_TURN);
       await codex("post_comment", { text: "leaked: " + leaked });
       console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "done" } }));
       console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 9, output_tokens: 2 } }));`,
    );
    const q = add();
    await send(`q/${q}/turn`, { who: "codex" });
    expect((await ended(q)).state).toBe("done");
    expect(ctx.s.thread(q).posts[0]!.body).toBe("leaked: false");
  });
  it("asks again once when the app wrote its answer instead of posting it", async () => {
    const text = "Use a set, because a list is searched from the start.";
    await use(
      "claude",
      `const opening = input();
       if (opening.includes("without posting it"))
         await claude("post_answer", { text: ${JSON.stringify(text)} });
       else await claude("read_thread");
       ${claudeSays(text)}`,
    );
    const q = add();
    await send(`q/${q}/turn`, { who: "claude" });
    const run = await ended(q);
    expect(ctx.s.thread(q).posts.map((p) => p.body)).toEqual([text]);
    // Both rounds count.
    expect(JSON.parse(run.usage!)).toMatchObject({ prompt_tokens: 8 });
  });
  it("does not ask again when the app posted and then talked", async () => {
    const text = "I have posted my answer above. Let me know how it goes!";
    await use(
      "claude",
      `input();
       await claude("post_answer", { text: "Use a set." });
       ${claudeSays(text)}`,
    );
    const q = add();
    await send(`q/${q}/turn`, { who: "claude" });
    const run = await ended(q);
    expect(run.state).toBe("done");
    expect(JSON.parse(run.usage!)).toMatchObject({ prompt_tokens: 4 });
  });
  it("reports an app that fails, says nothing useful or is missing", async () => {
    const q = add();
    const fails = async () => {
      await send(`q/${q}/turn`, { who: "claude" });
      return (await ended(q)).error;
    };
    await use("claude", claudeSays("done"));
    expect(await fails()).toMatch(/did not use the site's tools/);
    await use(
      "claude",
      `console.error("Not logged in SECRET_SENTINEL"); process.exit(1);`,
    );
    expect(await fails()).toBe("Sign in to the installed app again.");
    rmSync(join(dir, "bin"), { recursive: true });
    expect(await fails()).toBe("The installed app was not found.");
  });
  it("ends the program when the turn is stopped", async () => {
    const mark = join(dir, "alive");
    await use(
      "claude",
      `const beat = () => fs.writeFileSync(${JSON.stringify(mark)}, String(Date.now()));
       beat(); setInterval(beat, 20);`,
    );
    const q = add();
    const { runs } = await send(`q/${q}/turn`, { who: "claude" });
    const { existsSync, readFileSync } = await import("node:fs");
    await vi.waitFor(
      () => {
        expect(existsSync(mark)).toBe(true);
      },
      { timeout: 15_000 },
    );
    await send("cancel", { key: runs[0].key });
    expect((await ended(q)).state).toBe("cancelled");
    await new Promise((r) => setTimeout(r, 300));
    const last = readFileSync(mark, "utf8");
    await new Promise((r) => setTimeout(r, 200));
    expect(readFileSync(mark, "utf8")).toBe(last);
  });
  it("shows what is installed without account details", async () => {
    await use(
      "claude",
      `if (args[0] === "--version") console.log("2.3.4 (Claude Code)");
       else console.log(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", email: "me@example.test" }));`,
    );
    await use(
      "codex",
      `if (args[0] === "--version") console.log("codex 1.2.3");
       else if (args[0] === "debug") console.log(JSON.stringify({ models: [{ slug: "gpt", visibility: "list" }, { slug: "old", visibility: "hide" }] }));
       else { console.error("Not logged in"); process.exit(1); }`,
    );
    const { apps } = await send("cli");
    expect(apps).toMatchObject([
      { id: "claude", version: "2.3.4", auth: "ready" },
      { id: "codex", version: "1.2.3", auth: "signed-out" },
    ]);
    expect(JSON.stringify(apps)).not.toContain("example.test");
    expect(await send("models/codex")).toEqual([{ id: "gpt" }]);
  });
  it("starts one sign-in at a time and notices how it ended", async () => {
    await use("codex", `if (args[0] !== "login") process.exit(1);`);
    const login = { id: "codex", method: "subscription" };
    const over = (ok: boolean) =>
      vi.waitFor(
        async () => {
          expect(await send("cli/login")).toEqual({
            last: { name: "codex", ok },
          });
        },
        { timeout: 15_000 },
      );
    expect((await send("cli/login", login)).running).toBe("codex");
    await send("cli/login", login, 409);
    await over(true);
    await send("cli/login", { id: "codex", method: "api" }, 400);
    await use("codex", `setInterval(() => {}, 1000);`);
    await send("cli/login", login);
    await send("cli/cancel", {});
    await over(false);
  });
});
