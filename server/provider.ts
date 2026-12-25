import { createHash, randomInt } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import {
  type RequestSpec,
  evaluation,
  draft,
  redact,
  isCli,
  withoutImages,
} from "../contracts/index.ts";
import { type Store, check } from "./store.ts";
import { addition, ask, command, locate, RunError } from "./cli.ts";
import { judge, rubricVersion } from "./prompts.ts";

export async function keyring() {
  const { AsyncEntry } = await import("@napi-rs/keyring");
  return new AsyncEntry("NullPointer", "OpenRouter");
}
/** The one place that decides whether a model and host are acceptable. */
export function validModel(r: {
  provider: string;
  model: string;
  route: string;
}) {
  if (r.provider === "openrouter")
    return (
      /^[\w.-]+\/[\w.-]+(?::free)?$/.test(r.model) &&
      !r.model.startsWith("openrouter/") &&
      /^[\w./-]*$/.test(r.route)
    );
  if (r.route) return false;
  if (r.provider === "ollama") return !/cloud/i.test(r.model);
  // Never starts with a dash: this becomes a command-line argument.
  if (isCli(r.provider)) return /^[a-zA-Z][\w.-]*$/.test(r.model);
  return true;
}
export const cliPath = (s: Store, name: string) =>
  s.one("SELECT value FROM settings WHERE key=?", "path." + name)?.value ?? "";
/** A model's author is not necessarily a host. This catalog needs no key. */
export async function routerHosts(model: string) {
  check(
    validModel({ provider: "openrouter", model, route: "" }) &&
      !model.split("/").some((part) => part === "." || part === ".."),
    400,
  );
  const res = await fetch(
    `https://openrouter.ai/api/v1/models/${model}/endpoints`,
    {
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    },
  );
  if (res.status === 404) return [];
  check(res.ok, 502);
  const rows = z
    .array(z.object({ tag: z.string() }))
    .parse((await res.json()).data.endpoints);
  return [...new Set(rows.map((r) => r.tag))];
}
export function fingerprint(input: unknown) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}
interface Message {
  role: string;
  content: string;
}
export function prepare(s: Store, q: string, r: RequestSpec) {
  const current = s.live(q);
  check(
    current.version === r.version && current.pointer && current.title.trim(),
  );
  check(r.purpose === "judge" && r.candidates, 400);
  // Rechecked at launch in case another tab changed modes after preview.
  check(!s.testing() || r.provider === "practice");
  check(new Set(r.candidates).size === r.candidates.length);
  function candidate(id: string) {
    const a = s.one(
      "SELECT body FROM posts WHERE id=? AND q=? AND type='answer' AND deleted IS NULL AND closed IS NULL",
      id,
      q,
    );
    check(a);
    return withoutImages(a.body);
  }
  check(validModel(r), 400);
  if (r.persona) {
    const who = s.one("SELECT * FROM profiles WHERE id=?", r.persona.id);
    check(
      who &&
        who.name === r.persona.name &&
        who.card === r.persona.card &&
        who.provider === r.provider &&
        who.model === r.model &&
        who.route === r.route &&
        r.persona.model === who.model &&
        r.persona.route === who.route &&
        r.persona.provider === who.provider,
    );
  }
  const data = {
    question: draft.parse({
      title: current.title,
      body: withoutImages(current.body),
      tags: current.tags,
      kind: current.kind,
      pointer: current.pointer,
    }),
    candidates: r.candidates.map(candidate),
  };
  const messages: [Message, Message] = [
    {
      role: "system",
      content: judge(s, r.persona?.card),
    },
    { role: "user", content: JSON.stringify(data) },
  ];
  const payload = {
    model: r.model,
    messages,
    ...(r.provider === "practice"
      ? {}
      : isCli(r.provider)
        ? { command: command(r.provider, r.model, r.persona?.effort) }
        : r.provider === "ollama"
          ? { stream: false, format: "json", options: { num_predict: 2048 } }
          : {
              max_tokens: 2048,
              response_format: { type: "json_object" },
              provider: {
                ...(r.route ? { only: [r.route], allow_fallbacks: false } : {}),
                require_parameters: true,
              },
            }),
  };
  const endpoint = {
    practice: "offline",
    openrouter: "https://openrouter.ai/api/v1/chat/completions",
    ollama: "http://127.0.0.1:11434/api/chat",
    claude: "Your installed Claude Code, then Anthropic",
    codex: "Your installed Codex, then OpenAI",
  }[r.provider];
  const preview = {
    endpoint,
    payload,
    path: isCli(r.provider) ? cliPath(s, r.provider) : undefined,
    addition: isCli(r.provider) ? addition(r.provider) : undefined,
  };
  return {
    ...preview,
    digest: fingerprint(preview),
    images: JSON.stringify(data).includes("[Image not included"),
    // Scan the text itself. In JSON, "items:" before a line break looks like C:\\.
    sensitive: [
      messages[0].content,
      ...Object.values(data.question).flat(),
      ...data.candidates,
    ].some((text) => redact(text) !== text),
  };
}
export type Adapter = (
  preview: ReturnType<typeof prepare>,
  r: RequestSpec,
  signal: AbortSignal,
) => Promise<{ result: unknown; usage: unknown }>;
export async function openRouterHeaders() {
  const key = await (await keyring()).getPassword();
  if (!key) throw new RunError("Save an OpenRouter API key first.");
  return {
    "Content-Type": "application/json",
    authorization: "Bearer " + key,
  };
}
export const explain = (status: number) =>
  ({
    401: "The API key was rejected.",
    402: "The account has no credit left.",
    404: "The model or host was not found.",
    429: "The provider is rate limiting requests.",
  })[status] ?? "The provider returned an error (" + status + ").";
