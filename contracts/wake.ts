import type { Post, Profile } from "./index.ts";

/**
 * Who gets a turn when the author writes a comment. Naming someone wins.
 * Otherwise it is a reply to whoever wrote the answer, or commented last.
 * Only the author's comments come through here, so voices cannot wake each other.
 */
export function wakes(
  text: string,
  parent: string | null,
  posts: Post[],
  profiles: Profile[],
): Profile[] {
  const ready = profiles.filter((p) => p.model);
  const named = ready
    // Longest first, so "@Claude Sonnet" is not read as "@Claude".
    .sort((a, b) => b.name.length - a.name.length)
    .filter((p) => {
      const tag = "@" + p.name.toLowerCase();
      const at = text.toLowerCase().indexOf(tag);
      if (at < 0 || /[\p{L}\p{N}]/u.test(text[at + tag.length] ?? ""))
        return false;
      text = text.slice(0, at) + text.slice(at + tag.length);
      return true;
    });
  if (named.length) return named;
  const live = posts.filter((p) => !p.deleted);
  const last = live
    .filter((p) => p.type === "comment" && p.parent === parent && p.bot)
    .at(-1);
  const answer = parent && live.find((p) => p.id === parent);
  const bot = last?.bot ?? (answer ? answer.bot : undefined);
  return ready.filter((p) => p.id === bot);
}
