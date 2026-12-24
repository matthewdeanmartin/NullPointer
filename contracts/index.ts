import { z } from "zod";
import { extras, journey, type Journey } from "./journey.ts";
import type { CliName } from "./clis.ts";
import { person, type Person } from "./person.ts";
import { answeringSchema, portrait, type Portrait } from "./roles.ts";
import {
  closingSettings,
  limitSettings,
  peerSettings,
  type ClosingSettings,
  type LimitSettings,
  type PeerSettings,
  type QuestionReason,
  type Scores,
} from "./review.ts";
export { clis, isCli, type CliName } from "./clis.ts";
export const kinds = ["general", "debugging", "concept", "comparison"] as const;
export const filters = [
  "all",
  "draft",
  "submitted",
  "revise",
  "unanswered",
  "bookmarked",
  "verified",
  "published",
  "watched",
] as const;
const label = z.string().trim().min(1).max(80);
export const tagName = label.toLowerCase().regex(/^[\p{L}\p{N}.+#_-]+$/u);
export const tags = z
  .array(tagName)
  .max(20)
  .transform((t) => [...new Set(t)]);
export const draft = z.strictObject({
  pointer: z.string().trim().max(80),
  title: z.string().max(400),
  body: z.string().max(80000),
  kind: z.enum(kinds),
  tags,
});
export type Draft = z.infer<typeof draft>;
export const blank: Draft = {
  pointer: "",
  title: "",
  body: "",
  kind: "general",
  tags: [],
};
export const version = z.int().nonnegative();
export const id = z.uuid();
export const body = z.string().trim().min(1).max(80000);
export const providers = [
  "practice",
  "openrouter",
  "ollama",
  "claude",
  "codex",
] as const;
export type Provider = (typeof providers)[number];
/** An installed vendor app. Deliberately holds no account details. */
export interface Cli {
  id: CliName;
  found: boolean;
  path?: string;
  version?: string;
  auth: "ready" | "signed-out" | "unknown";
  method?: string;
  instructions?: string;
}
export const promptNames = [
  "boundaries",
  "review",
  "answer",
  "moderator",
  "judge",
  "peer",
  "closer",
] as const;
/**
 * A member answers. A moderator only helps the author improve the question.
 * A grader scores what the author remembers of a solved one. A reviewer grades
 * other voices' answers, and a closer votes on whether a question stays open.
 */
export const sites = ["main", "meta"] as const;
export type Site = (typeof sites)[number];
export type Role = "member" | "moderator" | "grader" | "reviewer" | "closer";
/** Why an answer was closed, in the order the page offers them. */
export const closeReasons = [
  "wrong",
  "offtopic",
  "invented",
  "unclear",
  "opinion",
  "duplicate",
  "outdated",
] as const;
export type CloseReason = (typeof closeReasons)[number];
export type PromptName = (typeof promptNames)[number];
/** Must match between page and server. Raise it with each change to the API. */
export const apiVersion = 18;
export const efforts = ["", "low", "medium", "high"] as const;
const path = z.string().trim().max(1000);
const names = z.array(tagName).max(500);
export const settings = z.strictObject({
  autodetect: z.boolean().optional(),
  about: z.string().trim().max(4000).optional(),
  person: person.optional(),
  /** Voices that all get a turn when the author posts and asks. */
  answering: answeringSchema.optional(),
  portrait: portrait.optional(),
  /** Socrates, a script, plays every voice. Nothing is sent anywhere. */
  testing: z.boolean().optional(),
  moderation: z
    .strictObject({ voice: z.string().max(60), auto: z.boolean() })
    .optional(),
  peer: peerSettings.optional(),
  closing: closingSettings.optional(),
  limits: limitSettings.optional(),
  metaSource: z.boolean().optional(),
  journey: journey.optional(),
  /** The hat the author wears during RoHATSu. */
  hat: z.string().max(60).optional(),
  /** Show rising GitHub repositories for the author's tags. */
  rising: z.boolean().optional(),
  /** Tags to point out in the list, and tags to leave out of it. */
  following: z.strictObject({ watched: names, ignored: names }).optional(),
  paths: z.strictObject({ claude: path, codex: path }).partial().optional(),
  prompts: z
    .partialRecord(z.enum(promptNames), z.string().trim().max(6000))
    .optional(),
});
export interface Following {
  watched: string[];
  ignored: string[];
}
export interface Settings {
  autodetect: boolean;
  paths: Record<CliName, string>;
  prompts: Record<PromptName, string>;
  defaults: Record<PromptName, string>;
  about: string;
  person: Person;
  answering: string[];
  portrait: Portrait;
  testing: boolean;
  /** An empty voice means nobody. */
  moderation: { voice: string; auto: boolean };
  peer: PeerSettings;
  closing: ClosingSettings;
  limits: LimitSettings;
  /** Voices in Meta may read NullPointer's source. Missing without a clone. */
  metaSource?: boolean;
  journey: Journey;
  hat: string;
  rising: boolean;
  following: Following;
}
export const defaultModel = "openai/gpt-6-luna";
/** First-party hosts. Other authors' models run on many hosts, so none is assumed. */
export const hostFor = (model: string) =>
  ["openai", "anthropic"].find((v) => model.startsWith(v + "/")) ?? "";
export const profileId = z.union([id, z.enum(providers)]);
export const profile = z.strictObject({
  id: profileId,
  name: label,
  provider: z.enum(providers),
  model: z.string().trim().max(160),
  route: z.string().trim().max(100),
  card: z.string().trim().max(6000),
  effort: z.enum(efforts).default(""),
});
export type Profile = z.infer<typeof profile>;
export const simulator: Profile = {
  id: "practice",
  provider: "practice",
  name: "Socrates",
  model: "Test script",
  route: "",
  card: "",
  effort: "",
};
export const request = z.strictObject({
  version,
  key: id,
  // review and answer only appear in history from before voices had turns.
  purpose: z.enum(["turn", "judge", "review", "answer"]),
  provider: z.enum(providers),
  model: z.string().trim().min(1).max(160),
  persona: profile.optional(),
  route: z.string().max(100),
  role: z
    .enum(["member", "moderator", "grader", "reviewer", "closer"])
    .optional(),
  /** It answers without seeing the other answers. */
  blind: z.boolean().optional(),
  /** What the author remembered, for a grader. */
  attempt: z.string().optional(),
  /** A model and effort for this turn only. */
  boost: z
    .strictObject({
      model: z.string().trim().min(1).max(160),
      effort: z.enum(efforts),
    })
    .optional(),
  candidates: z.array(id).min(2).max(5).optional(),
});
export type RequestSpec = z.infer<typeof request>;
/** A browser on another computer that was let in. */
export interface Device {
  id: string;
  name: string;
  created: string;
  used: string | null;
}
/** What came of one small real turn. */
export interface Trial {
  ok: boolean;
  seconds: number;
  /** What the voice wrote. */
  said?: string;
  error?: string;
}
/** How other computers reach this one. */
export interface Hub {
  url: string;
  /** Where it listens now. Empty while it does not. */
  address: string;
  problem: string;
  /** It answers when others look for its name, so nothing else is needed. */
  announced: boolean;
  /** Of the authority that the other computers have to trust. */
  trust?: { sha256: string; sha1: string };
}
export const evaluation = z.strictObject({
  choice: z.int().nonnegative(),
  rationale: body,
  scores: z.array(z.number().min(0).max(10)).max(5),
});
export const publicCopy = z.strictObject({
  title: label.or(z.string().trim().min(1).max(400)),
  body: z.string().max(80000),
  tags,
  answers: z.array(body),
});
export type Copy = z.infer<typeof publicCopy>;
export const publication = z.strictObject({
  copies: z.record(id, publicCopy),
  extras: extras.optional(),
  source: z.string(),
  withdraw: z.boolean(),
  base: z
    .string()
    .regex(/^https:\/\/[a-zA-Z0-9-]+\.github\.io\/[a-zA-Z0-9_-]+\/$/),

  approval: z.string().optional(),
});
export type Publication = z.infer<typeof publication>;
export const imageTypes = ["image/png", "image/jpeg", "image/webp"] as const;
/** Link text in Markdown, which may hold a pair of brackets, as in a[0]. */
const inBrackets = String.raw`\[((?:[^[\]\\]|\\.|\[[^[\]]*\])*)\]`;
/** Images that are kept here. Global, so only for replace and match. */
export const keptImages = new RegExp(
  "!" + inBrackets + String.raw`\(\/images\/[^)]*\)`,
  "g",
);
const keptLinks = new RegExp(inBrackets + String.raw`\(\/q\/[^)]*\)`, "g");
/** Images never leave this computer. Models and public pages get the description. */
export const withoutImages = (text: string) =>
  text
    .replace(
      keptImages,
      (_, alt: string) =>
        "[Image not included" + (alt.trim() ? ": " + alt.trim() : "") + "]",
    )
    // Whatever odd text stood before it, the address does not go along.
    .replace(/\]\(\/images\/[^)]*\)/g, "]");
