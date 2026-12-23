import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { asc } from "drizzle-orm";
import {
  nobody,
  person as personSchema,
  type Person,
} from "../contracts/person.ts";
import { keywords, parseQuery, type State } from "../contracts/query.ts";
import {
  blank,
  draft,
  type Summary,
  type Thread,
  type Draft,
  type Similar,
} from "../contracts/index.ts";

export function check(value: unknown, statusCode = 409): asserts value {
  if (!value)
    throw Object.assign(new Error("Request rejected"), { statusCode });
}
const labels = sqliteTable("tags", { tag: text().primaryKey() });
export function store(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, "archive.sqlite"));
  db.exec(
    "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON",
  );
  function all(sql: string, ...args: SQLInputValue[]): Record<string, any>[] {
    return db.prepare(sql).all(...args);
  }
  function one(sql: string, ...args: SQLInputValue[]) {
    return all(sql, ...args)[0];
  }
  function run(sql: string, ...args: SQLInputValue[]) {
    return db.prepare(sql).run(...args);
  }
  function tx<T>(fn: () => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  function backup() {
    const file = join(dir, "backup-" + randomUUID() + ".sqlite");
    run("VACUUM INTO ?", file);
    return file;
  }
  const schema = one("pragma user_version").user_version;
  check(schema <= 6);
  if (!schema) {
    if (one("select count(*) n from sqlite_master").n) backup();
    tx(() =>
      db.exec(readFileSync(new URL("./001.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 2) {
    if (schema) backup();
    tx(() =>
      db.exec(readFileSync(new URL("./002.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 3) {
    if (schema) backup();
    tx(() =>
      db.exec(readFileSync(new URL("./003.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 4) {
    if (schema) backup();
    tx(() =>
      db.exec(readFileSync(new URL("./004.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 5) {
    if (schema) backup();
    // SQLite's own steps for rebuilding a table that others refer to.
    db.exec("PRAGMA foreign_keys=OFF");
    try {
      tx(() => {
        db.exec(readFileSync(new URL("./005.sql", import.meta.url), "utf8"));
        check(!all("PRAGMA foreign_key_check").length);
      });
    } finally {
      db.exec("PRAGMA foreign_keys=ON");
    }
  }
  if (schema < 6) {
    if (schema) backup();
    tx(() =>
      db.exec(readFileSync(new URL("./006.sql", import.meta.url), "utf8")),
    );
  }
  const orm = drizzle(async (sql, params) => {
    const statement = db.prepare(sql);
    statement.setReturnArrays(true);
    return { rows: statement.all(...params) };
  });
  const tagList = () =>
    orm.select().from(labels).orderBy(asc(labels.tag)).all();
  run(
    "UPDATE runs SET state='interrupted',finished=CURRENT_TIMESTAMP WHERE state='running'",
  );
  function index(q?: string) {
    const condition = q ? " WHERE q=?" : "";
    const args = q ? [q] : [];
    run("DELETE FROM search" + condition, ...args);
    run("INSERT INTO search SELECT * FROM documents" + condition, ...args);
  }
  function summary(row: Record<string, any>): Summary {
    check(row, 404);
    const { draft: raw, ...rest } = row;
    return {
      ...rest,
      status: rest.submitted ? rest.status : "draft",
      ...draft.parse(JSON.parse(raw)),
    } as Summary;
  }
  function get(q: string) {
    return summary(
      one(
        "SELECT *,EXISTS(SELECT 1 FROM revisions WHERE q=summaries.id AND version=summaries.version) submitted FROM summaries WHERE id=?",
        q,
      ),
    );
  }
  const holds: Record<State, (r: Summary) => unknown> = {
    answered: (r) => r.count,
    unanswered: (r) => !r.count,
    accepted: (r) => r.accepted,
    verified: (r) => r.verified,
    unverified: (r) => !r.verified,
    saved: (r) => r.bookmark,
    published: (r) => r.published,
    draft: (r) => r.status === "draft",
    submitted: (r) => r.status === "submitted",
    waiting: (r) => r.status === "revise",
    deleted: (r) => r.deleted,
  };
  /** Best match first when there is text, otherwise most recently changed. */
  function list(term: string, literal: boolean): Summary[] {
    const query = parseQuery(literal ? "" : term);
    if (literal && term) query.phrases.push(term);
    const trash = query.is.includes("deleted");
    const tags = canonical(query.tags);
    const notTags = canonical(query.notTags);
    const compare: Record<string, (a: number, b: number) => boolean> = {
      "=": (a, b) => a === b,
      ">": (a, b) => a > b,
      "<": (a, b) => a < b,
      ">=": (a, b) => a >= b,
      "<=": (a, b) => a <= b,
    };
    const rows = all(
      "SELECT *,EXISTS(SELECT 1 FROM revisions WHERE q=summaries.id AND version=summaries.version) submitted FROM summaries WHERE (deleted IS NULL)=? ORDER BY updated DESC,id",
      Number(!trash),
    )
      .map(summary)
      .filter(
        (r) =>
          tags.every((t) => r.tags.includes(t)) &&
          !notTags.some((t) => r.tags.includes(t)) &&
          query.is.every((k) => holds[k](r)) &&
          !query.notIs.some((k) => holds[k](r)) &&
          (!query.pointer || r.pointer.toLowerCase() === query.pointer) &&
          (!query.type || r.kind === query.type) &&
          (!query.answers ||
            compare[query.answers.op](r.count, query.answers.n)),
      );
    const { words, phrases, not } = query;
    if (!words.length && !phrases.length && !not.length) return rows;
    const has = (r: Record<string, any>, text: string) =>
      [r.title, r.body, r.tags].some((s) =>
        String(s ?? "")
          .toLowerCase()
          .includes(text.toLowerCase()),
      );
    if (trash)
      // Deleted questions are not indexed, so look at their own text.
      return rows.filter(
        (r) =>
          [...words, ...phrases].every((w) => has(r, w)) &&
          !not.some((w) => has(r, w)),
      );
    let order: string[] | undefined;
    const hits = new Map<string, string | null>();
    if (words.length) {
      for (const r of all(
        "SELECT q,post FROM search WHERE search MATCH ? ORDER BY bm25(search,0,0,10,1,4)",
        words
          .slice(0, 30)
          .map((w) => '"' + w + '"*')
          .join(" "),
      ))
        if (!hits.has(r.q)) hits.set(r.q, r.post);
      order = [...hits.keys()];
    }
    if (phrases.length || not.length) {
      const docs = new Map<string, Record<string, any>[]>();
      for (const r of all("SELECT * FROM search ORDER BY title<>'' DESC"))
        docs.set(r.q, [...(docs.get(r.q) ?? []), r]);
      order = (order ?? [...docs.keys()]).filter((q) => {
        const parts = docs.get(q) ?? [];
        const found = phrases.map((p) => parts.find((r) => has(r, p)));
        if (found.includes(undefined)) return false;
        if (found[0]) hits.set(q, found[0].post);
        return !not.some((p) => parts.some((r) => has(r, p)));
      });
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    return order!
      .filter((q) => byId.has(q))
      .map((q) => ({ ...byId.get(q)!, hit: hits.get(q) ?? undefined }));
  }
  function canonical(tags: string[]) {
    return [
      ...new Set(
        tags.map(
          (t) => one("SELECT tag FROM synonyms WHERE alias=?", t)?.tag ?? t,
        ),
      ),
    ];
  }
  /** Every change goes through this, so a deleted question stays as it was. */
  function live(q: string) {
    const item = get(q);
    check(!item.deleted);
    return item;
  }
  function save(q: string, version: number, input: Draft) {
    live(q);
    const d = { ...input, tags: canonical(input.tags) };
    check(
      run(
        "UPDATE questions SET version=version+1,draft=?,updated=CURRENT_TIMESTAMP WHERE id=? AND version=?",
        JSON.stringify(d),
        q,
        version,
      ).changes,
    );
    run("DELETE FROM labels WHERE q=?", q);
    for (const tag of d.tags) {
      run("INSERT OR IGNORE INTO tags(tag) VALUES(?)", tag);
      run("INSERT INTO labels VALUES(?,?)", q, tag);
    }
    index(q);
    return get(q);
  }
  function create(q: string, d: Draft = blank) {
    run(
      "INSERT OR IGNORE INTO questions(id,draft) VALUES(?,?)",
      q,
      JSON.stringify(blank),
    );
    if (!get(q).version) save(q, 0, d);
    return get(q);
  }
  function snapshot(q: string, version: number) {
    const current = live(q);
    check(
      current.version === version && current.pointer && current.title.trim(),
    );
    run(
      "INSERT OR IGNORE INTO revisions(q,version,content) SELECT id,version,draft FROM questions WHERE id=?",
      q,
    );
    return current;
  }
  function post(
    q: string,
    v: number,
    type: string,
    body: string,
    parent: string | null = null,
    author = "me",
    key: string | null = null,
    bot: string | null = null,
  ) {
    const post = randomUUID();
    if (parent)
      check(
        one(
          "SELECT id FROM posts WHERE q=? AND id=? AND type=? AND deleted IS NULL",
          q,
          parent,
          "answer",
        ),
      );
    run(
      "INSERT INTO posts(id,q,version,type,parent,author,run,body,bot) VALUES(?,?,?,?,?,?,?,?,?)",
      post,
      q,
      v,
      type,
      parent,
      author,
      key,
      body,
      bot,
    );
    run("UPDATE questions SET updated=CURRENT_TIMESTAMP WHERE id=?", q);
    index(q);
    return post;
  }
  /** Replaces a post's text and keeps the old one in its history. */
  function amend(q: string, post: string, body: string) {
    run(
      "INSERT INTO edits SELECT id,body,CURRENT_TIMESTAMP FROM posts WHERE id=?",
      post,
    );
    run("UPDATE posts SET body=? WHERE id=?", body, post);
    run("UPDATE questions SET updated=CURRENT_TIMESTAMP WHERE id=?", q);
    index(q);
  }
  const setting = (key: string): string =>
    one("SELECT value FROM settings WHERE key=?", key)?.value ?? "";
  const moderation = () => ({
    voice: setting("moderation.voice"),
    auto: setting("moderation.auto") === "1",
  });
  /** A profile saved by another version starts empty instead of failing. */
  function person(): Person {
    const saved = setting("person");
    if (!saved) return nobody;
    try {
      return personSchema.parse(JSON.parse(saved));
    } catch {
      return nobody;
    }
  }
  function thread(q: string): Thread {
    const p = one("SELECT slug,base,copy FROM publications WHERE q=?", q);
    return {
      ...get(q),
      posts: all("SELECT * FROM posts WHERE q=? ORDER BY rowid", q).map(
        (r) => ({
          ...r,
          history: all(
            "SELECT body FROM edits WHERE post=? ORDER BY rowid",
            r.id,
          ).map((e) => e.body),
        }),
      ) as Thread["posts"],
      outcomes: all(
        "SELECT * FROM outcomes WHERE q=? ORDER BY rowid DESC",
        q,
      ) as Thread["outcomes"],
      revisions: all(
        "SELECT * FROM revisions WHERE q=? ORDER BY version DESC",
        q,
      ).map((r) => ({
        ...JSON.parse(r.content),
        version: r.version,
        created: r.created,
      })),
      // A suggestion for an older version no longer fits.
      suggestions: all(
        "SELECT * FROM suggestions WHERE q=? AND state='open' AND version=(SELECT version FROM questions WHERE id=?) ORDER BY rowid",
        q,
        q,
      ).map(({ id, author, why, content, created }) => ({
        ...{ id, author, why, created },
        content: JSON.parse(content),
      })),
      rejected: one(
        "SELECT id FROM suggestions WHERE q=? AND state='dismissed' AND version=(SELECT version FROM questions WHERE id=?) ORDER BY rowid DESC LIMIT 1",
        q,
        q,
      )?.id,
      runs: all("SELECT * FROM runs WHERE q=? ORDER BY rowid DESC", q).map(
        (r) => ({
          ...JSON.parse(r.spec),
          state: r.state,
          usage: r.usage,
          result: r.result,
          error: r.error,
          created: r.created,
        }),
      ),
      links: all(
        "SELECT id,json_extract(draft,'$.title') title FROM questions WHERE deleted IS NULL AND id IN (SELECT target FROM links WHERE q=? UNION SELECT q FROM links WHERE target=?)",
        q,
        q,
      ) as Thread["links"],
      publication: p
        ? { slug: p.slug, base: p.base, copy: JSON.parse(p.copy) }
        : undefined,
    };
  }
  /** Moves a tag's questions to another tag and keeps the old name as a synonym. */
  function merge(from: string, into: string) {
    const target = canonical([into])[0];
    const old = one("SELECT * FROM tags WHERE tag=?", from);
    check(old && target !== from);
    run("INSERT OR IGNORE INTO tags(tag) VALUES(?)", target);
    run(
      "UPDATE tags SET description=? WHERE tag=? AND description=''",
      old.description,
      target,
    );
    const affected = all("SELECT q FROM labels WHERE tag=?", from);
    for (const { q } of affected) {
      const { draft: raw } = one("SELECT draft FROM questions WHERE id=?", q);
      const d = JSON.parse(raw) as Draft;
      d.tags = [...new Set(d.tags.map((t) => (t === from ? target : t)))];
      // Same version on purpose: a renamed tag does not undo a review.
      run("UPDATE questions SET draft=? WHERE id=?", JSON.stringify(d), q);
      run("INSERT OR IGNORE INTO labels VALUES(?,?)", q, target);
    }
    run("DELETE FROM labels WHERE tag=?", from);
    run("UPDATE synonyms SET tag=? WHERE tag=?", target, from);
    run("INSERT INTO synonyms VALUES(?,?)", from, target);
    run("DELETE FROM tags WHERE tag=?", from);
    for (const { q } of affected) index(q);
  }
  function remove(q: string, post?: string) {
    live(q);
    if (post) {
      check(
        run(
          "UPDATE posts SET deleted=CURRENT_TIMESTAMP WHERE id=? AND q=? AND deleted IS NULL",
          post,
          q,
        ).changes,
      );
      run(
        "UPDATE questions SET accepted=NULL WHERE id=? AND accepted=?",
        q,
        post,
      );
    } else run("UPDATE questions SET deleted=CURRENT_TIMESTAMP WHERE id=?", q);
    index(q);
  }
  function restore(q: string, post?: string) {
    if (post) {
      live(q);
      check(
        run("UPDATE posts SET deleted=NULL WHERE id=? AND q=?", post, q)
          .changes,
      );
    } else
      check(run("UPDATE questions SET deleted=NULL WHERE id=?", q).changes);
    index(q);
  }
  /** Cannot be undone. Backups made earlier still hold a copy. */
  function purge(q: string) {
    const item = get(q);
    check(item.deleted && !item.published);
    check(!one("SELECT key FROM runs WHERE q=? AND state='running'", q));
    const texts =
      "SELECT id q,draft t FROM questions UNION ALL SELECT q,content FROM revisions UNION ALL SELECT q,body FROM posts UNION ALL SELECT p.q,e.body FROM edits e JOIN posts p ON p.id=e.post UNION ALL SELECT q,content FROM suggestions";
    const images = (sql: string, ...args: string[]) =>
      new Set<string>(
        all(sql, ...args).flatMap(
          ({ t }) => t.match(/(?<=\/images\/)[0-9a-f-]{36}/g) ?? [],
        ),
      );
    tx(() => {
      const own = images("SELECT t FROM (" + texts + ") WHERE q=?", q);
      run("DELETE FROM search WHERE q=?", q);
      run("UPDATE questions SET accepted=NULL WHERE id=?", q);
      const mine = "(SELECT key FROM runs WHERE q=?)";
      run("DELETE FROM reviews WHERE run IN " + mine, q);
      run("DELETE FROM evaluations WHERE run IN " + mine, q);
      run("DELETE FROM outcomes WHERE q=?", q);
      run(
        "DELETE FROM edits WHERE post IN (SELECT id FROM posts WHERE q=?)",
        q,
      );
      run("DELETE FROM posts WHERE q=? AND parent IS NOT NULL", q);
      run("DELETE FROM posts WHERE q=?", q);
      run("UPDATE runs SET retry=NULL WHERE q=?", q);
      run("DELETE FROM runs WHERE q=?", q);
      run("DELETE FROM links WHERE q=? OR target=?", q, q);
      run("DELETE FROM suggestions WHERE q=?", q);
      for (const table of ["exports", "publications", "public_ids"])
        run("DELETE FROM " + table + " WHERE q=?", q);
      run("DELETE FROM questions WHERE id=?", q);
      const kept = images(texts);
      for (const id of own)
        if (!kept.has(id)) run("DELETE FROM images WHERE id=?", id);
    });
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }
  /** Local only. Rare words count for more, and unmatched words count against. */
  function similar(text: string, except?: string): Similar[] {
    const terms = keywords(text);
    if (!terms.length) return [];
    const total = one("SELECT count(*) n FROM questions").n;
    const scores = new Map<
      string,
      { score: number; hit?: string; best: number }
    >();
    let possible = 0;
    let matched = 0;
    for (const term of terms) {
      const rows = all(
        "SELECT q,post,title,tags FROM search WHERE search MATCH ?",
        '"' + term + '"*',
      ).filter((r) => r.q !== except);
      const each = new Map<string, { value: number; post?: string }>();
      for (const r of rows) {
        const starts = new RegExp("(^|[^\\p{L}\\p{N}])" + term, "iu");
        const value = starts.test(r.title ?? "")
          ? 1
          : starts.test(r.tags ?? "")
            ? 0.8
            : 0.6;
        if (value > (each.get(r.q)?.value ?? 0))
          each.set(r.q, { value, post: r.post ?? undefined });
      }
      const weight = Math.log(1 + total / Math.max(1, each.size));
      possible += weight;
      if (each.size) matched++;
      for (const [q, { value, post }] of each) {
        const s = scores.get(q) ?? { score: 0, best: 0 };
        s.score += weight * value;
        if (value < 1 && post && weight > s.best) {
          s.best = weight;
          s.hit = post;
        }
        scores.set(q, s);
      }
    }
    if (!matched) return [];
    return [...scores]
      .filter(([, s]) => s.score / possible >= 0.4)
      .sort((a, b) => b[1].score - a[1].score)
      .slice(0, 5)
      .map(([id, s]) => {
        const { title, pointer, count, accepted, verified } = get(id);
        return { id, title, pointer, count, accepted, verified, hit: s.hit };
      })
      .filter((s) => s.title.trim());
  }
  return {
    amend,
    setting,
    person,
    moderation,
    canonical,
    live,
    merge,
    remove,
    restore,
    purge,
    similar,
    db,
    tx,
    one,
    all,
    run,
    get,
    list,
    thread,
    index,
    post,
    snapshot,
    save,
    create,
    backup,
    tagList,
    dir,
  };
}
export type Store = ReturnType<typeof store>;
