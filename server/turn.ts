import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  isCli,
  type Profile,
  type RequestSpec,
  type Role,
} from "../contracts/index.ts";
import { locate, RunError, runTurn } from "./cli.ts";
import { member, moderator } from "./prompts.ts";
import {
  cliPath,
  explain,
  failure,
  openRouterHeaders,
  validModel,
} from "./provider.ts";
import { check, type Store } from "./store.ts";
import { catalog, mcp, use, type Visit } from "./tools.ts";

export type Reason = "asked" | "named" | "reply" | "failed" | "check";
const reasons: Record<Reason, string> = {
  asked: "The asker would like you to take a look.",
  named: "The asker named you in a comment.",
  reply: "The asker replied to you.",
  failed: "The asker tried your answer and it did not fully work.",
  check: "The asker would like their question checked before anyone answers.",
};
export interface Turn {
  system: string;
  opening: string;
  who: Profile;
  visit: Visit;
  token: string;
  signal: AbortSignal;
}
export type Site = () => Promise<string>;
export type Taker = (s: Store, t: Turn, site: Site) => Promise<unknown>;

/** More than a sign-off: the reply was written where nobody can see it. */
const unseen = (text: string) => text.trim().length > 40;
const posting: Record<Role, string> = {
  member: "post_comment or post_answer",
  moderator: "suggest_edit or post_comment",
};
const lost = (role: Role, text: string) =>
  `You were here a moment ago and wrote the text below without posting it, so nobody saw it. If it still helps, post it with ${posting[role]}. If you meant to stay silent, reply done.\n\n${text}`;
async function practice(s: Store, { visit, signal }: Turn) {
  const read = (name: string, input = {}) =>
    JSON.parse(use(s, visit, name, input).output);
  await delay(300, undefined, { signal });
  const q = read("read_thread");
  const vague =
    !q.details.trim() &&
    (q.type === "debugging" ||
      /slow|not working|broken|fails|error/i.test(q.title));
  const replied = q.comments.at(-1)?.by === "the asker";
  if (visit.role === "moderator") {
    if (vague && !replied)
      read("post_comment", {
        text: "One thing would get you a better answer: what exactly is slow or failing, and what did you expect? The error text or a timing is enough.",
      });
    else if (replied)
      read("suggest_edit", {
        why: "Puts what you said in the comments where everyone will read it.",
        details: [q.details, q.comments.at(-1).text]
          .filter(Boolean)
          .join("\n\n"),
      });
    return { cost: 0 };
  }
  if (vague && !replied)
    read("post_comment", {
      text: "Which operation is failing or slow? Share a minimal example, the actual timing or error, and what you expected.",
    });
  else
    read("post_answer", {
      text:
        "**Practice answer.** This offline simulator only shows how the site works. " +
        (replied
          ? `It read your comment: "${q.comments.at(-1).text.slice(0, 200)}"`
          : "Connect a real model in Settings for a real answer."),
    });
  return { cost: 0 };
}
/** OpenRouter and Ollama have no tool client of their own, so this is one. */
async function chat(s: Store, t: Turn) {
  const { who, visit, signal } = t;
  const local = who.provider === "ollama";
  const messages: any[] = [
    { role: "system", content: t.system },
    { role: "user", content: t.opening },
  ];
  const usage = { prompt_tokens: 0, completion_tokens: 0, cost: 0, calls: 0 };
  let reminded = false;
  while (usage.calls < 12) {
    const response = await fetch(
      local
        ? "http://127.0.0.1:11434/api/chat"
        : "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        redirect: "error",
        signal,
        headers: local
          ? { "content-type": "application/json" }
          : await openRouterHeaders(),
        body: JSON.stringify({
          model: who.model,
          messages,
          tools: catalog(visit.role).map(
            ({ name, description, inputSchema }) => ({
              type: "function",
              function: { name, description, parameters: inputSchema },
            }),
          ),
          ...(local
            ? { stream: false }
            : {
                max_tokens: 8000,
                ...(who.effort ? { reasoning: { effort: who.effort } } : {}),
                provider: {
                  ...(who.route
                    ? { only: [who.route], allow_fallbacks: false }
                    : {}),
                  require_parameters: true,
                },
              }),
        }),
      },
    );
    if (!response.ok)
      throw new RunError(
        local && response.status === 400
          ? "This model cannot use the site's tools. Choose one that supports tools."
          : explain(response.status),
      );
    const json = (await response.json()) as any;
    const message = local ? json.message : json.choices?.[0]?.message;
    if (!message) throw new RunError("The provider sent an empty reply.");
    usage.calls++;
    usage.prompt_tokens +=
      json.usage?.prompt_tokens ?? json.prompt_eval_count ?? 0;
    usage.completion_tokens +=
      json.usage?.completion_tokens ?? json.eval_count ?? 0;
    usage.cost += json.usage?.cost ?? 0;
    messages.push(message);
    for (const call of message.tool_calls ?? []) {
      let input = call.function.arguments;
      if (typeof input === "string")
        try {
          input = JSON.parse(input || "{}");
        } catch {
          // Left as text, which the tool rejects with a readable reason.
        }
      const { output } = use(s, visit, call.function.name, input);
      messages.push({
        role: "tool",
        content: output,
        ...(local
          ? { tool_name: call.function.name }
          : { tool_call_id: call.id }),
      });
    }
    if (message.tool_calls?.length) continue;
    if (visit.posts.length || reminded || !unseen(message.content ?? "")) break;
    // Small models often write the reply as plain text, where nobody sees it.
    reminded = true;
    messages.push({
      role: "user",
      content: lost(visit.role, message.content),
    });
  }
  return usage;
}
export const take: Taker = async (s, t, site) => {
  const { who } = t;
  if (who.provider === "practice") return practice(s, t);
  if (!isCli(who.provider)) return chat(s, t);
  const path = locate(who.provider, cliPath(s, who.provider));
  if (!path) throw new RunError("The installed app was not found.");
  const url = (await site()) + "/mcp";
  const go = (opening: string) =>
    runTurn(who, path, {
      ...{ system: t.system, opening },
      ...{ url, token: t.token, signal: t.signal },
    });
  const { text, usage } = await go(t.opening);
  if (!t.visit.calls.length)
    throw new RunError("The installed app did not use the site's tools.");
  if (t.visit.posts.length || !unseen(text)) return usage;
  const second = await go(t.opening + "\n\n" + lost(t.visit.role, text));
  const sum = (key: "prompt_tokens" | "completion_tokens") =>
    (usage[key] ?? 0) + (second.usage[key] ?? 0);
  return {
    prompt_tokens: sum("prompt_tokens"),
    completion_tokens: sum("completion_tokens"),
  };
};

