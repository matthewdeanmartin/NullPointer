import type { FastifyInstance } from "fastify";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  buildSchema,
  execute,
  parse,
  validate,
  type DocumentNode,
} from "graphql";
import { z } from "zod";
import { id } from "../contracts/index.ts";
import { check, type Store } from "./store.ts";

/**
 * The API for other programs: stable, read-only, and closed until the author
 * makes a token. The pages use /api, which changes whenever they do.
 */
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export function tokens(s: Store) {
  return {
    list: () => s.all("SELECT id,name,created,used FROM tokens ORDER BY rowid"),
    create(name: string) {
      check(s.row("SELECT count(*) n FROM tokens")["n"] < 20);
      const token = "np_" + randomBytes(24).toString("base64url");
      s.run(
        "INSERT INTO tokens(id,name,hash) VALUES(?,?,?)",
        ...[randomUUID(), name, hash(token)],
      );
      return token;
    },
    revoke: (key: string) => s.run("DELETE FROM tokens WHERE id=?", key),
    valid(header = "") {
      const token = /^Bearer (np_[\w-]{32})$/.exec(header)?.[1];
      return (
        !!token &&
        s.run(
          "UPDATE tokens SET used=CURRENT_TIMESTAMP WHERE hash=?",
          hash(token),
        ).changes > 0
      );
    },
  };
}

const text = z.string();
const when = text.describe("UTC, as YYYY-MM-DD HH:MM:SS");
const comment = z.object({ id, by: text, at: when, text });
const answer = z.object({
  ...{ id, by: text, at: when, text },
  score: z.int(),
  accepted: z.boolean(),
  /** Whether the author's latest try worked. */
  result: z.enum(["worked", "partial", "failed"]).nullable(),
  closed: text.nullable(),
  comments: z.array(comment),
});
const brief = z.object({
  ...{ id, title: text, pointer: text, type: text, tags: z.array(text) },
  ...{ created: when, updated: when },
  ...{ answers: z.int(), score: z.int(), verified: z.boolean() },
  closed: text.nullable(),
});
const question = brief.omit({ answers: true }).extend({
  ...{ text, comments: z.array(comment), answers: z.array(answer) },
});
const tag = z.object({ name: text, description: text, questions: z.int() });
const post = z.object({
  ...{ id, slug: text, title: text, text, created: when, updated: when },
});
type Question = z.infer<typeof question>;

