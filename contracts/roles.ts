import { z } from "zod";
import { isCli } from "./clis.ts";
// Only types from there: it loads this file first.
import type { Profile } from "./index.ts";

/** Everyone in this list gets a turn at once, so it has an end. */
export const maxAnswerers = 12;
export const answeringSchema = z
  .array(z.string().max(60))
  .max(maxAnswerers)
  .transform((v) => [...new Set(v)]);

type Voice = Pick<Profile, "id" | "provider" | "model">;
/**
 * Who checks questions. Without a choice it is someone who answers anyway,
 * and an app on a personal plan only when there is nobody else.
 */
export function moderatorOf<V extends Voice>(
  voices: V[],
  chosen: string,
  answering: string[],
): V | undefined {
  const ready = voices.filter((v) => v.model);
  const members = ready.filter((v) => answering.includes(v.id));
  return (
    ready.find((v) => v.id === chosen) ??
    members.find((v) => !isCli(v.provider)) ??
    members[0] ??
    ready.find((v) => v.provider === "practice")
  );
}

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
