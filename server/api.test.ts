import { describe, it, expect, afterEach, vi } from "vitest";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { api } from "./api.ts";
import { store } from "./store.ts";
import { type Adapter } from "./provider.ts";
import { blank } from "../contracts/index.ts";
import { buildSite, publish, siteSource } from "./site.ts";
const dirs: string[] = [];
function directory() {
  const path = mkdtempSync(join(tmpdir(), "np-"));
  dirs.push(path);
  return path;
}
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
  for (const path of dirs.splice(0))
    rmSync(path, { recursive: true, force: true });
});
async function fixture(
  adapter: Adapter = async () => ({ result: {}, usage: {} }),
) {
  const dir = directory();
  const { s, host, app, session } = await api(dir, 4317, {
    adapter,
    serve: false,
  });
  cleanup.push(() => app.close());
  const q = randomUUID();
  const d = {
    ...blank,
    title: "Why dynamic typing?",
    pointer: "Programming",
    tags: ["sqlite"],
  };
  s.tx(() => s.create(q, d));
  const post = async (path: string, payload: object, status = 200) => {
    const res = await app.inject({
      method: "POST",
      url: "/api/q/" + q + "/" + path,
      headers: { host, "x-nullpointer": session },
      payload,
    });
    expect(res.statusCode).toBe(status);
    return res.json();
  };
  const spec = {
    version: 1,
    key: randomUUID(),
    purpose: "judge",
    provider: "practice",
    model: "test",
    route: "",
  };
  return { s, q, dir, d, post, app, host, session, spec };
}
async function answers(post: (path: string, body: object) => Promise<any>) {
  let posts: { id: string }[] = [];
  for (const body of ["One", "Two"])
    ({ posts } = await post("action", {
      ...{ action: "post", version: 1, parent: null, type: "answer", body },
    }));
  return posts.map((p) => p.id);
}
describe("local API", () => {
  it("requires same origin, correct host and session", async () => {
    const { app, host, session } = await fixture();
    for (const headers of [
      { host },
      { host, origin: "https://other.test", "x-nullpointer": session },
      { host: "attacker.local", "x-nullpointer": session },
    ]) {
      expect(
        (await app.inject({ headers, url: "/api/archive" })).statusCode,
      ).toBe(403);
    }
  });
  it("runs one judge request per approved preview", async () => {
    let count = 0;
    const { post, spec, s, d } = await fixture(async () => {
      count++;
      return {
        result: { choice: 1, scores: [9, 2], rationale: "ok" },
        usage: {},
      };
    });
    const candidates = await answers(post);
    const judge = { ...spec, candidates };
    await post("run", { spec: judge, digest: "forged" }, 409);
    const { spec: shown, digest } = await post("preview", judge);
    const preview = { spec: shown, digest };
    await post("run", preview);
    await post("run", preview);
    expect(count).toBe(1);
    expect(s.one("SELECT rubric FROM evaluations")!.rubric).toBe("quality-3");
    await post("save", { version: 1, draft: { ...d, title: "Revised" } });
    await post("save", { version: 1, draft: d }, 409);
    await post(
      "run",
      { ...preview, spec: { ...preview.spec, key: randomUUID() } },
      409,
    );
    for (const purpose of ["review", "answer", "turn"])
      await post("preview", { ...spec, version: 2, purpose }, 400);
  });
  it("records a malformed verdict as a failure", async () => {
    const { post, spec, s, q } = await fixture(async () => ({
      result: { choice: "first" },
      usage: {},
    }));
    const judge = { ...spec, candidates: await answers(post) };
    const { spec: shown, digest } = await post("preview", judge);
    await post("run", { spec: shown, digest });
    await vi.waitFor(() =>
      expect(s.thread(q).runs[0]).toMatchObject({
        state: "failed",
        error: "The reply was not in the expected format.",
      }),
    );
  });
  it("cancels and recovers interrupted calls without replaying them", async () => {
    const { post, spec, s, q, host, session, app, dir } = await fixture(
      async (_, __, signal) =>
        new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(Error())),
        ),
    );
    const judge = { ...spec, candidates: await answers(post) };
    const { spec: shown, digest } = await post("preview", judge);
    await post("run", { spec: shown, digest });
    await app.inject({
      method: "POST",
      url: "/api/cancel",
      headers: { host, "x-nullpointer": session },
      payload: { key: spec.key },
    });
    expect(s.thread(q).runs[0]!.state).toBe("cancelled");
    s.run("UPDATE runs SET state='running'");
    await app.close();
    const restored = store(dir);
    expect(restored.thread(q).runs[0]!.state).toBe("interrupted");
    restored.db.close();
  });
  it("restores private outcomes and search from a consistent backup", async () => {
    const { post, s, q } = await fixture();
    const a = (
      await post("action", {
        action: "post",
        version: 1,
        parent: null,
        type: "answer",
        body: "Example code",
      })
    ).posts[0].id;
    await post("action", { action: "accept", answer: a, value: true });
    await post("action", {
      action: "outcome",
      answer: a,
      result: "worked",
      environment: "Linux",
      note: "UNIQUE_TOKEN",
    });
    const path = directory();
    copyFileSync(s.backup(), join(path, "archive.sqlite"));
    const restored = store(path);
    restored.tx(() => restored.index());
    expect(restored.list("unique", false)[0]).toMatchObject({
      id: q,
      accepted: 1,
      verified: 1,
      hit: a,
    });
    restored.db.close();
  });
});
describe("Hugo boundary", () => {
  const base = "https://example.github.io/notes/";
  it("does not execute unsafe input", () => {
    const files = buildSite(
      {
        test: {
          title: "<script>evil()</script>",
          body: "![x](https://example.org/evil) {{< nonsense >}} <script>evil()</script> [x](javascript:alert(1))",
          answers: ["你好"],
          tags: ["sqlite"],
        },
      },
      base,
    );
    expect(files["questions/test/index.html"]).not.toMatch(
      /<img|<script>evil|href="javascript:/,
    );
    expect(files["index.json"]).toContain("你好");
    // Bots get the same text, and it cannot break out of its place either.
    const data = /<script type="application\/ld\+json">([^<]*)<\/script>/.exec(
      files["questions/test/index.html"]!,
    )![1]!;
    expect(JSON.parse(data)).toMatchObject({
      "@type": "QAPage",
      mainEntity: {
        ...{ name: "<script>evil()</script>", answerCount: 1 },
        ...{ keywords: "sqlite", url: base + "questions/test/" },
        suggestedAnswer: [
          { text: "你好", url: base + "questions/test/#answer-1" },
        ],
      },
    });
    expect(files["index.xml"]).toContain("&lt;script&gt;evil()");
    expect(files["index.xml"]).not.toMatch(/<script|pubDate|0001/);
    expect(files["llms.txt"]).toContain(`(${base}questions/test/): sqlite`);
  });
  it("describes questions for bots without adding anything private", () => {
    const files = buildSite(
      {
        open: { title: "No [answer] yet?", body: "", answers: [], tags: [] },
        code: {
          ...{ title: "A & B", body: 'Use `a < b` & "quotes"', tags: ["js"] },
          answers: ["One", "Two"],
        },
      },
      base,
    );
    const about = (slug: string) =>
      JSON.parse(
        /ld\+json">([^<]*)</.exec(files[`questions/${slug}/index.html`]!)![1]!,
      ).mainEntity;
    expect(about("code")).toMatchObject({
      ...{ name: "A & B", text: "Use a < b & “quotes”", answerCount: 2 },
    });
    expect(about("open")).not.toHaveProperty("suggestedAnswer");
    const all = Object.values(files).join("");
    expect(all).not.toMatch(/acceptedAnswer|dateCreated|"author"|p-author/);
    const page = files["questions/code/index.html"]!;
    for (const mark of ["h-entry", "p-name u-url", "e-content", "p-category"])
      expect(page).toContain(mark);
    expect(page.match(/u-comment h-cite/g)).toHaveLength(2);
    expect(files["index.html"]).toContain('type="application/rss+xml"');
    expect(files["index.html"]).toContain("h-feed");
    expect(files["llms.txt"]).toContain("[No  answer  yet?]");
    // Whether a model helped is the owner's to say.
    expect(files["llms.txt"]).not.toMatch(/\bAI\b|sample/);
  });
  it("exports only approved material and withdraws it from every output", async () => {
    const { s, q, post } = await fixture();
    await post("action", {
      action: "post",
      type: "answer",
      version: 1,
      parent: null,
      body: "PRIVATE_SENTINEL",
    });

    const other = randomUUID();
    s.create(other, { ...blank, title: "Second", pointer: "Cooking" });
    s.snapshot(other, 1);
    s.save(other, 1, { ...blank, title: "UNSENT", pointer: "Cooking" });
    const input = { ...siteSource(s), base, withdraw: false };
    const slugs = Object.keys(input.copies);
    expect(slugs.length).toBe(2);
    const page = Object.values(input.copies).find((c) => c.answers.length)!;
    page.answers[0] = "Reviewed";
    const preview = await publish(s, input);
    expect(JSON.stringify(preview)).not.toMatch(/PRIVATE_SENTINEL|UNSENT/);
    expect(preview.files?.["index.json"]).toContain("Second");
    await expect(publish(s, { ...input, copies: {} })).rejects.toThrow();
    await expect(
      publish(s, {
        ...input,
        base: "https://example.github.io/change/",
        approval: preview.digest,
      }),
    ).rejects.toThrow();
    expect(
      (await publish(s, { ...input, approval: preview.digest })).dest,
    ).toBeTruthy();
    await expect(publish(s, input)).rejects.toThrow();
    const withdrawal = { ...siteSource(s), base, copies: {}, withdraw: true };
    const removed = await publish(s, withdrawal);
    expect(removed.files?.["index.json"]).not.toContain("Second");
    await publish(s, { ...withdrawal, approval: removed.digest });
    expect(s.get(q).published).toBe(0);
    // Hugo builds the site several times here.
  }, 30_000);
});
