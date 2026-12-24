import { beforeEach, describe, expect, it } from "vitest";
import type { Thread } from "../../contracts/index.ts";
import { api, seed } from "./api";
import { consider, quote } from "../../contracts/socrates.ts";
import { seeds } from "./seed";

const settled = async (q: Thread) => {
  for (const r of q.runs)
    if (r.state === "running") await api("events/" + r.key);
  return api<Thread>("q/" + q.id);
};
async function ask(title: string, body = "") {
  const key = crypto.randomUUID();
  await api("new", { key });
  const draft = {
    pointer: "Programming",
    title,
    body,
    kind: "general",
    tags: [],
  };
  await api(`q/${key}/save`, { version: 1, draft });
  return settled(await api(`q/${key}/turn`, { who: "socrates" }));
}
const say = async (q: Thread, body: string, parent: string | null = null) =>
  settled(
    await api(`q/${q.id}/action`, {
      ...{ action: "post", type: "comment", version: q.version, body, parent },
    }),
  );
const spoken = (q: Thread) =>
  q.posts.filter((p) => p.bot === "socrates").map((p) => p.body);

beforeEach(seed);
describe("Socrates", () => {
  it("only ever replies with a question", async () => {
    let q = await ask("How do I center a div?");
    expect(q.status).toBe("revise");
    for (const text of [
      "I tried margin auto. It did nothing.",
      "It works when I set a width.",
      "Are you a real AI?",
      "ok",
      "```\ncode only\n```",
    ])
      q = await say(q, text);
    const answer = q.posts.find((p) => p.type === "answer")!;
    q = await say(q, "Is that so?", answer.id);
    q = await settled(
      await api(`q/${q.id}/action`, {
        ...{ action: "outcome", answer: answer.id, result: "failed" },
        ...{ environment: "", note: "Still on the left." },
      }),
    );
    const all = spoken(q);
    expect(all.length).toBeGreaterThanOrEqual(7);
    for (const text of all) expect(text.trim()).toMatch(/\?$/);
    expect(new Set(all).size).toBeGreaterThan(5);
    // A failed answer is edited, as a real voice would do.
    const edited = q.posts.find((p) => p.id === answer.id)!;
    expect(edited.body).toContain("Still on the left");
    expect(edited.history).toHaveLength(1);
    // It pauses before each reply, as if reading.
  }, 30_000);
  it("votes for a question with enough detail when asked to check it", async () => {
    await api("q/sqlite-locked/action", {
      ...{ action: "vote", answer: null, value: 1 },
    });
    const q = await settled(await api("q/sqlite-locked/moderate", {}));
    expect(q.voters).toEqual(["Socrates"]);
    expect(q.score).toBe(2);
    const again = await settled(await api("q/sqlite-locked/moderate", {}));
    expect(again.score).toBe(2);
  }, 10_000);
  it("chooses an opening that fits and quotes fairly", () => {
    const open = (title: string, body = "") => {
      const q = { title, body, posts: [], outcomes: [] } as unknown as Thread;
      return (consider(q, "socrates", "asked", null) as { text: string }).text;
    };
    expect(open("Why is my build slow?")).toContain("measure");
    expect(open("Postgres or SQLite?")).toContain("regret");
    expect(open("Why is the sky blue?", "At noon or at dusk")).toContain(
      "expect",
    );
    expect(open("Tofu")).toMatch(/\?$/);
    expect(quote("@Socrates, **It works** when I wait. Then no.")).toBe(
      "It works when I wait",
    );
    expect(quote("word ".repeat(60)).length).toBeLessThan(95);
  });
});
describe("the other voices", () => {
  it("all answer at once, one from your own archive", async () => {
    const key = crypto.randomUUID();
    await api("new", { key });
    const draft = {
      ...{ pointer: "Programming", title: "SQLite database is locked again" },
      ...{ body: "", kind: "debugging", tags: ["sqlite"] },
    };
    await api(`q/${key}/save`, { version: 1, draft });
    const { answering } = await api("account");
    expect(answering).toEqual(["tomas", "ines", "socrates"]);
    const q = await settled(await api(`q/${key}/panel`, { who: answering }));
    expect(q.posts.map((p) => p.bot)).toEqual(answering);
    expect(q.posts[1]!.body).toContain("](/q/sqlite-locked)");
    // New replies are unread, one at a time.
    const inbox = await api("inbox");
    const mine = inbox.filter((i: { q: string }) => i.q === key);
    expect(mine.map((i: { seen: number }) => i.seen)).toEqual([0, 0, 0]);
    const next = await api("inbox", { posts: [mine[0].id], seen: true });
    const unread = (all: { seen: number }[]) => all.filter((i) => !i.seen);
    expect(unread(next)).toHaveLength(unread(inbox).length - 1);
  }, 10_000);
  it("can be told to stop, and to moderate", async () => {
    await api("settings", { answering: ["tomas"] });
    await api("settings", { moderation: { voice: "ines", auto: false } });
    expect(await api("account")).toMatchObject({
      ...{ answering: ["tomas"], moderator: "ines" },
    });
    const q = await settled(await api("q/sqlite-locked/moderate", {}));
    expect(q.voters).toEqual(["Ines"]);
  }, 10_000);
});
describe("demo archive", () => {
  const find = async (term: string) =>
    (await api("archive?term=" + encodeURIComponent(term))).items.map(
      (i: { id: string }) => i.id,
    );
  it("searches, filters and finds similar questions", async () => {
    expect(await find("")).toHaveLength(seeds.length);
    expect(await find("[sqlite3] locked")).toEqual(["sqlite-locked"]);
    expect(await find('"unhashable type"')).toEqual(["slow-dedupe"]);
    expect(await find("is:waiting")).toEqual(["grid-overflow"]);
    expect(await find("is:verified -[python]")).toEqual(["sqlite-locked"]);
    const hits = await api("similar", { text: "sqlite database locked error" });
    expect(hits[0].id).toBe("sqlite-locked");
  });
  it("deletes, restores and purges", async () => {
    await api("q/tofu-crisp/delete", {});
    expect(await find("tofu")).toEqual([]);
    await expect(
      api("q/tofu-crisp/action", { action: "bookmark", value: true }),
    ).rejects.toThrow("409");
    await api("q/tofu-crisp/restore", {});
    expect(await find("tofu")).toEqual(["tofu-crisp"]);
    await api("q/tofu-crisp/delete", {});
    await api("q/tofu-crisp/purge", {});
    await expect(api("q/tofu-crisp")).rejects.toThrow("404");
  });
  it("closes answers, marks duplicates and pays bounties by the same rules", async () => {
    const act = (q: string, a: object) => api("q/" + q + "/action", a);
    const { id } = (await api("q/tofu-crisp")).posts[0];
    const before = (await api("account")).reputation.ines;
    const close = { action: "close", answer: id, reason: "wrong", note: "" };
    expect((await act("tofu-crisp", close)).count).toBe(1);
    // It loses the upvote and the 5 for having partly worked.
    expect((await api("account")).reputation.ines).toBe(before - 15);
    await expect(
      act("tofu-crisp", { action: "accept", answer: id, value: true }),
    ).rejects.toThrow("409");
    await act("tofu-crisp", { action: "duplicate", target: "slow-dedupe" });
    expect((await api("q/slow-dedupe")).repeats).toBe(1);
    const offer = { who: "socrates", amount: 50, model: "x", effort: "" };
    const q = await settled(await api("q/undo-pushed-commit/bounty", offer));
    expect((await api("account")).stats.spent).toBe(50);
    await act(q.id, { action: "award", answer: q.posts[0]!.id });
    expect((await api("account")).badges.voices.tomas["Bounty Hunter"]).toBe(1);
  }, 10_000);
  it("says so when something needs the installed app", async () => {
    for (const path of ["publish", "backup", "profile", "site", "cli"])
      await expect(api(path, {})).rejects.toThrow("demo");
  });
});
