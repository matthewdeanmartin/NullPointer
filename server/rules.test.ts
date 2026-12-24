import { afterEach, describe, expect, it } from "vitest";
import fc from "fast-check";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  blank,
  forPublic,
  redact,
  type Draft,
  type Post,
  type Profile,
} from "../contracts/index.ts";
import { keywords, parseQuery, states } from "../contracts/query.ts";
import {
  myReputation,
  queues,
  rest,
  standings,
  type AnswerFact,
  type QuestionFact,
} from "../contracts/reputation.ts";
import {
  criteria,
  needsWork,
  peerVote,
  type Scores,
} from "../contracts/review.ts";
import { wakes } from "../contracts/wake.ts";
import { store } from "./store.ts";

/**
 * Rules that must hold for any input. fast-check makes up the input and, when a
 * rule breaks, prints the smallest case that breaks it.
 */
const date = fc
  .integer({ min: 0, max: 3000 })
  .map((d) =>
    new Date(Date.UTC(2020, 0, 1) + d * 86_400_000)
      .toISOString()
      .slice(0, 19)
      .replace("T", " "),
  );
const answer: fc.Arbitrary<AnswerFact> = fc.record({
  id: fc.uuid(),
  bot: fc.constantFrom(null, "pat", "sam"),
  author: fc.constant("A"),
  vote: fc.constantFrom(-1, 0, 1),
  accepted: fc.boolean(),
  closed: fc.boolean(),
  created: date,
  bounty: fc.constantFrom(0, 0, 25, 200),
  outcomes: fc.array(
    fc.record({
      result: fc.constantFrom("worked", "partial", "failed"),
      created: date,
    }),
    { maxLength: 4 },
  ),
});
const question: fc.Arbitrary<QuestionFact> = fc.record({
  id: fc.uuid(),
  title: fc.string(),
  created: date,
  posted: fc.boolean(),
  waiting: fc.boolean(),
  duplicate: fc.boolean(),
  closed: fc.boolean(),
  condemned: fc.boolean(),
  redeemed: fc.boolean(),
  // Names that objects already have must be safe as tags.
  tags: fc.uniqueArray(
    fc.constantFrom("sql", "css", "constructor", "toString"),
  ),
  upvotes: fc.nat(3),
  repeats: fc.nat(4),
  spent: fc.constantFrom(0, 25, 200),
  recalls: fc.array(
    fc.record({
      score: fc.integer({ min: 0, max: 10 }),
      days: fc.constantFrom(7, 30, 90, 180, 365),
      created: date,
    }),
    { maxLength: 3 },
  ),
  answers: fc.array(answer, { maxLength: 4 }),
});
const questions = fc.array(question, { maxLength: 6 });