/** Everything both APIs can answer. Drafts, deleted posts and Meta stay out. */
function reads(s: Store) {
  const posted = (q: string) =>
    s.one("SELECT content FROM revisions WHERE q=? ORDER BY version DESC", q);
  const by = (p: { bot: string | null; author: string }) =>
    p.bot ? p.author : "me";
  const outline = (q: string) => {
    const r = s.get(q);
    // What was last posted, not what is being typed.
    const { title, pointer, kind, tags } = JSON.parse(posted(q)!["content"]);
    return {
      ...{ id: r.id, title, pointer, type: kind, tags: s.canonical(tags) },
      ...{ created: r.created, updated: r.updated, score: r.score },
      ...{ verified: !!r.verified, closed: r.closed },
    };
  };
  return {
    questions(search = "", limit = 20, offset = 0) {
      const all = s
        .list(search, false)
        .filter((r) => posted(r.id) && !r.deleted);
      return {
        total: all.length,
        items: all
          .slice(offset, offset + limit)
          .map((r): z.infer<typeof brief> => ({
            ...outline(r.id),
            answers: r.count,
          })),
      };
    },
    question(key: string): Question | undefined {
      const found = s.one(
        "SELECT id FROM questions WHERE id=? AND deleted IS NULL AND site='main'",
        key,
      );
      if (!found || !posted(key)) return undefined;
      const { posts, outcomes } = s.thread(key);
      const comments = (parent: string | null) =>
        posts
          .filter(
            (p) => p.type === "comment" && p.parent === parent && !p.deleted,
          )
          .map((p) => ({ id: p.id, by: by(p), at: p.created, text: p.body }));
      return {
        ...outline(key),
        text: JSON.parse(posted(key)!["content"]).body,
        comments: comments(null),
        answers: posts
          .filter((p) => p.type === "answer" && !p.deleted)
          .map((p) => ({
            ...{ id: p.id, by: by(p), at: p.created, text: p.body },
            ...{ score: p.vote, accepted: !!p.accepted, closed: p.closed },
            result: (outcomes.find((o) => o.answer === p.id)?.result ??
              null) as "worked" | null,
            comments: comments(p.id),
          })),
      };
    },
    tags: () =>
      s.all(
        "SELECT t.tag name,t.description,count(*) questions FROM tags t JOIN labels l ON l.tag=t.tag JOIN questions q ON q.id=l.q WHERE q.deleted IS NULL AND q.site='main' AND EXISTS(SELECT 1 FROM revisions WHERE q=q.id) GROUP BY t.tag ORDER BY questions DESC,t.tag",
      ) as z.infer<typeof tag>[],
    posts: () =>
      s
        .articles()
        .filter((a) => a.posted)
        .map(({ id, slug, title, body, created, updated }) => ({
          ...{ id, slug, title, text: body, created, updated },
        })),
  };
}
const page = z.object({
  search: text
    .max(500)
    .optional()
    .describe('Like the search box: words, [tag], is:verified, "exact text"'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
const routes = {
  "/questions": {
    ...{ summary: "Search or list questions", query: page },
    reply: z.object({ total: z.int(), items: z.array(brief) }),
  },
  "/questions/{id}": {
    summary: "One question with its answers and comments",
    reply: question,
  },
  "/tags": { summary: "Tags and how often they are used", reply: z.array(tag) },
  "/posts": { summary: "Your posts", reply: z.array(post) },
};
/** Written from the same schemas that the replies are checked against in tests. */
export function openapi(server: string) {
  const json = (shape: z.ZodType) => {
    const { $schema: _, ...rest } = z.toJSONSchema(shape, { io: "output" });
    return rest;
  };
  return {
    openapi: "3.1.0",
    info: {
      ...{ title: "NullPointer", version: "1" },
      description:
        "Read your own questions and posts. Drafts, deleted posts and Meta are left out. Send a token as Authorization: Bearer np_…",
    },
    servers: [{ url: server + "/rest/v1" }],
    security: [{ token: [] }],
    components: {
      securitySchemes: { token: { type: "http", scheme: "bearer" } },
    },
    paths: Object.fromEntries(
      Object.entries(routes).map(([path, r]) => [
        path,
        {
          get: {
            summary: r.summary,
            parameters: [
              ...(path.includes("{id}")
                ? [{ name: "id", in: "path", required: true, schema: json(id) }]
                : []),
              ...("query" in r
                ? Object.entries(r.query.shape).map(([name, shape]) => ({
                    ...{ name, in: "query" },
                    schema: json(shape),
                  }))
                : []),
            ],
            responses: {
              200: {
                description: "OK",
                content: { "application/json": { schema: json(r.reply) } },
              },
              401: { description: "The token is missing or was revoked" },
            },
          },
        },
      ]),
    ),
  };
}
export const replies = routes;

const schema = buildSchema(`
type Query {
  questions(search: String, limit: Int = 20, offset: Int = 0): Questions!
  question(id: ID!): Question
  tags: [Tag!]!
  posts: [Post!]!
}
type Questions { total: Int!, items: [Brief!]! }
type Brief {
  id: ID!, title: String!, pointer: String!, type: String!, tags: [String!]!
  created: String!, updated: String!, answers: Int!, score: Int!, verified: Boolean!, closed: String
  "The whole question, for when a list is not enough"
  full: Question
}
type Question {
  id: ID!, title: String!, pointer: String!, type: String!, tags: [String!]!, text: String!
  created: String!, updated: String!, score: Int!, verified: Boolean!, closed: String
  comments: [Comment!]!, answers: [Answer!]!
}
type Answer {
  id: ID!, by: String!, at: String!, text: String!, score: Int!, accepted: Boolean!
  "worked, partial or failed, when it was tried"
  result: String
  closed: String, comments: [Comment!]!
}
type Comment { id: ID!, by: String!, at: String!, text: String! }
type Tag { name: String!, description: String!, questions: Int! }
type Post { id: ID!, slug: String!, title: String!, text: String!, created: String!, updated: String! }
`);

export function open(app: FastifyInstance, s: Store, address: string) {
  const keys = tokens(s);
  const read = reads(s);
  const closed = (url = "") => url.startsWith("/rest/") || url === "/graphql";
  app.addHook("onRequest", async (req, res) => {
    if (!closed(req.routeOptions.url)) return;
    if (!keys.valid(req.headers.authorization))
      return res.code(401).header("www-authenticate", "Bearer").send({
        error:
          "Send a token as Authorization: Bearer np_… You can make one under Settings → For programs.",
      });
    return undefined;
  });
  app.get("/rest/v1/questions", async (req) => {
    const { search, limit, offset } = page.parse(req.query);
    return read.questions(search, limit, offset);
  });
  app.get("/rest/v1/questions/:id", async (req) => {
    const found = read.question(z.object({ id }).parse(req.params).id);
    check(found, 404);
    return found;
  });
  app.get("/rest/v1/tags", async () => read.tags());
  app.get("/rest/v1/posts", async () => read.posts());
  app.get("/rest/v1/openapi.json", async () => openapi(address));
  app.post("/graphql", { bodyLimit: 20_000 }, async (req, res) => {
    const input = z
      .object({
        query: z.string().max(10_000),
        variables: z.record(z.string(), z.unknown()).nullish(),
        operationName: z.string().nullish(),
      })
      .parse(req.body);
    let document: DocumentNode;
    try {
      document = parse(input.query, { maxLexicalTokens: 1000 });
    } catch (e) {
      return res
        .code(400)
        .send({ errors: [{ message: (e as Error).message }] });
    }
    const problems = validate(schema, document);
    if (problems.length) return res.code(400).send({ errors: problems });
    let loaded = 0;
    return execute({
      ...{ schema, document },
      variableValues: input.variables,
      operationName: input.operationName,
      rootValue: {
        questions: (args: object) => {
          const { search, limit, offset } = page.parse(args);
          const { total, items } = read.questions(search, limit, offset);
          return {
            total,
            items: items.map((item) => ({
              ...item,
              full: () => {
                // Aliases could ask for the same list many times over.
                if (++loaded > 200) throw Error("Ask for fewer at once.");
                return read.question(item.id);
              },
            })),
          };
        },
        question: ({ id: key }: { id: string }) => read.question(key) ?? null,
        ...{ tags: read.tags, posts: read.posts },
      },
    });
  });
  return keys;
}
