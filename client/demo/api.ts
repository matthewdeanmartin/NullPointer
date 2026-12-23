import { signal } from "@angular/core";
import {
  blank,
  withoutImages,
  type Draft,
  type Post,
  type Profile,
  type Similar,
  type Summary,
  type Thread,
} from "../../contracts/index.ts";
import { nobody, type Person } from "../../contracts/person.ts";
import { defaults } from "../../contracts/prompts.ts";
import { keywords, parseQuery, type State } from "../../contracts/query.ts";
import { wakes } from "../../contracts/wake.ts";
import { seeds } from "./seed";
import { consider } from "./socrates";

/**
 * Takes the place of client/api.ts in the public demo. It answers the same
 * calls from memory in this browser, so the pages are the real ones.
 */
export const demo = true;
export const outdated = signal(false);
export const service = signal(false);
export const desktop = signal("");

type Question = Omit<
  Thread,
  keyof Draft | "status" | "verified" | "count" | "suggestions"
> & {
  draft: Draft;
};
interface State0 {
  questions: Question[];
  profiles: Profile[];
  read: number;
  about: string;
  person: Person;
  prompts: typeof defaults;
  descriptions: Record<string, string>;
  synonyms: { alias: string; tag: string }[];
}
const socrates: Profile = {
  id: "socrates",
  name: "Socrates",
  provider: "practice",
  model: "Demo script",
  route: "",
  card: "Never answers. Asks the question that helps you answer it yourself.",
  effort: "",
} as unknown as Profile;
const blankVoice = (id: Profile["provider"], name: string): Profile => ({
  ...{ id, name, provider: id },
  ...{ model: "", route: "", card: "", effort: "" },
});
const stamp = (at = Date.now()) =>
  new Date(at).toISOString().slice(0, 19).replace("T", " ");
const copy = <T>(value: T): T => structuredClone(value);
/** Unsupported in the browser. The page explains instead of failing. */
const needsApp = () => Error("demo");
const refuse = (code = 409) => Error(String(code));

function begin(): State0 {
  const questions = seeds.map((s): Question => {
    const start = Date.now() - s.days * 86_400_000 - 5 * 3_600_000;
    const at = (minutes: number) => stamp(start + minutes * 60_000);
    const ids = s.posts.map((_, i) => `${s.id}-${i + 1}`);
    return {
      ...{ id: s.id, version: 1, draft: s.draft, created: at(0) },
      ...{ updated: at(40), viewed: at(41), deleted: null },
      bookmark: Number(!!s.saved),
      published: 0,
      accepted: s.accepted === undefined ? null : ids[s.accepted],
      revisions: [{ ...s.draft, version: 1, created: at(0) }],
      posts: s.posts.map((p, i) => ({
        id: ids[i],
        parent: p.on === undefined ? null : ids[p.on],
        type: p.answer ? "answer" : "comment",
        author: p.by,
        version: 1,
        body: p.text,
        created: at(4 + i * 7),
        run: p.by === "me" ? null : "sample",
        bot: p.by === "me" ? null : p.by.toLowerCase(),
        history: p.was ? [p.was] : [],
        vote: p.vote ?? 0,
        deleted: null,
      })),
      outcomes: (s.outcomes ?? []).map((o, i) => ({
        ...{ answer: ids[o.on], result: o.result },
        ...{ environment: o.environment, note: o.note },
        created: at(38 - i * 6),
      })),
      runs: [],
      links: [],
    };
  });
  return {
    questions,
    profiles: [
      socrates,
      blankVoice("claude", "Claude"),
      blankVoice("codex", "Codex"),
      blankVoice("openrouter", "OpenRouter"),
      blankVoice("ollama", "Ollama"),
    ],
    read: 1e9,
    about: "",
    person: structuredClone(nobody),
    prompts: { ...defaults },
    descriptions: {
      python: "The language and its standard library.",
      sqlite: "The embedded database. Say which version and platform.",
    },
    synonyms: [{ alias: "sqlite3", tag: "sqlite" }],
  };
}
const key = "nullpointer-demo-2";
function load(): State0 {
  try {
    const saved = localStorage.getItem(key);
    if (saved) return JSON.parse(saved);
  } catch {
    // Storage can be blocked. The demo then lasts until the page closes.
  }
  return begin();
}
let state = load();
function keep() {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // As above.
  }
}
export function seed() {
  state = begin();
  keep();
}
export function reset() {
  seed();
  location.hash = "";
  location.reload();
}

