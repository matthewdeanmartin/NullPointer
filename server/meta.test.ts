import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import { cloned, manual, readSource, relevant, sourceFiles } from "./manual.ts";
import { siteSource } from "./site.ts";
import { catalog, use } from "./tools.ts";
import { ready, tryJs } from "./try.ts";
import type { Taker, Turn } from "./turn.ts";
import { blank } from "../contracts/index.ts";

let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
let act: (tool: (name: string, input?: object) => any, t: Turn) => unknown;
const pat = randomUUID();
const taker: Taker = async (s, t) => {
  await act((name, input = {}) => {
    const { output, failed } = use(s, t.visit, name, input);
    return failed ? { error: output } : JSON.parse(output);
  }, t);
  return {};
};
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-meta-"));
  ctx = await api(dir, 4317, { serve: false, taker });
  act = () => {};
  ctx.s.run("INSERT INTO profiles VALUES(?,'Pat','claude','x','','','')", pat);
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
async function write(title: string, site: "main" | "meta") {
  const q = randomUUID();
  await send("new", { key: q, site });
  const draft = { ...blank, pointer: "P", title, tags: [site + "-tag"] };
  await send(`q/${q}/save`, { version: 1, draft });
  await send(`q/${q}/submit`, { version: 2, asking: [pat] });
  return q;
}
const turn = async (q: string) => {
  await send(`q/${q}/turn`, { who: pat });
  await vi.waitFor(() => {
    expect(ctx.s.thread(q).runs[0]!.state).toBe("done");
  });
};
it("keeps Meta out of everything else, and everything else out of Meta", async () => {
  const main = await write("How do locks work?", "main");
  const meta = await write("How do locks work in here?", "meta");
  const ids = async (query: string) =>
    (await send("archive?" + query)).items.map((q: any) => q.id);
  expect(await ids("term=locks")).toEqual([main]);
  expect(await ids("term=locks&site=meta")).toEqual([meta]);
  const tags = (await send("archive?site=meta")).tags.map((t: any) => t.tag);
  expect(tags).toEqual(["meta-tag"]);
  expect((await send("similar", { text: "locks work" })).length).toBe(1);
  expect((await send("account")).stats.questions).toBe(1);
  expect(Object.values(siteSource(ctx.s).copies).map((c) => c.title)).toEqual([
    "How do locks work?",
  ]);
  for (const action of ["link", "duplicate"])
    await send(`q/${main}/action`, { action, target: meta }, 409);
  let seen: any[] = [];
  act = (tool) =>
    (seen = [
      tool("search_questions", { query: "locks" }),
      tool("read_question", { id: main }),
      tool("post_answer", { text: "Down here" }),
    ]);
  await turn(meta);
  expect(seen[0].map((r: any) => r.id)).toEqual([meta]);
  expect(seen[1].error).toBeTruthy();
  const answer = ctx.s.thread(meta).posts[0]!.id;
  await send(`q/${meta}/action`, { action: "vote", answer, value: 1 });
  // No reputation to earn or spend in the basement.
  expect((await send("account")).reputation).toEqual({});
  await send(
    `q/${meta}/bounty`,
    { who: pat, amount: 25, model: "x", effort: "" },
    409,
  );
});
it("lets voices in Meta read the guide, and the source only when allowed", async () => {
  const names = (where: object) => catalog("member", where).map((t) => t.name);
  expect(names({})).not.toContain("read_manual");
  expect(names({ meta: true })).toContain("read_manual");
  expect(names({ meta: true })).not.toContain("read_source");
  expect(relevant("How do I restore a backup?").map((s) => s.name)).toContain(
    "Local data and recovery",
  );
  expect(manual().length).toBeGreaterThan(15);
  let seen: any = {};
  act = (tool, t) => {
    seen = {
      system: t.system,
      guide: tool("read_manual", { section: "installation" }),
      source: tool("read_source", { path: "package.json" }),
    };
  };
  const meta = await write("Why Fastify?", "meta");
  await turn(meta);
  expect(seen.system).toContain("You are in Meta");
  expect(seen.guide.text).toContain("npm start");
  expect(seen.source.error).toBe("No such tool.");
  await send("settings", { metaSource: true });
  await turn(meta);
  if (cloned()) expect(seen.source.text).toContain('"nullpointer"');
  // Allowed or not, only in Meta.
  const main = await write("Why Fastify?", "main");
  await turn(main);
  expect(seen.source.error).toBe("No such tool.");
  expect(seen.system).not.toContain("You are in Meta");
});
it("reads only files that git tracks", () => {
  if (!cloned()) return;
  expect(sourceFiles().has("server/api.ts")).toBe(true);
  for (const path of [
    ...["../resume/README.md", ".git/config", "node_modules/zod/package.json"],
    ...["server/../../resume/README.md", "C:/Windows/win.ini", "/etc/passwd"],
    ...["", ".", "dist/client/browser/index.html"],
  ])
    expect(readSource(path)).toBeUndefined();
});
it("tries code without giving it anything to reach", async () => {
  await ready();
  const out = (code: string) => tryJs(code);
  expect(out("console.log([1, { a: 'x' }], new Set([2]))")).toEqual({
    output: '[1,{"a":"x"}] Set [2]\n',
  });
  expect(
    out("setTimeout(() => console.log('b'), 9e9); console.log('a')").output,
  ).toBe("a\nb\n");
  expect(
    out(
      "console.log(typeof process, typeof fetch, typeof require, typeof Deno, (0, eval)('typeof process'), Function('return typeof process')())",
    ).output,
  ).toBe("undefined undefined undefined undefined undefined undefined\n");
  expect(out("await import('fs')").error).toBeTruthy();
  expect(out("while (true) {}").error).toBe("Stopped after one second.");
  expect(out("nope()").error).toContain("ReferenceError");
  expect(
    out("for (let i = 0; i < 1e5; i++) console.log('spam')").output.length,
  ).toBeLessThanOrEqual(4000);
  // One bad guest does not spoil it for the next.
  expect(out("globalThis.x = 1; console.log(x)").output).toBe("1\n");
  expect(out("console.log(typeof x)").output).toBe("undefined\n");
  let tries: any[] = [];
  act = (tool) =>
    (tries = [1, 2, 3, 4, 5, 6].map((n) =>
      tool("try_js", { code: `console.log(${n})` }),
    ));
  await turn(await write("Try", "main"));
  expect(tries.map((t) => t.output ?? t.error)).toEqual([
    ...["1\n", "2\n", "3\n", "4\n", "5\n", expect.stringContaining("enough")],
  ]);
});
