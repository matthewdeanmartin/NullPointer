import { z } from "zod";

/** Why a question can be closed. A duplicate also names the main question. */
export const questionReasons = [
  "duplicate",
  "details",
  "focus",
  "opinion",
  "typo",
] as const;
export type QuestionReason = (typeof questionReasons)[number];

/** What voices grade in each other's answers, from 0 to 3. */
export const criteria = [
  "correct",
  "responsive",
  "explained",
  "usable",
  "honest",
] as const;
export type Scores = Record<(typeof criteria)[number], number>;
/**
 * The vote follows from the scores, so no voice has to have an opinion.
 * Middling answers get none.
 */
export function peerVote(s: Scores) {
  if (!s.correct || !s.responsive || !s.honest) return -1;
  const total = criteria.reduce((n, c) => n + s[c], 0);
  return s.correct === 3 && total >= 12 ? 1 : 0;
}
/** Something is weak enough to be worth a comment. */
export const needsWork = (s: Scores) => criteria.some((c) => s[c] <= 1);

const voices = z
  .array(z.string().max(60))
  .max(5)
  .transform((v) => [...new Set(v)]);
export const peerSettings = z.strictObject({
  /** "asked" waits for the button. "auto" also follows each new answer. */
  mode: z.enum(["off", "asked", "auto"]),
  voices,
  comment: z.boolean(),
  /**
   * Lets Claude and Codex follow new answers by themselves. Off at first,
   * because their terms may expect each turn to come from a person.
   */
  apps: z.boolean().default(false),
});
/** Hard limits on what voices do while the author does nothing. */
export const limitSettings = z.strictObject({
  /** Turns on one question since the author last did something there. */
  perQuestion: z.int().min(6).max(50),
  /** Reviews and close votes in 24 hours, on all questions together. */
  perDay: z.int().min(0).max(500),
});
export type LimitSettings = z.infer<typeof limitSettings>;
export const usualLimits: LimitSettings = { perQuestion: 20, perDay: 50 };
/** Posts by voices on one question in that time. The database enforces it too. */
export const postLimit = 40;
export const closingSettings = z.strictObject({
  on: z.boolean(),
  voices,
  /** Votes needed, or everyone when there are fewer voters. */
  votes: z.int().min(1).max(5),
});
export type PeerSettings = z.infer<typeof peerSettings>;
export type ClosingSettings = z.infer<typeof closingSettings>;
export const noPeers: PeerSettings = {
  ...{ mode: "off", voices: [], comment: false, apps: false },
};
export const noClosing: ClosingSettings = { on: false, voices: [], votes: 3 };
