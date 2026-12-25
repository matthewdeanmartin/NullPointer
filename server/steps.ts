import { z } from "zod";
import { tagName, type RequestSpec } from "../contracts/index.ts";
import { questionReasons } from "../contracts/review.ts";
import { RunError } from "./cli.ts";
import { relevant } from "./manual.ts";
import { explain, openRouterHeaders, parseReply } from "./provider.ts";
import type { Store } from "./store.ts";
import { use } from "./tools.ts";
import { tryJs } from "./try.ts";
import type { Turn } from "./turn.ts";

/**
 * How OpenRouter and Ollama models take part. Small models are poor at choosing
 * tools, so this code walks a fixed path and asks one plain thing at a time:
 *
 *   read → decide → write → try → post      (member)
 *   read → judge → vote, or suggest and ask (moderator)
 *   read → score → post, for each answer    (reviewer)
 *   read → score → post                     (grader)
 *   read → vote                             (closer)
 *
 * Claude Code and Codex choose their own tools instead.
 */
export const stepwise = (provider: RequestSpec["provider"]) =>
  provider === "openrouter" || provider === "ollama";

interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}
async function openRouter(body: string, signal: AbortSignal) {
  return fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    redirect: "error",
    signal,
    headers: await openRouterHeaders(),
    body,
  });
}
export async function walk(s: Store, t: Turn, send = openRouter) {
  const { who, visit, signal } = t;
  const local = who.provider === "ollama";
  const usage = { prompt_tokens: 0, completion_tokens: 0, cost: 0, calls: 0 };
  const talk: Message[] = [{ role: "system", content: t.system }];

  async function ask(content: string, json: boolean) {
    talk.push({ role: "user", content });
    const body = JSON.stringify({
      ...{ model: who.model, messages: talk },
      ...(local
        ? { stream: false, ...(json ? { format: "json" } : {}) }
        : {
            max_tokens: 8000,
            ...(json ? { response_format: { type: "json_object" } } : {}),
            ...(who.effort ? { reasoning: { effort: who.effort } } : {}),
            provider: {
              ...(who.route
                ? { only: [who.route], allow_fallbacks: false }
                : {}),
              require_parameters: true,
            },
          }),
    });
    const response = local
      ? await fetch("http://127.0.0.1:11434/api/chat", {
          method: "POST",
          redirect: "error",
          signal,
          headers: { "content-type": "application/json" },
          body,
        })
      : await send(body, signal);
    if (response.status === 404 && !local && who.route)
      throw new RunError(
        "No matching OpenRouter endpoint. Check the model ID and use Find hosts in Settings.",
      );
    if (!response.ok) throw new RunError(explain(response.status));
    const reply = await response.json();
    const message = local ? reply.message : reply.choices?.[0]?.message;
    const text = String(message?.content ?? "").trim();
    usage.calls++;
    usage.prompt_tokens +=
      reply.usage?.prompt_tokens ?? reply.prompt_eval_count ?? 0;
    usage.completion_tokens +=
      reply.usage?.completion_tokens ?? reply.eval_count ?? 0;
    usage.cost += reply.usage?.cost ?? 0;
    t.onUsage?.(usage);
    if (
      (local ? reply.done_reason : reply.choices?.[0]?.finish_reason) ===
      "length"
    )
      throw new RunError(
        "The reply hit the token limit. Try asking for a shorter answer.",
      );
    if (!text) throw new RunError("The provider sent an empty reply.");
    talk.push({ role: "assistant", content: text });
    return text;
  }
  /** Asks for JSON, and once more with the reason if it does not fit. */
  async function choose<T extends z.ZodType>(
    content: string,
    shape: T,
  ): Promise<z.infer<T>> {
    let problem = "";
    for (const question of [content, ""]) {
      const text = await ask(
        question || `That did not fit: ${problem}\nReply with the JSON again.`,
        true,
      );
      try {
        return shape.parse(parseReply(text));
      } catch (e) {
        problem =
          e instanceof z.ZodError ? z.prettifyError(e) : "it was not JSON.";
      }
    }
    throw new RunError("The reply was not in the expected format.");
  }
  /** Goes through the same checks as every other voice. */
  function act(tool: string, input: object = {}) {
    const { output, failed } = use(s, visit, tool, input);
    if (failed) throw new RunError(output);
    return JSON.parse(output);
  }

  const thread = act("read_thread");
  const { site, title } = s.get(visit.q);
  const similar = s
    .similar(title, visit.q, site)
    .filter((q) => s.one("SELECT 1 FROM revisions WHERE q=? LIMIT 1", q.id))
    .slice(0, 3)
    .map((q) => ({
      ...{ id: q.id, title: q.title, answers: q.count },
      verified: !!q.verified,
    }));
  const guide =
    site === "meta" ? relevant(title + " " + thread.details, 4) : [];
  const seen = [
    t.opening,
    "# The thread\n\n" + JSON.stringify(thread, null, 1),
    similar.length &&
      "# Questions asked before that look similar\n\n" +
        JSON.stringify(similar),
    guide.length &&
      "# From the NullPointer guide\n\n" +
        guide.map((g) => g.text).join("\n\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
  visit.calls.push({ tool: "look_around", input: { title }, output: seen });

  const text = z.string().trim();
  switch (visit.role) {
    case "member": {
      const own: string[] = thread.answers
        .filter((a: any) => String(a.by).endsWith("(you)"))
        .map((a: any) => a.id);
      const plan = await choose(
        `${seen}

# Decide

Choose the one thing that helps most now. Reply with JSON only:
{"do": "answer" | "ask" | "comment" | "edit" | "nothing", "on": "id of an answer, or null"}

- answer: write a new answer.
- ask: a missing fact would change the answer, so ask for it.
- comment: reply about one answer, or say something short. Put the answer's id in "on" if it is about one.
- edit: replace your own answer because it was wrong or incomplete. Put its id in "on". ${own.length ? "Yours: " + own.join(", ") + "." : "You have none yet."}
- nothing: you have nothing to add.`,
        z.object({
          do: z.enum(["answer", "ask", "comment", "edit", "nothing"]),
          on: z.string().nullish(),
        }),
      );
      if (plan.do === "nothing") break;
      // A model without an answer of its own means a new one.
      const kind = plan.do === "edit" && !own.length ? "answer" : plan.do;
      const target = own.includes(plan.on ?? "") ? plan.on : own.at(-1);
      let words = await ask(
        {
          answer: "Now write the answer.",
          edit: "Now write the whole corrected answer. It replaces the old one.",
          ask: "Now write the comment that asks. One to three facts, the most important first.",
          comment: "Now write the comment. Keep it short.",
        }[kind] + " Reply with only its Markdown text.",
        false,
      );
      // Shows it what its own example does, once, if the example fails.
      const code = /```(?:js|javascript|mjs)\n([\s\S]*?)```/.exec(words)?.[1];
      if (code && (kind === "answer" || kind === "edit")) {
        const tried = tryJs(code);
        visit.calls.push({
          ...{ tool: "try_js", input: { code } },
          output: JSON.stringify(tried),
        });
        if (tried.error)
          words = await ask(
            `I ran your first js block in a sandbox without a page, network or Node.js. It printed:\n${tried.output || "(nothing)"}\nThen it failed: ${tried.error}\n\nIf that is a mistake, correct the text. If the code needs a page or Node.js, leave it. Reply with only the final Markdown text.`,
            false,
          );
      }
      if (kind === "answer") act("post_answer", { text: words });
      else if (kind === "edit") act("edit_post", { id: target, text: words });
      else {
        const about = thread.answers.find((a: any) => a.id === plan.on)?.id;
        act("post_comment", {
          text: words,
          ...(kind === "comment" && about ? { answer: about } : {}),
        });
      }
      break;
    }
    case "moderator": {
      const view = await choose(
        `${seen}

# Judge the question

Could a knowledgeable stranger answer it well as it is? Reply with JSON only:
{"passes": true or false, "edit": null or {"why": "one sentence", "title": "...", "details": "...", "tags": ["..."]}, "ask": null or "one comment asking for what only the asker knows"}

If it passes, use null for both. In edit, give only the parts you would change, each one complete. Never add facts.`,
        z.object({
          passes: z.boolean(),
          edit: z
            .object({
              why: text.min(1),
              title: text.nullish(),
              details: text.nullish(),
              tags: z.array(z.string()).nullish(),
            })
            .nullish(),
          ask: text.nullish(),
        }),
      );
      if (view.passes) act("vote_up");
      else {
        let problem: unknown;
        if (view.edit) {
          const { why, title, details, tags } = view.edit;
          const fitting = tags?.filter((t) => tagName.safeParse(t).success);
          try {
            act("suggest_edit", {
              why,
              // Small models fill in every field, if only with nothing.
              ...(title ? { title } : {}),
              ...(details ? { details } : {}),
              ...(fitting?.length ? { tags: fitting } : {}),
            });
          } catch (e) {
            problem = e;
          }
        }
        if (view.ask) act("post_comment", { text: view.ask });
        // What it asks is worth more than a complaint about its edit.
        else if (problem) throw problem as Error;
      }
      break;
    }
    case "grader":
      act(
        "grade",
        await choose(
          `${seen}

# Score the attempt

Compare the attempt with the answer that worked. Reply with JSON only:
{"score": 0 to 10, "feedback": "two to four sentences"}`,
          z.object({
            score: z.int().min(0).max(10),
            feedback: text.min(1).max(4000),
          }),
        ),
      );
      break;
    case "reviewer":
      for (const [i, answer] of [...(visit.review ?? [])].entries()) {
        const points = z.int().min(0).max(3);
        const scores = await choose(
          `${i ? "" : seen + "\n\n"}# Grade the answer with the id ${answer}

Reply with JSON only, with a number from 0 to 3 for each point:
{"correct": n, "responsive": n, "explained": n, "usable": n, "honest": n, "why": "one or two sentences"}`,
          z.object({
            ...{ correct: points, responsive: points, explained: points },
            ...{ usable: points, honest: points },
            why: text.min(1).max(500),
          }),
        );
        act("review_answer", { answer, ...scores });
      }
      break;
    case "closer": {
      const vote = await choose(
        `${seen}

# Vote

Should this question be open? Reply with JSON only:
{"open": true or false, "reason": null or one of ${questionReasons.join(", ")}, "main": null or "id of the earlier question, for a duplicate", "why": "one or two sentences"}

When in doubt, it stays open.`,
        z
          .object({
            open: z.boolean(),
            reason: z.enum(questionReasons).nullish(),
            main: z.string().nullish(),
            why: text.min(1).max(500),
          })
          .refine((v) => v.open || v.reason, "Give a reason to close."),
      );
      if (vote.open) act("vote_open", { why: vote.why });
      else
        act("vote_close", {
          ...{ reason: vote.reason, why: vote.why },
          // Elsewhere it is often the word null.
          ...(vote.reason === "duplicate" && vote.main
            ? { main: vote.main }
            : {}),
        });
    }
  }
  return usage;
}
