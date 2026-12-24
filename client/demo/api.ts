import { signal } from "@angular/core";
import {
  blank,
  withoutImages,
  type Draft,
  type Following,
  type Profile,
  type Similar,
  type Summary,
  type Thread,
} from "../../contracts/index.ts";
import { nobody, type Person } from "../../contracts/person.ts";
import { defaults } from "../../contracts/prompts.ts";
import {
  hasStart as starts,
  hasWord,
  keywords,
  parseQuery,
  type State,
} from "../../contracts/query.ts";
import {
  bountySizes,
  myReputation,
  queues,
  rest,
  standings,
  type QuestionFact,
} from "../../contracts/reputation.ts";
import type { Article, Journey } from "../../contracts/journey.ts";
import { earnedHats } from "../../contracts/hats.ts";
import type { Happening } from "../../contracts/timeline.ts";
import { noClosing, noPeers, usualLimits } from "../../contracts/review.ts";
import {
  moderatorOf,
  type Message,
  type Portrait,
} from "../../contracts/roles.ts";
import { wakes } from "../../contracts/wake.ts";
import { sampleJourney, seeds } from "./seed";
import { cast, perform } from "./voices";

/**
 * Takes the place of client/api.ts in the public demo. It answers the same
 * calls from memory in this browser, so the pages are the real ones.
 */
export const demo: boolean = true;
export const outdated = signal(false);
export const service = signal(false);
export const desktop = signal("");
export const outside = signal(false);
export const ready = async () => {};

type Question = Omit<
  Thread,
  | keyof Draft
  | ("status" | "verified" | "count" | "score" | "suggestions" | "accepted")
  | ("repeats" | "main" | "recalls")
