import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  hostFor,
  isCli,
  type Profile,
  type RequestSpec,
  type Role,
} from "../contracts/index.ts";
import { locate, RunError, runTurn } from "./cli.ts";
import { closer, grader, member, moderator, reviewer } from "./prompts.ts";
import { keywords } from "../contracts/query.ts";
import {
  cliPath,
  explain,
  failure,
  openRouterHeaders,
  validModel,
} from "./provider.ts";
import { check, type Store } from "./store.ts";
import { catalog, mcp, use, type Visit } from "./tools.ts";

export type Reason =
  | "asked"
  | "named"
  | "reply"
  | "failed"
  | "check"
  | "recall"
  | "peer"
  | "close";
/** How this turn differs from an ordinary one. Kept with the run. */
export type Extra = Pick<RequestSpec, "blind" | "attempt" | "boost">;
const reasons: Record<Reason, string> = {
  asked: "The asker would like you to take a look.",
  named: "The asker named you in a comment.",
  reply: "The asker replied to you.",
  failed: "The asker tried your answer and it did not fully work.",
  check: "The asker would like their question checked before anyone answers.",
  recall: "The asker tried to answer this solved question from memory.",
  peer: "Please grade answers by other members.",
  close: "Please vote on whether this question should be open.",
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
  moderator: "vote_up, suggest_edit or post_comment",
  grader: "grade",
  reviewer: "review_answer",
  closer: "vote_close or vote_open",
};
/** A vote is as good as a post: the turn did something the asker can see. */
const acted = (v: Visit) =>
  v.posts.length > 0 || v.voted || v.graded || v.decided;
const lost = (role: Role, text: string) =>
  `You were here a moment ago and wrote the text below without posting it, so nobody saw it. If it still helps, use ${posting[role]}. If you meant to stay silent, reply done.\n\n${text}`;