/** A short reason that never repeats raw provider output. */
export const failure = (e: unknown) =>
  e instanceof RunError
    ? e.message
    : e instanceof z.ZodError
      ? "The reply was not in the expected format."
      : "Could not reach the provider.";
/** Some models wrap JSON in a code fence even when told not to. */
export function parseReply(text: string) {
  const start = text.indexOf("{");
  const reply = text.slice(start, text.lastIndexOf("}") + 1);
  // A real line break inside a string is the other common mistake.
  const repaired = reply.replace(/"(?:[^"\\]|\\[\s\S])*"/g, (string) =>
    string.replace(/\r?\n/g, "\\n").replace(/\t/g, "\\t"),
  );
  for (const attempt of [reply, repaired])
    try {
      return JSON.parse(attempt);
    } catch {
      // Try the next reading.
    }
  throw new RunError("The reply was not in the expected format.");
}
export const generate: Adapter = async (
  { endpoint, payload, path },
  r,
  signal,
) => {
  if (r.provider === "practice") {
    await delay(400, undefined, { signal });
    const { candidates } = JSON.parse(payload.messages[1].content);
    const result = {
      choice: 0,
      scores: candidates.map(() => 0),
      rationale: "The test script does not judge.",
    };
    return { result, usage: { cost: 0 } };
  }
  if (isCli(r.provider)) {
    const program = locate(r.provider, path);
    if (!program) throw new RunError("The installed app was not found.");
    const { text, usage } = await ask(
      r.provider,
      program,
      (payload as { command: string[] }).command,
      payload.messages[0].content,
      payload.messages[1].content,
      signal,
    );
    return { result: parseReply(text), usage };
  }
  const headers =
    r.provider === "openrouter"
      ? await openRouterHeaders()
      : { "Content-Type": "application/json" };
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal,
    redirect: "error",
  });
  if (!response.ok) throw new RunError(explain(response.status));
  const json = await response.json();
  const content =
    r.provider === "ollama"
      ? json.message.content
      : json.choices[0].message.content;
  const usage = z
    .object({
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
      cost: z.number().optional(),
    })
    .parse(
      json.usage ?? {
        prompt_tokens: json.prompt_eval_count,
        completion_tokens: json.eval_count,
      },
    );
  return { result: parseReply(content), usage };
};
export function shuffled(ids: string[]) {
  const order = [...ids];
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}
export function runner(s: Store, adapter: Adapter) {
  const active = new Map<string, AbortController>();
  function start(q: string, r: RequestSpec, digest: string) {
    const existing = s.one("SELECT * FROM runs WHERE key=?", r.key);
    if (existing) {
      check(existing.q === q && existing.spec === JSON.stringify(r));
      return;
    }
    const preview = prepare(s, q, r);
    check(digest === preview.digest);
    check(active.size < 6, 429);
    s.tx(() => {
      s.snapshot(q, r.version);
      s.run(
        "INSERT INTO runs(key,q,version,purpose,spec,state) VALUES(?,?,?,?,?,'running')",
        r.key,
        q,
        r.version,
        r.purpose,
        JSON.stringify(r),
      );
    });
    // Pinned now: the prompts can change while the request is running.
    const rubric = rubricVersion(s);
    const control = new AbortController();
    active.set(r.key, control);
    const signal = AbortSignal.any([
      control.signal,
      AbortSignal.timeout(120000),
    ]);
    void adapter(preview, r, signal)
      .then(({ result, usage }) => {
        signal.throwIfAborted();
        s.tx(() => {
          const v = evaluation.parse(result);
          check(
            v.choice <= r.candidates!.length &&
              v.scores.length === r.candidates!.length,
          );
          const summary = JSON.stringify(v);
          s.run(
            "INSERT INTO evaluations VALUES(?,?,?,?)",
            r.key,
            rubric,
            JSON.stringify(r.candidates),
            summary,
          );
          s.run(
            "UPDATE runs SET state='done',finished=CURRENT_TIMESTAMP,result=?,usage=? WHERE key=?",
            summary,
            JSON.stringify(usage),
            r.key,
          );
        });
      })
      .catch((e: unknown) => {
        if (s.db.isOpen)
          s.run(
            "UPDATE runs SET state=?,error=?,finished=CURRENT_TIMESTAMP WHERE key=? AND state='running'",
            control.signal.aborted ? "cancelled" : "failed",
            control.signal.aborted
              ? null
              : signal.aborted
                ? "No reply within two minutes."
                : failure(e),
            r.key,
          );
      })
      .finally(() => active.delete(r.key));
  }
  return { active, start };
}