> & {
  draft: Draft;
  recalls: (Thread["recalls"][number] & { days: number })[];
  events: Happening[];
};
interface State0 {
  questions: Question[];
  profiles: Profile[];
  /** Replies that are read. */
  seen: string[];
  answering: string[];
  moderation: { voice: string; auto: boolean };
  portrait: Portrait;
  about: string;
  person: Person;
  prompts: typeof defaults;
  descriptions: Record<string, string>;
  synonyms: { alias: string; tag: string }[];
  following: Following;
  journey: Journey;
  articles: Article[];
  hat: string;
}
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
      ...{ vote: 0, voters: s.voters ?? [] },
      ...{ duplicate: null, bounties: [], recalls: [] },
      ...{ closed: null, closed_note: "", closed_final: 0, redeemed: 0 },
      ...{ closeVotes: [], peers: [], events: [] },
      site: "main",
      revisions: [{ ...s.draft, version: 1, created: at(0) }],
      posts: s.posts.map((p, i) => ({
        id: ids[i]!,
        parent: p.on === undefined ? null : ids[p.on]!,
        type: p.answer ? "answer" : "comment",
        author: p.by,
        version: 1,
        body: p.text,
        created: at(4 + i * 7),
        run: p.by === "me" ? null : "sample",
        bot: p.by === "me" ? null : p.by.toLowerCase(),
        history: p.was ? [p.was] : [],
        vote: p.vote ?? 0,
        ...{ deleted: null, closed: null, closed_note: "" },
        accepted: Number(s.accepted === i),
      })),
      outcomes: (s.outcomes ?? []).map((o, i) => ({
        ...{ answer: ids[o.on]!, result: o.result },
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
      ...cast,
      blankVoice("claude", "Claude"),
      blankVoice("codex", "Codex"),
      blankVoice("openrouter", "OpenRouter"),
      blankVoice("ollama", "Ollama"),
    ],
    seen: replies(questions)
      .slice(2)
      .map((p) => p.id),
    answering: cast.map((p) => p.id),
    moderation: { voice: "socrates", auto: false },
    portrait: { seed: "Sam Sample", image: "" },
    about: "",
    person: structuredClone(nobody),
    prompts: { ...defaults },
    descriptions: {
      python: "The language and its standard library.",
      sqlite: "The embedded database. Say which version and platform.",
    },
    synonyms: [{ alias: "sqlite3", tag: "sqlite" }],
    following: { watched: [], ignored: [] },
    ...sampleJourney(),
    hat: "",
  };
}
const key = "nullpointer-demo-9";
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
    last.created >= (q.revisions[0]?.created ?? "") &&
    !live.some((p) => p.type === "answer" && p.bot === last.bot);
  const answers = live.filter((p) => p.type === "answer" && !p.closed);
  return {
    ...q.draft,
    ...{ id: q.id, version: q.version, updated: q.updated },
    ...{ created: q.created, viewed: q.viewed, deleted: q.deleted },
    ...{ bookmark: q.bookmark, published: 0, site: q.site },
    status: !posted(q) ? "draft" : waiting ? "revise" : "submitted",
    verified: Number(
      answers.some(
        (a) => q.outcomes.find((o) => o.answer === a.id)?.result === "worked",
      ),
    ),
    count: answers.length,
    accepted: answers.filter((a) => a.accepted).length,
    ...{ vote: q.vote, score: q.vote + q.voters.length },
    duplicate: q.duplicate,
    ...{ closed: q.closed, closed_note: q.closed_note },
    ...{ closed_final: q.closed_final, redeemed: q.redeemed },
    repeats: state.questions.filter((x) => x.duplicate === q.id).length,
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
    voters: q.voters,
    ...{ bounties: q.bounties, recalls: q.recalls },
    ...{ closeVotes: q.closeVotes, peers: q.peers },
    main: state.questions
      .filter((x) => x.id === q.duplicate && !x.deleted)
      .map((x) => ({ id: x.id, title: x.draft.title }))[0],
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
  duplicate: (r) => r.duplicate,
  closed: (r) => r.closed,
  deleted: (r) => r.deleted,
};
function list(term: string, literal: boolean, site = "main"): Summary[] {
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
    if (Boolean(q.deleted) !== trash || q.site !== site) continue;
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
    if (
      query.notWords.some((w) =>
        parts.some((d) => hasWord([d.title, d.body, d.tags].join(" "), w)),
      )
    )
      continue;
    found.push({ row: { ...row, hit: exact[0] ? exact[0].post : hit }, score });
  }
  return found
    .sort(
      (a, b) => b.score - a.score || (a.row.updated < b.row.updated ? 1 : -1),
    )
    .map((f) => f.row);
}
function similar(text: string, except?: string, site = "main"): Similar[] {
  const pool = state.questions.filter(
    (q) => !q.deleted && q.id !== except && q.site === site,
  );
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
      return best?.value ? [{ q, ...best }] : [];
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
/** The server counts from the same facts, so the rules exist only once. */
const facts = () =>
  state.questions
    .filter((q) => !q.deleted && q.site === "main")
    .map((q): QuestionFact => {
      const { status, repeats } = summary(q);
      return {
        ...{ id: q.id, title: q.draft.title, tags: q.draft.tags, repeats },
        ...{ created: q.created, posted: q.revisions.length > 0 },
        ...{ waiting: status === "revise", duplicate: !!q.duplicate },
        // Only the author closes things here.
        ...{ closed: !!q.closed, condemned: false, redeemed: false },
        upvotes: q.voters.length,
        spent: q.bounties.reduce((n, b) => n + b.amount, 0),
        recalls: [...q.recalls].reverse(),
        answers: q.posts
          .filter((p) => p.type === "answer" && !p.deleted)
          .map((p) => ({
            ...{ id: p.id, bot: p.bot, author: p.author, vote: p.vote },
            ...{ created: p.created, closed: !!p.closed },
            accepted: !!p.accepted,
            bounty: q.bounties
              .filter((b) => b.answer === p.id)
              .reduce((n, b) => n + b.amount, 0),
            outcomes: q.outcomes.filter((o) => o.answer === p.id).reverse(),
          })),
      };
    });
/** Newest first. */
function replies(questions: Question[]) {
  return questions
    .filter((q) => !q.deleted)
    .flatMap((q) =>
      q.posts
        .filter((p) => p.bot && !p.deleted)
        .map((p) => ({ ...p, q: q.id, title: q.draft.title, site: q.site })),
    )
    .sort((a, b) => (a.created < b.created ? 1 : -1));
}
function inbox(): Message[] {
  const all = replies(state.questions);
  return all.map((p, i) => ({
    ...{ seq: all.length - i, q: p.q, id: p.id, author: p.author, bot: p.bot },
    ...{ type: p.type, created: p.created, title: p.title, site: p.site },
    ...{ body: p.body.slice(0, 400) },
    seen: Number(state.seen.includes(p.id)),
  }));
}
const moderator = () =>
  moderatorOf(state.profiles, state.moderation.voice)?.id ?? "";
function account() {
  return copy({
    profiles: state.profiles,
    answering: state.answering,
    moderator: moderator(),
    portrait: state.portrait,
    inbox: inbox(),
    ...standings(facts()),
    ...{ hats: earnedHats(facts(), state.articles), hat: state.hat },
  });
}
function following(): Following {
  const watched = canonical(state.following.watched);
  const ignored = canonical(state.following.ignored);
  return { watched, ignored: ignored.filter((t) => !watched.includes(t)) };
}
function log(
  q: Question,
  kind: Happening["kind"],
  more: Partial<Happening> = {},
) {
  q.events.push({
    ...{ at: stamp(), kind, who: null, post: null, detail: "", ...more },
  });
}
function timeline(q: Question): Happening[] {
  const say = (
    at: string,
    kind: Happening["kind"],
    more: Partial<Happening> = {},
  ) => ({ at, kind, who: null, post: null, detail: "", ...more });
  return [
    ...q.revisions
      .toReversed()
      .map((r) => say(r.created, "revision", { detail: String(r.version) })),
    ...q.posts.map((p) =>
      say(p.created, p.type, {
        ...{ who: p.bot && p.author, post: p.id },
        detail: p.body.slice(0, 120),
      }),
    ),
    ...q.outcomes
      .toReversed()
      .map((o) =>
        say(o.created, "outcome", { post: o.answer, detail: o.result }),
      ),
    ...q.bounties
      .toReversed()
      .map((b) => say(b.created, "bounty", { detail: String(b.amount) })),
    ...q.recalls
      .toReversed()
      .map((r) => say(r.created, "recall", { detail: r.score + "/10" })),
    ...q.events,
  ]
    .map((h, i) => ({ h, i }))
    .sort((a, b) => (a.h.at === b.h.at ? b.i - a.i : a.h.at < b.h.at ? 1 : -1))
    .map(({ h }) => h);
}
const settings = () => ({
  ...{ autodetect: false, paths: { claude: "", codex: "" } },
  ...{ prompts: copy(state.prompts), defaults, about: state.about },
  person: copy(state.person),
  answering: [...state.answering],
  moderation: { ...state.moderation },
  portrait: { ...state.portrait },
  testing: false,
  ...{ peer: noPeers, closing: noClosing, limits: usualLimits },
  following: copy(following()),
  ...{ journey: copy(state.journey), hat: state.hat, rising: false },
});
function archive(params: URLSearchParams) {
  const term = (params.get("term") ?? "").trim();
  const literal = params.get("literal") === "1";
  const site = params.get("site") ?? "main";
  const here = state.questions.filter((q) => q.site === site);
  const open = here.filter((q) => !q.deleted);
  const names = [...new Set(open.flatMap((q) => q.draft.tags))];
  const week = stamp(Date.now() - 7 * 86_400_000);
  return copy({
    items: list(term, literal, site),
    problems: literal ? [] : parseQuery(term).problems,
    synonyms: state.synonyms,
    following: following(),
    deleted: here.length - open.length,
    tags: names
      .map((tag, i) => {
        const with_ = open.filter((q) => q.draft.tags.includes(tag));
        return {
          ...{ tag, firstSeen: i, total: with_.length },
          description: Object.hasOwn(state.descriptions, tag)
            ? state.descriptions[tag]!
            : "",
          example: with_[0]?.draft.title ?? "",
          week: with_.filter((q) => q.updated >= week).length,
        };
      })
      .sort((a, b) => b.total - a.total || (a.tag < b.tag ? -1 : 1)),
    pointers: [...new Set(open.map((q) => q.draft.pointer))].filter(Boolean),
  });
}

const working = new Map<string, Promise<void>>();
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** A bit apart, so you can see them arrive. */
function ask(q: Question, ids: string[], reason = "asked") {
  for (const [i, id] of ids.entries()) turn(q, id, reason, null, i * 700);
}
function turn(
  q: Question,
  who: string,
  reason: string,
  parent: string | null = null,
  later = 0,
) {
  const voice = state.profiles.find((p) => p.id === who);
  if (!voice?.model) throw refuse(400);
  const busy = q.runs.some(
    (r) => r.state === "running" && r.persona?.id === who,
  );
  if (busy) return;
  const run = {
    ...{ key: crypto.randomUUID(), version: q.version, purpose: "turn" },
    ...{ provider: "practice", model: voice.model, route: "" },
    ...{ persona: voice, state: "running", created: stamp() },
    ...{ role: reason === "check" ? "moderator" : "member" },
    ...{ usage: null, result: null, error: null },
  } as unknown as Thread["runs"][number];
  q.runs.unshift(run);
  working.set(
    run.key,
    pause(1100 + later).then(() => {
      if (run.state !== "running") return;
      const move = perform(who, thread(q), reason, parent, () => recallOne(q));
      const { tool, ...input } = move;
      let id = crypto.randomUUID() as string;
      if (reason === "check")
        q.voters = q.voters.filter((v) => v !== voice.name);
      if (move.tool === "vote_up") {
        q.voters.push(voice.name);
        log(q, "passed", { who: voice.name });
      } else if (move.tool === "edit_post") {
        id = move.id;
        log(q, "edit", { who: voice.name, post: id });
        const old = q.posts.find((p) => p.id === id)!;
        old.history.push(old.body);
        old.body = move.text;
      } else
        q.posts.push({
          ...{ id, version: q.version, body: move.text, created: stamp() },
          type: move.tool === "post_answer" ? "answer" : "comment",
          parent: (move.tool === "post_comment" && move.answer) || null,
          ...{ author: voice.name, bot: who, run: run.key },
          ...{ history: [], vote: 0, deleted: null },
          ...{ closed: null, closed_note: "", accepted: 0 },
        });
      q.updated = stamp();
      run.state = "done";
      run.result = JSON.stringify({
        system: `This voice is a script in the demo, so it is not told anything. A real voice is told this:\n\n${state.prompts.boundaries}\n\n# When to ask first\n\n${state.prompts.review}\n\n# Answers\n\n${state.prompts.answer}`,
        opening: `You are ${voice.name}. You were called to the question "${q.draft.title}".`,
        calls: [
          {
            tool: "read_thread",
            input: {},
            output: JSON.stringify({
              title: q.draft.title,
              details: withoutImages(q.draft.body),
              posts: q.posts.length - (/^post_/.test(move.tool) ? 1 : 0),
            }),
          },
          { tool, input, output: JSON.stringify({ id }) },
        ],
      });
      keep();
    }),
  );
}
/** Something like it that worked, with the first lines of the answer. */
function recallOne(q: Question) {
  const hit = similar(q.draft.title + " " + q.draft.tags.join(" "), q.id).find(
    (s) => s.verified,
  );
  if (!hit) return undefined;
  const from = find(hit.id);
  const answer = from.posts.find(
    (p) => p.id === from.outcomes.find((o) => o.result === "worked")?.answer,
  );
  const text = answer?.body.split("\n\n")[0] ?? "";
  return text ? { hit, text: text.replace(/\s+/g, " ") } : undefined;
}
function award(q: Question, answer: string) {
  const open = q.bounties.find((b) => !b.answer);
  if (!open || !q.posts.find((p) => p.id === answer)?.bot) return false;
  open.answer = answer;
  log(q, "award", { post: answer });
  return true;
}
function act(q: Question, a: any) {
  const answer = (id: string) => {
    const p = q.posts.find((x) => x.id === id && x.type === "answer");
    if (!p || p.deleted || (p.closed && a.action !== "close")) throw refuse();
    return p;
  };
  if (!["bookmark", "vote", "read"].includes(a.action)) q.updated = stamp();
  switch (a.action) {
    case "bookmark":
      q.bookmark = Number(a.value);
      break;
    case "vote":
      (a.answer ? answer(a.answer) : q).vote = a.value;
      log(q, "vote", {
        post: a.answer,
        detail: a.value > 0 ? "▲" : a.value < 0 ? "▼" : "–",
      });
      break;
    case "read": {
      const c = q.posts.find((p) => p.id === a.comment && p.bot);
      if (c?.type !== "comment" || c.deleted) throw refuse();
      c.vote = Number(a.value);
      break;
    }
    case "accept":
      answer(a.answer).accepted = Number(a.value);
      log(q, a.value ? "accept" : "unaccept", { post: a.answer });
      break;
    case "close": {
      const p = answer(a.answer);
      p.closed = a.reason;
      p.closed_note = a.reason ? (a.note ?? "") : "";
      log(q, a.reason ? "closeAnswer" : "reopenAnswer", {
        ...{ post: p.id, detail: a.reason ?? "" },
      });
      if (a.reason) p.accepted = 0;
      break;
    }
    case "closeQuestion":
      q.closed = a.reason;
      q.closed_note = a.reason ? (a.note ?? "") : "";
      q.closed_final = 1;
      log(q, a.reason ? "close" : "reopen", { detail: a.reason ?? "" });
      break;
    case "duplicate": {
      if (!a.target) {
        q.duplicate = null;
        log(q, "unique");
        break;
      }
      const main = live(live(a.target).duplicate ?? a.target).id;
      if (main === q.id) throw refuse();
      for (const x of state.questions)
        if (x === q || x.duplicate === q.id) x.duplicate = main;
      log(q, "duplicate", { detail: find(main).draft.title });
      break;
    }
    case "award":
      if (!award(q, answer(a.answer).id)) throw refuse();
      break;
    case "link":
      for (const [from, to] of [
        [q, find(a.target)],
        [find(a.target), q],
      ] as const)
        if (!from.links.some((l) => l.id === to.id))
          from.links.push({ id: to.id, title: "" });
      break;
    case "edit": {
      const p = q.posts.find((x) => x.id === a.post && !x.bot);
      if (!p) throw refuse();
      p.history.push(p.body);
      p.body = a.body;
      log(q, "edit", { post: p.id });
      break;
    }
    case "outcome": {
      const target = answer(a.answer);
      const { result, environment, note } = a;
      q.outcomes.unshift({
        ...{ answer: a.answer, result, environment, note, created: stamp() },
      });
      if (result === "worked") award(q, a.answer);
      if (result !== "worked" && target.bot) turn(q, target.bot, "failed");
      break;
    }
    case "post": {
      submit(q);
      const called =
        a.type !== "comment"
          ? []
          : wakes(a.body, a.parent, q.posts, state.profiles);
      q.posts.push({
        ...{ id: crypto.randomUUID(), type: a.type, parent: a.parent },
        ...{ author: "me", bot: null, run: null, version: q.version },
        ...{ body: a.body.trim(), created: stamp(), history: [] },
        ...{
          vote: 0,
          deleted: null,
          closed: null,
          closed_note: "",
          accepted: 0,
        },
      });
      for (const p of called) turn(q, p.id, "reply", a.parent);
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
  if (verb === "timeline") return copy(timeline(find(id)));
  if (verb === "restore" && !data.post) {
    const q = find(id);
    q.deleted = null;
    log(q, "restore");
    return thread(q);
  }
  if (verb === "purge") {
    if (!find(id).deleted) throw refuse();
    state.questions = state.questions.filter((q) => q.id !== id);
    for (const q of state.questions) if (q.duplicate === id) q.duplicate = null;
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
    case "submit": {
      const isNew = !q.revisions.length;
      submit(q);
      if (
        isNew &&
        moderator() &&
        state.moderation.auto &&
        !data.asking?.includes(moderator())
      )
        turn(q, moderator(), "check");
      break;
    }
    case "turn":
    case "panel":
      if (q.closed) throw refuse();
      submit(q);
      ask(q, [data.who].flat());
      break;
    case "bounty":
      if (
        q.site === "meta" ||
        q.closed ||
        summary(q).verified ||
        !bountySizes.includes(data.amount) ||
        q.bounties.some((b) => !b.answer) ||
        myReputation(standings(facts()).stats) < data.amount
      )
        throw refuse();
      q.bounties.unshift({
        ...{ amount: data.amount, answer: null, created: stamp() },
      });
      turn(q, data.who, "asked");
      break;
    case "recall": {
      // Socrates only asks questions, so grading by a voice needs the app.
      if (data.score === undefined) throw needsApp();
      if (!summary(q).verified) throw refuse();
      const { attempt, score } = data;
      q.recalls.unshift({
        ...{ attempt, score, author: null, feedback: "", created: stamp() },
        days: rest(score, q.recalls[0]?.days),
      });
      break;
    }
    case "moderate":
      if (!moderator()) throw refuse();
      submit(q);
      turn(q, moderator(), "check");
      break;
    case "action":
      act(q, data);
      break;
    case "delete":
      log(q, "delete", { post: data.post ?? null });
      if (data.post) {
        q.posts.find((p) => p.id === data.post)!.deleted = stamp();
        q.posts.find((p) => p.id === data.post)!.accepted = 0;
      } else q.deleted = stamp();
      break;
    case "restore":
      log(q, "restore", { post: data.post });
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
    case "inbox": {
      if (!data) return inbox();
      const ids: string[] =
        data.posts ??
        inbox()
          .filter((i) => i.seq <= data.upTo)
          .map((i) => i.id);
      const seen = data.seen ?? true;
      state.seen = state.seen.filter((id) => !ids.includes(id));
      if (seen) state.seen.push(...ids);
      return inbox();
    }
    case "archive":
      return archive(url.searchParams);
    case "rising":
      return [];
    case "articles": {
      if (id === "delete")
        state.articles = state.articles.filter((a) => a.id !== data.id);
      else if (data) {
        const old = state.articles.find((a) => a.id === data.id);
        const posted = Number(data.posted);
        if (old) Object.assign(old, data, { posted, updated: stamp() });
        else
          state.articles.unshift({
            ...{ ...data, posted, slug: data.id },
            ...{ created: stamp(), updated: stamp() },
          });
      }
      return copy(state.articles);
    }
    case "review":
      return queues(facts());
    case "similar":
      return similar(data.text, data.except, data.site);
    case "settings":
      if (data?.following) state.following = data.following;
      if (data?.journey) state.journey = data.journey;
      if (data?.hat !== undefined) state.hat = data.hat;
      if (data?.about !== undefined) state.about = data.about;
      if (data?.person) state.person = data.person;
      if (data?.peer || data?.closing || data?.limits) throw needsApp();
      if (data?.testing) throw needsApp();
      if (data?.answering) state.answering = data.answering;
      if (data?.moderation) state.moderation = data.moderation;
      if (data?.portrait) state.portrait = data.portrait;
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
        ...{
          bookmark: 0,
          published: 0,
          revisions: [],
          site: data.site ?? "main",
        },
        ...{ vote: 0, voters: [], duplicate: null },
        ...{ bounties: [], recalls: [], closeVotes: [], peers: [] },
        events: [],
        ...{ closed: null, closed_note: "", closed_final: 0, redeemed: 0 },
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
        const into = canonical([data.into])[0]!;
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
