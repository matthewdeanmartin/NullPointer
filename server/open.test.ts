import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import { replies } from "./open.ts";
import { publish, siteSource } from "./site.ts";
import { blank, type Draft } from "../contracts/index.ts";
import { earnedHats, season } from "../contracts/hats.ts";
import { inOrder, unknown, type Stop } from "../contracts/journey.ts";
import type { QuestionFact } from "../contracts/reputation.ts";

let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-open-"));
  ctx = await api(dir, 4317, { serve: false });
});
afterEach(async () => {
  vi.unstubAllGlobals();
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
function add(d: Partial<Draft>, site: "main" | "meta" = "main") {
  const q = randomUUID();
  ctx.s.tx(() => {
    ctx.s.create(q, { ...blank, pointer: "P", ...d }, site);
    ctx.s.snapshot(q, 1);
  });
  return q;
}
describe("the API for other programs", () => {
  let token: string;
  let q: string;
  beforeEach(async () => {
    ({ token } = await send("tokens", { name: "Script" }));
    q = add({ title: "Locks", body: "Why?", tags: ["sqlite"] });
    ctx.s.tx(() => {
      const a = ctx.s.post(q, 1, "answer", "WAL", null, "Pat", null, "pat");
      ctx.s.post(q, 1, "comment", "Thanks", a);
      ctx.s.post(q, 1, "answer", "GONE");
      ctx.s.run("UPDATE posts SET deleted='x' WHERE body='GONE'");
      ctx.s.run("UPDATE posts SET accepted=1 WHERE id=?", a);
      ctx.s.run(
        "INSERT INTO outcomes VALUES(?,?,'worked','','',CURRENT_TIMESTAMP)",
        q,
        a,
      );
      // None of this may get out.
      ctx.s.create(randomUUID(), { ...blank, title: "DRAFT_ONLY" });
      ctx.s.save(q, 1, {
        ...{ ...blank, pointer: "P", title: "UNSENT", tags: ["sqlite"] },
      });
    });
    add({ title: "BASEMENT" }, "meta");
    ctx.s.tx(() => {
      ctx.s.remove(add2("TRASH"));
    });
  });
  const add2 = (title: string) => {
    const id = randomUUID();
    ctx.s.create(id, { ...blank, pointer: "P", title });
    ctx.s.snapshot(id, 1);
    return id;
  };
  const get = (url: string, authorization = "Bearer " + token, more = {}) =>
    ctx.app.inject({
      url: "/rest/v1" + url,
      headers: { host: ctx.host, authorization, ...more },
    });
  const ask = (query: string, variables?: object) =>
    ctx.app.inject({
      ...{ method: "POST", url: "/graphql", payload: { query, variables } },
      headers: { host: ctx.host, authorization: "Bearer " + token },
    });
  it("opens only with a token that is still valid", async () => {
    for (const bad of ["", "Bearer x", "Bearer np_" + "a".repeat(32), token])
      expect((await get("/questions", bad)).statusCode).toBe(401);
    // The pages' own session is no key here, nor the other way round.
    expect(
      (await get("/questions", "", { "x-nullpointer": ctx.session }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await ctx.app.inject({
          url: "/api/account",
          headers: { host: ctx.host, authorization: "Bearer " + token },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await get("/questions", undefined, { origin: "https://evil.test" }))
        .statusCode,
    ).toBe(403);
    expect((await get("/questions")).statusCode).toBe(200);
    const [listed] = await send("tokens");
    expect(listed).toMatchObject({ name: "Script", used: expect.any(String) });
    // Not in the list, and not in the database either.
    expect(JSON.stringify(listed)).not.toContain(token);
    expect(JSON.stringify(ctx.s.all("SELECT * FROM tokens"))).not.toContain(
      token.slice(3),
    );
    await send("tokens/revoke", { id: listed.id });
    expect((await get("/questions")).statusCode).toBe(401);
  });
  it("answers what its description says, and nothing private", async () => {
    const list = (await get("/questions?search=[sqlite]")).json();
    const one = (await get("/questions/" + q)).json();
    replies["/questions"].reply.parse(list);
    replies["/questions/{id}"].reply.parse(one);
    replies["/tags"].reply.parse((await get("/tags")).json());
    replies["/posts"].reply.parse((await get("/posts")).json());
    expect(one).toMatchObject({
      ...{ title: "Locks", text: "Why?", verified: true },
      answers: [
        {
          ...{ by: "Pat", text: "WAL", accepted: true, result: "worked" },
          comments: [{ by: "me", text: "Thanks" }],
        },
      ],
    });
    const all = (await get("/questions")).body + JSON.stringify(one);
    expect(all).not.toMatch(/DRAFT_ONLY|UNSENT|BASEMENT|TRASH|GONE/);
    expect((await get("/questions/" + randomUUID())).statusCode).toBe(404);
    expect((await get("/questions?limit=1000")).statusCode).toBe(400);
    const { paths } = (await get("/openapi.json")).json();
    expect(Object.keys(paths)).toEqual(Object.keys(replies));
    // Read only, whatever the method.
    for (const method of ["POST", "PUT", "DELETE"] as const)
      expect(
        (
          await ctx.app.inject({
            ...{ method, url: "/rest/v1/questions" },
            headers: { host: ctx.host, authorization: "Bearer " + token },
          })
        ).statusCode,
      ).toBe(404);
  });
  it("answers GraphQL with the same data, within limits", async () => {
    const { data } = (
      await ask(
        "query($s: String) { questions(search: $s) { total items { title full { answers { text accepted comments { by } } } } } tags { name questions } }",
        { s: "[sqlite]" },
      )
    ).json();
    expect(data).toEqual({
      ...{ tags: [{ name: "sqlite", questions: 1 }] },
      questions: {
        total: 1,
        items: [
          {
            title: "Locks",
            full: {
              answers: [
                { text: "WAL", accepted: true, comments: [{ by: "me" }] },
              ],
            },
          },
        ],
      },
    });
    expect((await ask("{ nope }")).statusCode).toBe(400);
    expect((await ask("{ questions {")).statusCode).toBe(400);
    expect((await ask("mutation { x }")).statusCode).toBe(400);
    const greedy = `{ ${Array.from({ length: 300 }, (_, i) => `a${i}: questions { items { full { id } } }`).join(" ")} }`;
    const refused = await ask(greedy);
    expect(refused.statusCode === 400 || !!refused.json().errors).toBe(true);
  });
});
it("accepts several answers, and counts each", async () => {
  const q = add({ title: "Two ways" });
  const [a, b] = ["One", "Two"].map((text) =>
    ctx.s.tx(() => ctx.s.post(q, 1, "answer", text, null, "Pat", null, "pat")),
  );
  const accept = (answer: string, value: boolean) =>
    send(`q/${q}/action`, { action: "accept", answer, value });
  await accept(a!, true);
  expect((await accept(b!, true)).accepted).toBe(2);
  expect((await send("account")).reputation).toEqual({ pat: 30 });
  expect((await send("account")).stats.accepted).toBe(1);
  expect((await accept(a!, false)).accepted).toBe(1);
  await send(`q/${q}/delete`, { post: b });
  expect((await send("q/" + q)).accepted).toBe(0);
});
describe("journey and posts", () => {
  const stop = (s: Partial<Stop>): Stop => ({
    ...{ id: "a", kind: "job", title: "Dev", place: "Shop", from: "2020" },
    ...{ to: "", text: "", url: "" },
    ...s,
  });
  it("orders stops with today first", () => {
    const ids = inOrder([
      stop({ id: "old", to: "2021-03" }),
      stop({ id: "now", from: "2022" }),
      stop({ id: "talk", kind: "moment", from: "2021-06" }),
    ]).map((s) => s.id);
    expect(ids).toEqual(["now", "talk", "old"]);
  });
  it("keeps the address of a post when its title changes", async () => {
    const id = randomUUID();
    const post = { title: "Héllo, World!", body: "Hi", posted: true };
    const [first] = await send("articles", { id, ...post });
    expect(first.slug).toBe("hello-world");
    const all = await send("articles", { id: randomUUID(), ...post });
    expect(all.map((a: any) => a.slug).sort()).toEqual([
      ...["hello-world", "hello-world-2"],
    ]);
    const renamed = await send("articles", { id, ...post, title: "Changed" });
    expect(renamed.find((a: any) => a.id === id)).toMatchObject({
      ...{ slug: "hello-world", title: "Changed" },
    });
    await send("articles/delete", { id });
    expect(await send("articles")).toHaveLength(1);
    await send("articles/delete", { id }, 404);
  });
  it("publishes only the parts that were chosen, and withdraws them", async () => {
    add({ title: "Question" });
    const journey = {
      ...{ ...unknown, name: "Ada", headline: "Builds things" },
      ...{ about: "<script>evil()</script>\n\n**Hi**", place: "Here" },
      links: [{ label: "Code", url: "https://example.org/ada" }],
      seeking: { on: true, text: "SECRET_SEARCH" },
      stops: [stop({ title: "PRIVATE_JOB" })],
    };
    await send("settings", { journey });
    await send(
      "settings",
      { journey: { ...journey, stops: [stop({ url: "javascript:x" })] } },
      400,
    );
    const say = (title: string, posted: boolean) =>
      send("articles", {
        id: randomUUID(),
        title,
        body: title + " text",
        posted,
      });
    await say("Hello world", true);
    await say("Not ready", false);
    const base = "https://example.github.io/notes/";
    const { offered, published, ...source } = siteSource(ctx.s);
    expect(published).toEqual({});
    expect(Object.keys(offered.articles!)).toEqual(["hello-world"]);
    const input = { ...source, base, withdraw: false };
    const plain = await publish(ctx.s, input);
    expect(JSON.stringify(plain.files)).not.toMatch(
      /Ada|SECRET_SEARCH|PRIVATE_JOB|Hello world/,
    );
    const extras = { about: offered.about, articles: offered.articles };
    const site = await publish(ctx.s, { ...input, extras });
    const about = site.files!["about/index.html"]!;
    for (const mark of ["h-card", "h-resume", 'rel="me"', "<strong>Hi"])
      expect(about).toContain(mark);
    expect(JSON.stringify(site.files)).not.toMatch(
      /SECRET_SEARCH|PRIVATE_JOB|Open to work|Not ready|<script>evil/,
    );
    expect(site.files!["posts/hello-world/index.html"]).toContain("h-entry");
    expect(site.files!["index.xml"]).toMatch(/Hello world[\s\S]*pubDate/);
    // Questions keep their own index.
    expect(JSON.parse(site.files!["index.json"]!)).toHaveLength(1);
    const more = {
      ...extras,
      ...{ stops: offered.stops, seeking: offered.seeking },
    };
    const full = await publish(ctx.s, { ...input, extras: more });
    expect(full.files!["about/index.html"]).toMatch(/PRIVATE_JOB/);
    expect(full.files!["about/index.html"]).toContain("SECRET_SEARCH");
    await publish(ctx.s, { ...input, extras: more, approval: full.digest });
    expect(siteSource(ctx.s).published).toEqual(more);
    const { offered: _, published: __, ...again } = siteSource(ctx.s);
    const gone = await publish(ctx.s, {
      ...{ ...again, base, copies: {}, withdraw: true },
    });
    expect(gone.changes!["about/index.html"]).toBe("removed");
    await publish(ctx.s, {
      ...{ ...again, base, copies: {}, withdraw: true },
      approval: gone.digest,
    });
    expect(siteSource(ctx.s).published).toEqual({});
  }, 60_000);
});
describe("rising repositories", () => {
  it("asks once a day, for tags only, and trusts nothing it gets", async () => {
    add({ title: "PRIVATE_TITLE", tags: ["sqlite", "c++"] });
    const asked: string[] = [];
    let status = 200;
    vi.stubGlobal("fetch", async (url: URL) => {
      asked.push(url.href);
      const repo = (name: string, html_url: string) => ({
        ...{ full_name: name, html_url, description: "<b>x</b>" },
        stargazers_count: 5,
      });
      return Response.json(
        {
          items: [
            repo("a/b", "https://github.com/a/b"),
            repo("evil", "javascript:alert(1)"),
            repo("evil", "https://github.com.evil.test/a/b"),
          ],
        },
        { status },
      );
    });
    const [first, ...rest] = await send("rising");
    expect(rest).toEqual([]);
    expect(first).toEqual({
      ...{ name: "a/b", url: "https://github.com/a/b", about: "<b>x</b>" },
      ...{ stars: 5, tag: "sqlite" },
    });
    await send("rising");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("topic%3Asqlite");
    expect(asked[0]).not.toMatch(/PRIVATE_TITLE|c%2B/);
    // Following another tag asks again. An outage keeps quiet.
    status = 500;
    await send("settings", { following: { watched: ["css"], ignored: [] } });
    expect(await send("rising")).toEqual([
      expect.objectContaining({ name: "a/b" }),
    ]);
    await send("settings", { rising: false });
    expect(await send("rising")).toEqual([]);
  });
});
describe("RoHATSu", () => {
  it("runs from December 8 to January 6, and April has one day", () => {
    const on = (text: string) => season(new Date(text + "T12:00:00"));
    expect(
      ["2026-12-07", "2026-12-08", "2027-01-06", "2027-01-07"].map(on),
    ).toEqual([...["", "hats", "hats", ""]]);
    expect(["2027-03-31", "2027-04-01", "2027-04-02"].map(on)).toEqual([
      ...["", "retro", ""],
    ]);
  });
  it("gives hats for what happened in the season, to you and to voices", () => {
    const now = new Date("2027-01-02T12:00:00");
    const at = "2026-12-20 18:00:00";
    const fact = (q: Partial<QuestionFact>): QuestionFact => ({
      ...{ id: "q", title: "Q", created: at, posted: true, tags: [] },
      ...{ waiting: false, duplicate: false, closed: false, condemned: false },
      ...{ redeemed: false, upvotes: 0, repeats: 0, spent: 0, recalls: [] },
      answers: [],
      ...q,
    });
    const answer = (bot: string | null, more = {}) => ({
      ...{ id: "a", bot, author: "", vote: 0, accepted: false, closed: false },
      ...{ created: at, bounty: 0, outcomes: [], ...more },
    });
    const none = earnedHats(
      [fact({ created: "2026-11-01 00:00:00" })],
      [],
      now,
    );
    expect(none).toEqual({ mine: ["Just Showed Up"], voices: {} });
    const { mine, voices } = earnedHats(
      [
        fact({
          answers: [
            answer(null, { accepted: true }),
            answer("pat", {
              ...{ accepted: true, vote: 1 },
              outcomes: [{ result: "worked", created: "2027-01-01 18:00:00" }],
            }),
            answer("sam", { outcomes: [{ result: "failed", created: at }] }),
          ],
        }),
        ...[fact({}), fact({})],
      ],
      [{ created: at, posted: 1 }],
      now,
    );
    expect(mine).toEqual(
      expect.arrayContaining([
        ...["Good Taste", "Self-Help Section", "Hat Trick", "Dear Diary"],
        ...["It Works on My Machine", "Resolution"],
      ]),
    );
    expect(mine).not.toContain("Big Spender");
    expect(voices).toEqual({
      pat: ["Helping Hand", "Warm Welcome", "Chosen One", "Tried and True"],
      sam: ["Helping Hand", "Lump of Coal"],
    });
  });
});
