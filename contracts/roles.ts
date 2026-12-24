import { z } from "zod";
// Only types from there: it loads this file first.
import type { Profile } from "./index.ts";

/** Everyone in this list gets a turn at once, so it has an end. */
export const maxAnswerers = 12;
export const answeringSchema = z
  .array(z.string().max(60))
  .max(maxAnswerers)
  .transform((v) => [...new Set(v)]);

/** Who checks questions. Only the author chooses, and nobody is an answer. */
export const moderatorOf = <V extends Pick<Profile, "id" | "model">>(
  voices: V[],
  chosen: string,
) => voices.find((v) => v.model && v.id === chosen);
/** What an app starts with, so ticking a box is enough to use it. */
export const starters: Partial<Record<string, string>> = {
  claude: "sonnet",
  codex: "gpt-6-luna",
};

/** What the author looks like. Without an image it is a pattern. */
export interface Portrait {
  /** Any text. The pattern is drawn from it. */
  seed: string;
  /** Empty, or the address of a picture kept in this NullPointer. */
  image: string;
}
export const portrait = z.strictObject({
  seed: z.string().min(1).max(60),
  image: z
    .string()
    .regex(/^\/images\/[0-9a-f-]{36}$/)
    .or(z.literal("")),
});
/** Pictures are copied once, and only when the author asks. */
export const portraitSources = ["github", "gravatar"] as const;
export type PortraitSource = (typeof portraitSources)[number];
/** The newest reply first. */
export interface Message {
  seq: number;
  q: string;
  id: string;
  body: string;
  author: string;
  /** The voice that wrote it. */
  bot: string | null;
  type: "answer" | "comment";
  created: string;
  title: string;
  site?: "main" | "meta";
  seen: number;
}
