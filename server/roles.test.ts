import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "./api.ts";
import { store } from "./store.ts";
import { moderatorOf } from "../contracts/roles.ts";
import { blank, type Provider } from "../contracts/index.ts";

let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-roles-"));
  ctx = await api(dir, 4317, { serve: false, offline: true });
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
const voice = (id: string, provider: Provider, model = "m") => ({
  ...{ id, provider, model },
});

it("has a moderator only when someone was chosen and is set up", () => {
  const all = [
    voice("codex", "codex"),
    voice("luna", "openrouter"),
    voice("ollama", "ollama", ""),
  ];
  expect(moderatorOf(all, "luna")?.id).toBe("luna");
  for (const chosen of ["", "ollama", "gone"])
    expect(moderatorOf(all, chosen)).toBeUndefined();
});
it("starts with nobody, and says no when there is no moderator", async () => {
  const account = await send("account");
  expect(account).toMatchObject({ answering: [], moderator: "" });
  expect(account.profiles.map((p: { id: string }) => p.id)).not.toContain(
    "practice",
  );
  const q = "00000000-0000-4000-8000-000000000001";
  ctx.s.tx(() => {
    ctx.s.create(q, { ...blank, pointer: "P", title: "Why?" });
    ctx.s.snapshot(q, 1);
  });
  await send(`q/${q}/moderate`, {}, 409);
});
it("keeps test mode and real voices apart, and remembers the choice", async () => {
  const claude = { ...voice("claude", "claude", "sonnet"), name: "Claude" };
  const rest = { route: "", card: "", effort: "", answers: true };
  await send("profile", { ...claude, ...rest });
  await send("settings", { moderation: { voice: "claude", auto: false } });
  await send("settings", { testing: true });
  const during = await send("account");
  expect(during).toMatchObject({
    ...{ answering: ["practice"], moderator: "practice", testing: true },
  });
  expect(during.profiles.map((p: { name: string }) => p.name)).toEqual([
    "Socrates",
  ]);
  const q = "00000000-0000-4000-8000-000000000002";
  ctx.s.tx(() => {
    ctx.s.create(q, { ...blank, pointer: "P", title: "Why?" });
    ctx.s.snapshot(q, 1);
  });
  // Not even when named directly.
  await send(`q/${q}/turn`, { who: "claude" }, 400);
  await send("settings", { testing: false });
  expect(await send("account")).toMatchObject({
    ...{ answering: ["claude"], moderator: "claude", testing: false },
  });
  await send(`q/${q}/turn`, { who: "practice" }, 400);
});
const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
it("copies a picture once, checks it, and drops the old one", async () => {
  const asked: string[] = [];
  let body = png;
  vi.stubGlobal("fetch", async (url: string | URL) => {
    asked.push(String(url));
    return String(url).startsWith("https://api.github.com/")
      ? Response.json({
          avatar_url: "https://avatars.githubusercontent.com/u/1?v=4",
        })
      : new Response(new Uint8Array(body), {
          headers: { "content-type": "image/png" },
        });
  });
  const { seed, image: none } = (await send("account")).portrait;
  expect([none, seed.length > 5]).toEqual(["", true]);
  const first = await send("portrait", { source: "github", who: "octocat" });
  expect(first).toMatchObject({ seed, image: expect.any(String) });
  const email = " Someone@Example.com ";
  const next = await send("portrait", { source: "gravatar", who: email });
  const hash = createHash("sha256").update("someone@example.com").digest("hex");
  expect(asked.at(-1)).toContain("/avatar/" + hash);
  // Only the hash leaves, and the address is not kept.
  expect(asked.join()).not.toMatch(/someone/i);
  expect(JSON.stringify(ctx.s.all("SELECT * FROM settings"))).not.toMatch(
    /someone@/i,
  );
  expect(next.image).not.toBe(first.image);
  expect(ctx.s.all("SELECT id FROM images")).toHaveLength(1);
  // It says PNG and is not one.
  body = Buffer.from("<svg onload=alert(1)>");
  await send("portrait", { source: "github", who: "octocat" }, 400);
  expect((await send("account")).portrait).toEqual(next);
  const bad = await send("portrait", { source: "gravatar", who: "nobody" });
  expect(bad.problem).toBe("Enter an email address.");
  // Only a picture that is here, and never an address somewhere else.
  const elsewhere = { seed, image: "https://example.com/x.png" };
  await send("settings", { portrait: elsewhere }, 400);
  const missing = "/images/00000000-0000-4000-8000-000000000000";
  await send("settings", { portrait: { seed, image: missing } }, 409);
  await send("settings", { portrait: { seed: "other", image: "" } });
  expect(ctx.s.all("SELECT id FROM images")).toEqual([]);
});
it("does not follow GitHub to another host for a picture", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ avatar_url: "https://example.com/me.png" }),
  );
  const found = await send("portrait", { source: "github", who: "octocat" });
  expect(found.problem).toBe("There is no picture there.");
});
it("turns the old inbox mark into a mark on each reply", () => {
  const old = mkdtempSync(join(tmpdir(), "np-old-"));
  try {
    const db = new DatabaseSync(join(old, "archive.sqlite"), {
      // Version 5 rebuilds a table that others refer to.
      enableForeignKeyConstraints: false,
    });
    for (let n = 1; n <= 12; n++)
      db.exec(
        readFileSync(
          new URL(`./${String(n).padStart(3, "0")}.sql`, import.meta.url),
          "utf8",
        ),
      );
    db.exec(
      `INSERT INTO questions(id,draft) VALUES('q','{"pointer":"P","title":"T","body":"","kind":"general","tags":[]}');
       INSERT INTO posts(id,q,version,type,author,body) VALUES('a','q',1,'comment','Pat','1'),('b','q',1,'comment','Pat','2');
       UPDATE preferences SET inbox_read=1;`,
    );
    db.close();
    const s = store(old);
    const seen = s.all("SELECT id,seen FROM posts ORDER BY rowid");
    s.db.close();
    expect(seen.map((p) => [p["id"], p["seen"]])).toEqual([
      ["a", 1],
      ["b", 0],
    ]);
  } finally {
    rmSync(old, { recursive: true, force: true, maxRetries: 5 });
  }
});
