import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import { siteSource } from "./site.ts";
import { store } from "./store.ts";
import { use } from "./tools.ts";
import type { Taker, Turn } from "./turn.ts";
import { blank, type Draft } from "../contracts/index.ts";
import {
  queues,
  rest,
  standings,
  type AnswerFact,
  type QuestionFact,
} from "../contracts/reputation.ts";

let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
let act: (tool: (name: string, input?: object) => any, t: Turn) => unknown;
let taken: Turn[];
const [pat, sam] = [randomUUID(), randomUUID()];
const taker: Taker = async (s, t) => {
  taken.push(t);
  await act((name, input = {}) => {
    const { output, failed } = use(s, t.visit, name, input);
    return failed ? { error: output } : JSON.parse(output);
  }, t);
  return {};
};
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-game-"));
  ctx = await api(dir, 4317, { serve: false, taker });
  taken = [];
  act = () => {};
  for (const [id, name] of [
    [pat, "Pat"],
    [sam, "Sam"],
  ])
    ctx.s.run(
      "INSERT INTO profiles VALUES(?,?,'claude','sonnet','','','low')",
      ...([id, name] as [string, string]),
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
const settle = () =>
  vi.waitFor(() =>
    expect(
      ctx.s.all("SELECT key FROM runs WHERE state='running'"),
    ).toHaveLength(0),
  );
const doing = (q: string, a: object, status = 200) =>
  send(`q/${q}/action`, a, status);
const tried = (q: string, answer: string, result: string) =>
  doing(q, {
    ...{ action: "outcome", answer, result, environment: "", note: "Note" },
  });
async function answered(q: string, who = pat, text = "Try this") {
  act = (tool) => tool("post_answer", { text });
  await send(`q/${q}/turn`, { who });
  await settle();
  return ctx.s.thread(q).posts.at(-1)!.id;
}

describe("asking several", () => {
  it("hides the others from each voice, and only for that turn", async () => {
    const q = add({ title: "Which?" });
    await answered(q, sam, "SECRET from before");
    const seen: any[] = [];
    act = async (tool, t) => {
      tool("post_comment", { text: "HINT " + t.who.name });
      tool("post_answer", { text: "ANSWER " + t.who.name });
      // Both have posted before either one reads.
      await vi.waitFor(() =>
        expect(
          ctx.s.thread(q).posts.filter((p) => p.body.startsWith("ANSWER")),
        ).toHaveLength(2),
      );
      seen.push([
        t.who.name,
        JSON.stringify([tool("read_thread"), tool("read_question", { id: q })]),
      ]);
    };
    await send(`q/${q}/panel`, { who: [pat, sam] });
    await settle();
    const text = Object.fromEntries(seen);
    expect(text.Pat).toContain("ANSWER Pat");
    expect(text.Pat).not.toMatch(/SECRET|(ANSWER|HINT) Sam/);
    // Its own earlier answer is not a secret.
    expect(text.Sam).toContain("SECRET");
    expect(text.Sam).not.toMatch(/(ANSWER|HINT) Pat/);
    expect(taken.at(-1)!.opening).toContain("answering separately");
    let later: any;
    act = (tool) => (later = JSON.stringify(tool("read_thread")));
    await send(`q/${q}/turn`, { who: pat });
    await settle();
    expect(later).toContain("ANSWER Sam");
  });
  it("starts all of them or none", async () => {
    const q = add({ title: "Which?" });
    await send(`q/${q}/panel`, { who: [pat, "ollama"] }, 400);
    await send(`q/${q}/panel`, { who: [] }, 400);
    expect(taken).toHaveLength(0);
  });
  it("lets the seventh wait for a place, and gives up its place if stopped", async () => {
    const more = Array.from({ length: 6 }, () => randomUUID());
    for (const [i, id] of more.entries())
      ctx.s.run(
        "INSERT INTO profiles VALUES(?,?,'claude','sonnet','','','')",
        ...[id, "Extra " + i],
      );
    const q = add({ title: "Everyone?" });
    let open = () => {};
    const gate = new Promise<void>((done) => (open = done));
    act = () => gate;
    await send(`q/${q}/panel`, { who: [pat, sam, ...more] });
    await vi.waitFor(() => expect(taken).toHaveLength(6));
    const { runs } = ctx.s.thread(q);
    expect(runs.filter((r) => r.state === "running")).toHaveLength(8);
    const waiting = runs.find((r) => r.persona!.id === more[4])!;
    await send("cancel", { key: waiting.key });
    open();
    await settle();
    expect(taken.map((t) => t.who.id)).not.toContain(more[4]);
    expect(taken.map((t) => t.who.id)).toContain(more[5]);
  });
  it("stays separate when a failed turn is tried again", async () => {
    const q = add({ title: "Which?" });
    act = () => {
      throw Error("offline");
    };
    await send(`q/${q}/panel`, { who: [pat, sam] });
    await settle();
    act = () => {};
    const { key } = ctx.s.thread(q).runs.find((r) => r.persona!.id === pat)!;
    await send(`q/${q}/turn`, { who: pat, again: key });
    await settle();
    expect(taken.at(-1)!.visit.blind).toBe(true);
    await send(`q/${q}/turn`, { who: pat, again: randomUUID() }, 409);
  });
});
it("closes an answer with a reason, keeps it out of everything, and reopens it", async () => {
  const q = add({ title: "Close" });
  const a = await answered(q);
  await doing(q, { action: "vote", answer: a, value: 1 });
  await doing(q, { action: "accept", answer: a, value: true });
  await tried(q, a, "worked");
  expect((await send("account")).reputation[pat]).toBe(50);
  await doing(q, { action: "close", answer: a, reason: "rude" }, 400);
  const closed = await doing(q, {
    ...{ action: "close", answer: a, reason: "invented", note: "No such flag" },
  });
  expect(closed).toMatchObject({ accepted: 0, count: 0, verified: 0 });
  expect((await send("account")).reputation[pat]).toBe(0);
  expect(Object.values(siteSource(ctx.s).copies)[0]!.answers).toEqual([]);
  await doing(q, { action: "accept", answer: a, value: true }, 409);
  let seen: any;
  act = (tool) => (seen = tool("read_thread"));
  await send(`q/${q}/turn`, { who: sam });
  await settle();
  expect(seen.answers[0].closed).toEqual({
    reason: "It relies on something that does not exist.",
    note: "No such flag",
  });
  const open = await doing(q, { action: "close", answer: a, reason: null });
  expect(open).toMatchObject({ count: 1, verified: 1 });
  expect(open.posts[0]).toMatchObject({ closed: null, closed_note: "" });
});
it("points duplicates at one main question and counts them", async () => {
  const [main, second, third] = ["One", "Two", "Three"].map((title) =>
    add({ title }),
  );
  const same = (q: string, target: string | null, status = 200) =>
    doing(q, { action: "duplicate", target }, status);
  await same(third!, second!);
  // The one that pointed at Two follows it to One.
  await same(second!, main!);
  expect((await send("q/" + third)).main).toEqual({ id: main, title: "One" });
  expect((await send("q/" + main)).repeats).toBe(2);
  await same(main!, third!, 409);
  await same(main!, main!, 409);
  expect((await send("archive?term=is:duplicate")).items).toHaveLength(2);
  expect((await send("account")).badges.mine["Groundhog Day"]).toBe(1);
  // A discarded draft still counts as having asked.
  await send(`q/${third}/delete`, {});
  expect((await send("q/" + main)).repeats).toBe(2);
  await same(second!, null);
  expect((await send("q/" + main)).repeats).toBe(1);
  await send(`q/${main}/delete`, {});
  expect((await send("q/" + third)).main).toBeUndefined();
  await send(`q/${main}/purge`, {});
  expect(ctx.s.get(third!).duplicate).toBeNull();
});
it("pays a bounty from the author to the voice whose answer worked", async () => {
  for (let i = 0; i < 9; i++) add({ title: "Q" + i });
  const q = add({ title: "Stuck" });
  const first = await answered(q, sam, "First idea");
  act = (tool) => tool("edit_post", { id: first, text: "Second idea" });
  await tried(q, first, "failed");
  await settle();
  let seen: any;
  act = (tool) => {
    seen = tool("read_thread");
    tool("post_answer", { text: "Third idea" });
  };
  const offer = (amount: number, status = 200, who = pat) =>
    send(
      `q/${q}/bounty`,
      { who, amount, model: "opus", effort: "high" },
      status,
    );
  await offer(100, 409); // It has 50.
  await offer(30, 400);
  await offer(25, 400, "ollama" as typeof pat);
  expect((await send("account")).stats.spent).toBe(0);
  await offer(25);
  await settle();
  const turn = taken.at(-1)!;
  expect(turn.who).toMatchObject({ model: "opus", effort: "high" });
  expect(turn.opening).toContain("bounty of 25");
  expect(seen.answers[0].earlier_versions).toEqual(["First idea"]);
  expect(ctx.s.one("SELECT model FROM profiles WHERE id=?", pat)!.model).toBe(
    "sonnet",
  );
  await offer(25, 409); // One at a time.
  expect((await send("account")).stats.spent).toBe(25);
  const won = ctx.s.thread(q).posts.at(-1)!.id;
  await tried(q, won, "worked");
  const { reputation, badges } = await send("account");
  expect(reputation).toEqual({ [pat]: 50, [sam]: 0 });
  expect(badges.voices[pat]).toEqual({ "Nailed It": 1, "Bounty Hunter": 1 });
  expect(badges.mine.Patron).toBe(1);
  await doing(q, { action: "award", answer: first }, 409);
  await send(`q/${q}/delete`, {});
  await send(`q/${q}/purge`, {});
  expect(ctx.s.all("SELECT * FROM bounties")).toEqual([]);
});
it("brings a solved question back and has a voice grade the attempt", async () => {
  const q = add({ title: "Old" });
  const a = await answered(q);
  expect((await send("review")).untried).toHaveLength(1);
  await send(`q/${q}/recall`, { attempt: "x", score: 9 }, 409);
  await tried(q, a, "worked");
  expect(await send("review")).toMatchObject({ recall: [], untried: [] });
  ctx.s.run("UPDATE outcomes SET created=datetime('now','-8 days')");
  expect((await send("review")).recall).toEqual([{ id: q, title: "Old" }]);
  let results: any[] = [];
  act = (tool) =>
    (results = [
      tool("post_answer", { text: "No" }),
      tool("post_comment", { text: "No" }),
      tool("grade", { score: 9, feedback: "You had it." }),
      tool("grade", { score: 1, feedback: "Again" }),
    ]);
  await send(`q/${q}/recall`, { attempt: "I would try this", who: pat });
  await settle();
  expect(results.map((r) => !!r.error)).toEqual([true, true, false, true]);
  expect(taken.at(-1)!.opening).toContain("I would try this");
  expect(ctx.s.thread(q).recalls).toMatchObject([
    { score: 9, author: "Pat", attempt: "I would try this" },
  ]);
  expect((await send("review")).recall).toEqual([]);
  expect((await send("account")).badges.mine.Elephant).toBe(1);
  // Members cannot grade.
  act = (tool) => (results = [tool("grade", { score: 1, feedback: "x" })]);
  await send(`q/${q}/turn`, { who: pat });
  await settle();
  expect(results[0].error).toBeTruthy();
  await send(`q/${q}/delete`, {});
  await send(`q/${q}/purge`, {});
  expect(ctx.s.all("SELECT * FROM recalls")).toEqual([]);
});
it("keeps a timeline of what happened, without the noise", async () => {
  const q = add({ title: "History" });
  const a = await answered(q);
  const vote = (value: number) =>
    doing(q, { action: "vote", answer: a, value });
  await vote(1);
  await vote(0); // A slip leaves nothing behind.
  await vote(1);
  await vote(-1);
  await doing(q, { action: "accept", answer: a, value: true });
  await tried(q, a, "worked");
  await doing(q, { action: "close", answer: a, reason: "outdated" });
  await doing(q, { action: "closeQuestion", reason: "typo" });
  await send(`q/${q}/delete`, { post: a });
  const events = await send(`q/${q}/timeline`);
  const brief = events.map((e: any) => [e.kind, e.who, e.detail].join("|"));
  expect(brief.toSorted()).toEqual(
    [
      ...["revision||1", "answer|Pat|Try this", "vote||▼", "accept||"],
      ...["outcome||worked", "closeAnswer||outdated", "close||typo"],
      "delete||",
    ].toSorted(),
  );
  const dates = events.map((e: any) => e.at);
  expect(dates).toEqual(dates.toSorted().reverse());
  await send(`q/${q}/delete`, {});
  await send(`q/${q}/purge`, {});
  expect(ctx.s.all("SELECT * FROM events")).toEqual([]);
  await send(`q/${q}/timeline`, undefined, 404);
});
it("marks a voice's comment as read, and nothing more", async () => {
  const q = add({ title: "Read" });
  act = (tool) => tool("post_comment", { text: "Which one?" });
  await send(`q/${q}/turn`, { who: pat });
  await settle();
  const comment = ctx.s.thread(q).posts[0]!.id;
  const before = await send("account");
  const read = (value: boolean, id = comment, status = 200) =>
    doing(q, { action: "read", comment: id, value }, status);
  expect((await read(true)).posts[0].vote).toBe(1);
  const after = await send("account");
  expect([after.reputation, after.badges]).toEqual([
    ...[before.reputation, before.badges],
  ]);
  expect(await send(`q/${q}/timeline`)).toHaveLength(2);
  let seen = "";
  act = (tool) => (seen = JSON.stringify(tool("read_thread")));
  await send(`q/${q}/turn`, { who: pat });
  await settle();
  expect(seen).toContain("Which one?");
  expect(seen).not.toMatch(/read"|vote|helped/);
  expect((await read(false)).posts[0].vote).toBe(0);
  // Not for answers, nor for your own words.
  await read(true, await answered(q), 409);
});
it("makes one backup for a whole upgrade", () => {
  const old = mkdtempSync(join(tmpdir(), "np-old-"));
  try {
    const db = new DatabaseSync(join(old, "archive.sqlite"));
    for (const n of [1, 2, 3])
      db.exec(readFileSync(new URL(`./00${n}.sql`, import.meta.url), "utf8"));
    db.close();
    store(old).db.close();
    store(old).db.close();
    const backups = readdirSync(old).filter((f) => f.startsWith("backup-"));
    expect(backups).toHaveLength(1);
    const copy = new DatabaseSync(join(old, backups[0]!), { readOnly: true });
    expect(copy.prepare("PRAGMA user_version").get()).toEqual({
      user_version: 3,
    });
    copy.close();
  } finally {
    rmSync(old, { recursive: true, force: true });
  }
});
it("follows tags through a merge", async () => {
  for (const tag of ["js", "javascript", "css"]) add({ title: tag });
  for (const [i, tag] of ["js", "javascript", "css"].entries()) {
    const q = ctx.s.list("", false)[i]!.id;
    const draft = { ...blank, pointer: "P", title: tag, tags: [tag] };
    ctx.s.tx(() => ctx.s.save(q, 1, draft));
  }
  const following = { watched: ["js"], ignored: ["javascript", "css"] };
  await send("settings", { following });
  expect((await send("archive")).following).toEqual(following);
  await send("tag/merge", { from: "js", into: "javascript" });
  expect((await send("archive")).following).toEqual({
    ...{ watched: ["javascript"], ignored: ["css"] },
  });
});
it("keeps voices, bookmarks, links and edits as the author sets them", async () => {
  const [q, other] = [add({ title: "One" }), add({ title: "Two" })];
  const voice = {
    ...{ id: randomUUID(), name: "Kim", provider: "ollama", model: "small" },
    ...{ route: "", card: "Terse", effort: "" },
  };
  const { answering, profiles } = await send("profile", {
    ...{ ...voice, answers: true },
  });
  // Someone real answers now, so the simulator stops.
  expect(answering).toEqual([voice.id]);
  expect(profiles).toContainEqual(voice);
  await send("profile", { ...voice, id: randomUUID() }, 409); // Same name.
  await send("profile", { ...voice, model: "" }, 400);
  await send("profile", { ...voice, provider: "practice" }, 400);
  await send("settings", { answering: ["claude"] }, 409); // Not set up yet.
  await send("settings", { answering: [voice.id, pat, pat] });
  expect((await send("account")).answering).toEqual([voice.id, pat]);
  await send("profile", { ...voice, answers: false });
  expect((await send("account")).answering).toEqual([pat]);
  // A change to a voice says nothing about who answers.
  await send("profile", { ...voice, card: "Kind" });
  expect((await send("account")).answering).toEqual([pat]);
  expect((await doing(q, { action: "bookmark", value: true })).bookmark).toBe(
    1,
  );
  await doing(q, { action: "link", target: q }, 409);
  await doing(q, { action: "link", target: other });
  // A link shows from both ends.
  expect((await send("q/" + other)).links).toEqual([{ id: q, title: "One" }]);
  const said = { type: "comment", version: 1, parent: null, body: "Frist" };
  const { posts } = await doing(q, { action: "post", ...said });
  const edited = await doing(q, {
    ...{ action: "edit", post: posts[0].id, body: "First" },
  });
  expect(edited.posts[0]).toMatchObject({ body: "First", history: ["Frist"] });
  const theirs = await answered(q);
  await doing(q, { action: "edit", post: theirs, body: "Mine now" }, 409);
  await send(`q/${q}/delete`, { post: theirs });
  expect((await send("q/" + q)).count).toBe(0);
  await send(`q/${q}/restore`, { post: theirs });
  expect((await send("q/" + q)).count).toBe(1);
  const [reply] = await send("inbox");
  expect(reply).toMatchObject({ id: theirs, bot: pat, seen: 0 });
  // A page that has not shown it yet cannot mark it.
  const mark = async (how: object) => (await send("inbox", how))[0].seen;
  expect(await mark({ upTo: 0 })).toBe(0);
  expect(await mark({ posts: [theirs], seen: true })).toBe(1);
  expect(await mark({ posts: [theirs], seen: false })).toBe(0);
  expect(await mark({ upTo: reply.seq })).toBe(1);
});
it("backs up, rebuilds the search and shuts down on request", async () => {
  const q = add({ title: "Findable" });
  const { file } = await send("backup", {});
  const copy = new DatabaseSync(file, { readOnly: true });
  expect(copy.prepare("SELECT id FROM questions").get()).toEqual({ id: q });
  copy.close();
  ctx.s.run("DELETE FROM search");
  const found = async () => (await send("archive?term=findable")).items.length;
  expect(await found()).toBe(0);
  await send("rebuild", {});
  expect(await found()).toBe(1);
  await send("restart", {}, 404); // Only when Windows runs it.
  await send("shutdown", {});
  await vi.waitFor(() => {
    expect(ctx.s.db.isOpen).toBe(false);
  });
});
it("answers nobody without the session, on any route", async () => {
  const routes = [
    ...readFileSync(new URL("./api.ts", import.meta.url), "utf8").matchAll(
      /app\.(get|post)\(\s*"(\/api\/[^"]+)"/g,
    ),
  ].map(([, method, url]) => ({
    method: method!.toUpperCase() as "GET" | "POST",
    url: url!.replace(/:\w+/g, randomUUID()),
  }));
  expect(routes.length).toBeGreaterThan(40);
  const real = { host: ctx.host, "x-nullpointer": ctx.session };
  for (const { method, url } of routes)
    for (const headers of [
      { host: ctx.host },
      { host: ctx.host, "x-nullpointer": "guess" },
      { ...real, host: "evil.test" },
      { ...real, origin: "https://evil.test" },
      // What a snippet's frame would send.
      { ...real, origin: "null" },
    ]) {
      const { statusCode } = await ctx.app.inject({
        ...{ method, url, headers },
        ...(method === "POST" ? { payload: {} } : {}),
      });
      expect([url, statusCode]).toEqual([url, 403]);
    }
});
it("loosens the script policy for the snippet page alone", async () => {
  const policy = async (url: string) =>
    String(
      (await ctx.app.inject({ url, headers: { host: ctx.host } })).headers[
        "content-security-policy"
      ],
    );
  expect(await policy("/sandbox.html")).toMatch(
    /^sandbox allow-scripts; default-src 'none'/,
  );
  for (const url of ["/", "/sandbox.html/", "/q/sandbox.html", "/index.html"])
    expect(await policy(url)).not.toContain("unsafe-eval");
});
describe("standings", () => {
  const answer = (a: Partial<AnswerFact>): AnswerFact => ({
    ...{ id: "a", bot: "pat", author: "Pat", vote: 0, bounty: 0 },
    ...{ accepted: false, closed: false, created: "2020-01-02 00:00:00" },
    outcomes: [],
    ...a,
  });
  const question = (q: Partial<QuestionFact>): QuestionFact => ({
    ...{ id: "q", title: "Q", created: "2020-01-01 00:00:00", posted: true },
    ...{ waiting: false, duplicate: false, tags: [], upvotes: 0 },
    ...{ closed: false, condemned: false, redeemed: false },
    ...{ repeats: 0, spent: 0, recalls: [], answers: [] },
    ...q,
  });
  const result = (result: string, created = "2020-01-03 00:00:00") => ({
    ...{ result, created },
  });
  it("splits reputation by tag and lets failure outweigh a vote", () => {
    const { reputation, tagged, badges } = standings([
      question({
        tags: ["sql"],
        answers: [answer({ vote: 1, accepted: true, bounty: 100 })],
      }),
      question({
        tags: ["css"],
        answers: [answer({ vote: 1, outcomes: [result("failed")] })],
      }),
      question({
        tags: ["css", "sql"],
        answers: [answer({ outcomes: [result("failed"), result("worked")] })],
      }),
    ]);
    expect(reputation).toEqual({ pat: 150 });
    expect(tagged).toEqual({ pat: { sql: 150, css: 25 } });
    expect(badges.voices["pat"]).toEqual({
      ...{ "Confidently Wrong": 1, "Comeback Kid": 1 },
      ...{ "Bounty Hunter": 1, Specialist: 1 },
    });
  });
  it("awards the rare badges only when earned", () => {
    const mine = (q: Partial<QuestionFact>) =>
      standings([question(q)], Date.parse("2020-01-20")).badges.mine;
    const late = result("worked", "2021-01-02 00:00:00");
    expect(mine({ answers: [answer({ outcomes: [late] })] })).toMatchObject({
      ...{ Necromancer: 1, "Rubber Duck": 0, Tumbleweed: 0 },
    });
    const own = answer({ bot: null, outcomes: [result("worked")] });
    expect(mine({ answers: [own] })).toMatchObject({
      ...{ Necromancer: 0, "Rubber Duck": 1 },
    });
    const early = answer({ created: "2020-01-01 12:00:00" });
    expect(mine({ answers: [early, own] })["Rubber Duck"]).toBe(0);
    expect(mine({ created: "2019-12-01 00:00:00" }).Tumbleweed).toBe(1);
    expect(mine({ repeats: 1 })["Groundhog Day"]).toBe(0);
  });
  it("spaces out what you remember", () => {
    expect([rest(9), rest(9, 7), rest(9, 365)]).toEqual([7, 30, 365]);
    expect([rest(6, 90), rest(2, 90)]).toEqual([90, 7]);
    const solved = question({
      answers: [answer({ outcomes: [result("worked")] })],
      recalls: [{ score: 9, days: 30, created: "2020-02-01 00:00:00" }],
    });
    const on = (day: string) => queues([solved], Date.parse(day));
    expect(on("2020-02-20")).toMatchObject({
      ...{ recall: [], next: "2020-03-02 00:00:00" },
    });
    expect(on("2020-03-03").recall).toHaveLength(1);
    // Due at that very second, and then no longer "next".
    expect(on("2020-03-02")).toMatchObject({ recall: [{}], next: null });
  });
});
