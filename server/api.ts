import fastify from "fastify";
import files from "@fastify/static";
import { randomUUID } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  body,
  draft,
  id,
  version,
  request,
  publication,
  profile,
  profileId,
  clis,
  closeReasons,
  efforts,
  apiVersion,
  isCli,
  settings,
  imageTypes,
  blank,
  simulator,
  tagName,
  type CliName,
  type Hub,
  type RequestSpec,
  type Role,
  type Settings,
  type Trial,
  sites,
} from "../contracts/index.ts";
import { parseQuery } from "../contracts/query.ts";
import { store, check } from "./store.ts";
import {
  generate,
  prepare,
  runner,
  shuffled,
  keyring,
  routerHosts,
  validModel,
  cliPath,
  type Adapter,
} from "./provider.ts";
import {
  codexModels,
  inspect,
  locate,
  loginArgs,
  others,
  signIn,
  validPath,
} from "./cli.ts";
import { sources } from "../contracts/person.ts";
import { LookupError, lookUp, picture } from "./people.ts";
import { examine } from "./doctor.ts";
import { defaults, prompts } from "./prompts.ts";
import { article } from "../contracts/journey.ts";
import {
  answeringSchema,
  maxAnswerers,
  portraitSources,
} from "../contracts/roles.ts";
import { trustPath } from "../contracts/connect.ts";
import { earnedHats } from "../contracts/hats.ts";
import { open } from "./open.ts";
import { rising } from "./rising.ts";
import { cloned } from "./manual.ts";
import { cookieName, pairing, pairPage } from "./pairing.ts";
import { ready } from "./try.ts";
import { take, turns, type Reason, type Taker } from "./turn.ts";
import { wakes } from "../contracts/wake.ts";
import { questionReasons } from "../contracts/review.ts";
import {
  bountySizes,
  myReputation,
  queues,
  standings,
} from "../contracts/reputation.ts";
import { publish, render, siteSource } from "./site.ts";

