import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import type { Taker } from "./turn.ts";
import { use, type Visit } from "./tools.ts";
import {
  blank,
  forPublic,
  redact,
  withoutImages,
  type Draft,
  type Post,
  type Profile,
} from "../contracts/index.ts";
import { parseQuery } from "../contracts/query.ts";
import {
  queues,
  rest,
  standings,
  type AnswerFact,
  type QuestionFact,
} from "../contracts/reputation.ts";
import { wakes } from "../contracts/wake.ts";
import { homeless } from "./doctor.ts";
import { pairing } from "./pairing.ts";

/** Things that people really type, and that once went wrong or could. */
let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
let act: Taker = async () => ({});
const pat = randomUUID();
const sam = randomUUID();
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-edges-"));
  act = async () => ({});
  ctx = await api(dir, 4317, {
    ...{ serve: false, offline: true },
    taker: (s, t, site) => act(s, t, site),
  });
  for (const [id, name] of [
    [pat, "Pat"],
    [sam, "Sam"],
  ])
    ctx.s.run(
      "INSERT INTO profiles VALUES(?,?,'claude','sonnet','','','')",
      ...[id!, name!],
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
function add(d: Partial<Draft>) {
  const q = randomUUID();
  ctx.s.tx(() => {
    ctx.s.create(q, { ...blank, pointer: "P", title: "T", ...d });
    ctx.s.snapshot(q, 1);
  });
  return q;
}
const visit = (q: string, more: Partial<Visit> = {}): Visit => ({
  ...{ q, who: ctx.s.voice(pat)!, role: "member", run: randomUUID() },
  ...{ calls: [], posts: [] },
  ...more,
});
const titles = (term: string) =>
  ctx.s
    .list(term, false)
    .map((q) => q.title)
    .sort();

describe("search", () => {
  it("leaves out a word, not every text with those letters in it", () => {
    add({ title: "Which algorithm sorts fastest?" });
    add({ title: "Why does go vet complain?" });
    add({ title: "Is JavaScript single threaded?" });
    add({ title: "Is Java dead?" });
    expect(titles("-go")).not.toContain("Why does go vet complain?");
    expect(titles("-go")).toContain("Which algorithm sorts fastest?");
    expect(titles("is -java")).toEqual(["Is JavaScript single threaded?"]);
    // With quotes it is about the letters.
    expect(titles('-"java"')).toHaveLength(2);
  });
  it("does not look for a dash between words", () => {
    add({ title: "database locked" });
    expect(titles("database - locked")).toEqual(["database locked"]);
    expect(titles('database "" locked')).toEqual(["database locked"]);
    expect(parseQuery("a && b").phrases).toEqual(["&&"]);
  });
  it("does not tell others what is only in an unsent edit", async () => {
    const q = add({ title: "Contract question", body: "Is this usual?" });
    ctx.s.tx(() =>
      ctx.s.save(q, 1, {
        ...{ ...blank, pointer: "P", title: "Contract question" },
        ...{ body: "They offered zanzibar money", tags: ["severance"] },
      }),
    );
    // The author finds it.
    expect(titles("zanzibar")).toHaveLength(1);
    const { token } = await send("tokens", { name: "Script" });
    const other = add({ title: "Something else" });
    for (const secret of ["zanzibar", "[severance]", '"zanzibar money"']) {
      const res = await ctx.app.inject({
        url: "/rest/v1/questions?search=" + encodeURIComponent(secret),
        headers: { host: ctx.host, authorization: "Bearer " + token },
      });
      expect([secret, res.json().total]).toEqual([secret, 0]);
      const seen = use(ctx.s, visit(other), "search_questions", {
        query: secret,
      });
      expect([secret, seen.output]).toEqual([secret, "[]"]);
    }
    // What was posted is still found, however it is typed.
    for (const known of ["contract", "CONTRACT quest", '"is this usual"'])
      expect(
        JSON.parse(
          use(ctx.s, visit(other), "search_questions", { query: known }).output,
        ),
      ).toHaveLength(1);
  });
});
describe("names in comments", () => {
  const voices = [
    { id: "p", name: "Pat", model: "m" },
    { id: "c", name: "Claude", model: "m" },
  ] as Profile[];
  const called = (text: string, posts: Post[] = []) =>
    wakes(text, null, posts, voices).map((v) => v.name);
  it("finds a name after a longer word that starts the same", () => {
    expect(called("Ask @Patricia or @Pat")).toEqual(["Pat"]);
  });
  it("does not take an email address for a call, which would cost a turn", () => {
    expect(called("I wrote to support@claude.ai about it")).toEqual([]);
    expect(called("(@claude, thoughts?)")).toEqual(["Claude"]);
  });
});
describe("tags that are also words in JavaScript", () => {
  const fact = (tag: string): QuestionFact => ({
    ...{ id: "q", title: "T", created: "2026-01-01 00:00:00", posted: true },
    ...{ waiting: false, duplicate: false, closed: false, condemned: false },
    ...{ redeemed: false, tags: [tag], upvotes: 0, repeats: 0, spent: 0 },
    recalls: [],
    answers: [
      {
        ...{ id: "a", bot: "pat", author: "Pat", vote: 1, accepted: false },
        ...{ closed: false, created: "2026-01-01 00:00:00", bounty: 0 },
        outcomes: [],
      },
    ],
  });
  it.each(["constructor", "toString", "__proto__", "css"])(
    "counts reputation in %s",
    (tag) => {
      const { tagged } = standings([fact(tag)]);
      expect(Object.entries(tagged["pat"]!)).toEqual([[tag, 10]]);
    },
  );
});
describe("the rules of the game, at their edges", () => {
  const created = "2025-01-01 00:00:00";
  const answer = (more: Partial<AnswerFact> = {}): AnswerFact => ({
    ...{ id: "a", bot: "pat", author: "Pat", vote: 0, accepted: false },
    ...{ closed: false, created, bounty: 0, outcomes: [] },
    ...more,
  });
  const asked = (answers: AnswerFact[]): QuestionFact => ({
    ...{ id: "q", title: "T", created, posted: true, waiting: false },
    ...{ duplicate: false, closed: false, condemned: false, redeemed: false },
    ...{ tags: [], upvotes: 0, repeats: 0, spent: 0, recalls: [], answers },
  });
  const tried = (result: string, on = created) => [{ result, created: on }];
  const badges = (...answers: AnswerFact[]) => {
    const { mine, voices } = standings([asked(answers)]).badges;
    return { mine, pat: voices["pat"] ?? {} };
  };
  it("lists as untried what a voice wrote, that is open and has no result", () => {
    const list = (a: Partial<AnswerFact>) =>
      queues([asked([answer(a)])]).untried.length;
    expect(list({})).toBe(1);
    expect(list({ bot: null })).toBe(0);
    expect(list({ closed: true })).toBe(0);
    expect(list({ outcomes: tried("failed") })).toBe(0);
    // Once something worked, the others need no trying.
    const solved = answer({ id: "b", outcomes: tried("worked") });
    expect(queues([asked([answer(), solved])]).untried).toEqual([]);
  });
  it("calls it confidently wrong only if you liked it and it failed", () => {
    const wrong = (vote: number, result: string) =>
      badges(answer({ vote, outcomes: tried(result) })).pat[
        "Confidently Wrong"
      ];
    expect(wrong(1, "failed")).toBe(1);
    for (const [vote, result] of [
      [1, "worked"],
      [0, "failed"],
      [-1, "failed"],
      [1, "partial"],
    ] as const)
      expect([vote, result, wrong(vote, result)]).toEqual([
        ...[vote, result, undefined],
      ]);
  });
  it("gives a longer rest from 8 on, the same from 5, and starts over below", () => {
    expect([4, 5, 7, 8, 10].map((n) => rest(n, 30))).toEqual([
      ...[7, 30, 30, 90, 90],
    ]);
    expect([rest(10), rest(10, 365), rest(6)]).toEqual([7, 365, 7]);
  });
  it("needs a full year for Necromancer, and to be first for Rubber Duck", () => {
    const after = (on: string) =>
      badges(answer({ outcomes: tried("worked", on) })).mine["Necromancer"];
    expect(after("2026-01-01 00:00:00")).toBe(1);
    expect(after("2025-12-31 23:59:59")).toBe(0);
    const mine = (at: string) =>
      badges(
        answer(),
        answer({
          ...{ id: "b", bot: null, created: at },
          outcomes: tried("worked"),
        }),
      ).mine["Rubber Duck"];
    expect(mine("2024-12-31 23:59:59")).toBe(1);
    expect(mine(created)).toBe(0);
  });
  it("lets in twenty browsers and no more", () => {
    const devices = pairing(ctx.s);
    for (let i = 0; i < 20; i++)
      expect(devices.pair(devices.code().code, "Browser " + i)).toBeTruthy();
    expect(() => devices.pair(devices.code().code, "One more")).toThrow();
    expect(devices.list()).toHaveLength(20);
  });
});
describe("images and links with brackets in their text", () => {
  const image = randomUUID();
  it("keeps the address of a private image out", () => {
    const text = `See ![array[0] is wrong](/images/${image}) here`;
    expect(withoutImages(text)).toBe(
      "See [Image not included: array[0] is wrong] here",
    );
  });
  it("keeps private links out of a public page", () => {
    const text = `Like [items[0] fails](/q/${image}) and [plain](/q/${image})`;
    expect(forPublic(text)).toBe("Like items[0] fails and plain");
  });
});
describe("votes to close as a duplicate", () => {
  it("still count when the first voter's original was deleted since", () => {
    const [q, gone, main] = [
      add({ title: "Again" }),
      add({ title: "Deleted later" }),
      add({ title: "The original" }),
    ];
    ctx.s.put(
      "closing",
      JSON.stringify({ on: true, voices: [pat, sam], votes: 2 }),
    );
    const vote = (who: string, target: string) =>
      use(
        ctx.s,
        visit(q, { role: "closer", who: ctx.s.voice(who)! }),
        "vote_close",
        { reason: "duplicate", why: "Same", main: target },
      );
    expect(vote(pat, gone).failed).toBe(false);
    ctx.s.tx(() => ctx.s.remove(gone));
    expect(vote(sam, main)).toMatchObject({ failed: false });
    // Pat's vote points nowhere now, so one valid vote is not enough.
    expect(ctx.s.get(q).closed).toBeNull();
    expect(vote(pat, main).failed).toBe(false);
    expect(ctx.s.thread(q)).toMatchObject({
      ...{ closed: "duplicate", duplicate: main },
    });
  });
});
describe("looking for secrets while typing", () => {
  it("is quick with one very long word, and still finds what it should", () => {
    const began = performance.now();
    // As when someone pastes a file as base64. This took eight seconds.
    for (const long of ["a".repeat(80_000), "a.".repeat(40_000)])
      expect(redact(long)).toBe(long);
    expect(performance.now() - began).toBeLessThan(1000);
    for (const [text, hidden] of [
      ["mail joe.doe+x@example.com now", "mail [redacted] now"],
      ["on db-1.prod.internal today", "on [redacted] today"],
      ["key sk-abcdefgh12345678", "key [redacted]"],
      ["at 192.168.1.48", "at [redacted]"],
    ])
      expect(redact(text!)).toBe(hidden);
  });
});
describe("the doctor's report", () => {
  it("does not garble paths when the home folder is the root", () => {
    expect(homeless("/usr/bin/codex", "~", "/")).toBe("/usr/bin/codex");
  });
});
