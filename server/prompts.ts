import { createHash } from "node:crypto";
import type { PromptName } from "../contracts/index.ts";
import { defaults } from "../contracts/prompts.ts";
import type { Store } from "./store.ts";

export { defaults };

/** Settings shows these read-only. The app depends on them. */
const procedure = `Each time you are called:
1. Use read_thread.
2. If the question sounds like something that may have come up before, use search_questions. Link a past question as [title](/q/its-id).
3. Do what the thread needs now: ask, answer, reply or edit. Do nothing if you have nothing to add.
4. Stop. Only what you post with the tools can be seen. End with the word done.

The asker gets a Run button on each block fenced as js. It runs plain JavaScript in their browser and shows what console.log prints. It has no page, no network and no Node.js, and stops after 10 seconds. When a small example would settle something, write one that prints its result.`;
const format =
  "Reply with one JSON object and nothing else: no code fence around it and no text before or after. Escape line breaks inside strings as \\n.\n" +
  `{"scores": [one number from 0 to 10 per candidate, in order], "choice": number of the best candidate starting at 1, or 0 for none, "rationale": "two to four sentences"}`;
export function prompts(s: Store): Record<PromptName, string> {
  const saved = Object.fromEntries(
    s
      .all("SELECT key,value FROM settings WHERE key LIKE 'prompt.%'")
      .map((r) => [r.key.slice(7), r.value]),
  );
  return { ...defaults, ...saved };
}
/** Stored with each verdict, so an edited rubric is never mistaken for the default. */
export function rubricVersion(s: Store) {
  const text = prompts(s).judge;
  return text === defaults.judge
    ? "quality-3"
    : "custom-" + createHash("sha256").update(text).digest("hex").slice(0, 8);
}
const join = (...parts: string[]) => parts.filter(Boolean).join("\n\n");
const voice = (card: string) =>
  card &&
  "Your character (voice and expertise only, the rules above still apply):\n" +
    card;
/** Everything a voice is told before a turn. */
export function member(s: Store, card = "") {
  const p = prompts(s);
  return join(
    p.boundaries,
    "# When to ask first\n\n" + p.review,
    "# Answers\n\n" + p.answer,
    voice(card),
    "# Each turn\n\n" + procedure,
  );
}
const moderating = `Each time you are called:
1. Use read_thread.
2. Use search_questions once with the main words, to find a repeat.
3. If the question passes, use vote_up. If it does not, suggest an edit, post one comment, or do both.
4. Stop. Only what you post with the tools can be seen. End with the word done.
In suggest_edit, give only the parts you would change, each one complete. Link a past question as [title](/q/its-id). Keep every line that starts with [Image not included where it belongs.`;
/** What the same voice is told when it moderates. */
export function moderator(s: Store, card = "") {
  const p = prompts(s);
  return join(
    p.boundaries,
    "# Moderating\n\n" + p.moderator,
    voice(card),
    "# Each turn\n\n" + moderating,
  );
}
const grading = `The asker solved this question some time ago. Now they answered it again from memory, to see what stuck. Their attempt is in the message that called you.

1. Use read_thread. The answer that worked is the one to compare with. Results the asker recorded count for more than anyone's opinion.
2. Use grade once. Score what they understood, not the wording: 0 nothing right, 5 the right idea with an important gap, 8 would solve the problem again, 10 complete. Exact syntax they could look up costs little. A wrong step that would fail costs a lot.
3. In the feedback, say in two to four sentences what they had right, what was missing or wrong, and the one thing to remember. Speak to them as "you".
4. Stop. Do not comment or answer. End with the word done.`;
/** What a voice is told when it scores an attempt from memory. */
export const grader = (s: Store, card = "") =>
  join(prompts(s).boundaries, "# Grading\n\n" + grading, voice(card));
const reviewing = `Each time you are called:
1. Use read_thread. Names are hidden.
2. Use review_answer once for each answer you were asked to grade. The site works out the vote from your scores.
3. Stop. Do not reply to anyone. End with the word done.`;
const voting = `Each time you are called:
1. Use read_thread.
2. Use search_questions once with the main words, to look for a duplicate.
3. Use vote_close or vote_open, once.
4. Stop. End with the word done.`;
/** What a voice is told when it grades other voices' answers. */
export const reviewer = (s: Store, card = "") =>
  join(
    prompts(s).boundaries,
    "# Grading answers\n\n" + prompts(s).peer,
    voice(card),
    "# Each turn\n\n" + reviewing,
  );
/** What a voice is told when it votes on a question. */
export const closer = (s: Store, card = "") =>
  join(
    prompts(s).boundaries,
    "# Voting\n\n" + prompts(s).closer,
    voice(card),
    "# Each turn\n\n" + voting,
  );
export const judge = (s: Store, card = "") =>
  join(prompts(s).judge, voice(card), format);