const canonical = (tags: string[]) => [
  ...new Set(
    tags.map((t) => state.synonyms.find((s) => s.alias === t)?.tag ?? t),
  ),
];
const posted = (q: Question) =>
  q.revisions.some((r) => r.version === q.version);
function summary(q: Question): Summary {
  const live = q.posts.filter((p) => !p.deleted);
  const last = live
    .filter((p) => p.type === "comment" && p.parent === null)
    .at(-1);
  const waiting =
    last?.bot &&
    last.created >= q.revisions[0]?.created &&
    !live.some((p) => p.type === "answer" && p.bot === last.bot);
  const answers = live.filter((p) => p.type === "answer");
  return {
    ...q.draft,
    ...{ id: q.id, version: q.version, updated: q.updated },
    ...{ created: q.created, viewed: q.viewed, deleted: q.deleted },
    ...{ bookmark: q.bookmark, accepted: q.accepted, published: 0 },
    status: !posted(q) ? "draft" : waiting ? "revise" : "submitted",
    verified: Number(
      answers.some(
        (a) => q.outcomes.find((o) => o.answer === a.id)?.result === "worked",
      ),
    ),
    count: answers.length,
  };
}
const find = (id: string) => {
  const q = state.questions.find((x) => x.id === id);
  if (!q) throw refuse(404);
  return q;
};
const live = (id: string) => {
  const q = find(id);
  if (q.deleted) throw refuse();
  return q;
};
const thread = (q: Question): Thread =>
  copy({
    ...summary(q),
    ...{ posts: q.posts, revisions: q.revisions, outcomes: q.outcomes },
    suggestions: [],
    runs: q.runs,
    links: q.links.flatMap(({ id }) => {
      const other = state.questions.find((x) => x.id === id && !x.deleted);
      return other ? [{ id, title: other.draft.title }] : [];
    }),
  });

interface Doc {
  post?: string;
  title: string;
  body: string;
  tags: string;
}
function docs(q: Question): Doc[] {
  const reply = (post: string, body: string) => ({
    ...{ post, body, title: "", tags: "" },
  });
  return [
    { ...q.draft, tags: q.draft.tags.join(" ") },
    ...q.posts.filter((p) => !p.deleted).map((p) => reply(p.id, p.body)),
    ...q.outcomes.map((o) => reply(o.answer, o.environment + " " + o.note)),
  ];
}
const starts = (text: string, word: string) =>
  new RegExp("(^|[^\\p{L}\\p{N}])" + word, "iu").test(text);
