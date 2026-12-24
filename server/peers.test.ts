import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import { catalog, use } from "./tools.ts";
import type { Taker, Turn } from "./turn.ts";
import { blank } from "../contracts/index.ts";
import { peerVote } from "../contracts/review.ts";

let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
type Tool = (name: string, input?: object) => any;
let acts: Partial<Record<string, (tool: Tool, t: Turn) => unknown>>;
let taken: Turn[];
const [pat, sam, kim] = [randomUUID(), randomUUID(), randomUUID()];
const taker: Taker = async (s, t) => {
  taken.push(t);
  await acts[t.visit.role]?.((name, input = {}) => {
    const { output, failed } = use(s, t.visit, name, input);
    return failed ? { error: output } : JSON.parse(output);
  }, t);
  return {};
};
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-peers-"));
  ctx = await api(dir, 4317, { serve: false, taker });
  taken = [];
  acts = {
    member: (tool, t) => tool("post_answer", { text: "By " + t.who.name }),
  };
  for (const [id, name] of [
    [pat, "Pat"],
    [sam, "Sam"],
    [kim, "Kim"],
  ])
    ctx.s.run(
      "INSERT INTO profiles VALUES(?,?,'claude','sonnet','','','')",
      ...([id, name] as [string, string]),
    );
});
afterEach(async () => {
  await ctx.app.close();
  rmSync(dir, { recursive: true, force: true });
});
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
const settle = async () => {
  await vi.waitFor(() =>
    expect(
      ctx.s.all("SELECT key FROM runs WHERE state='running'"),
    ).toHaveLength(0),
  );
  // Anything that would follow has started by now.
  await new Promise((r) => setTimeout(r, 30));
  expect(ctx.s.all("SELECT key FROM runs WHERE state='running'")).toEqual([]);
};
async function write(title: string, submit = true) {
  const q = randomUUID();
  await send("new", { key: q });
  await save(q, 1, title);
  if (submit) await send(`q/${q}/submit`, { version: 2, asking: [pat] });
  return q;
}
const save = (q: string, version: number, title: string) =>
  send(`q/${q}/save`, {
    version,
    draft: { ...blank, pointer: "P", title },
  });
const ask = async (q: string, who = pat) => {
  await send(`q/${q}/turn`, { who });
  await settle();
};
const roles = () => taken.map((t) => t.visit.role + " " + t.who.name);
const good = { correct: 3, responsive: 3, explained: 3, usable: 3, honest: 3 };
const why = "Because";
const grade =
  (scores: object = good) =>
  (tool: Tool, t: Turn) =>
    t.visit.review!.map((answer) =>
      tool("review_answer", { answer, ...good, ...scores, why }),
    );

