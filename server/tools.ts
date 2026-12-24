import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  body,
  draft,
  id,
  kinds,
  tags,
  withoutImages,
  type CloseReason,
  type Draft,
  type Profile,
  type Role,
} from "../contracts/index.ts";
import { introduce } from "../contracts/person.ts";
import {
  criteria,
  needsWork,
  peerVote,
  questionReasons,
  type QuestionReason,
} from "../contracts/review.ts";
import { parseQuery } from "../contracts/query.ts";
import { manual, readSource, searchSource, sourceFiles } from "./manual.ts";
import type { Store } from "./store.ts";
import { tryJs } from "./try.ts";

/** The site as a voice sees it: what a member can read and do, and no more. */
export interface Visit {
  q: string;
  who: Profile;
  role: Role;
  run: string;
  /** What it did, kept so the author can look afterwards. */
  calls: { tool: string; input: unknown; output: string }[];
  posts: string[];
  /** It voted for the question during this turn. */
  voted?: boolean;
  /** Other answers stay hidden, so this one is independent. */
  blind?: boolean;
  /** There is a bounty, so it sees what failed before in full. */
  stuck?: boolean;
  /** What the author remembered, for a grader. */
  attempt?: string;
  graded?: boolean;
  /** The answers a reviewer was called for. Each is graded once. */
  review?: string[];
  /** A closer has voted. */
  decided?: boolean;
  /** Asked in Meta, which is about NullPointer itself. */
  meta?: boolean;
  /** The author lets voices in Meta read NullPointer's source. */
  source?: boolean;
  tries?: number;
}
export class ToolError extends Error {}
const limit = { calls: 40, posts: 6 };

