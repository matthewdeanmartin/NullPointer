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
import {
  rest as restFor,
  type AnswerFact,
  type QuestionFact,
} from "../contracts/reputation.ts";
import {
  closingSettings,
  noClosing,
  limitSettings,
  noPeers,
  peerSettings,
  postLimit,
  usualLimits,
  type LimitSettings,
  type ClosingSettings,
  type PeerSettings,
  type QuestionReason,
} from "../contracts/review.ts";
import {
  article as articleSchema,
  journey as journeySchema,
  unknown,
  type Article,
  type Journey,
} from "../contracts/journey.ts";
import type { z } from "zod";
import type { Happening } from "../contracts/timeline.ts";
import {
  moderatorOf,
  type Message,
  type Portrait,
} from "../contracts/roles.ts";
import {
  hasStart,
  hasWord,
  keywords,
  parseQuery,
  type State,
} from "../contracts/query.ts";
import {
  blank,
  draft,
  simulator,
  type Summary,
  type Thread,
  type Draft,
  type Following,
  type Profile,
  type Similar,
  type Site,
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
  /** For a query that always has an answer, such as a count. */
  function row(sql: string, ...args: SQLInputValue[]) {
    const found = one(sql, ...args);
    check(found, 500);
    return found;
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
  const schema = row("pragma user_version").user_version;
  check(schema <= 15);
  // One copy from before the upgrade, however many steps it takes.
  if (schema && schema < 15) backup();
  if (!schema) {
    if (row("select count(*) n from sqlite_master").n) backup();
    tx(() =>
      db.exec(readFileSync(new URL("./001.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 2) {
    tx(() =>
      db.exec(readFileSync(new URL("./002.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 3) {
    tx(() =>
      db.exec(readFileSync(new URL("./003.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 4) {
    tx(() =>
      db.exec(readFileSync(new URL("./004.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 5) {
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
    tx(() =>
      db.exec(readFileSync(new URL("./006.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 7) {
    tx(() =>
      db.exec(readFileSync(new URL("./007.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 8) {
    tx(() =>
      db.exec(readFileSync(new URL("./008.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 9) {
    tx(() =>
      db.exec(readFileSync(new URL("./009.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 10) {
    tx(() =>
      db.exec(readFileSync(new URL("./010.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 11) {
    tx(() =>
      db.exec(readFileSync(new URL("./011.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 12) {
    tx(() =>
      db.exec(readFileSync(new URL("./012.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 13) {
    tx(() =>
      db.exec(readFileSync(new URL("./013.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 14) {
    tx(() =>
      db.exec(readFileSync(new URL("./014.sql", import.meta.url), "utf8")),
    );
  }
  if (schema < 15) {
    tx(() =>
      db.exec(readFileSync(new URL("./015.sql", import.meta.url), "utf8")),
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
  function summary(found: Record<string, any> | undefined): Summary {
    check(found, 404);
    const { draft: raw, ...rest } = found;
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
    duplicate: (r) => r.duplicate,
    closed: (r) => r.closed,
    deleted: (r) => r.deleted,
  };
  /** Best match first when there is text, otherwise most recently changed. */
  function list(
    term: string,
    literal: boolean,
    site: Site = "main",
    /** Only what was posted. Others must not learn about unsent edits. */
    posted = false,
  ): Summary[] {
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
      "SELECT *,EXISTS(SELECT 1 FROM revisions WHERE q=summaries.id AND version=summaries.version) submitted FROM summaries WHERE (deleted IS NULL)=? AND site=? ORDER BY updated DESC,id",
      ...[Number(!trash), site],
    )
      .map(summary)
      .flatMap((r) => {
        if (!posted || r.status !== "draft") return [r];
        const sent = one(
          "SELECT content FROM revisions WHERE q=? ORDER BY version DESC LIMIT 1",
          r.id,
        );
        return sent ? [{ ...r, ...draft.parse(JSON.parse(sent.content)) }] : [];
      })
      .filter(
        (r) =>
          tags.every((t) => r.tags.includes(t)) &&
          !notTags.some((t) => r.tags.includes(t)) &&
          query.is.every((k) => holds[k](r)) &&
          !query.notIs.some((k) => holds[k](r)) &&
          (!query.pointer || r.pointer.toLowerCase() === query.pointer) &&
          (!query.type || r.kind === query.type) &&
          (!query.answers ||
            compare[query.answers.op]?.(r.count, query.answers.n)),
      );
    const { words, phrases, not, notWords } = query;
    if (![words, phrases, not, notWords].some((l) => l.length)) return rows;
    const has = (r: Record<string, any>, text: string) =>
      [r.title, r.body, r.tags].some((s) =>
        String(s ?? "")
          .toLowerCase()
          .includes(text.toLowerCase()),
      );
    const unwanted = (r: Record<string, any>) =>
      not.some((p) => has(r, p)) ||
      notWords.some((w) =>
        [r.title, r.body, r.tags].some((s) => hasWord(String(s ?? ""), w)),
      );
    if (trash)
      // Deleted questions are not indexed, so look at their own text.
      return rows.filter(
        (r) => [...words, ...phrases].every((w) => has(r, w)) && !unwanted(r),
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
    if (phrases.length || not.length || notWords.length) {
      const docs = new Map<string, Record<string, any>[]>();
      for (const r of all("SELECT * FROM search ORDER BY title<>'' DESC"))
        docs.set(r.q, [...(docs.get(r.q) ?? []), r]);
      order = (order ?? [...docs.keys()]).filter((q) => {
        const parts = docs.get(q) ?? [];
        const found = phrases.map((p) => parts.find((r) => has(r, p)));
        if (found.includes(undefined)) return false;
        if (found[0]) hits.set(q, found[0].post);
        return !parts.some(unwanted);
      });
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    const changed = posted ? rows.filter((r) => r.status === "draft") : [];
    if (changed.length) {
      // The index holds what is being typed, so look at what was posted.
      const matching = changed.filter((r) => {
        const parts: Record<string, any>[] = [
          { ...r, tags: r.tags.join(" ") },
          ...all("SELECT * FROM search WHERE q=? AND post IS NOT NULL", r.id),
        ];
        const text = (p: Record<string, any>) =>
          [p.title, p.body, p.tags].join(" ");
        return (
          (!words.length ||
            parts.some((p) => words.every((w) => hasStart(text(p), w)))) &&
          phrases.every((w) => parts.some((p) => has(p, w))) &&
          !parts.some(unwanted)
        );
      });
      const skip = new Set(changed.map((r) => r.id));
      order = [
        ...(order ?? []).filter((q) => !skip.has(q)),
        ...matching.map((r) => r.id),
      ];
    }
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
  function create(q: string, d: Draft = blank, site: Site = "main") {
    run(
      "INSERT OR IGNORE INTO questions(id,draft,site) VALUES(?,?,?)",
      ...[q, JSON.stringify(blank), site],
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
  const testing = () => setting("testing") === "1";
  /**
   * Who is here. In test mode that is Socrates, a script, and otherwise it is
   * everyone else, so a test never reaches a model and Socrates never answers
   * a real question.
   */
  const voices = () =>
    (all("SELECT * FROM profiles ORDER BY rowid") as Profile[]).filter(
      (p) => (p.provider === "practice") === testing(),
    );
  const voice = (id: string) => voices().find((p) => p.id === id && p.model);
  /** As saved. Before there was a list, one active voice did everything. */
  function chosen(): string[] {
    const saved = setting("answering");
    return saved
      ? JSON.parse(saved)
      : [row("SELECT active FROM preferences")["active"]];
  }
  const answering = () =>
    testing() ? [simulator.id] : chosen().filter((id) => voice(id));
  const moderator = () =>
    moderatorOf(voices(), testing() ? simulator.id : moderation().voice);
  /** The seed is made once, so the pattern stays the same. */
  function portrait(): Portrait {
    let seed = setting("portrait.seed");
    if (!seed) put("portrait.seed", (seed = randomUUID()));
    return { seed, image: setting("portrait.image") };
  }
  /** Drops the picture that the new one replaces. */
  function setPortrait({ seed, image }: Portrait) {
    const old = setting("portrait.image");
    put("portrait.seed", seed);
    put("portrait.image", image);
    if (old && old !== image)
      run("DELETE FROM images WHERE id=?", old.replace("/images/", ""));
  }
  /** Replies from voices, newest first. */
  const inbox = () =>
    all(
      "SELECT p.rowid seq,p.id,p.q,substr(p.body,1,400) body,p.author,p.bot,p.type,p.created,p.seen,json_extract(draft,'$.title') title,site FROM posts p JOIN questions ON questions.id=p.q WHERE p.run IS NOT NULL AND p.deleted IS NULL AND questions.deleted IS NULL ORDER BY p.rowid DESC",
    ) as Message[];
  const put = (key: string, value: string) =>
    value
      ? run(
          "INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          ...[key, value],
        )
      : run("DELETE FROM settings WHERE key=?", key);
  function journey(): Journey {
    const saved = setting("journey");
    return (
      (saved && journeySchema.safeParse(JSON.parse(saved)).data) || unknown
    );
  }
  const articles = () =>
    all("SELECT * FROM articles ORDER BY created DESC,rowid DESC") as Article[];
  /** The address is made from the first title and never changes after that. */
  function writeArticle(
    key: string,
    { title, body, posted }: z.infer<typeof articleSchema>,
  ) {
    const base =
      title
        .toLowerCase()
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60) || "post";
    let slug = base;
    for (
      let i = 2;
      one("SELECT 1 FROM articles WHERE slug=? AND id<>?", slug, key);
      i++
    )
      slug = base + "-" + i;
    run(
      "INSERT INTO articles(id,slug,title,body,posted) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,posted=excluded.posted,updated=CURRENT_TIMESTAMP",
      ...[key, slug, title, body, Number(posted)],
    );
  }
  /** Follows merged tags, and a watched tag is never also ignored. */
  function following(): Following {
    const saved = setting("following");
    const { watched = [], ignored = [] } = saved
      ? (JSON.parse(saved) as Partial<Following>)
      : {};
    const seen = canonical(watched);
    return {
      watched: seen,
      ignored: canonical(ignored).filter((t) => !seen.includes(t)),
    };
  }
  /** Notes something for the timeline that no other table dates. */
  function log(
    q: string,
    kind: Happening["kind"],
    {
      who = null,
      post = null,
      detail = "",
    }: { who?: string | null; post?: string | null; detail?: string } = {},
  ) {
    run(
      "INSERT INTO events(q,kind,who,post,detail) VALUES(?,?,?,?,?)",
      ...[q, kind, who, post, detail],
    );
  }
  /** The author's vote. Changing your mind within minutes leaves one entry. */
  function logVote(q: string, post: string | null, value: number) {
    run(
      "DELETE FROM events WHERE q=? AND kind='vote' AND post IS ? AND created>=datetime('now','-5 minutes')",
      ...[q, post],
    );
    const before = one(
      "SELECT 1 FROM events WHERE q=? AND kind='vote' AND post IS ?",
      ...[q, post],
    );
    if (value || before)
      log(q, "vote", { post, detail: value > 0 ? "▲" : value < 0 ? "▼" : "–" });
  }
  /** Everything that happened, newest first. */
  function timeline(q: string): Happening[] {
    get(q);
    const author = "CASE WHEN bot IS NULL THEN NULL ELSE author END";
    return all(
      `SELECT at,kind,who,post,detail FROM (
       SELECT created at,'revision' kind,NULL who,NULL post,CAST(version AS TEXT) detail,0 part,rowid n FROM revisions WHERE q=:q
       UNION ALL SELECT created,type,${author},id,substr(body,1,120),1,rowid FROM posts WHERE q=:q
       UNION ALL SELECT e.created,'edit',CASE WHEN p.bot IS NULL THEN NULL ELSE p.author END,p.id,'',2,e.rowid FROM edits e JOIN posts p ON p.id=e.post WHERE p.q=:q
       UNION ALL SELECT created,'suggestion',author,NULL,why,3,rowid FROM suggestions WHERE q=:q
       UNION ALL SELECT created,'outcome',NULL,answer,result,4,rowid FROM outcomes WHERE q=:q
       UNION ALL SELECT created,'bounty',NULL,NULL,CAST(amount AS TEXT),5,rowid FROM bounties WHERE q=:q
       UNION ALL SELECT created,'recall',NULL,NULL,score||'/10',6,rowid FROM recalls WHERE q=:q
       UNION ALL SELECT created,kind,who,post,detail,7,rowid FROM events WHERE q=:q
      ) ORDER BY at DESC,part DESC,n DESC`.replaceAll(":q", "?1"),
      q,
    ) as Happening[];
  }
  /** Settings saved by another version go back to off. */
  function peer(): PeerSettings {
    const saved = setting("peer");
    return (saved && peerSettings.safeParse(JSON.parse(saved)).data) || noPeers;
  }
  function closing(): ClosingSettings {
    const saved = setting("closing");
    return (
      (saved && closingSettings.safeParse(JSON.parse(saved)).data) || noClosing
    );
  }
  function limits(): LimitSettings {
    const saved = setting("limits");
    return (
      (saved && limitSettings.safeParse(JSON.parse(saved)).data) || usualLimits
    );
  }
  /** The author did something here, so voices may go on. */
  /** Voices in Meta may read NullPointer's own source. */
  const source = () => setting("meta.source") === "1";
  const present = (q: string) =>
    run("UPDATE questions SET bot_turns=0,bot_posts=0 WHERE id=?", q);
  /** Voices have done all they may on this question without the author. */
  function stopped(q: string) {
    const count = one(
      "SELECT bot_turns,bot_posts FROM questions WHERE id=?",
      q,
    );
    return (
      !!count &&
      (count["bot_turns"] >= limits().perQuestion ||
        count["bot_posts"] >= postLimit)
    );
  }
  /** Reviews and close votes left for today, on every question together. */
  const left = () =>
    limits().perDay -
    row(
      "SELECT count(*) n FROM runs WHERE purpose='turn' AND json_extract(spec,'$.role') IN ('reviewer','closer') AND created>=datetime('now','-1 day')",
    ).n;
  /** Other voices' answers that this one has not graded as they are now. */
  const ungraded = (q: string, bot: string): string[] =>
    all(
      "SELECT id FROM posts p WHERE q=? AND type='answer' AND deleted IS NULL AND closed IS NULL AND bot IS NOT NULL AND bot<>? AND NOT EXISTS(SELECT 1 FROM peer_reviews r WHERE r.answer=p.id AND r.bot=? AND r.edits=(SELECT count(*) FROM edits WHERE post=p.id)) ORDER BY rowid LIMIT 5",
      ...[q, bot, bot],
    ).map((r) => r.id);
  /** The author's own decision, which voices cannot undo. */
  function closeByAuthor(
    q: string,
    reason: QuestionReason | null,
    note: string,
  ) {
    const { closed } = live(q);
    run(
      "UPDATE questions SET closed=?,closed_note=?,closed_final=1 WHERE id=?",
      ...[reason, reason ? note : "", q],
    );
    log(q, reason ? "close" : "reopen", { detail: reason ?? "" });
    if (!reason && closed === "duplicate") repeat(q, null);
  }
  /** Applies the votes on the current version once there are enough. */
  function tally(q: string, need: number) {
    const { closed, closed_final } = live(q);
    if (closed_final) return;
    const votes = all(
      "SELECT * FROM close_votes WHERE q=? AND version=(SELECT max(version) FROM revisions WHERE q=?) ORDER BY rowid",
      ...[q, q],
    );
    // The question that a duplicate points at can be deleted meanwhile, or
    // have become a duplicate of this one. Such a vote no longer says anything.
    const stands = (v: Record<string, any>) => {
      if (v.reason !== "duplicate") return true;
      const target = one(
        "SELECT coalesce(duplicate,id) main FROM questions WHERE id=? AND deleted IS NULL",
        v.target,
      )?.main;
      return (
        !!target &&
        target !== q &&
        !!one("SELECT 1 FROM questions WHERE id=? AND deleted IS NULL", target)
      );
    };
    const against = votes.filter((v) => v.reason && stands(v));
    const inFavor = votes.filter((v) => !v.reason);
    if (closed && inFavor.length >= need) {
      run(
        "UPDATE questions SET closed=NULL,closed_note='',redeemed=1 WHERE id=?",
        q,
      );
      log(q, "reopen", {
        who: inFavor.map((v) => v.author).join(", "),
      });
      if (closed === "duplicate") repeat(q, null);
    } else if (!closed && against.length >= need) {
      const count = (reason: string) =>
        against.filter((v) => v.reason === reason).length;
      const first = [...against].sort(
        (a, b) => count(b.reason) - count(a.reason),
      )[0]!;
      run(
        "UPDATE questions SET closed=?,closed_note=? WHERE id=?",
        first.reason,
        against
          .filter((v) => v.reason === first.reason)
          .map((v) => v.why)
          .join("\n\n"),
        q,
      );
      log(q, "close", {
        who: against.map((v) => v.author).join(", "),
        detail: first.reason,
      });
      if (first.reason === "duplicate") repeat(q, first.target);
    }
  }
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
      voters: all("SELECT author FROM upvotes WHERE q=? ORDER BY rowid", q).map(
        (r) => r.author,
      ),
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
      main: one(
        "SELECT id,json_extract(draft,'$.title') title FROM questions WHERE deleted IS NULL AND id=(SELECT duplicate FROM questions WHERE id=?)",
        q,
      ) as Thread["main"],
      stopped: stopped(q),
      closeVotes: all(
        "SELECT author,reason,why FROM close_votes WHERE q=? AND version=(SELECT max(version) FROM revisions WHERE q=?) ORDER BY created",
        ...[q, q],
      ) as Thread["closeVotes"],
      peers: all(
        "SELECT answer,author,vote,scores,why FROM peer_reviews r WHERE q=? AND edits=(SELECT count(*) FROM edits WHERE post=r.answer) ORDER BY created",
        q,
      ).map((r) => ({ ...r, scores: JSON.parse(r.scores) })) as Thread["peers"],
      bounties: all(
        "SELECT amount,answer,created FROM bounties WHERE q=? ORDER BY rowid DESC",
        q,
      ) as Thread["bounties"],
      recalls: all(
        "SELECT attempt,author,score,feedback,created FROM recalls WHERE q=? ORDER BY rowid DESC",
        q,
      ) as Thread["recalls"],
      publication: p
        ? { slug: p.slug, base: p.base, copy: JSON.parse(p.copy) }
        : undefined,
    };
  }
  /** Points at the main question. A chain always ends at one that is not a duplicate. */
  function repeat(q: string, target: string | null) {
    live(q);
    if (!target) {
      run("UPDATE questions SET duplicate=NULL WHERE id=?", q);
      return;
    }
    const main = live(get(target).duplicate ?? target).id;
    check(get(main).site === get(q).site);
    check(main !== q);
    run(
      "UPDATE questions SET duplicate=? WHERE id=? OR duplicate=?",
      main,
      q,
      q,
    );
  }
  /** Pays the open bounty, if there is one, to a voice's answer. */
  function award(q: string, answer: string) {
    const paid = run(
      "UPDATE bounties SET answer=? WHERE q=? AND answer IS NULL AND EXISTS(SELECT 1 FROM posts WHERE id=? AND bot IS NOT NULL)",
      ...[answer, q, answer],
    ).changes;
    if (paid) log(q, "award", { post: answer });
    return paid;
  }
  /** Keeps an attempt from memory and decides when to ask again. */
  function recall(
    q: string,
    attempt: string,
    score: number,
    feedback = "",
    author: string | null = null,
  ) {
    const before = one(
      "SELECT days FROM recalls WHERE q=? ORDER BY rowid DESC LIMIT 1",
      q,
    )?.days;
    run(
      "INSERT INTO recalls(id,q,attempt,author,score,feedback,days) VALUES(?,?,?,?,?,?,?)",
      ...[randomUUID(), q, attempt, author, score, feedback],
      restFor(score, before),
    );
  }
  /** Everything reputation, badges and the review queues are counted from. */
  function facts(): QuestionFact[] {
    const group = (rows: Record<string, any>[], key: string) => {
      const map = new Map<string, any[]>();
      for (const { [key]: k, ...r } of rows)
        map.set(k, [...(map.get(k) ?? []), r]);
      return (k: string) => map.get(k) ?? [];
    };
    const outcomes = group(
      all("SELECT answer,result,created FROM outcomes ORDER BY rowid"),
      "answer",
    );
    const answers = group(
      all(
        "SELECT p.q,p.id,p.bot,p.author,p.vote,p.accepted,p.closed,p.created,coalesce((SELECT sum(amount) FROM bounties WHERE answer=p.id),0) bounty FROM posts p JOIN questions q ON q.id=p.q WHERE p.type='answer' AND p.deleted IS NULL ORDER BY p.rowid",
      ),
      "q",
    );
    const recalls = group(
      all("SELECT q,score,days,created FROM recalls ORDER BY rowid"),
      "q",
    );
    return all(
      "SELECT id,draft,created,status,duplicate,repeats,closed,closed_final,redeemed,score-vote upvotes,EXISTS(SELECT 1 FROM revisions WHERE q=summaries.id) posted,coalesce((SELECT sum(amount) FROM bounties WHERE q=summaries.id),0) spent FROM summaries WHERE deleted IS NULL AND site='main'",
    ).map(({ draft: raw, status, duplicate, posted, closed, ...r }) => {
      const { title, tags } = JSON.parse(raw) as Draft;
      return {
        ...(r as Pick<
          QuestionFact,
          "id" | "created" | "repeats" | "upvotes" | "spent"
        >),
        ...{ title, tags, posted: !!posted, duplicate: !!duplicate },
        waiting: status === "revise",
        closed: !!closed,
        redeemed: !!r.redeemed,
        condemned: !!r.redeemed || (!!closed && !r.closed_final),
        recalls: recalls(r.id),
        answers: answers(r.id).map((a): AnswerFact => ({
          ...a,
          accepted: !!a.accepted,
          closed: !!a.closed,
          outcomes: outcomes(a.id),
        })),
      };
    });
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
      const { draft: raw } = row("SELECT draft FROM questions WHERE id=?", q);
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
      run("UPDATE posts SET accepted=0 WHERE id=?", post);
    } else run("UPDATE questions SET deleted=CURRENT_TIMESTAMP WHERE id=?", q);
    log(q, "delete", { post });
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
    log(q, "restore", { post });
    index(q);
  }
  /** Cannot be undone. Backups made earlier still hold a copy. */
  function purge(q: string) {
    const item = get(q);
    check(item.deleted && !item.published);
    check(!one("SELECT key FROM runs WHERE q=? AND state='running'", q));
    const texts =
      "SELECT id q,draft t FROM questions UNION ALL SELECT q,content FROM revisions UNION ALL SELECT q,body FROM posts UNION ALL SELECT p.q,e.body FROM edits e JOIN posts p ON p.id=e.post UNION ALL SELECT q,content FROM suggestions UNION ALL SELECT '',body FROM articles";
    const images = (sql: string, ...args: string[]) =>
      new Set<string>(
        all(sql, ...args).flatMap(
          ({ t }) => t.match(/(?<=\/images\/)[0-9a-f-]{36}/g) ?? [],
        ),
      );
    tx(() => {
      const own = images("SELECT t FROM (" + texts + ") WHERE q=?", q);
      run("DELETE FROM search WHERE q=?", q);
      const mine = "(SELECT key FROM runs WHERE q=?)";
      run("DELETE FROM reviews WHERE run IN " + mine, q);
      run("DELETE FROM evaluations WHERE run IN " + mine, q);
      for (const table of [
        ...["outcomes", "bounties", "recalls"],
        ...["close_votes", "peer_reviews", "events"],
      ])
        run("DELETE FROM " + table + " WHERE q=?", q);
      run("UPDATE questions SET duplicate=NULL WHERE duplicate=?", q);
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
      run("DELETE FROM upvotes WHERE q=?", q);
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
  function similar(
    text: string,
    except?: string,
    site: Site = "main",
  ): Similar[] {
    const terms = keywords(text);
    if (!terms.length) return [];
    const here = new Set(
      all("SELECT id FROM questions WHERE site=?", site).map((r) => r["id"]),
    );
    const total = here.size;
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
      ).filter((r) => r.q !== except && here.has(r.q));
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
    following,
    log,
    logVote,
    timeline,
    put,
    journey,
    articles,
    writeArticle,
    limits,
    source,
    present,
    stopped,
    left,
    peer,
    closing,
    ungraded,
    closeByAuthor,
    tally,
    repeat,
    award,
    recall,
    facts,
    amend,
    setting,
    person,
    moderation,
    answering,
    chosen,
    testing,
    voices,
    voice,
    moderator,
    portrait,
    setPortrait,
    inbox,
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
    row,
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