describe("peer review", () => {
  const on = (peer: object = {}) =>
    send("settings", {
      peer: {
        ...{ mode: "auto", voices: [pat, sam, kim], comment: true, apps: true },
        ...peer,
      },
    });
  it("starts switched off, like votes to close", async () => {
    const { peer, closing } = await send("settings");
    expect(peer).toEqual({
      ...{ mode: "off", voices: [], comment: false, apps: false },
    });
    expect(closing).toEqual({ on: false, voices: [], votes: 3 });
    // Settings that another version wrote badly do not switch them on.
    for (const key of ["peer", "closing"])
      ctx.s.run("INSERT INTO settings VALUES(?,?)", key, '{"on":true}');
    expect(await send("settings")).toMatchObject({ peer, closing });
  });
  it("is off until turned on, and can wait for the button", async () => {
    const q = await write("Quiet");
    acts.reviewer = grade();
    await ask(q);
    await send(`q/${q}/peer`, {}, 409);
    await on({ mode: "asked" });
    await ask(q, sam);
    expect(roles()).toEqual(["member Pat", "member Sam"]);
    await send(`q/${q}/peer`, {});
    await settle();
    expect(roles().slice(2).sort()).toEqual([
      ...["reviewer Kim", "reviewer Pat", "reviewer Sam"],
    ]);
    // Two answers, and nobody grades their own.
    expect(ctx.s.thread(q).peers).toHaveLength(4);
    await send(`q/${q}/peer`, {}, 409);
  });
  it("ends after one round even when everyone reviews and comments", async () => {
    await on();
    const q = await write("Loop?");
    const extra: any[] = [];
    acts.reviewer = (tool, t) => {
      grade({ usable: 1 })(tool, t);
      const [answer] = ctx.s.thread(q).posts;
      extra.push(
        tool("post_comment", { text: "@Pat @Sam hello" }),
        tool("post_answer", { text: "Mine is better" }),
        tool("review_answer", { answer: answer!.id, ...good, why }),
      );
    };
    await send(`q/${q}/panel`, { who: [pat, sam, kim] });
    await settle();
    // Graded once, after the last answer was in.
    expect(taken).toHaveLength(6);
    expect(
      roles()
        .slice(3)
        .every((r) => r.startsWith("reviewer")),
    ).toBe(true);
    expect(extra.every((r) => r.error)).toBe(true);
    const { posts, peers } = ctx.s.thread(q);
    expect(peers).toHaveLength(6);
    expect(posts.filter((p) => p.type === "comment")).toHaveLength(6);
    // Its own words wake nobody, but the author's still do.
    await ask(q);
    expect(taken.filter((t) => t.visit.role === "member")).toHaveLength(4);
  });
  it("comments only when allowed and when something needs fixing", async () => {
    const comments = (q: string) =>
      ctx.s.thread(q).posts.filter((p) => p.type === "comment").length;
    const round = async (scores: object, peer: object) => {
      await on({ voices: [sam], ...peer });
      acts.reviewer = grade(scores);
      const q = await write("C");
      await ask(q);
      return [comments(q), ctx.s.thread(q).peers[0]!.vote];
    };
    expect(await round({}, {})).toEqual([0, 1]);
    expect(await round({ correct: 0 }, {})).toEqual([1, -1]);
    expect(await round({ correct: 0 }, { comment: false })).toEqual([0, -1]);
  });
  it("hides names, other reviews and your opinion from reviewers", async () => {
    await on({ mode: "asked" });
    const q = await write("Fair");
    await ask(q);
    const answer = ctx.s.thread(q).posts[0]!.id;
    for (const a of [
      { action: "vote", answer, value: 1 },
      { action: "accept", answer, value: true },
    ])
      await send(`q/${q}/action`, a);
    acts.reviewer = grade({ honest: 1 });
    await on({ mode: "asked", voices: [sam] });
    await send(`q/${q}/peer`, {});
    await settle();
    let seen = "";
    acts.reviewer = (tool) => (seen = JSON.stringify(tool("read_thread")));
    await on({ mode: "asked", voices: [kim] });
    await send(`q/${q}/peer`, {});
    await settle();
    expect(seen).toContain("By Pat"); // The answer's own words.
    expect(seen).toContain('"by":"a member"');
    expect(seen).not.toMatch(/Because|"by":"(Pat|Sam)"|accepted|helped/);
    acts.member = (tool) => (seen = JSON.stringify(tool("read_thread")));
    await ask(q);
    expect(seen).toContain("peer_reviews");
  });
  it("grades again after an edit and earns nothing", async () => {
    await on({ voices: [sam] });
    acts.reviewer = grade({ usable: 0 });
    const q = await write("Again");
    await ask(q);
    const { id } = ctx.s.thread(q).posts[0]!;
    acts.member = (tool) => tool("edit_post", { id, text: "Better" });
    acts.reviewer = grade();
    await ask(q);
    const { peers, posts } = ctx.s.thread(q);
    expect(peers).toMatchObject([{ vote: 1, author: "Sam" }]);
    expect(posts.filter((p) => p.type === "comment")).toHaveLength(1);
    expect((await send("account")).reputation[pat]).toBe(0);
    ctx.s.tx(() => ctx.s.amend(q, id, "Changed"));
    expect(ctx.s.thread(q).peers).toEqual([]);
    await send(`q/${q}/delete`, {});
    await send(`q/${q}/purge`, {});
    expect(ctx.s.all("SELECT * FROM peer_reviews")).toEqual([]);
  });
  it("derives the vote from the scores", () => {
    expect(peerVote(good)).toBe(1);
    expect(peerVote({ ...good, correct: 2 })).toBe(0);
    expect(peerVote({ ...good, explained: 1, usable: 1 })).toBe(0);
    expect(peerVote({ ...good, honest: 0 })).toBe(-1);
    // Twelve points are enough, eleven are not.
    const close = { ...good, explained: 2, usable: 2, honest: 2 };
    expect(peerVote(close)).toBe(1);
    expect(peerVote({ ...close, honest: 1 })).toBe(0);
  });
});
describe("votes to close", () => {
  const on = (closing: object = {}) =>
    send("settings", {
      closing: { on: true, voices: [pat, sam, kim], votes: 2, ...closing },
    });
  const against =
    (reason = "details") =>
    (tool: Tool, t: Turn) =>
      tool("vote_close", { reason, why: "Fix it, says " + t.who.name });
  it("is off until turned on", async () => {
    acts.closer = against();
    await write("Vague");
    await settle();
    expect(taken).toEqual([]);
    expect(catalog("member").map((t) => t.name)).not.toContain("vote_close");
    expect(catalog("moderator").map((t) => t.name)).not.toContain("vote_close");
    // Vendors' apps ask before a tool that does not say it only reads.
    const reads = (["member", "grader", "reviewer", "closer"] as const).flatMap(
      (role) =>
        catalog(role)
          .filter((t) => t.annotations.readOnlyHint)
          .map((t) => t.name),
    );
    expect([...new Set(reads)].sort()).toEqual([
      ...["read_profile", "read_question", "read_thread", "search_questions"],
      "try_js",
    ]);
  });
  it("closes with enough votes, takes no answers, and reopens after an edit", async () => {
    await on();
    acts.closer = (tool, t) =>
      t.who.name === "Kim"
        ? tool("vote_open", { why: "Fine" })
        : against()(tool, t);
    const q = await write("Vague");
    await settle();
    let now = await send("q/" + q);
    expect(now).toMatchObject({ closed: "details", closed_final: 0 });
    expect(now.closed_note).toContain("says Pat");
    expect(now.closed_note).toContain("says Sam");
    expect(now.closeVotes).toHaveLength(3);
    expect((await send("review")).closed).toEqual([{ id: q, title: "Vague" }]);
    expect((await send("archive?term=is:closed")).items).toHaveLength(1);
    await send(`q/${q}/turn`, { who: pat }, 409);
    await send(`q/${q}/panel`, { who: [pat, sam] }, 409);
    // Named in a comment, a voice may talk but not answer.
    let refused: any;
    acts.member = (tool) => (refused = tool("post_answer", { text: "Hi" }));
    await send(`q/${q}/action`, {
      ...{ action: "post", type: "comment", version: 2, parent: null },
      body: "@Pat why?",
    });
    await settle();
    expect(refused.error).toContain("closed");
    acts.closer = (tool) => tool("vote_open", { why: "Better" });
    await save(q, 2, "Clear");
    await send(`q/${q}/submit`, { version: 3 });
    await settle();
    now = await send("q/" + q);
    expect(now).toMatchObject({ closed: null, closed_note: "" });
    expect((await send("account")).badges.mine).toMatchObject({
      ...{ "Closed by Committee": 1, Redemption: 1 },
    });
    // An open question is not voted on again with each edit.
    const before = taken.length;
    await save(q, 3, "Clearer");
    await send(`q/${q}/submit`, { version: 4 });
    await settle();
    expect(taken).toHaveLength(before);
  });
  it("lets the author overrule, for good", async () => {
    await on({ voices: [pat], votes: 5 }); // One voter is enough on its own.
    acts.closer = against("opinion");
    const q = await write("Best editor?");
    await settle();
    expect(ctx.s.get(q).closed).toBe("opinion");
    await send(`q/${q}/action`, { action: "closeQuestion", reason: null });
    const before = taken.length;
    await send("settings", { moderation: { voice: sam, auto: false } });
    await send(`q/${q}/moderate`, {});
    await settle();
    expect(taken.slice(before).map((t) => t.visit.role)).toEqual(["moderator"]);
    expect(ctx.s.get(q)).toMatchObject({ closed: null, closed_final: 1 });
    await send(`q/${q}/action`, { action: "closeQuestion", reason: "typo" });
    expect((await send("account")).badges.mine["Closed by Committee"]).toBe(0);
  });
  it("points a duplicate at the main question, and undoes both", async () => {
    const main = await write("First");
    await on({ votes: 1, voices: [pat] });
    const errors: any[] = [];
    acts.closer = (tool, t) => {
      const vote = (id?: string) =>
        tool("vote_close", { reason: "duplicate", why, main: id });
      errors.push(vote(), vote(t.visit.q), vote(randomUUID()));
      vote(main);
      errors.push(vote(main));
    };
    const q = await write("Second");
    await settle();
    expect(errors.every((e) => e.error)).toBe(true);
    expect(ctx.s.thread(q)).toMatchObject({
      ...{ closed: "duplicate", main: { id: main } },
    });
    await send(`q/${q}/action`, { action: "duplicate", target: null });
    expect(ctx.s.get(q)).toMatchObject({ closed: null, duplicate: null });
  });
});
describe("when everything else goes wrong", () => {
  const post = (q: string, body: string) =>
    send(`q/${q}/action`, {
      ...{ action: "post", type: "comment", version: 2, parent: null, body },
    });
  const turns = (q: string) =>
    ctx.s.all("SELECT key FROM runs WHERE q=?", q).length;
  it("two voices that wake each other stop, and go on only for the author", async () => {
    const q = await write("Loop");
    // As if a bug let every reply call the other voice.
    acts.member = (tool, t) => {
      tool("post_comment", { text: "And another thing " + randomUUID() });
      const other = t.who.id === pat ? sam : pat;
      try {
        ctx.voices.start(q, other, "named");
      } catch {
        // The limit.
      }
    };
    await ask(q);
    await vi.waitFor(() => {
      expect(turns(q)).toBe(20);
    });
    await settle();
    expect(turns(q)).toBe(20);
    expect(await send("q/" + q)).toMatchObject({ stopped: true });
    const [last, before] = await send(`q/${q}/timeline`);
    expect(last).toMatchObject({ kind: "limit", who: "NullPointer" });
    expect(before.kind).not.toBe("limit");
    // One word from the author, and only then, starts the count again.
    acts.member = () => {};
    await post(q, "@Pat enough");
    await settle();
    expect(turns(q)).toBe(21);
    expect(await send("q/" + q)).toMatchObject({ stopped: false });
  });
  it("the database refuses, even if the code never asks", async () => {
    const q = await write("Raw");
    const speak = (bot: string | null) =>
      ctx.s.tx(() => ctx.s.post(q, 2, "comment", "x", null, "X", null, bot));
    for (let i = 0; i < 40; i++) speak(i % 2 ? pat : sam);
    expect(() => speak(pat)).toThrow(/without the author/);
    speak(null); // You can always write.
    const run = () =>
      ctx.s.run(
        "INSERT INTO runs(key,q,version,purpose,spec,state) VALUES(?,?,2,'turn','{}','done')",
        ...[randomUUID(), q],
      );
    for (let i = 0; i < 60; i++) run();
    expect(run).toThrow(/without the author/);
    // Voices have no tool that clears the count.
    const all = (
      ["member", "moderator", "grader", "reviewer", "closer"] as const
    ).flatMap((role) => catalog(role).map((t) => t.name));
    expect([...new Set(all)].sort()).toEqual([
      ...["edit_post", "grade", "post_answer", "post_comment", "read_profile"],
      ...["read_question", "read_thread", "review_answer", "search_questions"],
      ...["suggest_edit", "try_js", "vote_close", "vote_open", "vote_up"],
    ]);
    await post(q, "Back");
    speak(pat);
  });
  it("reviews and votes stop at the daily limit, on every question", async () => {
    await send("settings", {
      limits: { perQuestion: 20, perDay: 2 },
      closing: { on: true, voices: [pat, sam, kim], votes: 3 },
    });
    acts.closer = (tool) => tool("vote_open", { why });
    const q = await write("First");
    await settle();
    expect(turns(q)).toBe(2);
    const next = await write("Second");
    await settle();
    expect(turns(next)).toBe(0);
    expect((await send(`q/${next}/timeline`))[0].kind).toBe("limit");
    // What you ask for yourself is not a review.
    await ask(next);
    expect(turns(next)).toBe(1);
    for (const limits of [
      { perQuestion: 1000, perDay: 2 },
      { perQuestion: 20, perDay: -1 },
    ])
      await send("settings", { limits }, 400);
  });
  it("vendors' apps follow new answers only with permission", async () => {
    const local = randomUUID();
    ctx.s.run(
      "INSERT INTO profiles VALUES(?,'Local','ollama','small','','','')",
      local,
    );
    const peer = { mode: "auto", voices: [sam, local], comment: false };
    await send("settings", { peer });
    acts.reviewer = grade();
    const q = await write("Who may?");
    await ask(q);
    expect(roles()).toEqual(["member Pat", "reviewer Local"]);
    // Asking for it is permission.
    await send(`q/${q}/peer`, {});
    await settle();
    expect(roles().at(-1)).toBe("reviewer Sam");
    await send("settings", { peer: { ...peer, apps: true } });
    await ask(q, kim);
    expect(roles().slice(-2).sort()).toEqual([
      ...["reviewer Local", "reviewer Sam"],
    ]);
  });
});
it("limits background turns and loses none", async () => {
  const extra = randomUUID();
  ctx.s.run(
    "INSERT INTO profiles VALUES(?,'Extra','claude','sonnet','','','')",
    extra,
  );
  const voices = [pat, sam, kim, extra];
  await send("settings", { closing: { on: true, voices, votes: 4 } });
  let release = () => {};
  const gate = new Promise<void>((done) => (release = done));
  acts.closer = async (tool) => {
    await gate;
    tool("vote_open", { why });
  };
  const q = await write("Busy");
  expect(ctx.s.all("SELECT key FROM runs WHERE state='running'")).toHaveLength(
    3,
  );
  release();
  await vi.waitFor(() => expect(ctx.s.thread(q).closeVotes).toHaveLength(4));
  await settle();
});
