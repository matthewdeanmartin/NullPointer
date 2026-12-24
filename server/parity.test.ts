import { expect, it } from "vitest";
import fc from "fast-check";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { store } from "./store.ts";

/**
 * The demo has a search of its own, so both are asked the same odd questions
 * about the same data. The import is not typed: the pages compile separately.
 */
const demoAt = "../client/demo/api.ts";
it("finds the same in the demo as in the app, whatever is typed", async () => {
  const { api, seed } = await import(demoAt);
  const dir = mkdtempSync(join(tmpdir(), "np-parity-"));
  const s = store(dir);
  try {
    seed();
    const all = (await api("archive")).items as any[];
    for (const i of [...all].reverse()) {
      const t = await api("q/" + i.id);
      const q = randomUUID();
      s.tx(() => {
        s.create(q, {
          pointer: t.pointer,
          title: t.title,
          body: t.body,
          kind: t.kind,
          tags: t.tags,
        });
        s.snapshot(q, 1);
        const ids = new Map();
        for (const p of t.posts) {
          const id = s.post(
            q,
            1,
            p.type,
            p.body,
            p.parent ? ids.get(p.parent) : null,
            p.author,
            null,
            p.bot,
          );
          ids.set(p.id, id);
          if (p.accepted) s.run("UPDATE posts SET accepted=1 WHERE id=?", id);
        }
        for (const o of [...t.outcomes].reverse())
          s.run(
            "INSERT INTO outcomes(q,answer,result,environment,note) VALUES(?,?,?,?,?)",
            q,
            ids.get(o.answer),
            o.result,
            o.environment,
            o.note,
          );
        if (t.bookmark) s.run("UPDATE questions SET bookmark=1 WHERE id=?", q);
        s.index(q);
      });
    }
    s.run("INSERT INTO synonyms VALUES('sqlite3','sqlite')");
    const words = [
      "python",
      "sqlite",
      "locked",
      "crisp",
      "set",
      "go",
      "java",
      "rust",
      "the",
      "x",
      "tuple",
      "é",
      "café",
      "c++",
      "10",
      "9",
      "commit",
      "database is locked",
      "for x in",
      "`",
      "->",
      "()",
      "%",
      "_",
      "*",
    ];
    const term = fc.oneof(
      fc.constantFrom(...words),
      fc.constantFrom(...words).map((w) => "-" + w),
      fc.constantFrom(...words).map((w) => `"${w}"`),
      fc.constantFrom(...words).map((w) => `-"${w}"`),
      fc.constantFrom(
        "[python]",
        "-[python]",
        "[sqlite3]",
        "tag:css",
        "is:verified",
        "-is:verified",
        "is:answered",
        "is:unanswered",
        "is:accepted",
        "is:waiting",
        "is:saved",
        "is:submitted",
        "answers:>0",
        "answers:0",
        "answers:>=1",
        "pointer:cooking",
        "type:debugging",
        "is:nonsense",
        "-",
        '"',
        "[",
        "answers:",
      ),
    );
    await fc.assert(
      fc.asyncProperty(
        fc.array(term, { minLength: 1, maxLength: 3 }),
        fc.boolean(),
        async (ts, literal) => {
          const text = ts.join(" ");
          const demo = (
            (
              await api(
                "archive?term=" +
                  encodeURIComponent(text) +
                  "&literal=" +
                  Number(literal),
              )
            ).items as any[]
          )
            .map((i) => i.title)
            .sort();
          const real = s
            .list(text, literal)
            .map((i) => i.title)
            .sort();
          expect(demo).toEqual(real);
        },
      ),
      { numRuns: 150 },
    );
  } finally {
    s.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
