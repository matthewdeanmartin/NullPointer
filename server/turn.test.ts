import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import { definition, mapped } from "./local.ts";
import { store } from "./store.ts";
import type { Taker, Turn } from "./turn.ts";
import { blank, type Draft, type Post } from "../contracts/index.ts";
import { wakes } from "../contracts/wake.ts";

let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
/** Stands in for Claude or Codex and talks to the real endpoint. */
let act: (
  tool: (name: string, input?: object) => Promise<any>,
  t: Turn,
) => Promise<unknown>;
let turnsTaken: Turn[];
const pat = randomUUID();
const sam = randomUUID();
async function rpc(token: string, message: object, headers = {}) {
  return ctx.app.inject({
    method: "POST",
    url: "/mcp",
    headers: { host: ctx.host, authorization: "Bearer " + token, ...headers },
    payload: { jsonrpc: "2.0", id: 1, ...message },
  });
}
const taker: Taker = async (_, t) => {
  turnsTaken.push(t);
  await act(async (name, input = {}) => {
    const params = { name, arguments: input };
    const res = await rpc(t.token, { method: "tools/call", params });
    const { content, isError } = res.json().result;
    return isError ? { error: content[0].text } : JSON.parse(content[0].text);
  }, t);
  return {};
};
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-turn-"));
  ctx = await api(dir, 4317, {
    ...{ serve: false, taker, names: ["nullpointer.test"] },
  });
  turnsTaken = [];
  act = async () => {};
  for (const [id, name] of [
    [pat, "Pat"],
    [sam, "Sam I Am"],
  ])
    ctx.s.run(
      "INSERT INTO profiles VALUES(?,?,'claude','sonnet','','','')",
      id!,
      name!,
    );
});
afterEach(async () => {
  await ctx.app.close();
  rmSync(dir, { recursive: true, force: true });
});
function add(d: Partial<Draft>) {
  const q = randomUUID();
  ctx.s.tx(() => {
    ctx.s.create(q, { ...blank, pointer: "Programming", ...d });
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
const say = (q: string, body: string, parent: string | null = null) =>
  send(`q/${q}/action`, {
    ...{ action: "post", version: 1, type: "comment", parent, body },
  });
const settle = () =>
  vi.waitFor(() =>
    expect(
      ctx.s.all("SELECT key FROM runs WHERE state='running'"),
    ).toHaveLength(0),
  );

it("asks, hears the reply, then answers with the comments in view", async () => {
  const q = add({ title: "Why is it slow?", kind: "debugging" });
  act = async (tool) => {
    const thread = await tool("read_thread");
    const reply = thread.comments.find((c: any) => c.by === "the asker");
    if (reply) await tool("post_answer", { text: "You said: " + reply.text });
    else await tool("post_comment", { text: "Which part?" });
  };
  await send(`q/${q}/turn`, { who: pat });
  await settle();
  expect(ctx.s.get(q).status).toBe("revise");
  expect((await send("account")).inbox[0].author).toBe("Pat");
  await say(q, "The loop");
  await settle();
  const { posts, status, runs } = ctx.s.thread(q);
  expect(posts.map((p) => [p.type, p.author, p.bot])).toEqual([
    ["comment", "Pat", pat],
    ["comment", "me", null],
    ["answer", "Pat", pat],
  ]);
  expect(posts[2]!.body).toBe("You said: The loop");
  expect(status).toBe("submitted");
  // The author can look afterwards at what was said and done.
  const seen = JSON.parse(runs[0]!.result!);
  expect(seen.calls.map((c: any) => c.tool)).toEqual([
    "read_thread",
    "post_answer",
  ]);
  expect(seen.opening).toContain("replied to you");
  expect(turnsTaken).toHaveLength(2);
});
it("lets one turn post several times, edit its own work and nothing else", async () => {
  const q = add({ title: "Two ways?" });
  const mine = (await say(q, "Mine")).posts[0].id;
  let results: any[] = [];
  act = async (tool) => {
    const first = await tool("post_answer", { text: "A" });
    results = [
      first,
      await tool("post_answer", { text: "B" }),
      await tool("post_answer", { text: "B" }),
      await tool("edit_post", { id: first.id, text: "A2" }),
      await tool("edit_post", { id: mine, text: "Hacked" }),
      await tool("post_comment", { text: "See B", answer: randomUUID() }),
      await tool("post_comment", { text: "On the question", answer: q }),
      await tool("accept", { id: first.id }),
      await tool("post_answer", { text: "" }),
    ];
  };
  await send(`q/${q}/turn`, { who: pat });
  await settle();
  const { posts } = ctx.s.thread(q);
  expect(posts.map((p) => p.body)).toEqual([
    "Mine",
    "A2",
    "B",
    "On the question",
  ]);
  expect(posts[1]!.history).toEqual(["A"]);
  expect(results.slice(2).filter((r) => r.error)).toHaveLength(5);
});
it("reads past questions and the profile, but not drafts or deleted ones", async () => {
  const q = add({ title: "New one" });
  const old = add({ title: "Locked database", tags: ["sqlite"] });
  const gone = add({ title: "Locked away" });
  ctx.s.tx(() => ctx.s.remove(gone));
  ctx.s.tx(() =>
    ctx.s.create(randomUUID(), { ...blank, title: "Locked draft" }),
  );
  ctx.s.tx(() =>
    ctx.s.save(old, 1, { ...blank, pointer: "P", title: "Locked UNSENT" }),
  );
  const skills = [{ name: "SQL", level: "learning" }];
  await send("settings", {
    about: "I run Debian",
    person: { experience: "some", skills, github: null, stackoverflow: null },
  });
  let seen: any[] = [];
  act = async (tool) => {
    seen = [
      await tool("search_questions", { query: "locked" }),
      await tool("search_questions", { query: "is:deleted locked" }),
      await tool("read_question", { id: old }),
      await tool("read_question", { id: gone }),
      await tool("read_profile"),
      await tool("read_thread"),
    ];
  };
  await send(`q/${q}/turn`, { who: pat });
  await settle();
  expect(seen[0].map((r: any) => r.title)).toEqual(["Locked database"]);
  expect(seen[1]).toEqual([]);
  expect(seen[2].title).toBe("Locked database");
  expect(seen[3].error).toBeTruthy();
  const asker = { experience: "has some experience", learning: ["sql"] };
  expect(seen[4]).toMatchObject({
    ...{ about: "I run Debian", questions: 2 },
    ...asker,
  });
  expect(seen[5].asker).toEqual(asker);
});
it("suggests an edit the author can use, and cannot answer or change anything", async () => {
  const picture = `![the error](/images/${randomUUID()})`;
  const q = add({ title: "Help", body: "It broke\n\n" + picture });
  await send("settings", { moderation: { voice: pat, auto: false } });
  let results: any[] = [];
  act = async (tool) => {
    results = [
      await tool("post_answer", { text: "Restart it" }),
      await tool("suggest_edit", { why: "Same", title: "Help" }),
      await tool("suggest_edit", { why: "Lost it", details: "It broke" }),
      await tool("suggest_edit", {
        ...{ why: "Says what broke", title: "Why did it break?" },
        details: "[Image not included: the error]\n\nIt broke",
      }),
    ];
  };
  await send(`q/${q}/moderate`, {});
  await settle();
  const { suggestions, posts, title, version, runs } = ctx.s.thread(q);
  expect(results.slice(0, 3).every((r) => r.error)).toBe(true);
  expect(results[2].error).toContain("the error");
  expect(posts).toEqual([]);
  expect([title, version]).toEqual(["Help", 1]);
  expect(suggestions).toHaveLength(1);
  expect(suggestions[0]!.content).toEqual({
    ...{ title: "Why did it break?", body: picture + "\n\nIt broke" },
  });
  expect(runs[0]!.role).toBe("moderator");
  expect(turnsTaken[0]!.system).toContain("You are the moderator");
  const { id } = suggestions[0]!;
  await send(`q/${q}/suggestion`, { id, state: "used" });
  await send(`q/${q}/suggestion`, { id, state: "dismissed" }, 409);
  expect(ctx.s.thread(q).suggestions).toEqual([]);
});
it("votes for a question that passes, and takes it back when it no longer does", async () => {
  const q = add({ title: "Good?" });
  const check = async (voice: string, passes: boolean) => {
    await send("settings", { moderation: { voice, auto: false } });
    act = async (tool) => {
      if (!passes) await tool("post_comment", { text: "Which version?" });
      else for (const _ of [1, 2]) await tool("vote_up");
    };
    await send(`q/${q}/moderate`, {});
    await settle();
  };
  const now = async () => {
    const { voters, score } = ctx.s.thread(q);
    return [voters, score, (await send("account")).stats.upvotes];
  };
  await check(pat, true);
  await check(pat, true);
  expect(await now()).toEqual([["Pat"], 1, 1]);
  await check(sam, true);
  expect(await now()).toEqual([["Pat", "Sam I Am"], 2, 2]);
  await check(pat, false);
  expect(await now()).toEqual([["Sam I Am"], 1, 1]);
  await check(pat, true);
  expect((await now())[1]).toBe(2);
  // A check that says nothing changes nothing.
  act = async () => {};
  await send(`q/${q}/moderate`, {});
  await settle();
  expect((await now())[1]).toBe(2);
  // Only moderators vote.
  let refused: any;
  act = async (tool) => (refused = await tool("vote_up"));
  await send(`q/${q}/turn`, { who: pat });
  await settle();
  expect(refused.error).toBeTruthy();
  ctx.s.tx(() => ctx.s.remove(q));
  expect((await send("account")).stats.upvotes).toBe(0);
  ctx.s.purge(q);
  expect(ctx.s.all("SELECT * FROM upvotes")).toEqual([]);
});
it("gives each voice reputation for its answers", async () => {
  const q = add({ title: "Compare" });
  act = async (tool, t) => tool("post_answer", { text: "By " + t.who.name });
  for (const who of [pat, sam]) await send(`q/${q}/turn`, { who });
  await settle();
  const [a, b] = [pat, sam].map(
    (who) => ctx.s.thread(q).posts.find((p) => p.bot === who)!.id,
  );
  const vote = (answer: string | null, value: number) =>
    send(`q/${q}/action`, { action: "vote", answer, value });
  const earned = async () => (await send("account")).reputation;
  await vote(a!, 1);
  await vote(b!, -1);
  expect(await earned()).toEqual({ [pat]: 10, [sam]: 0 });
  await send(`q/${q}/action`, {
    ...{ action: "accept", answer: b, value: true },
  });
  expect(await earned()).toEqual({ [pat]: 10, [sam]: 13 });
  await vote(a!, 0);
  await send(`q/${q}/delete`, { post: b });
  expect(await earned()).toEqual({ [pat]: 0 });
});
it("limits a moderator to one comment and repairs its links", async () => {
  const q = add({ title: "Again?" });
  const old = add({ title: "Before" });
  let second: any;
  act = async (tool) => {
    await tool("post_comment", { text: `See [Before](question:${old})` });
    second = await tool("post_comment", { text: "All done!" });
  };
  await send("settings", { moderation: { voice: pat, auto: false } });
  await send(`q/${q}/moderate`, {});
  await settle();
  expect(second.error).toContain("One comment");
  expect(ctx.s.thread(q).posts.map((p) => p.body)).toEqual([
    `See [Before](/q/${old})`,
  ]);
});
it("remembers a rejected edit, will not repeat it, and can bring it back", async () => {
  const q = add({ title: "Help" });
  await send("settings", { moderation: { voice: pat, auto: false } });
  let seen: any;
  let again: any;
  act = async (tool) => {
    seen = await tool("read_thread");
    again = await tool("suggest_edit", { why: "Clear", title: "Better" });
  };
  await send(`q/${q}/moderate`, {});
  await settle();
  const { id } = ctx.s.thread(q).suggestions[0]!;
  await send(`q/${q}/suggestion`, { id, state: "dismissed" });
  await send(`q/${q}/moderate`, {});
  await settle();
  expect(seen.rejected_edits).toEqual([
    { by: "Pat", why: "Clear", changes: { title: "Better" } },
  ]);
  expect(again.error).toContain("already rejected");
  const thread = ctx.s.thread(q);
  expect([thread.title, thread.suggestions.length]).toEqual(["Help", 0]);
  await send(`q/${q}/suggestion`, { id: thread.rejected!, state: "open" });
  expect(ctx.s.thread(q).suggestions[0]!.id).toBe(id);
});
it("keeps moderating in replies, and lets a member step in when named", async () => {
  const q = add({ title: "Slow" });
  act = async (tool, t) => {
    if (t.visit.role === "moderator")
      await tool("post_comment", { text: "How slow?" });
  };
  await send("settings", { moderation: { voice: pat, auto: false } });
  await send(`q/${q}/moderate`, {});
  await settle();
  expect(ctx.s.get(q).status).toBe("revise");
  await say(q, "Nine seconds");
  await settle();
  await say(q, "@Pat now please answer");
  await settle();
  expect(turnsTaken.map((t) => t.visit.role)).toEqual([
    ...["moderator", "moderator", "member"],
  ]);
});
it("checks a new question once when asked to, and not when the moderator will answer it", async () => {
  await send("settings", { moderation: { voice: pat, auto: true } });
  const make = () => {
    const q = randomUUID();
    ctx.s.tx(() => ctx.s.create(q, { ...blank, pointer: "P", title: "Why?" }));
    return q;
  };
  const q = make();
  await send(`q/${q}/submit`, { version: 1 });
  await settle();
  expect(turnsTaken).toHaveLength(1);
  const draft = { ...blank, pointer: "P", title: "Why, though?" };
  await send(`q/${q}/save`, { version: 1, draft });
  await send(`q/${q}/submit`, { version: 2 });
  await send(`q/${make()}/submit`, { version: 1, asking: [pat] });
  await settle();
  expect(turnsTaken).toHaveLength(1);
  // Someone else answers, so the moderator still has its own job.
  await send(`q/${make()}/submit`, { version: 1, asking: [sam] });
  await settle();
  expect(turnsTaken.map((t) => t.visit.role)).toEqual([
    ...["moderator", "moderator"],
  ]);
});
it("wakes only who the author spoke to", async () => {
  const q = add({ title: "Who?" });
  act = async (tool) => {
    await tool("post_answer", { text: "Try @Sam I Am's idea" });
  };
  await say(q, "Just a note");
  expect(turnsTaken).toHaveLength(0);
  await say(q, "@pat what do you think?");
  await settle();
  // Pat named Sam. Voices cannot wake each other.
  expect(turnsTaken.map((t) => t.who.name)).toEqual(["Pat"]);
  const answer = ctx.s.thread(q).posts.at(-1)!.id;
  act = async () => {};
  await say(q, "Does this work on Windows?", answer);
  await say(q, "Thanks @Patricia");
  await settle();
  expect(turnsTaken).toHaveLength(2);
  const tried = (result: string) =>
    send(`q/${q}/action`, {
      ...{ action: "outcome", answer, result, environment: "", note: "No" },
    });
  await tried("worked");
  await settle();
  expect(turnsTaken).toHaveLength(2);
  await tried("failed");
  await settle();
  expect(turnsTaken[2]!.opening).toContain("did not fully work");
});
it("picks the longest name and the latest speaker", () => {
  const [a, b] = ["Claude", "Claude Sonnet"].map((name) => ({
    ...{ id: randomUUID(), name, provider: "claude" as const },
    ...{ model: "m", route: "", card: "", effort: "" as const },
  }));
  const comment = (bot: string | null) =>
    ({ type: "comment", parent: null, bot, deleted: null }) as Post;
  const names = (text: string, posts: Post[] = []) =>
    wakes(text, null, posts, [a!, b!]).map((p) => p.name);
  expect(names("@claude sonnet hi")).toEqual(["Claude Sonnet"]);
  expect(names("@Claude, @Claude Sonnet")).toHaveLength(2);
  expect(names("yes", [comment(a!.id), comment(b!.id), comment(null)])).toEqual(
    ["Claude Sonnet"],
  );
  expect(names("yes", [comment(null)])).toEqual([]);
});
it("takes one more turn when the author replies while it is busy", async () => {
  const q = add({ title: "Busy" });
  let release = () => {};
  act = () => new Promise<void>((done) => (release = done));
  await send(`q/${q}/turn`, { who: pat });
  await say(q, "@Pat one more thing");
  await say(q, "@Pat and another");
  await vi.waitFor(() => expect(turnsTaken).toHaveLength(1));
  act = async () => {};
  release();
  await vi.waitFor(() => expect(turnsTaken).toHaveLength(2));
  await settle();
  expect(turnsTaken).toHaveLength(2);
});
it("closes the door when the turn ends", async () => {
  const q = add({ title: "Door" });
  const list = { method: "tools/list" };
  act = async (_, t) => {
    const names = (await rpc(t.token, list)).json().result.tools;
    expect(names.map((n: any) => n.name)).toContain("post_answer");
    expect(
      (await rpc(t.token, list, { origin: "https://x.test" })).statusCode,
    ).toBe(403);
    expect((await rpc("0".repeat(48), list)).statusCode).toBe(403);
  };
  await send(`q/${q}/turn`, { who: pat });
  await settle();
  expect(ctx.s.thread(q).runs[0]!.state).toBe("done");
  expect((await rpc(turnsTaken[0]!.token, list)).statusCode).toBe(403);
});
it("describes a startup task that runs as the user, hidden", () => {
  const xml = definition(
    "HOME\\a&b",
    "C:\\Program Files\\node.exe",
    "C:\\np\\",
  );
  expect(xml).toContain("<UserId>HOME\\a&#38;b</UserId>");
  expect(xml).toContain(
    "&#34;C:\\Program Files\\node.exe&#34; server/start.ts",
  );
  expect(xml).toContain("LeastPrivilege");
  expect(mapped("# 127.0.0.3 nullpointer.local\n127.0.0.1 x")).toBe(false);
  expect(mapped("127.0.0.3\tNullPointer.local # mine")).toBe(true);
});
it("answers to its HTTPS name and refuses others", async () => {
  const get = (host: string, origin: string) =>
    ctx.app.inject({
      url: "/api/session",
      headers: { host, origin, "x-nullpointer": "start" },
    });
  const name = "nullpointer.test";
  expect((await get(name, "https://" + name)).statusCode).toBe(200);
  expect((await get(name, "http://" + name)).statusCode).toBe(403);
  expect((await get("evil.test", "https://evil.test")).statusCode).toBe(403);
});
it("upgrades replies from before voices had turns", () => {
  const old = mkdtempSync(join(tmpdir(), "np-v4-"));
  try {
    const db = new DatabaseSync(join(old, "archive.sqlite"));
    for (const f of ["001.sql", "002.sql", "003.sql", "004.sql"])
      db.exec(readFileSync(new URL("./" + f, import.meta.url), "utf8"));
    const [q, post] = [randomUUID(), randomUUID()];
    db.exec(`INSERT INTO questions(id,version,draft) VALUES('${q}',1,'${JSON.stringify({ ...blank, title: "Old" })}');
     INSERT INTO revisions(q,version,content) SELECT id,1,draft FROM questions;
     INSERT INTO runs(key,q,version,purpose,spec,state) VALUES('r','${q}',1,'answer','{"provider":"ollama","persona":{"id":"ollama"}}','done');
     INSERT INTO posts(rowid,id,q,version,type,author,run,body) VALUES(7,'${post}','${q}',1,'answer','Ollama','r','Body');
     INSERT INTO edits(post,body) VALUES('${post}','Before');
     UPDATE questions SET accepted='${post}'`);
    db.close();
    const s = store(old);
    expect(s.thread(q)).toMatchObject({
      accepted: 1,
      posts: [{ bot: "ollama", history: ["Before"] }],
    });
    expect(s.one("SELECT rowid r FROM posts")!.r).toBe(7);
    expect(s.thread(q).posts[0]!.accepted).toBe(1);
    s.db.close();
  } finally {
    rmSync(old, { recursive: true, force: true });
  }
});
