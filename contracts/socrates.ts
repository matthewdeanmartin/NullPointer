import type { Thread } from "./index.ts";

/**
 * Who answers in the demo and in test mode. It is a short script, not a model, and never
 * answers: every reply is a question that helps the author find their own.
 */
export type Move =
  | { tool: "post_comment"; text: string; answer?: string }
  | { tool: "post_answer"; text: string }
  | { tool: "edit_post"; id: string; text: string }
  | { tool: "vote_up" };

/** The last value says to look only at the title. */
const openings: [RegExp, string, boolean?][] = [
  [
    /\b(slow|slower|performance|takes too long|latency|hangs?)\b/i,
    "Where does the time go when you measure it, and what number would be fast enough?",
  ],
  [
    /\b(error|exception|traceback|failed|fails|crash\w*|undefined|not found|denied)\b/i,
    "What was the last change before this first appeared, and does it go away if you undo only that?",
  ],
  [
    /\b(vs\.?|versus|better|should i|which|or)\b/i,
    "If both options worked equally well on the first day, what would make you regret each of them a year from now?",
    true,
  ],
  [
    /^\s*why\b/i,
    "What did you expect to happen instead, and what is that expectation based on?",
    true,
  ],
  [
    /^\s*how\b/i,
    "What have you tried so far, and at which step did the result stop matching what you expected?",
    true,
  ],
];
const further = [
  "What would have to be true for that to be wrong?",
  "Which part of that have you seen for yourself, and which part are you assuming?",
  "What is the smallest version of this that still shows the problem?",
  "If you could learn only one more fact about this, which one would settle it?",
];
/** A short piece of the author's own words to ask about. */
export function quote(text: string) {
  const plain = text
    .slice(0, 5000)
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/@socrates\b[,:]?/gi, " ")
    .replace(/[*_`#>"“”]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const sentence = plain.replace(/(?<=[.!?])\s.*$/, "").replace(/[.!?]+$/, "");
  return sentence.length > 90
    ? sentence.slice(0, 90).replace(/\s+\S*$/, "") + "…"
    : sentence;
}
export function consider(
  q: Thread,
  me: string,
  reason: string,
  parent: string | null,
): Move {
  const live = q.posts.filter((p) => !p.deleted);
  const mine = live.filter((p) => p.bot === me);
  const answer = mine.find((p) => p.type === "answer");
  if (reason === "failed") {
    const last = q.outcomes[0];
    const target = mine.find((p) => p.id === last?.answer);
    const note = quote(last?.note || last?.environment || "");
    if (target)
      return {
        tool: "edit_post",
        id: target.id,
        text:
          (note
            ? `You tried it and saw this: "${note}".`
            : "You tried it and it did not hold up.") +
          " What does that rule out, and what is left?",
      };
  }
  const said = live
    .filter((p) => !p.bot && p.type === "comment" && p.parent === parent)
    .at(-1);
  const words = quote(said?.body ?? "");
  const comment = (text: string): Move => ({
    ...{ tool: "post_comment", text },
    ...(parent ? { answer: parent } : {}),
  });
  if (/\b(why do you|do you (ever|only|always)|are you (a|an)\b)/i.test(words))
    return comment(
      "Would a direct answer have told you whether your own idea was right?",
    );
  // A script cannot judge a question, so details of some length pass.
  if (reason === "check" && q.body.trim().length >= 80)
    return { tool: "vote_up" };
  if (reason === "check")
    return comment(
      "If a stranger read only this, would they know what you tried, what happened and what you expected instead?",
    );
  if (!mine.length) {
    const about = [q.title, q.body, words].join(" ");
    return comment(
      openings.find(([when, , titled]) =>
        when.test(titled ? q.title : about),
      )?.[1] ?? "What would a good answer let you do that you cannot do now?",
    );
  }
  if (parent || !words) return comment(further[mine.length % further.length]!);
  if (!mine.some((p) => p.body.startsWith("You wrote")))
    return comment(
      `You wrote "${words}". How could you check that on its own, changing nothing else?`,
    );
  if (!answer)
    return {
      tool: "post_answer",
      text: `What if you already have most of it?\n\n- You asked: *${quote(q.title)}*\n- You have since found: *${words}*\n\nIf a colleague asked you this tomorrow, what would you tell them to try first, and would you post that here as your own answer?`,
    };
  return comment(further[mine.length % further.length]!);
}
