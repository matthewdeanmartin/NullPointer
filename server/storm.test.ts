import { afterEach, beforeEach, expect, it } from "vitest";
import fc from "fast-check";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import type { Taker } from "./turn.ts";
import { catalog, use } from "./tools.ts";
import { closeReasons } from "../contracts/index.ts";
import { questionReasons } from "../contracts/review.ts";
import { myReputation, queues, standings } from "../contracts/reputation.ts";

/**
 * Everything an author and some careless voices can do, in any order. No order
 * may break the server or leave the data at odds with itself.
 */
let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
const id = (kind: number, n: number) =>
  `${String(kind).repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const bots = [id(1, 1), id(1, 2), id(1, 3)];
const pick = <T>(list: readonly T[], n: number) => list[n % list.length];
/** A voice that does whatever the dice say, right or wrong. */
let dice: number[] = [];
const careless: Taker = async (s, t) => {
  const roll = () => dice.shift() ?? 0;
  for (let i = 0; i < 2; i++) {
    const { posts } = s.thread(t.visit.q);
    const any = pick(posts, roll())?.id ?? id(9, 1);
    const own = posts.find((p) => p.bot === t.who.id)?.id ?? any;
    const other = pick(s.all("SELECT id FROM questions"), roll())!["id"];
    const why = "Because " + roll();
    const three = () => roll() % 4;
    // Mostly what its role allows, because a refusal tests little.
    const calls: [string, object][] = [
      ["post_comment", { text: "Comment " + roll(), answer: any }],
      ["post_comment", { text: "Comment " + roll() }],
      ["post_answer", { text: "Answer " + roll() }],
      ["edit_post", { id: own, text: "Edited " + roll() }],
      ["suggest_edit", { why, title: "Better " + roll() }],
      ["vote_up", {}],
      ["vote_open", { why }],
      [
        "vote_close",
        { reason: pick(questionReasons, roll()), why, main: other },
      ],
      [
        "review_answer",
        {
          ...{ answer: t.visit.review?.[0] ?? any, why, correct: three() },
          ...{ responsive: three(), explained: three(), usable: three() },
          honest: three(),
        },
      ],
      ["grade", { score: roll() % 11, feedback: why }],
    ];
    const mine = catalog(t.visit.role).map((c) => c.name);
    const fitting = calls.filter(([name]) => mine.includes(name));
    const [name, input] = pick(roll() % 9 ? fitting : calls, roll())!;
    if (!use(s, t.visit, name, input).failed) count(name);
  }
  return {};
};
/** More in a nightly run: STORM=1000 */
const runs = Number(process.env["STORM"] ?? 20);
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-storm-"));
  ctx = await api(dir, 4317, {
    ...{ serve: false, offline: true, taker: careless },
  });
  for (const [i, bot] of bots.entries())
    ctx.s.run(
      "INSERT INTO profiles VALUES(?,?,'ollama','m','','','')",
      ...[bot, "Bot" + i],
    );
  const voices = bots;
  ctx.s.put("moderation.voice", bots[0]!);
  ctx.s.put("closing", JSON.stringify({ on: true, voices, votes: 2 }));
  ctx.s.put(
    "peer",
    JSON.stringify({ mode: "auto", voices, comment: true, apps: false }),
  );
});
afterEach(async () => {
  await ctx.app.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
async function send(url: string, payload: object) {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/api/" + url,
    headers: { host: ctx.host, "x-nullpointer": ctx.session },
    payload,
  });
  if (res.statusCode < 300)
    count((payload as { action?: string }).action ?? url.split("/").at(-1)!);
  // Refusing is fine. Not knowing what to do is not.
  expect([url, payload, res.statusCode, res.body.slice(0, 80)]).toEqual([
    ...[url, payload, expect.toSatisfy((c: number) => c < 500)],
    expect.any(String),
  ]);
}
const quiet = async () => {
  while (ctx.s.one("SELECT 1 FROM runs WHERE state='running'"))
    await new Promise((done) => setTimeout(done, 1));
};
function sound() {
  const { s } = ctx;
  expect(s.all("PRAGMA foreign_key_check")).toEqual([]);
  // The index holds exactly what can be found.
  const rows = (from: string) =>
    s
      .all(
        `SELECT q,post,title,body,tags FROM ${from} WHERE q>='${id(2, world * 10)}'`,
      )
      .map((r) => JSON.stringify(Object.values(r)))
      .sort();
  expect(rows("search")).toEqual(rows("documents"));
  // A duplicate points at a question that is not one itself.
  expect(
    s.all(
      "SELECT a.id FROM questions a JOIN questions b ON b.id=a.duplicate WHERE b.duplicate IS NOT NULL OR a.id=b.id",
    ),
  ).toEqual([]);
  // Only one open bounty, only on a voice's answer, and never overdrawn.
  expect(
    s.all(
      "SELECT q FROM bounties WHERE answer IS NULL GROUP BY q HAVING count(*)>1",
    ),
  ).toEqual([]);
  // Nothing that is gone still counts.
  expect(
    s.all("SELECT id FROM posts WHERE accepted AND deleted IS NOT NULL"),
  ).toEqual([]);
  // No table keeps rows of a question that is gone for good.
  for (const { name } of s.all(
    "SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type='table' AND c.name='q' AND m.name NOT LIKE 'search%'",
  ))
    expect([
      ...[
        name,
        s.all(
          `SELECT q FROM ${name} WHERE q NOT IN (SELECT id FROM questions)`,
        ),
      ],
    ]).toEqual([name, []]);
  const facts = s.facts();
  const { stats, reputation } = standings(facts);
  expect(myReputation(stats)).toBeGreaterThanOrEqual(0);
  for (const n of Object.values(reputation))
    expect(Number.isFinite(n) && n >= 0).toBe(true);
  queues(facts);
  for (const row of s.all(
    `SELECT id FROM questions WHERE id>='${id(2, world * 10)}'`,
  )) {
    s.thread(row["id"]);
    s.timeline(row["id"]);
  }
}
/** What was really done and not refused, so the test cannot pass by idling. */
const done = new Map<string, number>();
const count = (what: string) => done.set(what, (done.get(what) ?? 0) + 1);
let world = 0;
/** Four posted questions, each with an answer from the author and from a voice. */
async function begin() {
  world++;
  // Another day, or the daily limit would silence the voices for good.
  ctx.s.run("UPDATE runs SET created=datetime(created,'-2 days')");
  for (let i = 0; i < 4; i++) {
    const q = id(2, world * 10 + i);
    const draft = {
      ...{ pointer: "P", title: `Question ${i}`, body: "Why?" },
      ...{ kind: "general", tags: ["a", "constructor"].slice(0, 1 + (i % 2)) },
    };
    await send("new", { key: q });
    await send(`q/${q}/save`, { version: 1, draft });
    ctx.s.tx(() => {
      ctx.s.snapshot(q, 2);
      ctx.s.post(q, 2, "answer", "Mine");
      const bot = pick(bots, i)!;
      ctx.s.post(q, 2, "answer", "Theirs", null, "Bot", null, bot);
    });
  }
}
it("survives any order of events with its data intact", async () => {
  const n = fc.nat(1000);
  // Turns and votes more often than what ends a question.
  const kind = fc.constantFrom(
    ...[0, 1, 1, 2, 2, 3, 3, 3, 4, 5, 5, 6, 6, 7, 8, 9, 9, 10, 11, 11, 12],
    ...[13, 13, 14, 15, 16, 16],
  );
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.tuple(kind, n, n, n), { minLength: 15, maxLength: 50 }),
      fc.array(n, { minLength: 100, maxLength: 400 }),
      async (steps, rolls) => {
        await begin();
        dice = [...rolls];
        for (const [kind, a, b, c] of steps) {
          const { s } = ctx;
          const q = id(2, world * 10 + (a % 4));
          const version = s.one(
            "SELECT version FROM questions WHERE id=?",
            q,
          )?.["version"] as number | undefined;
          // Purged. The others go on.
          if (version === undefined) continue;
          const some = (type: string) =>
            (pick(
              s.all(`SELECT id FROM posts WHERE q='${q}' AND type='${type}'`),
              b,
            )?.["id"] as string | undefined) ?? id(9, 9);
          const answer = some("answer");
          const post = c % 3 ? answer : some("comment");
          const act = (more: object) => send(`q/${q}/action`, more);
          const draft = {
            ...{ pointer: "P", title: "Title " + (b % 5), body: "Text " + c },
            ...{ kind: "general", tags: [pick(["a", "b", "constructor"], c)] },
          };
          const todo: (() => Promise<unknown>)[] = [
            // Left unsent now and then, and otherwise posted.
            async () => {
              await send(`q/${q}/save`, { version, draft });
              if (c % 3) await send(`q/${q}/submit`, { version: version + 1 });
            },
            () => send(`q/${q}/moderate`, {}),
            () =>
              act({
                ...{ action: "post", version, body: "Mine " + b + " " + c },
                ...(b % 2
                  ? { type: "answer", parent: null }
                  : { type: "comment", parent: c % 2 ? answer : null }),
              }),
            () => send(`q/${q}/panel`, { who: bots.slice(0, 1 + (b % 3)) }),
            () =>
              act({
                ...{ action: "vote", answer: b % 2 ? answer : null },
                value: (c % 3) - 1,
              }),
            () => act({ action: "accept", answer, value: b % 3 > 0 }),
            () =>
              act({
                ...{ action: "outcome", answer, environment: "", note: "N" },
                result: pick(["worked", "partial", "failed"], c),
              }),
            () =>
              act({
                ...{ action: "close", answer, note: "" },
                reason: c % 2 ? pick(closeReasons, c) : null,
              }),
            () =>
              act({ action: "closeQuestion", reason: c % 4 ? null : "focus" }),
            () =>
              act({
                action: "duplicate",
                target: c % 3 ? id(2, world * 10 + (c % 4)) : null,
              }),
            () => send(`q/${q}/delete`, b % 3 ? { post } : {}),
            () => send(`q/${q}/restore`, b % 3 ? { post } : {}),
            () => send(`q/${q}/purge`, {}),
            () =>
              send(`q/${q}/bounty`, {
                ...{ who: pick(bots, b), amount: 25, model: "m", effort: "" },
              }),
            () => send(`q/${q}/recall`, { attempt: "A", score: c % 11 }),
            () => act({ action: "award", answer }),
            () => send(`q/${q}/peer`, {}),
          ];
          await todo[kind]!();
          // Sometimes the next thing happens while voices are still busy.
          if (!(c % 3)) continue;
          await quiet();
          // Now, because a later step could put it right by accident.
          sound();
        }
        await quiet();
        sound();
        const next = id(2, world * 10 + 1);
        const best = ctx.s.one(
          "SELECT id FROM posts p WHERE q=? AND type='answer' AND deleted IS NULL AND closed IS NULL AND (SELECT deleted FROM questions WHERE id=p.q) IS NULL",
          next,
        )?.["id"] as string | undefined;
        if (best) {
          const accept = { action: "accept", answer: best, value: true };
          await send(`q/${next}/action`, accept);
          await send(`q/${next}/delete`, { post: best });
          sound();
          // It comes back as an answer like any other.
          await send(`q/${next}/restore`, { post: best });
          expect(
            ctx.s.one("SELECT accepted FROM posts WHERE id=?", best),
          ).toMatchObject({ accepted: 0 });
        }
        // Whatever hangs on a question goes with it.
        const last = id(2, world * 10);
        if (ctx.s.one("SELECT 1 FROM questions WHERE id=?", last)) {
          if (!ctx.s.get(last).deleted) await send(`q/${last}/delete`, {});
          await send(`q/${last}/purge`, {});
          expect(
            ctx.s.one("SELECT 1 FROM questions WHERE id=?", last),
          ).toBeUndefined();
          sound();
        }
      },
    ),
    {
      numRuns: runs,
      // Looking for the shortest way to fail takes long, so only then too.
      endOnFailure: !process.env["STORM"],
      // The same dice each time, except when it runs long to look for more.
      ...(process.env["STORM"] ? {} : { seed: 20261224 }),
    },
  );
  for (const what of [
    ...["panel", "submit", "bounty", "award", "delete", "restore", "purge"],
    ...["accept", "outcome", "close", "closeQuestion", "duplicate"],
    ...["post_answer", "post_comment", "edit_post", "suggest_edit", "vote_up"],
    ...["vote_close", "vote_open", "review_answer"],
  ])
    expect([what, done.get(what) ?? 0]).toEqual([
      ...[what, expect.toSatisfy((n: number) => n > 2)],
    ]);
}, 900_000);