function latest(s: Store, q: string) {
  const row = s.one(
    "SELECT content,version,created FROM revisions WHERE q=? AND q IN (SELECT id FROM questions WHERE deleted IS NULL) ORDER BY version DESC LIMIT 1",
    q,
  );
  if (!row) throw new ToolError("There is no posted question with this id.");
  // Unsent edits and drafts are the author's own until posted.
  return { ...(JSON.parse(row.content) as Draft), created: row.created };
}
function thread(
  s: Store,
  q: string,
  me?: string,
  { blind, stuck, role }: Partial<Visit> = {},
) {
  const question = latest(s, q);
  const { posts, outcomes, links, main, runs, peers, ...rest } = s.thread(q);
  // Graders of answers see neither names nor each other's opinions.
  const impartial = role === "reviewer";
  const reviews = new Set(
    runs.filter((r) => r.role === "reviewer").map((r) => r.key),
  );
  const rejected = s
    .all(
      "SELECT author,why,content FROM suggestions WHERE q=? AND state='dismissed' ORDER BY rowid",
      q,
    )
    .map(({ author, why, content }) => ({
      ...{ by: author, why },
      changes: JSON.parse(withoutImages(content)),
    }));
  const separate = new Set(runs.filter((r) => r.blind).map((r) => r.key));
  const live = posts.filter(
    (p) =>
      !p.deleted &&
      !(impartial && p.run && reviews.has(p.run)) &&
      // Blind means blind: no other answers, nor what the others ask meanwhile.
      !(
        blind &&
        p.bot !== me &&
        (p.type === "answer" || (p.run && separate.has(p.run)))
      ),
  );
  const member = (p: (typeof posts)[number]) =>
    p.bot
      ? (impartial && p.bot !== me ? "a member" : p.author) +
        (p.bot === me ? " (you)" : "")
      : "the asker";
  const comments = (parent: string | null) =>
    live
      .filter((p) => p.type === "comment" && p.parent === parent)
      .map((p) => ({
        id: p.id,
        by: member(p),
        at: p.created,
        text: withoutImages(p.body),
      }));
  return {
    id: q,
    title: question.title,
    topic: question.pointer,
    type: question.kind,
    tags: s.canonical(question.tags),
    posted: question.created,
    details: withoutImages(question.body),
    closed: rest.closed
      ? { reason: rest.closed, note: rest.closed_note || undefined }
      : undefined,
    comments: comments(null),
    answers: live
      .filter((p) => p.type === "answer")
      .map((p) => ({
        id: p.id,
        by: member(p),
        at: p.created,
        text: withoutImages(p.body),
        accepted: (!impartial && !!p.accepted) || undefined,
        closed: p.closed
          ? { reason: closing[p.closed], note: p.closed_note || undefined }
          : undefined,
        earlier_versions:
          stuck && p.history.length ? p.history.map(withoutImages) : undefined,
        helped: impartial
          ? undefined
          : { "1": true, "-1": false }[String(p.vote)],
        // Its author can use these when the asker calls it back.
        peer_reviews:
          p.bot === me && !impartial
            ? peers
                .filter((r) => r.answer === p.id)
                .map(({ vote, why }) => ({ vote, why }))
            : undefined,
        // Newest first. This is the asker's evidence from really trying it.
        tried: outcomes
          .filter((o) => o.answer === p.id)
          .map(({ result, environment, note, created }) => ({
            result,
            environment: environment || undefined,
            note: note || undefined,
            at: created,
          })),
        comments: comments(p.id),
      })),
    // So nobody proposes again what the asker already turned down.
    rejected_edits: rejected.length ? rejected : undefined,
    duplicate_of: main,
    related: links.map(({ id, title }) => ({ id, title })),
  };
}
const closing: Record<CloseReason, string> = {
  wrong: "It is wrong.",
  offtopic: "It does not answer the question.",
  invented: "It relies on something that does not exist.",
  unclear: "It needs details or clarity.",
  opinion: "It is opinion without support.",
  duplicate: "It repeats another answer.",
  outdated: "It is out of date.",
};
function decide(
  s: Store,
  v: Visit,
  reason: QuestionReason | null,
  why: string,
  target?: string,
) {
  if (v.decided) throw new ToolError("You already voted. Stop here.");
  if (s.live(v.q).closed_final)
    throw new ToolError("The asker decided this. There is nothing to vote on.");
  s.tx(() => {
    s.run(
      "INSERT INTO close_votes(q,bot,author,version,reason,why,target) SELECT ?,?,?,max(version),?,?,? FROM revisions WHERE q=? ON CONFLICT(q,bot) DO UPDATE SET author=excluded.author,version=excluded.version,reason=excluded.reason,why=excluded.why,target=excluded.target,created=CURRENT_TIMESTAMP",
      ...[v.q, v.who.id, v.who.name, reason, why, target ?? null, v.q],
    );
    s.log(v.q, reason ? "closeVote" : "openVote", {
      who: v.who.name,
      detail: reason ?? "",
    });
    const { voices, votes } = s.closing();
    const able = voices.filter((id) =>
      s.one("SELECT 1 FROM profiles WHERE id=? AND model<>''", id),
    );
    s.tally(v.q, Math.max(1, Math.min(votes, able.length)));
  });
  v.decided = true;
  return { voted: reason ? "close" : "open" };
}
const text = body.describe("Markdown. Put code in fences with a language.");
/** Models often write a bare id where the site needs an address. */
const addressed = (text: string) =>
  text.replace(
    /\]\((?:question:|q\/|#)?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\)/gi,
    "](/q/$1)",
  );
const post = (
  s: Store,
  v: Visit,
  type: string,
  written: string,
  on?: string,
) => {
  const words = addressed(written);
  if (
    v.role === "moderator" &&
    v.calls.some((c) => c.tool === "post_comment" && c.output.startsWith("{"))
  )
    throw new ToolError("One comment is enough. Stop here.");
  if (v.posts.length >= limit.posts)
    throw new ToolError("You have posted enough for one turn. Stop here.");
  if (s.stopped(v.q))
    throw new ToolError("Wait for the asker before posting more. Stop here.");
  const { posts, version } = s.thread(v.q);
  if (posts.some((p) => p.bot === v.who.id && p.body === words))
    throw new ToolError("You already posted exactly this.");
  if (
    on &&
    !posts.some((p) => p.id === on && p.type === "answer" && !p.deleted)
  )
    throw new ToolError("There is no answer with this id. Read the thread.");
  const at =
    s.row("SELECT max(version) v FROM revisions WHERE q=?", v.q).v ?? version;
  const key = s.tx(() =>
    s.post(v.q, at, type, words, on ?? null, v.who.name, v.run, v.who.id),
  );
  v.posts.push(key);
  return { posted: type, id: key };
};
const tool = <T extends z.ZodType>(
  description: string,
  input: T,
  run: (s: Store, v: Visit, input: z.infer<T>) => unknown,
  writes = false,
  /** Everyone has it when no role is named. */
  ...only: Role[]
) => ({ description, input, run, writes, only });
/**
 * Voices see an image as its description. A rewrite must bring each image back,
 * so put the real ones where the descriptions are.
 */
function withImages(text: string, original: string) {
  for (const image of original.match(/!\[[^\]]*\]\(\/images\/[^)]*\)/g) ?? []) {
    const shown = withoutImages(image);
    if (!text.includes(shown))
      throw new ToolError("Keep this line in the details: " + shown);
    text = text.replace(shown, () => image);
  }
  return text;
}