/** Only for the page that runs snippets. The rest of the site never allows this. */
const snippetPolicy =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; frame-ancestors 'self'";
/** What another computer may never do, paired or not. */
const onlyHere = new Set([
  ...["/mcp", "/api/shutdown", "/api/restart"],
  ...["/api/devices", "/api/devices/code", "/api/devices/revoke"],
  // These start a program and open a page on this computer's screen.
  ...["/api/cli/login", "/api/cli/cancel"],
]);
const action = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("post"),
    version,
    type: z.enum(["answer", "comment"]),
    parent: id.nullable(),
    body,
  }),
  z.object({ action: z.literal("edit"), post: id, body }),
  z.object({ action: z.literal("accept"), answer: id, value: z.boolean() }),
  z.object({
    action: z.literal("vote"),
    /** Null votes on the question itself. */
    answer: id.nullable(),
    value: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  }),
  z.object({ action: z.literal("bookmark"), value: z.boolean() }),
  // The author's mark on a voice's comment. Voices have no such vote.
  z.object({ action: z.literal("read"), comment: id, value: z.boolean() }),
  z.object({
    action: z.literal("close"),
    answer: id,
    /** Null opens it again. */
    reason: z.enum(closeReasons).nullable(),
    note: z.string().trim().max(2000).default(""),
  }),
  z.object({
    action: z.literal("closeQuestion"),
    /** Null opens it again. */
    reason: z.enum(questionReasons).exclude(["duplicate"]).nullable(),
    note: z.string().trim().max(2000).default(""),
  }),
  z.object({ action: z.literal("duplicate"), target: id.nullable() }),
  z.object({ action: z.literal("award"), answer: id }),
  z.object({ action: z.literal("link"), target: id }),
  z.object({
    action: z.literal("outcome"),
    answer: id,
    result: z.enum(["worked", "partial", "failed"]),
    environment: z.string().max(500),
    note: z.string().max(8000),
  }),
]);
export interface Options {
  adapter?: Adapter;
  taker?: Taker;
  serve?: boolean;
  /** Names this site also answers to over HTTPS, on their usual port. */
  names?: string[];
  /** The name the site goes by. A web server uses its address. */
  host?: string;
  /** Where Claude Code and Codex reach their tools during a turn. */
  site?: () => Promise<string>;
  /** The app's version, when this is the desktop app. */
  desktop?: string;
  /** Asks GitHub for nothing by itself. For tests. */
  offline?: boolean;
  /** The name and port other computers use, and how that is going. */
  hub?: { host: string; state: () => Hub; trust?: string };
  /** Present when Windows runs the site and can start it again. */
  restart?: () => void;
}
export async function api(
  dir: string,
  port: number,
  {
    adapter = generate,
    taker = take,
    serve = true,
    names = [],
    host = "127.0.0.1:" + port,
    site = async () => "http://127.0.0.1:" + port,
    desktop,
    hub,
    restart,
    offline = false,
  }: Options = {},
) {
  await ready();
  const app = fastify({ bodyLimit: 4_000_000 });
  const s = store(dir);
  const runs = runner(s, adapter);
  const voices = turns(s, runs.active, site, taker);
  const login = signIn();
  const session = randomUUID();
  const devices = pairing(s);
  /** Requests that came in through the hub's own listener. */
  const outside = new WeakSet<object>();
  const origins = new Map([
    [host, "http://" + host],
    ...names.map((n) => [n, "https://" + n] as const),
    ...(hub ? [[hub.host, "https://" + hub.host] as const] : []),
  ]);
  app.addHook("onRequest", async (req, res) => {
    res.headers({
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "content-security-policy":
        req.url === "/sandbox.html"
          ? snippetPolicy
          : "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
    });
    check(
      origins.has(req.headers.host ?? "") &&
        (!req.headers.origin ||
          req.headers.origin === origins.get(req.headers.host!)),
      403,
    );
    const { url } = req.routeOptions;
    if (!outside.has(req.raw))
      // Being on this computer is the permission here. A proxy would lend it to
      // everyone, so a proxy has to use the hub's port.
      check(!req.headers["x-forwarded-for"] && !req.headers.forwarded, 403);
    // Both are for computers that are not in yet.
    else if (url !== "/pair" && url !== trustPath) {
      if (!devices.known(req.headers.cookie)) {
        if (req.method === "GET" && req.headers.accept?.includes("text/html"))
          return res.redirect("/pair", 303);
        check(false, 401);
      }
      check(!onlyHere.has(url ?? ""), 403);
    }
    if (url?.startsWith("/api/")) {
      check(
        req.headers["x-nullpointer"] ===
          (url === "/api/session" ? "start" : session),
        403,
      );
    }
  });
  // Doing anything on a question lets its voices go on. They cannot call this:
  // their only way in is /mcp.
  app.addHook("preHandler", async (req) => {
    const { url = "" } = req.routeOptions;
    if (req.method === "POST" && url.startsWith("/api/q/:id/"))
      s.present(z.object({ id }).parse(req.params).id);
  });
  app.setErrorHandler((err: any, _, res) => {
    const code = err instanceof z.ZodError ? 400 : (err.statusCode ?? 500);
    res.code(code).send({ error: code });
  });
  app.addHook("onClose", async () => {
    for (const controller of runs.active.values()) controller.abort();
    login.cancel();
    s.db.close();
  });
  const welcome = (headers: IncomingHttpHeaders, failed = false) =>
    pairPage({
      ...{ language: headers["accept-language"], failed },
      ...{ agent: headers["user-agent"], sha256: hub?.state().trust?.sha256 },
    });
  // Public by nature: it is part of every connection this name ever makes.
  app.get(trustPath, async (_, res) => {
    check(hub?.trust, 404);
    return res
      .type("application/x-x509-ca-cert")
      .header(
        "content-disposition",
        `attachment; filename="${trustPath.slice(1)}"`,
      )
      .send(hub.trust);
  });
  await app.register(async (page) => {
    // Without a referrer, browsers call the form's origin "null".
    page.addHook("onRequest", async (_, res) => {
      res.header("referrer-policy", "same-origin");
    });
    page.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 2000 },
      (_, text, done) =>
        done(null, Object.fromEntries(new URLSearchParams(text as string))),
    );
    page.get("/pair", async (req, res) =>
      !outside.has(req.raw) || devices.known(req.headers.cookie)
        ? res.redirect("/", 303)
        : res.type("text/html").send(welcome(req.headers)),
    );
    page.post("/pair", async (req, res) => {
      check(outside.has(req.raw), 404);
      const input = z
        .object({
          code: z.string().max(12),
          name: z.string().trim().min(1).max(60),
        })
        .safeParse(req.body).data;
      const secret = input && devices.pair(input.code, input.name);
      if (!secret)
        return res.code(403).type("text/html").send(welcome(req.headers, true));
      return res
        .header(
          "set-cookie",
          `${cookieName}=${secret}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=34560000`,
        )
        .redirect("/", 303);
    });
  });
  const elsewhere = () => ({ hub: hub?.state(), devices: devices.list() });
  app.get("/api/devices", async () => elsewhere());
  app.post("/api/devices/code", async () => {
    check(hub);
    return devices.code();
  });
  app.post("/api/devices/revoke", async (req) => {
    check(devices.revoke(z.object({ id }).parse(req.body).id).changes, 404);
    return elsewhere();
  });
  app.get("/api/session", async (req) => ({
    session,
    outside: outside.has(req.raw),
    version: apiVersion,
    service: Boolean(restart),
    desktop,
  }));
  // Claude Code and Codex connect here during a turn. The token is the session.
  app.post("/mcp", async (req, res) => {
    const token = /^Bearer ([0-9a-f]{48})$/.exec(
      req.headers.authorization ?? "",
    )?.[1];
    check(token && !req.headers.origin, 403);
    const message = req.body as { id?: unknown } | undefined;
    const reply = voices.serve(token, message);
    return message?.id === undefined ? res.code(202).send() : reply;
  });
  function account() {
    const facts = s.facts();
    const { stats, ...rest } = standings(facts);
    return {
      profiles: s.voices(),
      answering: s.answering(),
      moderator: s.moderator()?.id ?? "",
      portrait: s.portrait(),
      testing: s.testing(),
      inbox: s.inbox(),
      stats,
      ...rest,
      hats: earnedHats(facts, s.articles()),
      hat: s.setting("hat"),
    };
  }
  app.get("/api/account", async () => account());
  // Pages ask for this now and then, so it is smaller than the account.
  app.get("/api/inbox", async () => s.inbox());
  app.post("/api/inbox", async (req) => {
    const input = z
      .union([
        z.strictObject({ posts: z.array(id).max(500), seen: z.boolean() }),
        // Only what the page has shown, so a reply that just came stays new.
        z.strictObject({ upTo: z.int().nonnegative() }),
      ])
      .parse(req.body);
    s.tx(() => {
      if ("upTo" in input)
        s.run(
          "UPDATE posts SET seen=1 WHERE seen=0 AND run IS NOT NULL AND rowid<=?",
          input.upTo,
        );
      else
        for (const post of input.posts)
          s.run(
            "UPDATE posts SET seen=? WHERE id=? AND run IS NOT NULL",
            ...[Number(input.seen), post],
          );
    });
    return s.inbox();
  });
  function setAnswering(ids: string[]) {
    for (const who of ids)
      check(s.one("SELECT id FROM profiles WHERE id=? AND model<>''", who));
    s.put("answering", JSON.stringify(ids));
  }
  const saveImage = (type: string, data: Buffer) => {
    const key = randomUUID();
    s.run("INSERT INTO images(id,type,data) VALUES(?,?,?)", key, type, data);
    return "/images/" + key;
  };
  // Asks the other site once. After that the copy here is used.
  app.post("/api/portrait", async (req) => {
    const input = z
      .strictObject({
        source: z.enum(portraitSources),
        who: z.string().max(300),
      })
      .parse(req.body);
    try {
      const { type, data } = await picture(input.source, input.who);
      check(imageKind(data) === type, 400);
      s.tx(() =>
        s.setPortrait({ ...s.portrait(), image: saveImage(type, data) }),
      );
      return s.portrait();
    } catch (e) {
      if (e instanceof LookupError) return { problem: e.message };
      throw e;
    }
  });
  app.post("/api/profile", async (req) => {
    const { answers, ...p } = profile
      .extend({ answers: z.boolean().optional() })
      .parse(req.body);
    check(
      p.provider !== "practice" &&
        p.model &&
        p.id !== "practice" &&
        (p.id === p.provider || id.safeParse(p.id).success),
      400,
    );
    check(validModel(p), 400);
    check(
      !s.one("SELECT id FROM profiles WHERE name=? AND id<>?", p.name, p.id),
    );
    s.tx(() => {
      s.run(
        "INSERT INTO profiles VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET effort=excluded.effort,name=excluded.name,model=excluded.model,route=excluded.route,card=excluded.card,provider=excluded.provider",
        p.id,
        p.name,
        p.provider,
        p.model,
        p.route,
        p.card,
        p.effort,
      );
      if (answers === undefined) return;
      const others = s.chosen().filter((v) => v !== p.id && v !== simulator.id);
      setAnswering(answers ? answeringSchema.parse([...others, p.id]) : others);
    });
    return account();
  });
  /**
   * One small real turn, with the same tools as any other, on a question that
   * is gone afterwards. A shorter way would not prove that a real one works.
   */
  app.post("/api/profile/test", async (req): Promise<Trial> => {
    const { id: who } = z.strictObject({ id: profileId }).parse(req.body);
    check(s.voice(who), 400);
    const q = randomUUID();
    s.tx(() => {
      s.create(
        q,
        {
          ...{ ...blank, pointer: "NullPointer", title: "Connection test" },
          body: "This only checks that you can take part here. Please post one comment that says hello in one short sentence. Do not ask anything.",
        },
        "meta",
      );
      s.snapshot(q, 1);
    });
    const began = Date.now();
    const newest = () => s.thread(q).runs[0]!;
    try {
      voices.start(q, who, "asked");
      const { key } = newest();
      while (newest().state === "running") {
        if (Date.now() - began > 120_000) runs.active.get(key)?.abort();
        await new Promise((done) => setTimeout(done, 150));
        check(s.db.isOpen, 503);
      }
      const { state, error } = newest();
      const said = s.thread(q).posts.find((p) => p.bot === who)?.body;
      return {
        ok: state === "done" && !!said,
        seconds: Math.round((Date.now() - began) / 1000),
        ...(said ? { said: said.slice(0, 300) } : {}),
        ...(state === "done" && !said
          ? { error: "It ended without posting anything." }
          : error
            ? { error }
            : state === "cancelled"
              ? { error: "No reply within two minutes." }
              : {}),
      };
    } finally {
      if (s.db.isOpen) {
        s.tx(() => s.remove(q));
        s.purge(q);
      }
    }
  });
  function preferences(): Settings {
    return {
      autodetect:
        s.one("SELECT value FROM settings WHERE key='autodetect'")?.value !==
        "0",
      paths: { claude: cliPath(s, "claude"), codex: cliPath(s, "codex") },
      prompts: prompts(s),
      defaults,
      about: s.setting("about"),
      person: s.person(),
      answering: s.answering(),
      portrait: s.portrait(),
      testing: s.testing(),
      moderation: s.moderation(),
      peer: s.peer(),
      closing: s.closing(),
      limits: s.limits(),
      journey: s.journey(),
      hat: s.setting("hat"),
      rising: s.setting("rising.off") !== "1",
      ...(cloned() ? { metaSource: s.source() } : {}),
      following: s.following(),
    };
  }
  app.get("/api/settings", async () => preferences());
  app.post("/api/settings", async (req) => {
    const input = settings.parse(req.body);
    // This names a program to start, so it is decided on this computer.
    check(!input.paths || !outside.has(req.raw), 403);
    for (const name of clis)
      check(validPath(name, input.paths?.[name] ?? ""), 400);
    const { put } = s;
    s.tx(() => {
      if (input.about !== undefined) put("about", input.about);
      if (input.person) put("person", JSON.stringify(input.person));
      if (input.following) put("following", JSON.stringify(input.following));
      if (input.peer) put("peer", JSON.stringify(input.peer));
      if (input.metaSource !== undefined)
        put("meta.source", input.metaSource ? "1" : "");
      if (input.journey) put("journey", JSON.stringify(input.journey));
      if (input.hat !== undefined) put("hat", input.hat);
      if (input.rising !== undefined)
        put("rising.off", input.rising ? "" : "1");
      if (input.limits) put("limits", JSON.stringify(input.limits));
      if (input.closing) put("closing", JSON.stringify(input.closing));
      if (input.testing !== undefined) put("testing", input.testing ? "1" : "");
      if (input.answering) setAnswering(input.answering);
      if (input.portrait) {
        const { image } = input.portrait;
        check(
          !image ||
            s.one("SELECT 1 FROM images WHERE id=?", image.split("/").at(-1)!),
        );
        s.setPortrait(input.portrait);
      }
      if (input.moderation) {
        put("moderation.voice", input.moderation.voice);
        put("moderation.auto", input.moderation.auto ? "1" : "");
      }
      if (input.autodetect !== undefined)
        put("autodetect", input.autodetect ? "1" : "0");
      for (const [k, v] of Object.entries(input.paths ?? {}))
        put("path." + k, v);
      // Blank or unchanged text goes back to the built-in version.
      for (const [k, v] of Object.entries(input.prompts ?? {}))
        put("prompt." + k, v === defaults[k as keyof typeof defaults] ? "" : v);
    });
    return preferences();
  });
  // Problems are ordinary answers here, so the page can say what to change.
  app.post("/api/lookup", async (req) => {
    const input = z
      .strictObject({ source: z.enum(sources), who: z.string().max(300) })
      .parse(req.body);
    return lookUp(input.source, input.who).catch((e: unknown) => {
      if (e instanceof LookupError) return { problem: e.message };
      throw e;
    });
  });
  const program = (name: CliName) => locate(name, cliPath(s, name));
  app.get("/api/cli", async () => ({
    apps: await Promise.all(clis.map((c) => inspect(c, cliPath(s, c)))),
    others: others(),
    login: login.state(),
  }));
  const started = Date.now();
  let examining: ReturnType<typeof examine> | undefined;
  // It starts several programs, so two at once share one answer.
  app.get("/api/doctor", async (req) => {
    const { online } = req.query as { online?: string };
    if (examining && !online) return examining;
    const now = examine({
      ...{ dir, db: s.db, started, online: online === "1" },
      ...(hub ? { hub: hub.state() } : {}),
      ...(desktop ? { desktop } : {}),
    }).finally(() => (examining = undefined));
    if (!online) examining = now;
    return now;
  });
  app.get("/api/cli/login", async () => login.state());
  app.post("/api/cli/login", async (req) => {
    const input = z
      .strictObject({
        id: z.enum(clis),
        method: z.enum(["subscription", "api"]),
      })
      .parse(req.body);
    const path = program(input.id);
    check(path, 404);
    const args = (
      loginArgs[input.id] as Partial<Record<string, readonly string[]>>
    )[input.method];
    check(args, 400);
    check(login.start(input.id, path, args));
    return login.state();
  });
  app.post("/api/cli/cancel", async () => {
    login.cancel();
    return login.state();
  });
  app.get("/api/key", async () => ({
    configured: Boolean(await (await keyring()).getPassword()),
  }));
  function moderate(q: string) {
    const who = s.moderator();
    check(who);
    voices.start(q, who.id, "check", "moderator");
  }
  app.post("/api/q/:id/moderate", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    moderate(q);
    voices.closers(q);
    return s.thread(q);
  });
  app.post("/api/q/:id/peer", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    s.live(q);
    check(s.peer().mode !== "off");
    check(s.left() > 0, 429);
    check(voices.peers(q));
    return s.thread(q);
  });
  app.post("/api/q/:id/suggestion", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const input = z
      .strictObject({ id, state: z.enum(["used", "dismissed", "open"]) })
      .parse(req.body);
    s.live(q);
    check(
      s.run(
        // Only a rejection can be undone. A used one is already in the editor.
        "UPDATE suggestions SET state=? WHERE id=? AND q=? AND state=?",
        input.state,
        input.id,
        q,
        input.state === "open" ? "dismissed" : "open",
      ).changes,
    );
    return s.thread(q);
  });
  app.post("/api/q/:id/submit", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const input = z
      .object({
        version,
        /** Who the author is about to ask for an answer. */
        asking: z.array(profileId).default([]),
      })
      .parse(req.body);
    const posted = () =>
      s.row("SELECT count(*) n FROM revisions WHERE q=?", q).n;
    const before = posted();
    s.tx(() => s.snapshot(q, input.version));
    // Once per question. A moderator who is about to answer it too can ask for
    // what it needs then, so it does not take two turns.
    const now = posted();
    const moderator = s.moderator();
    if (
      now === 1 &&
      s.moderation().auto &&
      moderator &&
      !input.asking.includes(moderator.id)
    )
      moderate(q);
    // New questions get a vote. An edit gives a closed one another chance.
    if (now > before && (now === 1 || s.get(q).closed)) voices.closers(q);
    return s.thread(q);
  });
  app.post("/api/tag", async (req) => {
    const { tag, description } = z
      .strictObject({
        tag: z.string(),
        description: z.string().trim().max(2000),
      })
      .parse(req.body);
    check(
      s.run("UPDATE tags SET description=? WHERE tag=?", description, tag)
        .changes,
    );
    return { ok: true };
  });
  app.post("/api/tag/merge", async (req) => {
    const { from, into } = z
      .strictObject({ from: z.string(), into: tagName })
      .parse(req.body);
    s.tx(() => s.merge(from, into));
    return { ok: true };
  });
  app.post("/api/tag/separate", async (req) => {
    const { alias } = z.strictObject({ alias: z.string() }).parse(req.body);
    check(s.run("DELETE FROM synonyms WHERE alias=?", alias).changes);
    return { ok: true };
  });
  app.post("/api/similar", async (req) => {
    const input = z
      .strictObject({
        text: z.string().max(1000),
        except: id.optional(),
        site: z.enum(sites).optional(),
      })
      .parse(req.body);
    return s.similar(input.text, input.except, input.site);
  });
  const starts: Record<(typeof imageTypes)[number], RegExp> = {
    // eslint-disable-next-line no-control-regex -- the first bytes of a PNG
    "image/png": /^\x89PNG\r\n\x1a\n/,
    "image/jpeg": /^\xff\xd8\xff/,
    "image/webp": /^RIFF[\s\S]{4}WEBP/,
  };
  /** Read from the bytes, whatever the sender calls it. */
  function imageKind(data: Buffer) {
    const start = data.subarray(0, 12).toString("latin1");
    return imageTypes.find((type) => starts[type].test(start));
  }
  const imageLimit = 6 * 1024 * 1024;
  app.addContentTypeParser(
    [...imageTypes],
    { parseAs: "buffer", bodyLimit: imageLimit },
    (_, data, done) => done(null, data),
  );
  app.post("/api/images", { bodyLimit: imageLimit }, async (req) => {
    const type = z.enum(imageTypes).parse(req.headers["content-type"]);
    const data = req.body as Buffer;
    check(imageKind(data) === type, 400);
    return { url: saveImage(type, data) };
  });
  // An <img> cannot send the session header. The random name and the policy
  // header below keep other sites from reading one.
  app.get("/images/:id", async (req, res) => {
    const { id: key } = z.object({ id }).parse(req.params);
    const image = s.one("SELECT type,data FROM images WHERE id=?", key);
    check(image, 404);
    return res
      .headers({
        "content-type": image.type,
        "cross-origin-resource-policy": "same-origin",
      })
      .send(Buffer.from(image.data));
  });
  const target = z.strictObject({ post: id.optional() });
  app.post("/api/q/:id/delete", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const { post } = target.parse(req.body);
    s.tx(() => s.remove(q, post));
    if (!post)
      for (const { key } of s.all(
        "SELECT key FROM runs WHERE q=? AND state='running'",
        q,
      ))
        runs.active.get(key)?.abort();
    return s.thread(q);
  });
  app.post("/api/q/:id/restore", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const { post } = target.parse(req.body);
    s.tx(() => s.restore(q, post));
    return s.thread(q);
  });
  app.post("/api/q/:id/purge", async (req) => {
    s.purge(z.object({ id }).parse(req.params).id);
    return { ok: true };
  });
  app.get("/api/archive", async (req) => {
    const {
      term = "",
      literal,
      site,
    } = z
      .object({
        site: z.enum(sites).default("main"),
        term: z.string().max(500).optional(),
        literal: z.string().optional(),
      })
      .parse(req.query);
    return {
      items: s.list(term.trim(), literal === "1", site),
      problems: literal === "1" ? [] : parseQuery(term).problems,
      following: s.following(),
      synonyms: s.all("SELECT alias,tag FROM synonyms ORDER BY alias"),
      deleted: s.row(
        "SELECT count(*) n FROM questions WHERE deleted IS NOT NULL AND site=?",
        site,
      ).n,
      tags: s.all(
        "SELECT t.tag,t.description,t.rowid firstSeen,min(nullif(json_extract(q.draft,'$.title'),'')) example,count(*) total,sum(q.updated>=datetime('now','-7 days')) week FROM tags t JOIN labels l ON l.tag=t.tag JOIN questions q ON q.id=l.q WHERE q.deleted IS NULL AND q.site=? GROUP BY t.tag ORDER BY total DESC,t.tag",
        site,
      ),
      pointers: s
        .all(
          "select distinct json_extract(draft,'$.pointer') p from questions where deleted is null and site=?",
          site,
        )
        .map((t) => t.p)
        .filter(Boolean),
    };
  });
  app.get("/api/q/:id", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    s.run("UPDATE questions SET viewed=CURRENT_TIMESTAMP WHERE id=?", q);
    return s.thread(q);
  });
  app.get("/api/q/:id/timeline", async (req) =>
    s.timeline(z.object({ id }).parse(req.params).id),
  );
  app.post("/api/new", async (req) => {
    const { key, source, site } = z
      .object({
        key: id,
        source: id.optional(),
        site: z.enum(sites).default("main"),
      })
      .parse(req.body);
    return s.tx(() => {
      const item = s.create(key, undefined, site);
      if (source) {
        check(s.get(source).site === site);
        s.run("INSERT OR IGNORE INTO links VALUES(?,?)", key, source);
      }
      return item;
    });
  });
  app.post("/api/q/:id/save", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const input = z.object({ version, draft }).parse(req.body);
    return s.tx(() => s.save(q, input.version, input.draft));
  });
  app.post("/api/q/:id/action", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const a = action.parse(req.body);
    // Work out who is being spoken to before the thread changes.
    const { posts } = s.thread(q);
    const profiles = s.voices();
    const call: [string, Reason][] =
      a.action === "post" && a.type === "comment"
        ? wakes(a.body, a.parent, posts, profiles).map((p) => [
            p.id,
            a.body.toLowerCase().includes("@" + p.name.toLowerCase())
              ? "named"
              : "reply",
          ])
        : a.action === "outcome" && a.result !== "worked"
          ? posts
              .filter((p) => p.id === a.answer && p.bot)
              .filter((p) => profiles.some((x) => x.id === p.bot && x.model))
              .map((p) => [p.bot!, "failed"])
          : [];
    s.tx(() => {
      s.live(q);
      if ("answer" in a && a.answer)
        check(
          s.one(
            "SELECT id FROM posts WHERE id=? AND q=? AND type='answer' AND deleted IS NULL AND (closed IS NULL OR ?)",
            a.answer,
            q,
            Number(a.action === "close"),
          ),
        );
      switch (a.action) {
        case "post":
          s.snapshot(q, a.version);
          check(!a.parent || a.type === "comment");
          s.post(q, a.version, a.type, a.body, a.parent);
          break;
        case "edit":
          check(
            s.one(
              "SELECT id FROM posts WHERE id=? AND q=? AND run IS NULL AND deleted IS NULL",
              a.post,
              q,
            ),
          );
          s.amend(q, a.post, a.body);
          break;
        case "bookmark":
          s.run(
            "UPDATE questions SET bookmark=? WHERE id=?",
            Number(a.value),
            q,
          );
          break;
        case "vote":
          if (a.answer)
            s.run("UPDATE posts SET vote=? WHERE id=?", a.value, a.answer);
          else s.run("UPDATE questions SET vote=? WHERE id=?", a.value, q);
          s.logVote(q, a.answer, a.value);
          break;
        case "read":
          check(
            s.run(
              "UPDATE posts SET vote=? WHERE id=? AND q=? AND type='comment' AND bot IS NOT NULL AND deleted IS NULL",
              ...[Number(a.value), a.comment, q],
            ).changes,
          );
          break;
        case "accept":
          s.log(q, a.value ? "accept" : "unaccept", { post: a.answer });
          s.run(
            "UPDATE posts SET accepted=? WHERE id=?",
            ...[Number(a.value), a.answer],
          );
          break;
        case "close":
          s.run(
            "UPDATE posts SET closed=?,closed_note=? WHERE id=?",
            a.reason,
            a.reason ? a.note : "",
            a.answer,
          );
          s.log(q, a.reason ? "closeAnswer" : "reopenAnswer", {
            post: a.answer,
            detail: a.reason ?? "",
          });
          if (a.reason)
            s.run("UPDATE posts SET accepted=0 WHERE id=?", a.answer);
          break;
        case "closeQuestion":
          s.closeByAuthor(q, a.reason, a.note);
          break;
        case "duplicate":
          // Voices may have closed it for this, so it opens too.
          if (!a.target && s.get(q).closed === "duplicate")
            s.closeByAuthor(q, null, "");
          else s.repeat(q, a.target);
          s.log(q, a.target ? "duplicate" : "unique", {
            detail: s.thread(q).main?.title ?? "",
          });
          break;
        case "award":
          check(s.award(q, a.answer));
          break;
        case "link":
          check(q !== a.target);
          check(s.get(a.target).site === s.get(q).site);
          s.run("INSERT OR IGNORE INTO links VALUES(?,?)", q, a.target);
          break;
        case "outcome":
          s.run(
            "INSERT INTO outcomes(q,answer,result,environment,note) VALUES(?,?,?,?,?)",
            q,
            a.answer,
            a.result,
            a.environment,
            a.note,
          );
          // It worked, so a voice's answer wins the bounty by itself.
          if (a.result === "worked") s.award(q, a.answer);
          s.index(q);
      }
      if (!["bookmark", "vote", "read"].includes(a.action))
        s.run("UPDATE questions SET updated=CURRENT_TIMESTAMP WHERE id=?", q);
    });
    for (const [who, why] of call) {
      // Replying to a moderator keeps it moderating. Naming a voice asks it to
      // help as a member.
      const last = posts
        .filter((p) => p.bot === who && p.type === "comment" && !p.deleted)
        .at(-1);
      const spec =
        why === "reply" && last?.run && !("parent" in a && a.parent)
          ? s.one("SELECT spec FROM runs WHERE key=?", last.run)?.spec
          : undefined;
      voices.start(q, who, why, spec && (JSON.parse(spec).role as Role));
    }
    return s.thread(q);
  });
  app.post("/api/q/:id/turn", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const input = z
      .strictObject({ who: profileId, again: id.optional() })
      .parse(req.body);
    // Trying again keeps what was special about the turn that failed.
    const row = s.one(
      "SELECT spec FROM runs WHERE key=? AND q=? AND state<>'running'",
      ...[input.again ?? "", q],
    );
    check(row || !input.again);
    const again: Record<Role, Reason> = {
      ...{ member: "asked", moderator: "check", grader: "recall" },
      ...{ reviewer: "peer", closer: "close" },
    };
    const old: Partial<RequestSpec> = row ? JSON.parse(row.spec) : {};
    voices.start(
      ...([q, input.who, again[old.role ?? "member"]] as const),
      old.role,
      { blind: old.blind, attempt: old.attempt, boost: old.boost },
    );
    return s.thread(q);
  });
  app.post("/api/q/:id/panel", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const { who } = z
      .strictObject({ who: z.array(profileId).min(1).max(maxAnswerers) })
      .parse(req.body);
    s.live(q);
    voices.panel(q, [...new Set(who)]);
    return s.thread(q);
  });
  app.post("/api/q/:id/bounty", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const { who, amount, model, effort } = z
      .strictObject({
        who: profileId,
        amount: z.int().refine((n) => bountySizes.includes(n)),
        model: z.string().trim().min(1).max(160),
        effort: z.enum(efforts),
      })
      .parse(req.body);
    const { verified, site } = s.live(q);
    // Reputation belongs to the main site, so it cannot be spent in Meta.
    check(!verified && site === "main");
    check(myReputation(standings(s.facts()).stats) >= amount);
    check(!s.one("SELECT id FROM bounties WHERE q=? AND answer IS NULL", q));
    const key = randomUUID();
    s.run("INSERT INTO bounties(id,q,amount) VALUES(?,?,?)", key, q, amount);
    // Not in a transaction: the voice may post before this returns.
    try {
      voices.start(q, who, "asked", "member", { boost: { model, effort } });
    } catch (e) {
      s.run("DELETE FROM bounties WHERE id=?", key);
      throw e;
    }
    return s.thread(q);
  });
  const keys = open(app, s, "http://" + host);
  app.get("/api/tokens", async () => keys.list());
  app.post("/api/tokens", async (req) => {
    const { name } = z
      .strictObject({ name: z.string().trim().min(1).max(60) })
      .parse(req.body);
    // The only time anyone sees it.
    return { token: keys.create(name), tokens: keys.list() };
  });
  app.post("/api/tokens/revoke", async (req) => {
    check(keys.revoke(z.object({ id }).parse(req.body).id).changes, 404);
    return keys.list();
  });
  app.get("/api/rising", async () => (offline ? [] : rising(s)));
  app.get("/api/articles", async () => s.articles());
  app.post("/api/articles", async (req) => {
    const { id: key, ...input } = article.extend({ id }).parse(req.body);
    s.tx(() => {
      s.writeArticle(key, input);
    });
    return s.articles();
  });
  app.post("/api/articles/delete", async (req) => {
    const { id: key } = z.object({ id }).parse(req.body);
    check(s.run("DELETE FROM articles WHERE id=?", key).changes, 404);
    return s.articles();
  });
  app.get("/api/review", async () => queues(s.facts()));
  app.post("/api/q/:id/recall", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const input = z
      .union([
        z.strictObject({ attempt: body, who: profileId }),
        z.strictObject({ attempt: body, score: z.int().min(0).max(10) }),
      ])
      .parse(req.body);
    check(s.live(q).verified);
    if ("score" in input) s.recall(q, input.attempt, input.score);
    else
      voices.start(q, input.who, "recall", "grader", {
        attempt: input.attempt,
      });
    return s.thread(q);
  });
  app.post("/api/key", async (req) => {
    const key = z
      .string()
      .max(512)
      .parse(z.object({ key: z.string() }).parse(req.body).key);
    const entry = await keyring();
    if (key) await entry.setPassword(key);
    else await entry.deletePassword();
    return { ok: true };
  });
  app.post("/api/hosts", async (req) => {
    const { model } = z.object({ model: profile.shape.model }).parse(req.body);
    return routerHosts(model);
  });
  app.get("/api/models/:provider", async (req) => {
    const { provider } = z
      .object({ provider: z.enum(["openrouter", "ollama", ...clis]) })
      .parse(req.params);
    if (isCli(provider)) {
      // Claude Code has no catalog command. These aliases follow its latest models.
      if (provider === "claude")
        return ["sonnet", "opus", "haiku", "fable"].map((id) => ({ id }));
      const path = program(provider);
      check(path, 404);
      return (await codexModels(path)).map((id) => ({ id }));
    }
    const url =
      provider === "openrouter"
        ? "https://openrouter.ai/api/v1/models"
        : "http://127.0.0.1:11434/api/tags";
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    check(response.ok);
    const data = await response.json();
    return provider === "ollama"
      ? data.models.map((m: any) => ({ id: m.name }))
      : data.data
          .filter(
            (m: any) =>
              typeof m.id === "string" &&
              m.id.length <= 160 &&
              validModel({ provider: "openrouter", model: m.id, route: "" }),
          )
          .map((m: any) => ({
            id: m.id,
            input: m.pricing.prompt,
            output: m.pricing.completion,
          }));
  });
  app.post("/api/q/:id/preview", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const spec = request.parse(req.body);
    if (spec.candidates) spec.candidates = shuffled(spec.candidates);
    return { spec, ...prepare(s, q, spec) };
  });
  app.post("/api/q/:id/run", async (req) => {
    const q = z.object({ id }).parse(req.params).id;
    const { spec, digest } = z
      .strictObject({ spec: request, digest: z.string() })
      .parse(req.body);
    runs.start(q, spec, digest);
    return s.thread(q);
  });
  app.post("/api/cancel", async (req) => {
    const key = z.object({ key: id }).parse(req.body).key;
    runs.active.get(key)?.abort();
    return { ok: true };
  });
  app.get("/api/events/:key", async (req, res) => {
    const key = z.object({ key: id }).parse(req.params).key;
    check(s.one("SELECT key FROM runs WHERE key=?", key), 404);
    res.hijack();
    res.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
    });
    // Ends when there is something new to show, so replies appear as they come.
    const seen = () =>
      s.one(
        "SELECT (SELECT max(rowid) FROM posts) post,(SELECT max(rowid) FROM edits) edit",
      );
    const before = JSON.stringify(seen());
    const timer = setInterval(() => {
      const state = s.one("SELECT state FROM runs WHERE key=?", key)?.state;
      res.raw.write("data: " + state + "\n\n");
      if (state !== "running" || JSON.stringify(seen()) !== before)
        res.raw.end();
    }, 500);
    res.raw.on("close", () => clearInterval(timer));
  });
  let publishing = false;
  app.get("/api/site", async () => siteSource(s));
  app.post("/api/publish", { bodyLimit: 128 * 1024 * 1024 }, async (req) => {
    const input = publication.parse(req.body);
    check(!publishing, 429);
    publishing = true;
    try {
      return await publish(s, input, render);
    } finally {
      publishing = false;
    }
  });
  app.post("/api/backup", async () => ({ file: s.backup() }));
  app.post("/api/rebuild", async () => {
    s.tx(() => s.index());
    return { ok: true };
  });
  app.post("/api/restart", async () => {
    check(restart, 404);
    restart();
    setTimeout(() => void app.close(), 100);
    return { ok: true };
  });
  app.post("/api/shutdown", async () => {
    setTimeout(() => void app.close(), 100);
    return { ok: true };
  });
  if (serve) {
    await app.register(files, {
      root: fileURLToPath(new URL("../dist/client/browser", import.meta.url)),
    });
    app.setNotFoundHandler((req, res) =>
      req.method === "GET" && !req.url.startsWith("/api/")
        ? res.sendFile("index.html")
        : res.code(404).send(),
    );
  }
  return { app, s, session, host, voices, outside };
}
