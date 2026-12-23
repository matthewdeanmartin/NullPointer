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
4. Stop. Only what you post with the tools can be seen. End with the word done.`;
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
3. Suggest an edit, post one comment, do both, or do nothing.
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
export const judge = (s: Store, card = "") =>
  join(prompts(s).judge, voice(card), format);
