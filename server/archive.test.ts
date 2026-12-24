import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import { prepare } from "./provider.ts";
import { use, type Visit } from "./tools.ts";
import { siteSource } from "./site.ts";
import { store } from "./store.ts";
import { blank, simulator, type Draft } from "../contracts/index.ts";
import { parseQuery } from "../contracts/query.ts";

let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-archive-"));
  ctx = await api(dir, 4317, { serve: false });
});
afterEach(async () => {
  await ctx.app.close();
  rmSync(dir, { recursive: true, force: true });
});
function add(d: Partial<Draft>, answer?: string) {
  const q = randomUUID();
  const { s } = ctx;
  s.tx(() => {
    s.create(q, { ...blank, pointer: "Programming", ...d });
    if (s.get(q).title) s.snapshot(q, 1);
    if (answer) s.post(q, 1, "answer", answer);
  });
  return q;
}
async function send(url: string, payload?: object, status = 200) {
  const { app, host, session } = ctx;
  const res = await app.inject({
    method: payload ? "POST" : "GET",
    url: "/api/" + url,
    headers: { host, "x-nullpointer": session },
    payload,
  });
  expect(res.statusCode).toBe(status);
  return res.json();
}
const find = async (term: string) =>
  (await send("archive?term=" + encodeURIComponent(term))).items.map(
    (i: { id: string }) => i.id,
  );