export const tools = {
  read_thread: tool(
    "Read the question you were called to: details, comments, answers, and what happened when the asker tried them. Do this first.",
    z.strictObject({}),
    (s, v) => ({
      // Voices do not always look at the profile, so the gist comes along.
      asker: introduce(s.person()),
      ...thread(s, v.q, v.who.id, v),
    }),
  ),
  search_questions: tool(
    'Search the asker\'s earlier questions. Plain words, "exact text", [tag], is:verified and -word all work.',
    z.strictObject({ query: z.string().trim().min(1).max(500) }),
    (s, v, { query }) => {
      if (parseQuery(query).is.includes("deleted")) return [];
      return s
        .list(query, false, s.get(v.q).site)
        .filter((r) => s.one("SELECT 1 FROM revisions WHERE q=? LIMIT 1", r.id))
        .slice(0, 10)
        .map((r) => {
          const { title, body, tags } = latest(s, r.id);
          return {
            id: r.id,
            title,
            tags,
            answers: r.count,
            verified: !!r.verified,
            start: withoutImages(body).slice(0, 200),
          };
        });
    },
  ),
  read_question: tool(
    "Read another question in full, with its comments and answers.",
    z.strictObject({ id }),
    (s, v, input) => {
      const other = s.one("SELECT site FROM questions WHERE id=?", input.id);
      if (other && other["site"] !== s.get(v.q).site)
        throw new ToolError("There is no posted question with this id.");
      return thread(s, input.id, v.who.id, input.id === v.q ? v : {});
    },
  ),
  read_profile: tool(
    "See the asker's profile: what they say about themselves, their skills, their GitHub and Stack Overflow history, and what they ask about.",
    z.strictObject({}),
    (s) => {
      const { github, stackoverflow } = s.person();
      return {
        about: s.setting("about") || undefined,
        ...introduce(s.person()),
        github: github ?? undefined,
        stack_overflow: stackoverflow ?? undefined,
        ...s.one(
          "SELECT count(*) questions,coalesce(sum(verified),0) verified FROM summaries WHERE deleted IS NULL AND site='main' AND id IN (SELECT q FROM revisions)",
        ),
        tags: s.all(
          "SELECT tag,count(*) questions FROM labels WHERE q IN (SELECT id FROM questions WHERE deleted IS NULL AND site='main' AND id IN (SELECT q FROM revisions)) GROUP BY tag ORDER BY 2 DESC,1 LIMIT 20",
        ),
      };
    },
  ),
  try_js: tool(
    "Run plain JavaScript in a sandbox and see what console.log prints. It has no page, files, network, modules or Node.js, and stops after one second. Use it to check an example before you post it. At most five times.",
    z.strictObject({ code: z.string().min(1).max(20_000) }),
    (_, v, { code }) => {
      v.tries = (v.tries ?? 0) + 1;
      if (v.tries > 5) throw new ToolError("You tried enough. Post or stop.");
      return tryJs(code);
    },
    false,
    ...(["member", "reviewer"] as const),
  ),
  read_manual: tool(
    "Read NullPointer's own guide. Without a section it lists the names of all sections.",
    z.strictObject({ section: z.string().max(200).optional() }),
    (_, __, { section }) => {
      if (!section) return manual().map((m) => m.name);
      const found = manual().find(
        (m) => m.name.toLowerCase() === section.toLowerCase(),
      );
      if (!found) throw new ToolError("No such section. List them first.");
      return found;
    },
  ),
  list_source: tool(
    "List the files of NullPointer's source code.",
    z.strictObject({}),
    () => [...sourceFiles()],
  ),
  search_source: tool(
    "Find text in NullPointer's source code. Gives at most 40 lines.",
    z.strictObject({ text: z.string().trim().min(2).max(200) }),
    (_, __, { text }) => searchSource(text),
  ),
  read_source: tool(
    "Read one file of NullPointer's source code, 400 lines at a time.",
    z.strictObject({
      path: z.string().max(300),
      from: z.int().min(1).default(1),
    }),
    (_, __, { path, from }) => {
      const text = readSource(path);
      if (text === undefined)
        throw new ToolError("There is no source file with this name.");
      const lines = text.split("\n");
      return {
        ...{ path, from, lines: lines.length },
        text: lines.slice(from - 1, from + 399).join("\n"),
      };
    },
  ),
  post_comment: tool(
    "Comment on the question, or on one answer. Use it to ask, clarify, reply or correct.",
    z.strictObject({
      text,
      answer: id.optional().describe("Leave out to comment on the question."),
    }),
    (s, v, input) =>
      // Some models name the question here when they mean to comment on it.
      post(
        s,
        v,
        "comment",
        input.text,
        input.answer === v.q ? undefined : input.answer,
      ),
    true,
    ...(["member", "moderator"] as const),
  ),
  post_answer: tool(
    "Post a complete answer. Post a second one only for a truly different approach.",
    z.strictObject({ text }),
    (s, v, input) => {
      if (s.live(v.q).closed)
        throw new ToolError(
          "The question is closed, so it takes no answers. You can comment.",
        );
      return post(s, v, "answer", input.text);
    },
    true,
    "member",
  ),
  review_answer: tool(
    "Grade one answer from 0 to 3 on each point. Once per answer.",
    z.strictObject({
      answer: id,
      ...(Object.fromEntries(
        criteria.map((c) => [c, z.int().min(0).max(3)]),
      ) as Record<(typeof criteria)[number], z.ZodInt>),
      why: z
        .string()
        .trim()
        .min(1)
        .max(500)
        .describe("One or two sentences: the best fix, or why it is good."),
    }),
    (s, v, { answer, why, ...scores }) =>
      s.tx(() => {
        if (!v.review?.includes(answer))
          throw new ToolError("You were not asked to grade this, or you did.");
        if (!s.ungraded(v.q, v.who.id).includes(answer))
          throw new ToolError("This answer is no longer there to grade.");
        v.review = v.review.filter((a) => a !== answer);
        const vote = peerVote(scores);
        let comment: string | null =
          s.one(
            "SELECT comment FROM peer_reviews r JOIN posts p ON p.id=r.comment WHERE r.answer=? AND r.bot=? AND p.deleted IS NULL",
            ...[answer, v.who.id],
          )?.comment ?? null;
        // Only when there is something to fix, and never more than one per answer.
        if (s.peer().comment && needsWork(scores) && !s.stopped(v.q)) {
          if (comment) s.amend(v.q, comment, why);
          else {
            const { v: at } = s.row(
              "SELECT max(version) v FROM revisions WHERE q=?",
              v.q,
            );
            comment = s.post(
              ...([v.q, at, "comment", why, answer] as const),
              ...([v.who.name, v.run, v.who.id] as const),
            );
            v.posts.push(comment);
          }
        }
        s.run(
          "INSERT INTO peer_reviews(answer,q,bot,author,vote,scores,why,comment,edits) VALUES(?,?,?,?,?,?,?,?,(SELECT count(*) FROM edits WHERE post=?)) ON CONFLICT(answer,bot) DO UPDATE SET author=excluded.author,vote=excluded.vote,scores=excluded.scores,why=excluded.why,comment=excluded.comment,edits=excluded.edits,created=CURRENT_TIMESTAMP",
          ...[answer, v.q, v.who.id, v.who.name, vote],
          ...[JSON.stringify(scores), why, comment, answer],
        );
        s.log(v.q, "peer", {
          ...{ who: v.who.name, post: answer },
          detail: vote > 0 ? "▲" : vote < 0 ? "▼" : "·",
        });
        v.graded = true;
        return { graded: answer, vote };
      }),
    true,
    "reviewer",
  ),
  vote_close: tool(
    "Vote to close the question. It closes when enough members agree.",
    z.strictObject({
      reason: z.enum(questionReasons),
      why: z.string().trim().min(1).max(500).describe("What to change."),
      main: id.optional().describe("For a duplicate: the earlier question."),
    }),
    (s, v, { reason, why, main }) => {
      if (reason === "duplicate") {
        if (!main) throw new ToolError("Give the id of the earlier question.");
        latest(s, main);
        if (s.get(main).site !== s.get(v.q).site)
          throw new ToolError("There is no posted question with this id.");
        if ((s.get(main).duplicate ?? main) === v.q)
          throw new ToolError("That question is a duplicate of this one.");
      }
      return decide(s, v, reason, why, main);
    },
    true,
    "closer",
  ),
  vote_open: tool(
    "Vote to keep the question open, or to open it again if it is closed.",
    z.strictObject({ why: z.string().trim().min(1).max(500) }),
    (s, v, { why }) => decide(s, v, null, why),
    true,
    "closer",
  ),
  suggest_edit: tool(
    "Propose a better version of the question. The asker sees the changes and decides. Give only the parts you would change.",
    z.strictObject({
      why: z
        .string()
        .trim()
        .min(1)
        .max(600)
        .describe("One or two sentences: what this makes better."),
      title: z.string().trim().min(1).max(400).optional(),
      details: z.string().trim().max(80000).optional().describe("Markdown."),
      tags: tags.optional(),
      type: z.enum(kinds).optional(),
    }),
    (s, v, input) => {
      const now = s.live(v.q);
      const wanted = {
        title: input.title,
        body:
          input.details === undefined
            ? undefined
            : withImages(input.details, now.body),
        tags: input.tags && s.canonical(input.tags),
        kind: input.type,
      };
      const content = Object.fromEntries(
        Object.entries(wanted).filter(
          ([k, value]) =>
            value !== undefined &&
            JSON.stringify(value) !==
              JSON.stringify(now[k as keyof typeof wanted]),
        ),
      );
      if (!Object.keys(content).length)
        throw new ToolError("That is the same as the question now.");
      if (
        s.one(
          "SELECT id FROM suggestions WHERE q=? AND state='dismissed' AND content=?",
          v.q,
          JSON.stringify(content),
        )
      )
        throw new ToolError("The asker already rejected exactly this edit.");
      const { title, body, kind, pointer } = now;
      draft.parse({ title, body, kind, pointer, tags: now.tags, ...content });
      const key = randomUUID();
      s.tx(() => {
        // One open suggestion per voice. A new one replaces it.
        s.run(
          "DELETE FROM suggestions WHERE q=? AND bot=? AND state='open'",
          v.q,
          v.who.id,
        );
        s.run(
          "INSERT INTO suggestions(id,q,version,bot,author,why,content) VALUES(?,?,?,?,?,?,?)",
          key,
          v.q,
          now.version,
          v.who.id,
          v.who.name,
          input.why,
          JSON.stringify(content),
        );
      });
      v.posts.push(key);
      return { suggested: Object.keys(content) };
    },
    true,
    "moderator",
  ),
  vote_up: tool(
    "Vote for the question. Do this when it passes your check: a knowledgeable stranger could answer it well as it is. Voting again after a later check is fine and still counts once.",
    z.strictObject({}),
    (s, v) => {
      s.run(
        "INSERT INTO upvotes(q,bot,author,version) SELECT ?,?,?,max(version) FROM revisions WHERE q=? ON CONFLICT(q,bot) DO UPDATE SET author=excluded.author,version=excluded.version,created=CURRENT_TIMESTAMP",
        ...[v.q, v.who.id, v.who.name, v.q],
      );
      if (!v.voted) s.log(v.q, "passed", { who: v.who.name });
      v.voted = true;
      return { voted: true };
    },
    true,
    "moderator",
  ),
  edit_post: tool(
    "Replace the text of one of your own comments or answers. The old text stays in its history.",
    z.strictObject({ id, text }),
    (s, v, input) =>
      s.tx(() => {
        if (v.posts.length >= limit.posts)
          throw new ToolError(
            "You have posted enough for one turn. Stop here.",
          );
        const mine = s.one(
          "SELECT id FROM posts WHERE id=? AND q=? AND bot=? AND deleted IS NULL",
          input.id,
          v.q,
          v.who.id,
        );
        if (!mine) throw new ToolError("You can only edit your own posts.");
        s.amend(v.q, input.id, addressed(input.text));
        v.posts.push(input.id);
        return { edited: input.id };
      }),
    true,
    ...(["member", "moderator"] as const),
  ),
  grade: tool(
    "Score the asker's attempt from memory. Once per turn.",
    z.strictObject({
      score: z.int().min(0).max(10),
      feedback: z.string().trim().min(1).max(4000).describe("Markdown."),
    }),
    (s, v, { score, feedback }) => {
      if (v.graded || !v.attempt) throw new ToolError("Already graded. Stop.");
      s.recall(v.q, v.attempt, score, feedback, v.who.name);
      v.graded = true;
      return { graded: score };
    },
    true,
    "grader",
  ),
};
export type ToolName = keyof typeof tools;
/** Tools that exist only in Meta. */
const about: Partial<Record<ToolName, "meta" | "source">> = {
  read_manual: "meta",
  list_source: "source",
  search_source: "source",
  read_source: "source",
};
type Where = Pick<Visit, "meta" | "source">;
const here = (name: string, where: Where) => {
  const need = about[name as ToolName];
  return !need || !!where[need];
};
const allowed = (role: Role, t: { only: Role[] }) =>
  !t.only.length || t.only.includes(role);