/** Links between questions only lead somewhere inside this NullPointer. */
export const forPublic = (text: string) =>
  withoutImages(text)
    .replace(keptLinks, "$1")
    .replace(/\]\(\/q\/[^)]*\)/g, "]");
/** A past question that may already answer the one being written. */
export interface Similar {
  id: string;
  title: string;
  pointer: string;
  count: number;
  /** How many answers are accepted. */
  accepted: number;
  verified: number;
  hit?: string;
}
/**
 * Runs on every keystroke. The lookbehinds let each long word be tried once and
 * not from each of its letters, which took seconds on pasted base64.
 */
export function redact(s: string) {
  return s.replace(
    /(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{8,}|(?<![\w.+-])[\w.+-]+@[\w.-]+\.\w+|(?:password|secret|token|api[_-]?key|authorization)\s*[:=].*|(?:[a-z]:\\|\/(?:home|Users|etc|var)\/)\S+|(?<![\w.-])[\w.-]+\.(?:internal|local|corp)\b|\b(?:10|127|192\.168)(?:\.\d{1,3}){2,3}\b|-----BEGIN .*PRIVATE KEY-----[\s\S]*/gi,
    "[redacted]",
  );
}
export interface Summary extends Draft {
  id: string;
  version: number;
  updated: string;
  bookmark: number;
  accepted: number;
  status: string;
  verified: number;
  /** Meta holds questions about NullPointer itself. */
  site: Site;
  published: number;
  count: number;
  /** The author's own vote. */
  vote: number;
  /** That vote and one from each voice whose check it passed. */
  score: number;
  created: string;
  viewed: string | null;
  deleted: string | null;
  /** The main question, when this one repeats it. */
  duplicate: string | null;
  /** How many other questions repeat this one. */
  repeats: number;
  closed: QuestionReason | null;
  closed_note: string;
  /** The author decided, so voices cannot change it. */
  closed_final: number;
  /** Voices closed it and then voted to open it again. */
  redeemed: number;
  hit?: string;
}
export interface Post {
  id: string;
  parent: string | null;
  type: "answer" | "comment";
  author: string;
  version: number;
  body: string;
  created: string;
  run: string | null;
  /** The voice that wrote it. Empty for the author. */
  bot: string | null;
  history: string[];
  /** On a comment, 1 means the author has read it. */
  vote: number;
  deleted: string | null;
  /** The author can accept more than one answer. */
  accepted: number;
  closed: CloseReason | null;
  closed_note: string;
}
export interface Run extends RequestSpec {
  state: string;
  created: string;
  usage: string | null;
  result: string | null;
  error: string | null;
}
/** Only the parts of the question it would change. */
export interface Suggestion {
  id: string;
  author: string;
  why: string;
  content: Partial<Pick<Draft, "title" | "body" | "tags" | "kind">>;
  created: string;
}
export interface Thread extends Summary {
  /** Voices reached a limit here and wait for the author. */
  stopped?: boolean;
  suggestions: Suggestion[];
  /** Voices that voted for the question. */
  voters: string[];
  /** The last rejected suggestion that would still fit, so it can be undone. */
  rejected?: string;
  posts: Post[];
  revisions: (Draft & { version: number; created: string })[];
  runs: Run[];
  outcomes: {
    answer: string;
    result: string;
    environment: string;
    note: string;
    created: string;
  }[];
  links: { id: string; title: string }[];
  /** The main question, unless it is deleted. */
  main?: { id: string; title: string };
  /** On the current version only. No reason is a vote to keep it open. */
  closeVotes: { author: string; reason: QuestionReason | null; why: string }[];
  /** Grades from other voices for each answer as it is now. */
  peers: {
    answer: string;
    author: string;
    vote: number;
    scores: Scores;
    why: string;
  }[];
  /** Newest first. One without an answer is still open. */
  bounties: { amount: number; answer: string | null; created: string }[];
  /** Newest first. No author means the asker scored it. */
  recalls: {
    attempt: string;
    author: string | null;
    score: number;
    feedback: string;
    created: string;
  }[];
  publication?: { slug: string; base: string; copy: Copy | null };
}
