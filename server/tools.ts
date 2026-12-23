import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  body,
  draft,
  id,
  kinds,
  tags,
  withoutImages,
  type Draft,
  type Profile,
  type Role,
} from "../contracts/index.ts";
import { introduce } from "../contracts/person.ts";
import { parseQuery } from "../contracts/query.ts";
import type { Store } from "./store.ts";

/** The site as a voice sees it: what a member can read and do, and no more. */
export interface Visit {
  q: string;
  who: Profile;
  role: Role;
  run: string;
  /** What it did, kept so the author can look afterwards. */
  calls: { tool: string; input: unknown; output: string }[];
  posts: string[];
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
function thread(s: Store, q: string, me?: string) {
  const question = latest(s, q);
  const { posts, outcomes, links, accepted } = s.thread(q);
  const rejected = s
    .all(
      "SELECT author,why,content FROM suggestions WHERE q=? AND state='dismissed' ORDER BY rowid",
      q,
    )
    .map(({ author, why, content }) => ({
      ...{ by: author, why },
      changes: JSON.parse(withoutImages(content)),
    }));
  const live = posts.filter((p) => !p.deleted);
  const member = (p: (typeof posts)[number]) =>
    p.bot ? p.author + (p.bot === me ? " (you)" : "") : "the asker";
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
    comments: comments(null),
    answers: live
      .filter((p) => p.type === "answer")
      .map((p) => ({
        id: p.id,
        by: member(p),
        at: p.created,
        text: withoutImages(p.body),
        accepted: accepted === p.id || undefined,
        helped: { "1": true, "-1": false }[String(p.vote)],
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
    related: links.map(({ id, title }) => ({ id, title })),
  };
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
  const { posts, version } = s.thread(v.q);
  if (posts.some((p) => p.bot === v.who.id && p.body === words))
    throw new ToolError("You already posted exactly this.");
  if (
    on &&
    !posts.some((p) => p.id === on && p.type === "answer" && !p.deleted)
  )
    throw new ToolError("There is no answer with this id. Read the thread.");
  const at =
    s.one("SELECT max(version) v FROM revisions WHERE q=?", v.q).v ?? version;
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
  /** Left out when both members and moderators have it. */
  only?: Role,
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
      ...thread(s, v.q, v.who.id),
    }),
  ),
  search_questions: tool(
    'Search the asker\'s earlier questions. Plain words, "exact text", [tag], is:verified and -word all work.',
    z.strictObject({ query: z.string().trim().min(1).max(500) }),
    (s, _, { query }) => {
      if (parseQuery(query).is.includes("deleted")) return [];
      return s
        .list(query, false)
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
    (s, v, input) => thread(s, input.id, v.who.id),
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
          "SELECT count(*) questions,coalesce(sum(verified),0) verified FROM summaries WHERE deleted IS NULL AND id IN (SELECT q FROM revisions)",
        ),
        tags: s.all(
          "SELECT tag,count(*) questions FROM labels WHERE q IN (SELECT id FROM questions WHERE deleted IS NULL AND id IN (SELECT q FROM revisions)) GROUP BY tag ORDER BY 2 DESC,1 LIMIT 20",
        ),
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
  ),
  post_answer: tool(
    "Post a complete answer. Post a second one only for a truly different approach.",
    z.strictObject({ text }),
    (s, v, input) => post(s, v, "answer", input.text),
    true,
    "member",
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
  ),
};
export type ToolName = keyof typeof tools;
const allowed = (role: Role, t: { only?: Role }) => !t.only || t.only === role;
export const catalog = (role: Role) =>
  Object.entries(tools)
    .filter(([, t]) => allowed(role, t))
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
    if (!t || !allowed(v.role, t)) throw new ToolError("No such tool.");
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
      return reply({ tools: catalog(v.role) });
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