describe("reputation", () => {
  it("is never negative or broken, whatever happened", () => {
    fc.assert(
      fc.property(questions, (all) => {
        const s = standings(all);
        const numbers = [
          myReputation(s.stats),
          ...Object.values(s.reputation),
          ...Object.values(s.tagged).flatMap((t) => Object.values(t)),
          ...Object.values(s.badges.mine),
        ];
        for (const n of numbers) {
          expect(Number.isInteger(n)).toBe(true);
          expect(n).toBeGreaterThanOrEqual(0);
        }
      }),
    );
  });
  it("never drops because of a better vote, and never rises by closing", () => {
    const of = (a: AnswerFact, q: QuestionFact) =>
      standings([{ ...q, answers: [{ ...a, bot: "pat" }] }]).reputation["pat"]!;
    fc.assert(
      fc.property(question, answer, (q, a) => {
        expect(of({ ...a, vote: 1 }, q)).toBeGreaterThanOrEqual(
          of({ ...a, vote: -1 }, q),
        );
        expect(of({ ...a, closed: true }, q)).toBeLessThanOrEqual(
          of({ ...a, closed: false }, q),
        );
      }),
    );
  });
  it("gives the same total in any order", () => {
    fc.assert(
      fc.property(questions, (all) => {
        const [there, back] = [all, all.toReversed()].map((list) =>
          standings(list),
        );
        expect(back!.reputation).toEqual(there!.reputation);
        expect(back!.stats).toEqual(there!.stats);
      }),
    );
  });
});
describe("review queues", () => {
  it("hold only what fits, and the wait never shrinks for a good score", () => {
    fc.assert(
      fc.property(questions, date, (all, now) => {
        const at = Date.parse(now.replace(" ", "T") + "Z");
        const q = queues(all, at);
        const find = (id: string) => all.find((x) => x.id === id)!;
        for (const { id } of [...q.recall, ...q.waiting, ...q.closed])
          expect(find(id)).toMatchObject({ posted: true, duplicate: false });
        for (const { id } of q.recall)
          expect(
            find(id).answers.some(
              (a) => !a.closed && a.outcomes.at(-1)?.result === "worked",
            ),
          ).toBe(true);
        if (q.next)
          expect(Date.parse(q.next.replace(" ", "T") + "Z")).toBeGreaterThan(
            at - 1000,
          );
      }),
    );
    const steps = fc.constantFrom(7, 30, 90, 180, 365);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10 }), steps, (score, before) => {
        const next = rest(score, before);
        if (score >= 8) expect(next).toBeGreaterThanOrEqual(before);
        else if (score < 5) expect(next).toBe(7);
        else expect(next).toBe(before);
      }),
    );
  });
});
it("peer votes agree with the scores", () => {
  const scores = fc.record(
    Object.fromEntries(
      criteria.map((c) => [c, fc.integer({ min: 0, max: 3 })]),
    ) as Record<keyof Scores, fc.Arbitrary<number>>,
  );
  fc.assert(
    fc.property(scores, fc.constantFrom(...criteria), (s, c) => {
      // Raising one score never costs an answer its vote.
      expect(peerVote({ ...s, [c]: 3 })).toBeGreaterThanOrEqual(peerVote(s));
      // Nobody votes something down without a point to comment on.
      if (peerVote(s) < 0) expect(needsWork(s)).toBe(true);
    }),
  );
});
describe("search", () => {
  it("understands or reports everything typed, and never fails", () => {
    const word = fc.oneof(
      fc.string(),
      fc.constantFrom(
        ...["[tag]", "-[x]", '"a b"', "is:verified", "is:", "-", "answers:>=2"],
        ...['pointer:"Home', "type:", "is:nonsense", "C++", "🦆", '""', "[ ]"],
      ),
    );
    fc.assert(
      fc.property(fc.array(word), (words) => {
        const q = parseQuery(words.join(" "));
        for (const s of [...q.is, ...q.notIs]) expect(states).toContain(s);
        for (const t of [...q.tags, ...q.notTags]) expect(t).not.toBe("");
        // These go into an index query, where a quote would end the word.
        for (const w of q.words) expect(w).toMatch(/^[\p{L}\p{N}]+$/u);
        for (const k of keywords(words.join(" ")))
          expect(k).toMatch(/^[\p{L}\p{N}]+$/u);
      }),
    );
  });
  it("reduces words to what they share, and leaves short ones alone", () => {
    expect(keywords("The locked locks were locking")).toEqual(["lock"]);
    expect(keywords("used uses speed class")).toEqual(
      expect.arrayContaining(["speed"]),
    );
  });
  it("survives any search on a real index", () => {
    const dir = mkdtempSync(join(tmpdir(), "np-rules-"));
    const s = store(dir);
    try {
      const d: Draft = {
        ...{ ...blank, pointer: "P", title: "Locked database", tags: ["sql"] },
      };
      s.tx(() => s.create(randomUUID(), d));
      fc.assert(
        fc.property(fc.string(), fc.boolean(), (term, literal) => {
          s.list(term, literal);
          s.similar(term);
        }),
        { numRuns: 300 },
      );
      expect(s.list("lock", false)).toHaveLength(1);
      expect(s.list("% _ ' \" *", true)).toHaveLength(0);
    } finally {
      s.db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
describe("what leaves the notebook", () => {
  it("never carries a saved image or a private link", () => {
    const id = fc.uuid();
    const plain = fc.string().map((t) => t.replace(/[[\]()!]/g, ""));
    fc.assert(
      fc.property(plain, id, plain, id, plain, (a, image, alt, link, b) => {
        const text = `${a}![${alt}](/images/${image})${b}[${alt}](/q/${link})`;
        const out = forPublic(text);
        expect(out).not.toContain(image);
        expect(out).not.toContain(link);
        expect(out).toContain(alt.trim());
      }),
    );
  });
  it("hides common secrets wherever they stand", () => {
    const secrets = [
      ...["sk-abcdefgh12345678", "ghp_abcdefgh12345678", "AKIAABCDEFGH1234"],
      ...["someone@example.com", "password: hunter2", "C:\\Users\\me\\x.txt"],
      ...["/home/me/.ssh/id_rsa", "db.internal", "192.168.1.20"],
    ];
    const around = fc.stringMatching(/^[a-z ]{0,20}$/);
    fc.assert(
      fc.property(
        ...[around, fc.constantFrom(...secrets), around],
        (a, secret, b) => {
          const out = redact(`${a} ${secret} ${b}`);
          expect(out).toContain("[redacted]");
          expect(out).not.toContain(secret);
        },
      ),
    );
    expect(redact("Sort 20,000 items: use a set.")).not.toContain("redacted");
  });
});
it("a comment wakes only configured voices, each at most once", () => {
  const names = ["Pat", "Pat Two", "Sam", "Off"];
  const profiles = names.map(
    (name) => ({ id: name, name, model: name === "Off" ? "" : "m" }) as Profile,
  );
  const piece = fc.oneof(
    fc.string(),
    fc.constantFrom(...names.map((n) => "@" + n), "@", "@@Pat", "@patricia"),
  );
  const post = fc.record({
    id: fc.constantFrom("a1", "a2"),
    parent: fc.constantFrom(null, "a1"),
    type: fc.constantFrom("answer", "comment"),
    bot: fc.constantFrom(null, ...names, "gone"),
    deleted: fc.constantFrom(null, "x"),
  }) as unknown as fc.Arbitrary<Post>;
  fc.assert(
    fc.property(
      ...[fc.array(piece), fc.constantFrom(null, "a1"), fc.array(post)],
      (pieces, parent, posts) => {
        const woken = wakes(pieces.join(" "), parent, posts, profiles);
        expect(new Set(woken).size).toBe(woken.length);
        expect(woken.every((p) => p.model)).toBe(true);
        if (!pieces.join(" ").includes("@"))
          expect(woken.length).toBeLessThanOrEqual(1);
      },
    ),
  );
});

describe("restoring a backup", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0))
      rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  });
  const restore = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./restore.ts", import.meta.url)), ...args],
      { encoding: "utf8" },
    );
  it("brings everything back in a new place, and touches nothing else", () => {
    const dir = mkdtempSync(join(tmpdir(), "np-restore-"));
    dirs.push(dir);
    const s = store(join(dir, "old"));
    const q = randomUUID();
    s.tx(() => {
      s.create(q, { ...blank, pointer: "P", title: "Keep me" });
      s.snapshot(q, 1);
      s.post(q, 1, "answer", "Precious answer");
    });
    const file = s.backup();
    s.db.close();
    const fresh = join(dir, "new");
    const done = restore(file, fresh);
    expect(done.stderr).toBe("");
    expect(done.stdout).toContain("Restored 1 questions");
    const back = store(fresh);
    expect(back.thread(q).posts[0]!.body).toBe("Precious answer");
    expect(back.list("precious", false).map((r) => r.id)).toEqual([q]);
    back.db.close();
    // Never over an existing profile, and never from something else.
    expect(restore(file, fresh).status).not.toBe(0);
    const junk = join(dir, "junk.sqlite");
    writeFileSync(junk, "not a database");
    expect(restore(junk, join(dir, "x")).status).not.toBe(0);
    expect(existsSync(join(dir, "x"))).toBe(false);
    expect(restore().stderr).toContain("Usage");
  });
});