describe("search", () => {
  it("separates filters from code and prose", () => {
    expect(
      parseQuery(
        '[Python] -[js] "a b" -old is:verified answers:>=2 node:sqlite',
      ),
    ).toMatchObject({
      tags: ["python"],
      notTags: ["js"],
      phrases: ["a b"],
      notWords: ["old"],
      is: ["verified"],
      answers: { op: ">=", n: 2 },
      words: ["node", "sqlite"],
      problems: [],
    });
    expect(parseQuery("C++ templates").phrases).toEqual(["C++"]);
    expect(parseQuery("why slow?").phrases).toEqual([]);
    expect(parseQuery("is:nice answers:many").problems).toHaveLength(2);
  });
  it("filters by tag, state, count, pointer and exact text", async () => {
    const a = add(
      { title: "Locked database", tags: ["sqlite"], kind: "debugging" },
      "Set busy_timeout. SQLITE_BUSY: database is locked",
    );
    const b = add({ title: "Database locked on Windows", tags: ["sqlite"] });
    const c = add({ title: "Crisp tofu", pointer: "Cooking" });
    expect(await find("[sqlite]")).toHaveLength(2);
    expect(await find("[sqlite] -windows")).toEqual([a]);
    expect(await find('"database is locked"')).toEqual([a]);
    expect(await find("answers:0 locked")).toEqual([b]);
    expect(await find("pointer:cooking")).toEqual([c]);
    expect(await find("type:debugging")).toEqual([a]);
    expect(await find("-is:answered -[sqlite]")).toEqual([c]);
    expect(await find("is:verified")).toEqual([]);
    expect(await find('"%" OR title:x*')).toEqual([]);
  });
});
describe("similar questions", () => {
  it("finds a rewording across topics and in answers, and ignores the rest", async () => {
    const slow = add({ title: "Why is my Python loop slow?" }, "Use a set");
    const lock = add(
      { title: "Flaky writes", pointer: "Databases" },
      "This is the SQLITE_BUSY error. Raise the busy timeout.",
    );
    add({ title: "Crisp tofu", pointer: "Cooking" });
    const ask = async (text: string, except?: string) =>
      (await send("similar", { text, except })).map((s: any) => s.id);
    expect(await ask("python loops are slow, how to speed up")).toEqual([slow]);
    expect(await ask("sqlite_busy timeout error")).toEqual([lock]);
    expect(await ask("Why is my Python loop slow?", slow)).toEqual([]);
    expect(await ask("How do I train a parrot to talk?")).toEqual([]);
    expect(await ask("why is the")).toEqual([]);
    ctx.s.tx(() => ctx.s.remove(slow));
    expect(await ask("python loop slow")).toEqual([]);
  });
});
describe("tags", () => {
  it("merges everywhere without undoing a review", async () => {
    const { s } = ctx;
    const a = add({ title: "One", tags: ["js"] });
    const b = add({ title: "Two", tags: ["js", "javascript"] });
    s.run("UPDATE tags SET description='The language' WHERE tag='js'");
    await send("tag/merge", { from: "js", into: "JavaScript" });
    expect(s.get(a)).toMatchObject({ tags: ["javascript"], version: 1 });
    expect(s.get(b).tags).toEqual(["javascript"]);
    expect(s.get(a).status).toBe("submitted");
    expect(await find("[js]")).toHaveLength(2);
    const data = await send("archive");
    expect(data.synonyms).toEqual([{ alias: "js", tag: "javascript" }]);
    expect(data.tags).toHaveLength(1);
    expect(data.tags[0].description).toBe("The language");
    // The submitted version still says js. The public copy uses the new name.
    const copies = Object.values(siteSource(s).copies);
    expect(copies.map((c) => c.tags)).toEqual([["javascript"], ["javascript"]]);
    // New questions follow the merge, and a second merge keeps the first alias.
    expect(s.get(add({ title: "Three", tags: ["js"] })).tags).toEqual([
      "javascript",
    ]);
    await send("tag/merge", { from: "javascript", into: "ecmascript" });
    expect(await find("[js]")).toHaveLength(3);
    await send("tag/merge", { from: "ecmascript", into: "js" }, 409);
    await send("tag/separate", { alias: "js" });
    expect(await find("[js]")).toHaveLength(0);
  });
});
describe("delete and restore", () => {
  it("hides a deleted question everywhere until it is restored", async () => {
    const { s } = ctx;
    const q = add({ title: "Secret plan", tags: ["plan"] }, "An answer");
    await send(`q/${q}/delete`, {});
    expect(await find("secret")).toEqual([]);
    expect(await find("is:deleted secret")).toEqual([q]);
    const data = await send("archive");
    expect(data).toMatchObject({ items: [], tags: [], deleted: 1 });
    expect(siteSource(s).copies).toEqual({});
    expect((await send("account")).stats.questions).toBe(0);
    await send(`q/${q}/save`, { version: 1, draft: blank }, 409);
    await send(`q/${q}/action`, { action: "bookmark", value: true }, 409);
    await send(`q/${q}/restore`, {});
    expect(await find("secret")).toEqual([q]);
  });
  it("deletes one answer, clears its acceptance and ignores its evidence", async () => {
    const { s } = ctx;
    const q = add({ title: "Which?" }, "UNIQUEWORD");
    const post = s.thread(q).posts[0]!.id;
    await send(`q/${q}/action`, {
      ...{ action: "accept", answer: post, value: true },
    });
    await send(`q/${q}/action`, {
      ...{ action: "outcome", answer: post, result: "worked" },
      ...{ environment: "", note: "" },
    });
    expect(s.get(q).verified).toBe(1);
    await send(`q/${q}/delete`, { post });
    expect(s.get(q)).toMatchObject({ accepted: 0, verified: 0, count: 0 });
    expect(await find("uniqueword")).toEqual([]);
    await send(
      `q/${q}/action`,
      { action: "vote", answer: post, value: 1 },
      409,
    );
    await send(`q/${q}/restore`, { post });
    expect(s.get(q)).toMatchObject({ verified: 1, count: 1 });
  });
  it("purges only deleted questions, with every trace and their own images", async () => {
    const { s } = ctx;
    const [mine, shared, unsent] = [1, 2, 3].map(() => randomUUID());
    for (const id of [mine, shared, unsent])
      s.run(
        "INSERT INTO images(id,type,data) VALUES(?,'image/png',x'00')",
        id!,
      );
    const image = (id: string) => `![x](/images/${id})`;
    const q = add(
      { title: "Purge", body: image(mine!) + image(shared!) },
      "PURGED_TEXT",
    );
    const other = add({ title: "Other", body: image(shared!) });
    s.tx(() => s.run("INSERT INTO links VALUES(?,?)", other, q));
    s.tx(() => s.post(q, 1, "comment", "c", s.thread(q).posts[0]!.id));
    await send(`q/${q}/purge`, {}, 409);
    await send(`q/${q}/delete`, {});
    s.run(
      "INSERT INTO publications VALUES(?,?,'https://x.github.io/y/','{}')",
      q,
      randomUUID(),
    );
    await send(`q/${q}/purge`, {}, 409);
    s.run("UPDATE publications SET copy=NULL");
    await send(`q/${q}/purge`, {});
    await send(`q/${q}`, undefined, 404);
    expect(
      s
        .all("SELECT id FROM images")
        .map((i) => i.id)
        .sort(),
    ).toEqual([shared, unsent].sort());
    expect(s.all("PRAGMA foreign_key_check")).toEqual([]);
    expect(s.get(other).title).toBe("Other");
    expect(readFileSync(join(dir, "archive.sqlite"), "latin1")).not.toContain(
      "PURGED_TEXT",
    );
  });
});
describe("votes", () => {
  it("stores one vote per answer and rejects others", async () => {
    const q = add({ title: "Vote" }, "Yes");
    const answer = ctx.s.thread(q).posts[0]!.id;
    const vote = (value: number, status = 200) =>
      send(`q/${q}/action`, { action: "vote", answer, value }, status);
    expect((await vote(1)).posts[0].vote).toBe(1);
    expect((await vote(-1)).posts[0].vote).toBe(-1);
    expect((await vote(0)).posts[0].vote).toBe(0);
    await vote(5, 400);
  });
  it("lets the author vote on a question without earning from it", async () => {
    const q = add({ title: "Vote" });
    const before = (await send("account")).stats;
    const voted = await send(`q/${q}/action`, {
      ...{ action: "vote", answer: null, value: 1 },
    });
    expect(voted).toMatchObject({ vote: 1, score: 1, voters: [] });
    expect((await send("account")).stats).toEqual(before);
    expect((await send("archive")).items[0].score).toBe(1);
  });
});
it("warns about secrets but not about ordinary code", () => {
  const warn = (body: string) => {
    const q = add({ title: "Slow loop", body }, "One");
    ctx.s.tx(() => ctx.s.post(q, 1, "answer", "Two"));
    return prepare(ctx.s, q, {
      ...{ version: 1, key: randomUUID(), purpose: "judge", route: "" },
      ...{ provider: "practice", model: "x" },
      candidates: ctx.s.thread(q).posts.map((p) => p.id),
    }).sensitive;
  };
  expect(
    warn("for item in items:\n    if item in blocked:\n        skip()"),
  ).toBe(false);
  expect(warn("see C:\\Users\\someone\\notes.txt")).toBe(true);
  expect(warn("api_key = abc")).toBe(true);
});
describe("images", () => {
  const png = Buffer.from("\x89PNG\r\n\x1a\nrest", "latin1");
  const put = (payload: Buffer, type: string) =>
    ctx.app.inject({
      method: "POST",
      url: "/api/images",
      headers: {
        ...{ host: ctx.host, "x-nullpointer": ctx.session },
        "content-type": type,
      },
      payload,
    });
  it("accepts real images only and serves them to this site only", async () => {
    const { url } = (await put(png, "image/png")).json();
    const headers = { host: ctx.host };
    const res = await ctx.app.inject({ url, headers });
    expect(res.rawPayload.equals(png)).toBe(true);
    expect(res.headers).toMatchObject({
      "content-type": "image/png",
      "cross-origin-resource-policy": "same-origin",
      "x-content-type-options": "nosniff",
    });
    expect(
      (await ctx.app.inject({ url, headers: { host: "evil.test" } }))
        .statusCode,
    ).toBe(403);
    expect((await put(Buffer.from("<svg>"), "image/png")).statusCode).toBe(400);
    expect((await put(png, "image/svg+xml")).statusCode).toBeGreaterThan(399);
  });
  it("shows voices and public pages the description, never the image", () => {
    const { s } = ctx;
    const body = `See ![a red error](/images/${randomUUID()}) and [this](/q/${randomUUID()})`;
    const q = add({ title: "What is this?", body }, body);
    const visit: Visit = {
      ...{ q, who: simulator, role: "member", run: "" },
      calls: [],
      posts: [],
    };
    const seen =
      use(s, visit, "read_thread", {}).output +
      use(s, visit, "search_questions", { query: "red" }).output;
    expect(seen).toContain("[Image not included: a red error]");
    expect(seen + JSON.stringify(siteSource(s).copies)).not.toContain(
      "/images/",
    );
    const copies = JSON.stringify(siteSource(s).copies);
    expect(copies).toContain("and this");
    expect(copies).not.toContain("/q/");
  });
});
it("upgrades a version 3 profile", () => {
  const old = mkdtempSync(join(tmpdir(), "np-v3-"));
  try {
    const db = new DatabaseSync(join(old, "archive.sqlite"));
    for (const f of ["001.sql", "002.sql", "003.sql"])
      db.exec(readFileSync(new URL("./" + f, import.meta.url), "utf8"));
    db.prepare("INSERT INTO questions(id,version,draft) VALUES(?,1,?)").run(
      randomUUID(),
      JSON.stringify({ ...blank, title: "Kept" }),
    );
    db.close();
    const s = store(old);
    expect(s.list("", false)[0]!.title).toBe("Kept");
    s.db.close();
  } finally {
    rmSync(old, { recursive: true, force: true });
  }
});