const holds: Record<State, (r: Summary) => unknown> = {
  answered: (r) => r.count,
  unanswered: (r) => !r.count,
  accepted: (r) => r.accepted,
  verified: (r) => r.verified,
  unverified: (r) => !r.verified,
  saved: (r) => r.bookmark,
  published: () => false,
  draft: (r) => r.status === "draft",
  submitted: (r) => r.status === "submitted",
  waiting: (r) => r.status === "revise",
  deleted: (r) => r.deleted,
};
function list(term: string, literal: boolean): Summary[] {
  const query = parseQuery(literal ? "" : term);
  if (literal && term) query.phrases.push(term);
  const trash = query.is.includes("deleted");
  const [tags, notTags] = [canonical(query.tags), canonical(query.notTags)];
  const { answers } = query;
  const counts = (n: number) =>
    !answers ||
    { "=": n === answers.n, ">": n > answers.n, "<": n < answers.n }[
      answers.op
    ] ||
    (answers.op === ">=" && n >= answers.n) ||
    (answers.op === "<=" && n <= answers.n);
  const has = (d: Doc, text: string) =>
    [d.title, d.body, d.tags].some((s) =>
      s.toLowerCase().includes(text.toLowerCase()),
    );
  const found: { row: Summary; score: number }[] = [];
  for (const q of state.questions) {
    if (Boolean(q.deleted) !== trash) continue;
    const row = summary(q);
    if (
      !tags.every((t) => row.tags.includes(t)) ||
      notTags.some((t) => row.tags.includes(t)) ||
      !query.is.every((k) => holds[k](row)) ||
      query.notIs.some((k) => holds[k](row)) ||
      (query.pointer && row.pointer.toLowerCase() !== query.pointer) ||
      (query.type && row.kind !== query.type) ||
      !counts(row.count)
    )
      continue;
    const parts = docs(q);
    let score = 0;
    let hit: string | undefined;
    if (query.words.length) {
      const match = parts.find((d) =>
        query.words.every((w) =>
          starts([d.title, d.body, d.tags].join(" "), w),
        ),
      );
      if (!match) continue;
      hit = match.post;
      score = match.title
        ? query.words.filter((w) => starts(match.title, w)).length * 10 + 1
        : 1;
    }
    const exact = query.phrases.map((p) => parts.find((d) => has(d, p)));
    if (exact.includes(undefined)) continue;
    if (query.not.some((p) => parts.some((d) => has(d, p)))) continue;
    found.push({ row: { ...row, hit: exact[0] ? exact[0].post : hit }, score });
  }
  return found
    .sort(
      (a, b) => b.score - a.score || (a.row.updated < b.row.updated ? 1 : -1),
    )
    .map((f) => f.row);
}
function similar(text: string, except?: string): Similar[] {
  const pool = state.questions.filter((q) => !q.deleted && q.id !== except);
  const terms = keywords(text);
  const scores = new Map<string, { score: number; hit?: string }>();
  let possible = 0;
  for (const term of terms) {
    const each = pool.flatMap((q) => {
      const best = docs(q)
        .map((d) => ({
          value: starts(d.title, term)
            ? 1
            : starts(d.tags, term)
              ? 0.8
              : starts(d.body, term)
                ? 0.6
                : 0,
          post: d.post,
        }))
        .sort((a, b) => b.value - a.value)[0];
      return best.value ? [{ q, ...best }] : [];
    });
    const weight = Math.log(1 + (pool.length + 1) / Math.max(1, each.length));
    possible += weight;
    for (const { q, value, post } of each) {
      const s = scores.get(q.id) ?? { score: 0 };
      s.score += weight * value;
      if (value < 1 && post) s.hit ??= post;
      scores.set(q.id, s);
    }
  }
  return [...scores]
    .filter(([, s]) => s.score / possible >= 0.4)
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 5)
    .map(([id, { hit }]) => {
      const { title, pointer, count, accepted, verified } = summary(find(id));
      return { id, title, pointer, count, accepted, verified, hit };
    })
    .filter((s) => s.title.trim());
}
function account() {
  const rows = state.questions
    .filter((q) => !q.deleted && q.revisions.length)
    .map(summary);
  const replies = state.questions
    .filter((q) => !q.deleted)
    .flatMap((q) =>
      q.posts
        .filter((p) => p.bot && !p.deleted)
        .map((p) => ({ q: q.id, title: q.draft.title, ...p })),
    )
    .sort((a, b) => (a.created < b.created ? 1 : -1));
  return copy({
    profiles: state.profiles,
    active: "socrates",
    inbox: replies.map((p, i) => ({ ...p, seq: replies.length - i })),
    read: Math.min(state.read, 1e9),
    stats: {
      questions: rows.length,
      verified: rows.filter((r) => r.verified).length,
      accepted: rows.filter((r) => r.accepted).length,
      own: state.questions
        .flatMap((q) => q.posts)
        .filter((p) => p.type === "answer" && !p.bot && !p.deleted).length,
    },
  });
}
const settings = () => ({
  ...{ autodetect: false, paths: { claude: "", codex: "" } },
  ...{ prompts: copy(state.prompts), defaults, about: state.about },
  person: copy(state.person),
  moderation: { voice: "", auto: false },
});
function archive(params: URLSearchParams) {
  const term = (params.get("term") ?? "").trim();
  const literal = params.get("literal") === "1";
  const open = state.questions.filter((q) => !q.deleted);
  const names = [...new Set(open.flatMap((q) => q.draft.tags))];
  const week = stamp(Date.now() - 7 * 86_400_000);
  return copy({
    items: list(term, literal),
    problems: literal ? [] : parseQuery(term).problems,
    synonyms: state.synonyms,
    deleted: state.questions.length - open.length,
    tags: names
      .map((tag, i) => {
        const with_ = open.filter((q) => q.draft.tags.includes(tag));
        return {
          ...{ tag, firstSeen: i, total: with_.length },
          description: state.descriptions[tag] ?? "",
          example: with_[0].draft.title,
          week: with_.filter((q) => q.updated >= week).length,
        };
      })
      .sort((a, b) => b.total - a.total || (a.tag < b.tag ? -1 : 1)),
    pointers: [...new Set(open.map((q) => q.draft.pointer))].filter(Boolean),
  });
}

