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
import type { Reason } from "./turn.ts";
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
  const says = (content: string | object, usage: object = {}) => ({
    body: {
      choices: [
        {
          message: {
            role: "assistant",
            content:
              typeof content === "string" ? content : JSON.stringify(content),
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
  const told = (i: number): string => calls[i]!.body.messages.at(-1).content;
  const did = (run: { result: string | null }) =>
    JSON.parse(run.result!).calls.map((c: any) => c.tool);

  it("leads an OpenRouter model step by step, and adds up the cost", async () => {
    const used = { prompt_tokens: 10, completion_tokens: 2, cost: 0.5 };
    provider(says({ do: "answer", on: null }, used), says("Because.", used));
    const who = router({ route: "openai", effort: "high" });
    add({ title: "Why is the sky blue at noon?" });
    const q = add({ title: "Why is the sky blue?", body: "At noon" });
    await send(`q/${q}/turn`, { who });
    const run = await ended(q);
    expect(run).toMatchObject({ state: "done", error: null });
    expect(JSON.parse(run.usage!)).toEqual({
      ...{ prompt_tokens: 20, completion_tokens: 4, cost: 1, calls: 2 },
    });
    expect(ctx.s.thread(q).posts[0]).toMatchObject({
      ...{ type: "answer", body: "Because.", bot: who },
    });
    expect(did(run)).toEqual(["read_thread", "look_around", "post_answer"]);
    const [first, second] = calls;
    expect(first).toMatchObject({
      url: "https://openrouter.ai/api/v1/chat/completions",
      headers: { authorization: "Bearer sk-test" },
      body: {
        ...{ model: "openai/gpt-x", max_tokens: 8000 },
        ...{ response_format: { type: "json_object" } },
        reasoning: { effort: "high" },
        // A chosen host is never swapped for another one.
        provider: { only: ["openai"], allow_fallbacks: false },
      },
    });
    // It gets the thread and what is similar, and no tools to choose from.
    expect(first!.body).not.toHaveProperty("tools");
    expect(told(0)).toContain('"details": "At noon"');
    expect(told(0)).toContain("Why is the sky blue at noon?");
    expect(second!.body).not.toHaveProperty("response_format");
    // Short instructions, unless the author wrote their own.
    const system = () => calls[0]!.body.messages[0].content;
    expect(system().length).toBeLessThan(1600);
    await send("settings", { prompts: { answer: "Rhyme, always." } });
    provider(says({ do: "nothing" }));
    await send(`q/${q}/turn`, { who });
    await ended(q);
    expect(system()).toContain("Rhyme, always.");
    expect(calls).toHaveLength(1);
  });
  it("speaks Ollama's dialect and stays on this computer", async () => {
    const reply = (content: string) => ({
      body: { message: { content }, prompt_eval_count: 7, eval_count: 3 },
    });
    provider(reply('{"do":"ask"}'), reply("Which one?"));
    const q = add();
    await send(`q/${q}/turn`, { who: voice({ provider: "ollama" }) });
    const run = await ended(q);
    expect(JSON.parse(run.usage!)).toMatchObject({ prompt_tokens: 14 });
    expect(calls[0]).toMatchObject({
      url: "http://127.0.0.1:11434/api/chat",
      body: { stream: false, format: "json" },
    });
    expect(calls[0]!.headers).not.toHaveProperty("authorization");
    expect(ctx.s.get(q).status).toBe("revise");
  });
  it("shows a model what its own example does, when it fails", async () => {
    const broken = "Try:\n\n```js\nconsole.log(tottal)\n```";
    const fixed = broken.replace("tottal", "1 + 1");
    provider(says({ do: "answer" }), says(broken), says(fixed));
    const q = add();
    await send(`q/${q}/turn`, { who: router() });
    const run = await ended(q);
    expect(told(2)).toContain("'tottal' is not defined");
    expect(ctx.s.thread(q).posts.map((p) => p.body)).toEqual([fixed]);
    expect(did(run)).toContain("try_js");
    // An example that works costs nothing extra.
    provider(says({ do: "answer" }), says(fixed + " Again."));
    await send(`q/${q}/turn`, { who: router({ name: "Kim" }) });
    await ended(q);
    expect(calls).toHaveLength(2);
  });
  it("edits its own answer, and comments where it means to", async () => {
    const who = router();
    const q = add();
    provider(says({ do: "answer" }), says("First"));
    await send(`q/${q}/turn`, { who });
    await ended(q);
    const { id } = ctx.s.thread(q).posts[0]!;
    // An id it made up falls back to the answer it has.
    provider(says({ do: "edit", on: "made-up" }), says("Second"));
    await send(`q/${q}/turn`, { who });
    await ended(q);
    expect(told(0)).toContain("Yours: " + id);
    provider(says({ do: "comment", on: id }), says("A note"));
    await send(`q/${q}/turn`, { who });
    await ended(q);
    expect(ctx.s.thread(q).posts).toMatchObject([
      { body: "Second", history: ["First"] },
      { body: "A note", parent: id },
    ]);
  });
  it("forgives what small models put where nothing belongs", async () => {
    const who = router();
    const q = add({ title: "It fails", body: "Sometimes" });
    // The word null, and a title that is there but empty.
    provider(
      says({
        ...{
          open: false,
          reason: "details",
          main: "null",
          why: "Which error?",
        },
      }),
    );
    ctx.s.put("closing", JSON.stringify({ on: true, voices: [who], votes: 1 }));
    // Posting a question is what makes them vote.
    ctx.s.run("DELETE FROM revisions WHERE q=?", q);
    await send(`q/${q}/submit`, { version: 1 });
    expect(await ended(q)).toMatchObject({ state: "done", error: null });
    expect(ctx.s.get(q).closed).toBe("details");
    ctx.s.put("closing", "");
    provider(
      says({
        passes: false,
        edit: { why: "Clearer", title: "", tags: ["ci cd"], details: null },
        ask: "Which version?",
      }),
    );
    await send("settings", { moderation: { voice: who, auto: false } });
    await send(`q/${q}/moderate`, {});
    const run = await ended(q);
    expect(run).toMatchObject({ role: "moderator", state: "done" });
    // The edit was no use, but the question to the author still arrives.
    expect(ctx.s.thread(q).posts.map((p) => p.body)).toEqual([
      ...["Which version?"],
    ]);
  });
  it("walks every other role to its one result", async () => {
    const who = router();
    const q = add({ title: "Old one" });
    const as = async (role: string, ...replies: Reply[]) => {
      provider(...replies);
      const extra = role === "grader" ? { attempt: "I think so" } : {};
      const reasons: Record<string, Reason> = {
        ...({ moderator: "check", grader: "recall" } as const),
        ...({ closer: "close", reviewer: "peer" } as const),
      };
      ctx.voices.start(q, who, reasons[role]!, role as "closer", extra);
      const run = await ended(q);
      expect(run.error).toBeNull();
      return did(run).slice(2);
    };
    expect(await as("moderator", says({ passes: true }))).toEqual(["vote_up"]);
    const edit = { why: "Clearer", title: "Why is it old?" };
    expect(
      await as("moderator", says({ passes: false, edit, ask: "How old?" })),
    ).toEqual(["suggest_edit", "post_comment"]);
    ctx.s.tx(() => {
      for (const text of ["One", "Two"])
        ctx.s.post(q, 1, "answer", text, null, "Sam", null, "sam");
    });
    const points = { correct: 3, responsive: 3, explained: 3, usable: 3 };
    const good = says({ ...points, honest: 3, why: "Right" });
    expect(await as("reviewer", good)).toEqual([
      ...["review_answer", "review_answer"],
    ]);
    // The thread is sent once, however many answers there are.
    expect(told(1)).not.toContain("# The thread");
    expect(await as("grader", says({ score: 7, feedback: "Nearly" }))).toEqual([
      "grade",
    ]);
    expect(await as("closer", says({ open: true, why: "Fine" }))).toEqual([
      "vote_open",
    ]);
  });
  it("asks again once when a reply does not fit, then gives up", async () => {
    const q = add();
    const who = router();
    provider(says("Sure!"), says({ do: "answer" }), says("Good"));
    await send(`q/${q}/turn`, { who });
    expect((await ended(q)).state).toBe("done");
    expect(told(1)).toContain("did not fit");
    provider(says({ do: "dance" }));
    await send(`q/${q}/turn`, { who });
    expect((await ended(q)).error).toMatch(/not in the expected format/);
    expect(calls).toHaveLength(2);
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
      [401, /key was rejected/],
      [402, /no credit/],
      [404, /not found/],
      [429, /rate limiting/],
      [500, /error \(500\)/],
    ];
    for (const [status, reason] of errors)
      expect(await fails({ status, body }, who)).toMatch(reason);
    expect(await fails({ body: {} }, who)).toMatch(/empty reply/);
    expect(await fails(Error("SECRET_SENTINEL"), who)).toBe(
      "Could not reach the provider.",
    );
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
            done(new Response(JSON.stringify(says({ do: "answer" }).body)));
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
  it("looks up distinct hosts without a saved key or authorization header", async () => {
    key = undefined;
    const lookup = vi.fn(async (_url: string, _options: RequestInit) =>
      Response.json({
        data: {
          endpoints: [
            { tag: "azure" },
            { tag: "azure" },
            { tag: "openai/flex" },
          ],
        },
      }),
    );
    vi.stubGlobal("fetch", lookup);
    for (const model of [
      "",
      "openrouter/auto",
      "../key",
      "a/b?secret",
      "a/b:batch",
    ])
      await send("hosts", { model }, 400);
    expect(lookup).not.toHaveBeenCalled();
    expect(await send("hosts", { model: " a/b " })).toEqual([
      "azure",
      "openai/flex",
    ]);
    expect(lookup.mock.calls).toHaveLength(1);
    const [url, options] = lookup.mock.calls[0]!;
    expect(url).toBe("https://openrouter.ai/api/v1/models/a/b/endpoints");
    expect(options.redirect).toBe("error");
    expect(options.headers).toBeUndefined();
    lookup.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(await send("hosts", { model: "a/gone" })).toEqual([]);
    lookup.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await send("hosts", { model: "a/b" }, 502);
  });
  it("a failed connection test leaves neither a thread nor a host fallback", async () => {
    const id = router({ route: "openai", model: "openai/gpt-5-nano" });
    provider({ status: 404 });
    expect(await send("profile/test", { id })).toMatchObject({
      ok: false,
      error:
        "No matching OpenRouter endpoint. Check the model ID and use Find hosts in Settings.",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body.provider).toMatchObject({
      only: ["openai"],
      allow_fallbacks: false,
    });
    expect(ctx.s.all("SELECT id FROM questions")).toEqual([]);
    expect(ctx.s.all("SELECT key FROM runs")).toEqual([]);
  });
  it("the connection test respects test mode even after a real profile was saved", async () => {
    const id = router();
    provider(says({ do: "comment" }), says("Ready"));
    await send("settings", { testing: true });
    await send("profile/test", { id }, 400);
    expect(calls).toHaveLength(0);
    await send("settings", { testing: false });
    expect(await send("profile/test", { id })).toMatchObject({ ok: true });
    expect(calls).toHaveLength(2);
    expect(ctx.s.all("SELECT id FROM questions")).toEqual([]);
  });
  it("keeps the previous answer when Ollama truncates an edit", async () => {
    const q = add();
    const who = voice({ provider: "ollama" });
    const local = (content: string, done_reason = "stop") => ({
      body: { message: { content }, done_reason },
    });
    provider(local('{"do":"answer"}'), local("Original"));
    await send(`q/${q}/turn`, { who });
    await ended(q);
    const before = ctx.s.thread(q).posts;
    expect(before).toHaveLength(1);
    provider(local('{"do":"edit"}'), local("Partial", "length"));
    await send(`q/${q}/turn`, { who });
    expect((await ended(q)).state).toBe("failed");
    expect(ctx.s.thread(q).posts).toEqual(before);
  });
  it("only offers OpenRouter choices that can actually be saved", async () => {
    const ids = ["openai/gpt-6-luna:batch", "openrouter/auto", "a/b:free"];
    vi.stubGlobal("fetch", async () =>
      Response.json({ data: ids.map((id) => ({ id, pricing: {} })) }),
    );
    const models = await send("models/openrouter");
    expect(models).toEqual([{ id: "a/b:free" }]);
    for (const { id } of models)
      await send("profile", {
        id: "openrouter",
        provider: "openrouter",
        name: "OpenRouter",
        model: id,
        route: "",
        card: "",
      });
  });
  it("keeps billed usage when the writing step fails after a paid decision", async () => {
    const q = add();
    provider(says({ do: "answer" }, { cost: 0.01 }), { status: 429 });
    await send(`q/${q}/turn`, { who: router() });
    const run = await ended(q);
    expect(run.state).toBe("failed");
    expect(JSON.parse(run.usage!)).toMatchObject({ calls: 1, cost: 0.01 });
  });
  it("does not publish a response cut off at the token limit", async () => {
    const q = add();
    provider(says({ do: "answer" }), {
      body: {
        choices: [
          {
            finish_reason: "length",
            message: { content: "The workaround is" },
          },
        ],
      },
    });
    await send(`q/${q}/turn`, { who: router() });
    const run = await ended(q);
    expect(ctx.s.thread(q).posts).toEqual([]);
    expect(run.state).toBe("failed");
  });
  it("does not send a previously previewed real judgment after switching to test mode", async () => {
    const q = add();
    const candidates = ["A", "B"].map((body) =>
      ctx.s.tx(() => ctx.s.post(q, 1, "answer", body)),
    );
    provider(says({ choice: 1, scores: [9, 2], rationale: "Clear" }));
    const { spec, digest } = await send(`q/${q}/preview`, {
      version: 1,
      key: randomUUID(),
      purpose: "judge",
      provider: "openrouter",
      model: "a/b",
      route: "",
      candidates,
    });
    await send("settings", { testing: true });
    const res = await ctx.app.inject({
      method: "POST",
      url: `/api/q/${q}/run`,
      headers: { host: ctx.host, "x-nullpointer": ctx.session },
      payload: { spec, digest },
    });
    expect(calls).toHaveLength(0);
    expect(res.statusCode).toBe(409);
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

describe("test mode", () => {
  beforeEach(async () => {
    ctx = await api(dir, 4317, { serve: false });
    ctx.s.put("testing", "1");
  });
  it("keeps a test judgment local even with a key available", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const q = add();
    const candidates = ["One", "Two"].map((body) =>
      ctx.s.tx(() => ctx.s.post(q, 1, "answer", body)),
    );
    const { spec, digest } = await send(`q/${q}/preview`, {
      version: 1,
      key: randomUUID(),
      purpose: "judge",
      provider: "practice",
      model: "test",
      route: "",
      candidates,
    });
    await send(`q/${q}/run`, { spec, digest });
    const run = await ended(q);
    expect(run.state).toBe("done");
    expect(JSON.parse(run.usage!)).toEqual({ cost: 0 });
    expect(network).not.toHaveBeenCalled();
  });
  it("records local review and close votes without contacting a provider", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const q = add({ title: "It fails", kind: "debugging" });
    const clear = add({ title: "Why is the sky blue?", body: "At noon." });
    ctx.s.tx(() =>
      ctx.s.post(clear, 1, "answer", "An answer", null, "Sam", null, "sam"),
    );
    ctx.voices.start(clear, "practice", "peer", "reviewer");
    expect((await ended(clear)).state).toBe("done");
    expect(ctx.s.thread(clear).peers).toHaveLength(1);
    for (const id of [q, clear]) {
      ctx.voices.start(id, "practice", "close", "closer");
      expect((await ended(id)).state).toBe("done");
      expect(ctx.s.thread(id).closeVotes).toHaveLength(1);
    }
    expect(network).not.toHaveBeenCalled();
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
    expect(ctx.s.thread(clear).voters).toEqual(["Socrates"]);
    await send(`q/${clear}/turn`, { who: "practice" });
    await ended(clear);
    const said = () => ctx.s.thread(clear).posts.at(-1)!;
    expect(said()).toMatchObject({ author: "Socrates", type: "comment" });
    await say(clear, "@Socrates It is blue at noon only");
    await ended(clear);
    expect(said().body).toContain('You wrote "It is blue at noon only"');
    await say(clear, "And red at dusk");
    await ended(clear);
    expect(said()).toMatchObject({ type: "answer" });
    const { id } = said();
    await send(`q/${clear}/action`, {
      ...{ action: "outcome", answer: id, result: "failed" },
      ...{ environment: "", note: "Still blue" },
    });
    await ended(clear);
    const answer = ctx.s.thread(clear).posts.find((p) => p.id === id)!;
    expect(answer.body).toContain("Still blue");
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
  it("tests a voice with one real turn and leaves nothing behind", async () => {
    const tables = () =>
      ["questions", "posts", "runs", "revisions", "events", "search"].map(
        (t) => ctx.s.row("SELECT count(*) n FROM " + t)["n"],
      );
    const before = tables();
    await use(
      "claude",
      `input();
       await claude("read_thread");
       await claude("post_comment", { text: "Hello from Claude!" });
       ${claudeSays("done")}`,
    );
    const good = await send("profile/test", { id: "claude" });
    expect(good).toMatchObject({ ok: true, said: "Hello from Claude!" });
    // It says it is done and never posted, which looks fine from outside.
    await use(
      "claude",
      `input(); await claude("read_thread"); ${claudeSays("ok")}`,
    );
    expect(await send("profile/test", { id: "claude" })).toMatchObject({
      ...{ ok: false, error: "It ended without posting anything." },
    });
    await use("claude", `process.stderr.write("401"); process.exitCode = 1;`);
    expect(await send("profile/test", { id: "claude" })).toMatchObject({
      ...{ ok: false, error: "Sign in to the installed app again." },
    });
    expect(tables()).toEqual(before);
    await send("profile/test", { id: "ollama" }, 400);
  });
  it("names the copy that is too old, and what it does not know", async () => {
    await use(
      "codex",
      `if (args[0] === "--version") { console.log("codex-cli 0.150.0"); return; }
       input();
       process.stderr.write("error: unexpected argument '--no-subagents' found");
       process.exitCode = 2;`,
    );
    const q = add();
    await send(`q/${q}/turn`, { who: "codex" });
    const { state, error } = await ended(q);
    expect(state).toBe("failed");
    expect(error).toMatch(/^Codex 0\.150\.0 at .*codex/);
    expect(error).toContain("does not know --no-subagents");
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