export const catalog = (role: Role, where: Where = {}) =>
  Object.entries(tools)
    .filter(([name, t]) => allowed(role, t) && here(name, where))
    .map(([name, t]) => ({
      name,
      description: t.description,
      inputSchema: z.toJSONSchema(t.input, { io: "input" }),
      annotations: {
        readOnlyHint: !t.writes,
        destructiveHint: false,
        openWorldHint: false,
      },
    }));
/** Errors come back as text, so the voice can correct itself. */
export function use(s: Store, v: Visit, name: string, input: unknown) {
  let output: string;
  let failed = false;
  try {
    if (v.calls.length >= limit.calls)
      throw new ToolError("Too many steps in one turn. Stop here.");
    const t = Object.hasOwn(tools, name) && tools[name as ToolName];
    if (!t || !allowed(v.role, t) || !here(name, v))
      throw new ToolError("No such tool.");
    s.live(v.q);
    output = JSON.stringify(
      (t.run as (s: Store, v: Visit, i: unknown) => unknown)(
        s,
        v,
        t.input.parse(input ?? {}),
      ),
    );
  } catch (e) {
    failed = true;
    output =
      e instanceof ToolError
        ? e.message
        : e instanceof z.ZodError
          ? "Check the input: " + z.prettifyError(e)
          : "The site could not do this.";
  }
  v.calls.push({ tool: name, input, output });
  return { output, failed };
}
/** Just enough of the Model Context Protocol for one stateless tool server. */
export function mcp(s: Store, v: Visit, message: any) {
  const reply = (result: object) => ({
    jsonrpc: "2.0",
    id: message.id,
    result,
  });
  switch (message?.method) {
    case "initialize":
      return reply({
        protocolVersion: message.params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "nullpointer", version: "1" },
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: catalog(v.role, v) });
    case "tools/call": {
      const { output, failed } = use(
        s,
        v,
        String(message.params?.name),
        message.params?.arguments,
      );
      return reply({
        content: [{ type: "text", text: output }],
        isError: failed,
      });
    }
    default:
      return {
        jsonrpc: "2.0",
        id: message?.id ?? null,
        error: { code: -32601, message: "Not supported" },
      };
  }
}