async function practice(s: Store, { visit, signal }: Turn) {
  const read = (name: string, input = {}) => {
    const { output, failed } = use(s, visit, name, input);
    if (failed) throw new RunError(output);
    return JSON.parse(output);
  };
  await delay(300, undefined, { signal });
  const q = read("read_thread");
  const vague =
    !q.details.trim() &&
    (q.type === "debugging" ||
      /slow|not working|broken|fails|error/i.test(q.title));
  if (visit.role === "grader") {
    // Counts shared words. It shows how grading works and proves nothing.
    const best =
      q.answers.find((a: any) => a.tried[0]?.result === "worked")?.text ?? "";
    const wanted = keywords(best);
    const found = new Set(keywords(visit.attempt ?? "", 200));
    const hits = wanted.filter((w) => found.has(w)).length;
    read("grade", {
      score: Math.round((10 * hits) / Math.max(1, wanted.length)),
      feedback: `**Practice grade.** Your attempt shares ${hits} of ${wanted.length} key words with the answer that worked. Connect a real model for a real grade.`,
    });
    return { cost: 0 };
  }
  if (visit.role === "reviewer") {
    for (const answer of visit.review ?? [])
      read("review_answer", {
        ...{ answer, correct: 3, responsive: 3, explained: 2, usable: 2 },
        ...{ honest: 3, why: "Practice review. It gives everyone this grade." },
      });
    return { cost: 0 };
  }
  if (visit.role === "closer") {
    if (vague)
      read("vote_close", {
        reason: "details",
        why: "Say what exactly is slow or failing, with the error or a timing.",
      });
    else read("vote_open", { why: "Practice vote. It can be answered." });
    return { cost: 0 };
  }
  const replied = q.comments.at(-1)?.by === "the asker";
  if (visit.role === "moderator") {
    if (vague && !replied)
      read("post_comment", {
        text: "One thing would get you a better answer: what exactly is slow or failing, and what did you expect? The error text or a timing is enough.",
      });
    else if (!replied || q.details.includes(q.comments.at(-1).text))
      read("vote_up");
    else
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
        (visit.stuck
          ? `It saw ${q.answers.length} earlier answers before trying for the bounty. `
          : "") +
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
    const json = await response.json();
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
    if (acted(visit) || reminded || !unseen(message.content ?? "")) break;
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
  if (acted(t.visit) || !unseen(text)) return usage;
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
  const again = new Map<string, [Reason, Role, Extra]>();
  /** Reviews and votes give way to turns the author asked for. */
  const later: [q: string, id: string, reason: Reason, role: Role][] = [];
  const spare = 3;
  /** Questions with an answer that is new since reviewers last looked. */
  const fresh = new Set<string>();
  /** Notes in the timeline, once, that voices stopped here. */
  function halted(q: string) {
    if (s.timeline(q)[0]?.kind !== "limit")
      s.log(q, "limit", { who: "NullPointer" });
  }
  function drain() {
    while (later.length && active.size < spare)
      try {
        const next = later.shift()!;
        if (s.left() <= 0 || s.stopped(next[0])) halted(next[0]);
        else start(...next);
      } catch {
        // Nothing left to grade, or the question or voice is gone.
      }
  }
  function background(q: string, ids: string[], reason: Reason, role: Role) {
    for (const id of ids)
      if (
        s.one("SELECT 1 FROM profiles WHERE id=? AND model<>''", id) &&
        !later.some((l) => l[0] === q && l[1] === id && l[3] === role)
      )
        later.push([q, id, reason, role]);
    drain();
  }
  /**
   * Other voices grade the answers here. This never starts from a review, only
   * from the author or from an answer the author asked for, so it cannot loop.
   */
  function peers(q: string, alone = false) {
    const { voices, apps } = s.peer();
    const ids = voices.filter(
      (id) =>
        s.ungraded(q, id).length &&
        // Nobody pressed a button, so a vendor's own app needs permission.
        (!alone ||
          apps ||
          !isCli(
            s.one("SELECT provider FROM profiles WHERE id=?", id)?.["provider"],
          )),
    );
    background(q, ids, "peer", "reviewer");
    return ids.length;
  }
  function closers(q: string) {
    const { on, voices } = s.closing();
    if (on && !s.live(q).closed_final) background(q, voices, "close", "closer");
  }
  /** A configured voice, with another model for one turn if asked. */
  function voice(id: string, boost?: Extra["boost"]) {
    const saved = s.one("SELECT * FROM profiles WHERE id=?", id) as
      Profile | undefined;
    check(saved?.model, 400);
    const who = { ...saved, ...boost };
    // The usual host belongs to the usual model.
    if (who.provider === "openrouter" && saved.route === hostFor(saved.model))
      who.route = hostFor(who.model);
    check(validModel(who), 400);
    return who;
  }
  /** Several voices at once, each without seeing the others. All or none. */
  function panel(q: string, ids: string[]) {
    for (const id of ids) voice(id);
    check(active.size + ids.length <= 6, 429);
    for (const id of ids) start(q, id, "asked", "member", { blind: true });
  }
  function start(
    q: string,
    id: string,
    reason: Reason,
    role: Role = "member",
    extra: Extra = {},
  ) {
    const question = s.live(q);
    // Whoever asks, and whatever went wrong elsewhere, it ends here.
    if (s.stopped(q)) {
      halted(q);
      check(false, 429);
    }
    // Voices can still talk about a closed question, but not answer it.
    check(!question.closed || role !== "member" || reason !== "asked");
    const review = role === "reviewer" ? s.ungraded(q, id) : undefined;
    check(!review || review.length);
    const who = voice(id, extra.boost);
    const version = s.row(
      "SELECT max(version) v FROM revisions WHERE q=?",
      q,
    ).v;
    check(version);
    // Grading or voting does not hold up a conversation with the same voice.
    const lane = role === "reviewer" || role === "closer" ? role : "";
    const busy = s.one(
      "SELECT key FROM runs WHERE q=? AND purpose='turn' AND state='running' AND json_extract(spec,'$.persona.id')=? AND CASE WHEN json_extract(spec,'$.role') IN ('reviewer','closer') THEN json_extract(spec,'$.role') ELSE '' END=?",
      ...[q, id, lane],
    );
    if (busy) {
      // It may have read the thread already, so give it another turn after this.
      again.set(q + id + lane, [reason, role, extra]);
      return;
    }
    check(active.size < 6, 429);
    const key = randomUUID();
    const spec: RequestSpec = {
      ...{ version, key, purpose: "turn", persona: who, role },
      ...extra,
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
    const bounty = s.one(
      "SELECT amount FROM bounties WHERE q=? AND answer IS NULL",
      q,
    )?.amount;
    const visit: Visit = {
      ...{ q, who, role, run: key, calls: [], posts: [] },
      ...{ blind: extra.blind, attempt: extra.attempt, stuck: !!bounty },
      review,
    };
    visits.set(token, visit);
    const system = { member, moderator, grader, reviewer, closer }[role](
      s,
      who.card,
    );
    const opening = `You are ${who.name}. You were called to the question "${question.title}". ${reasons[reason]}${extra.blind ? " Several members are answering separately. You cannot see their answers, so give your own best one." : ""}${bounty && role === "member" ? ` The question is stuck, so there is a bounty of ${bounty} reputation on it. The thread shows every answer that was tried or closed, with earlier versions. Work out why each one failed, and do not offer the same idea again.` : ""}${question.closed && role === "member" ? " The question is closed, so it takes comments but no answers." : ""}${review ? ` Grade these answers: ${review.join(", ")}.` : ""} Start with read_thread. Reply with ${posting[role]}: nothing else you write is seen.${extra.attempt ? "\n\nTheir attempt:\n\n" + extra.attempt : ""}`;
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
        // It passed before, but this check found something, so the vote goes.
        if (reason === "check" && visit.posts.length && !visit.voted)
          if (
            s.db.isOpen &&
            s.run("DELETE FROM upvotes WHERE q=? AND bot=?", q, id).changes
          )
            s.log(q, "withdrawn", { who: who.name });
        finish("done", usage, null);
      })
      .catch((e: unknown) =>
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
        const next = again.get(q + id + lane);
        again.delete(q + id + lane);
        if (next && s.db.isOpen && !control.signal.aborted)
          try {
            start(q, id, ...next);
          } catch {
            // The question or voice was deleted meanwhile.
          }
        if (!s.db.isOpen) return;
        if (role === "member") {
          const answered = visit.posts.some((p) =>
            s.one("SELECT 1 FROM posts WHERE id=? AND type='answer'", p),
          );
          if (answered && !control.signal.aborted) fresh.add(q);
          // Wait for everyone who is still answering, then grade once.
          const waiting = s.one(
            "SELECT 1 FROM runs WHERE q=? AND purpose='turn' AND state='running' AND json_extract(spec,'$.role')='member'",
            q,
          );
          if (!waiting && fresh.delete(q) && s.peer().mode === "auto")
            peers(q, true);
        }
        drain();
      });
  }
  return {
    start,
    panel,
    peers,
    closers,
    /** A token works for one voice, on one question, during one turn. */
    serve(token: string, message: unknown) {
      const visit = visits.get(token);
      check(visit, 403);
      return mcp(s, visit, message);
    },
  };
}