export function turns(
  s: Store,
  active: Map<string, AbortController>,
  site: Site,
  taker: Taker = take,
) {
  const visits = new Map<string, Visit>();
  const again = new Map<string, [Reason, Role]>();
  function start(q: string, id: string, reason: Reason, role: Role = "member") {
    const question = s.live(q);
    const who = s.one("SELECT * FROM profiles WHERE id=?", id) as
      Profile | undefined;
    check(who?.model && validModel(who), 400);
    const version = s.one(
      "SELECT max(version) v FROM revisions WHERE q=?",
      q,
    ).v;
    check(version);
    const busy = s.one(
      "SELECT key FROM runs WHERE q=? AND purpose='turn' AND state='running' AND json_extract(spec,'$.persona.id')=?",
      q,
      id,
    );
    if (busy) {
      // It may have read the thread already, so give it another turn after this.
      again.set(q + id, [reason, role]);
      return;
    }
    check(active.size < 6, 429);
    const key = randomUUID();
    const spec: RequestSpec = {
      ...{ version, key, purpose: "turn", persona: who, role },
      ...{ provider: who.provider, model: who.model, route: who.route },
    };
    s.run(
      "INSERT INTO runs(key,q,version,purpose,spec,state) VALUES(?,?,?,'turn',?,'running')",
      key,
      q,
      version,
      JSON.stringify(spec),
    );
    const control = new AbortController();
    active.set(key, control);
    const signal = AbortSignal.any([
      control.signal,
      AbortSignal.timeout(5 * 60_000),
    ]);
    const token = randomBytes(24).toString("hex");
    const visit: Visit = { q, who, role, run: key, calls: [], posts: [] };
    visits.set(token, visit);
    const system = (role === "moderator" ? moderator : member)(s, who.card);
    const opening = `You are ${who.name}. You were called to the question "${question.title}". ${reasons[reason]} Start with read_thread. Reply with ${posting[role]}: nothing else you write is seen.`;
    const finish = (state: string, usage: unknown, error: string | null) => {
      if (!s.db.isOpen) return;
      const { calls, posts } = visit;
      s.run(
        "UPDATE runs SET state=?,error=?,usage=?,result=?,finished=CURRENT_TIMESTAMP WHERE key=? AND state='running'",
        state,
        error,
        usage ? JSON.stringify(usage) : null,
        JSON.stringify({ system, opening, calls, posts }),
        key,
      );
    };
    void taker(s, { system, opening, who, visit, token, signal }, site)
      .then((usage) => {
        signal.throwIfAborted();
        finish("done", usage, null);
      })
      .catch((e) =>
        control.signal.aborted
          ? finish("cancelled", null, null)
          : finish(
              "failed",
              null,
              signal.aborted ? "No reply within five minutes." : failure(e),
            ),
      )
      .finally(() => {
        visits.delete(token);
        active.delete(key);
        const next = again.get(q + id);
        again.delete(q + id);
        if (next && s.db.isOpen && !control.signal.aborted)
          try {
            start(q, id, ...next);
          } catch {
            // The question or voice was deleted meanwhile.
          }
      });
  }
  return {
    start,
    /** A token works for one voice, on one question, during one turn. */
    serve(token: string, message: unknown) {
      const visit = visits.get(token);
      check(visit, 403);
      return mcp(s, visit, message);
    },
  };
}