const working = new Map<string, Promise<void>>();
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
function turn(q: Question, reason: string, parent: string | null = null) {
  if (q.runs.some((r) => r.state === "running")) return;
  const run = {
    ...{ key: crypto.randomUUID(), version: q.version, purpose: "turn" },
    ...{ provider: "practice", model: socrates.model, route: "" },
    ...{ persona: socrates, state: "running", created: stamp() },
    ...{ usage: null, result: null, error: null },
  } as unknown as Thread["runs"][number];
  q.runs.unshift(run);
  working.set(
    run.key,
    pause(1100).then(() => {
      if (run.state !== "running") return;
      const move = consider(thread(q), "socrates", reason, parent);
      const { tool, ...input } = move;
      let id = crypto.randomUUID() as string;
      if (move.tool === "edit_post") {
        id = move.id;
        const old = q.posts.find((p) => p.id === id)!;
        old.history.push(old.body);
        old.body = move.text;
      } else
        q.posts.push({
          ...{ id, version: q.version, body: move.text, created: stamp() },
          type: move.tool === "post_answer" ? "answer" : "comment",
          parent: (move.tool === "post_comment" && move.answer) || null,
          ...{ author: "Socrates", bot: "socrates", run: run.key },
          ...{ history: [], vote: 0, deleted: null },
        });
      q.updated = stamp();
      run.state = "done";
      run.result = JSON.stringify({
        system: `This voice is a script in the demo, so it is not told anything. A real voice is told this:\n\n${state.prompts.boundaries}\n\n# When to ask first\n\n${state.prompts.review}\n\n# Answers\n\n${state.prompts.answer}`,
        opening: `You are Socrates. You were called to the question "${q.draft.title}".`,
        calls: [
          {
            tool: "read_thread",
            input: {},
            output: JSON.stringify({
              title: q.draft.title,
              details: withoutImages(q.draft.body),
              posts: q.posts.length - (move.tool === "edit_post" ? 0 : 1),
            }),
          },
          { tool, input, output: JSON.stringify({ id }) },
        ],
      });
      keep();
    }),
  );
}
function act(q: Question, a: any) {
  const answer = (id: string) => {
    const p = q.posts.find((x) => x.id === id && x.type === "answer");
    if (!p || p.deleted) throw refuse();
    return p;
  };
  if (a.action !== "bookmark" && a.action !== "vote") q.updated = stamp();
  switch (a.action) {
    case "bookmark":
      q.bookmark = Number(a.value);
      break;
    case "vote":
      answer(a.answer).vote = a.value;
      break;
    case "accept":
      q.accepted = a.answer && answer(a.answer).id;
      break;
    case "link":
      for (const [from, to] of [
        [q, find(a.target)],
        [find(a.target), q],
      ])
        if (!from.links.some((l) => l.id === to.id))
          from.links.push({ id: to.id, title: "" });
      break;
    case "edit": {
      const p = q.posts.find((x) => x.id === a.post && !x.bot);
      if (!p) throw refuse();
      p.history.push(p.body);
      p.body = a.body;
      break;
    }
    case "outcome": {
      const target = answer(a.answer);
      const { result, environment, note } = a;
      q.outcomes.unshift({
        ...{ answer: a.answer, result, environment, note, created: stamp() },
      });
      if (result !== "worked" && target.bot === "socrates") turn(q, "failed");
      break;
    }
    case "post": {
      submit(q);
      const called =
        a.type === "comment" &&
        wakes(a.body, a.parent, q.posts as Post[], [socrates]).length;
      q.posts.push({
        ...{ id: crypto.randomUUID(), type: a.type, parent: a.parent },
        ...{ author: "me", bot: null, run: null, version: q.version },
        ...{ body: a.body.trim(), created: stamp(), history: [] },
        ...{ vote: 0, deleted: null },
      });
      if (called) turn(q, "reply", a.parent);
    }
  }
}
function submit(q: Question) {
  if (!q.draft.title.trim() || !q.draft.pointer) throw refuse();
  if (!posted(q))
    q.revisions.unshift({
      ...{ ...copy(q.draft), version: q.version, created: stamp() },
    });
}
function question(id: string, verb: string, data: any) {
  if (!verb) {
    const q = find(id);
    q.viewed = stamp();
    return thread(q);
  }
  if (verb === "restore" && !data.post) {
    const q = find(id);
    q.deleted = null;
    return thread(q);
  }
  if (verb === "purge") {
    if (!find(id).deleted) throw refuse();
    state.questions = state.questions.filter((q) => q.id !== id);
    return { ok: true };
  }
  const q = live(id);
  switch (verb) {
    case "save":
      if (data.version !== q.version) throw refuse();
      q.draft = { ...data.draft, tags: canonical(data.draft.tags) };
      q.version++;
      q.updated = stamp();
      return copy(summary(q));
    case "submit":
      submit(q);
      break;
    case "turn":
      submit(q);
      turn(q, "asked");
      break;
    case "moderate":
      submit(q);
      turn(q, "check");
      break;
    case "action":
      act(q, data);
      break;
    case "delete":
      if (data.post) {
        q.posts.find((p) => p.id === data.post)!.deleted = stamp();
        if (q.accepted === data.post) q.accepted = null;
      } else q.deleted = stamp();
      break;
    case "restore":
      q.posts.find((p) => p.id === data.post)!.deleted = null;
      break;
    default:
      throw needsApp();
  }
  return thread(q);
}
function answerCall(path: string, data: any): unknown {
  const url = new URL(path, "https://demo.invalid/");
  const [head, id = "", verb = ""] = url.pathname.slice(1).split("/");
  switch (head) {
    case "account":
      return account();
    case "inbox":
      state.read = data.seq;
      return account();
    case "active":
      if (data.id !== "socrates") throw needsApp();
      return account();
    case "archive":
      return archive(url.searchParams);
    case "similar":
      return similar(data.text, data.except);
    case "settings":
      if (data?.about !== undefined) state.about = data.about;
      if (data?.person) state.person = data.person;
      if (data?.moderation) throw needsApp();
      for (const [k, v] of Object.entries(data?.prompts ?? {})) {
        const name = k as keyof typeof defaults;
        state.prompts[name] = String(v) || defaults[name];
      }
      return settings();
    case "key":
      if (data) throw needsApp();
      return { configured: false };
    case "new": {
      const at = stamp();
      state.questions.unshift({
        ...{ id: data.key, version: 1, draft: copy(blank) },
        ...{ created: at, updated: at, viewed: at, deleted: null },
        ...{ bookmark: 0, published: 0, accepted: null, revisions: [] },
        ...{ posts: [], outcomes: [], runs: [], links: [] },
      });
      if (data.source)
        act(find(data.key), { action: "link", target: data.source });
      return copy(summary(find(data.key)));
    }
    case "q":
      return question(id, verb, data);
    case "cancel":
      for (const q of state.questions)
        for (const r of q.runs) if (r.key === data.key) r.state = "cancelled";
      return { ok: true };
    case "tag":
      if (id === "separate")
        state.synonyms = state.synonyms.filter((s) => s.alias !== data.alias);
      else if (id === "merge") {
        const into = canonical([data.into])[0];
        if (into === data.from) throw refuse();
        for (const { draft } of state.questions)
          draft.tags = [
            ...new Set(draft.tags.map((t) => (t === data.from ? into : t))),
          ];
        for (const s of state.synonyms) if (s.tag === data.from) s.tag = into;
        state.synonyms.push({ alias: data.from, tag: into });
        state.descriptions[into] ||= state.descriptions[data.from] ?? "";
      } else state.descriptions[data.tag] = data.description;
      return { ok: true };
    default:
      // Models, sign-in, publishing, backups and restarts need the real app.
      throw needsApp();
  }
}
export async function api<T = any>(
  path: string,
  data?: unknown,
  stop?: AbortSignal,
): Promise<T> {
  if (path.startsWith("events/")) {
    await working.get(path.slice(7));
    stop?.throwIfAborted();
    return undefined as T;
  }
  await pause(20);
  stop?.throwIfAborted();
  const result = answerCall(path, data && copy(data));
  keep();
  return result as T;
}
const pictures = new Map<string, string>();
/** Pasted images stay in this tab. */
export async function upload(image: Blob): Promise<string> {
  const url = "/images/" + crypto.randomUUID();
  pictures.set(url, URL.createObjectURL(image));
  return url;
}
export const imageSource = (url: string) => pictures.get(url) ?? "";
/** Pages are behind # here, because a static host has no other addresses. */
export const pageAddress = (url: string) => "#" + url;
