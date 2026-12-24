import type { Profile, Similar, Thread } from "../../contracts/index.ts";
import { consider, quote, type Move } from "../../contracts/socrates.ts";

/** The demo's voices are short scripts. None of them is a model. */
const script = (id: string, name: string, card: string): Profile =>
  ({
    ...{ id, name, provider: "practice", model: "Demo script", card },
    ...{ route: "", effort: "" },
  }) as unknown as Profile;
export const cast = [
  script(
    "tomas",
    "Tomas",
    "Gives a plan to work through. One plan for each type of question.",
  ),
  script(
    "ines",
    "Ines",
    "Looks for something you already solved and points at it.",
  ),
  script(
    "socrates",
    "Socrates",
    "Never answers. Asks the question that helps you answer it yourself.",
  ),
];

const plans: Record<Thread["kind"], string[]> = {
  debugging: [
    "Make the smallest example that still goes wrong. Leave out everything it does not need.",
    "Write down what you expected and what you got, with the exact message or number.",
    "Undo the newest change. If that helps, bring it back in halves until you find the part that matters.",
  ],
  comparison: [
    "Name the two or three things that matter most, before you look at the options again.",
    "Try each option for an hour on your real case, not on its tutorial.",
    "Choose the one that is easier to undo if you turn out to be wrong.",
  ],
  concept: [
    "Say it in one sentence of your own, without the technical word.",
    "Find one example where it applies and one that looks similar and does not.",
    "Explain the difference between the two. That is usually the definition.",
  ],
  general: [
    "Write down what a finished result looks like, so you can tell when to stop.",
    "Do the smallest part that you can check on its own.",
    "Look at what surprised you, and decide the next step from that.",
  ],
};
const plan = (q: Thread) =>
  plans[q.kind].map((step, i) => `${i + 1}. ${step}`).join("\n");

/** What a voice does with its turn. Only reads what it is given. */
export function perform(
  who: string,
  q: Thread,
  reason: string,
  parent: string | null,
  find: () => { hit: Similar; text: string } | undefined,
): Move {
  if (who === "socrates" || reason === "check")
    return consider(q, who, reason, parent);
  const live = q.posts.filter((p) => !p.deleted);
  const mine = live.find((p) => p.bot === who && p.type === "answer");
  const said = live
    .filter((p) => !p.bot && p.type === "comment" && p.parent === parent)
    .at(-1);
  const words = quote(said?.body ?? "");
  const comment = (text: string): Move => ({
    ...{ tool: "post_comment", text },
    ...(parent ? { answer: parent } : {}),
  });
  if (reason === "failed" && mine) {
    const note = quote(q.outcomes[0]?.note ?? "");
    return {
      ...{ tool: "edit_post", id: mine.id },
      text: `${mine.body}\n\n**After your test:** ${note ? `you saw "${note}". ` : ""}Start again from the first step that this changes.`,
    };
  }
  if (who === "ines") {
    const found = find();
    if (found && !mine)
      return {
        tool: "post_answer",
        text: `You may have solved this before, in [${found.hit.title}](/q/${found.hit.id}).\n\n> ${found.text}\n\nCheck that your case is the same before you rely on it.`,
      };
    return comment(
      found
        ? "I have nothing newer than the question I linked."
        : "I found nothing like this in your questions so far, so it is worth writing down what works.",
    );
  }
  if (mine)
    return comment(
      words
        ? `Noted: "${words}". Go back to the first step it changes and continue from there.`
        : "The plan above still stands. Which step are you on?",
    );
  return {
    tool: "post_answer",
    text: `**A plan to work through:**\n\n${plan(q)}\n\nPost what you find at each step, even if it is dull.`,
  };
}
