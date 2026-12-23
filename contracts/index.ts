import { z } from "zod";
import { person, type Person } from "./person.ts";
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
export const clis = ["claude", "codex"] as const;
export type CliName = (typeof clis)[number];
export const isCli = (p: string): p is CliName =>
  (clis as readonly string[]).includes(p);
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
] as const;
/** A member answers. A moderator only helps the author improve the question. */
export type Role = "member" | "moderator";
export type PromptName = (typeof promptNames)[number];
/** Must match between page and server. Raise it with each change to the API. */
export const apiVersion = 7;
export const efforts = ["", "low", "medium", "high"] as const;
const path = z.string().trim().max(1000);
export const settings = z.strictObject({
  autodetect: z.boolean().optional(),
  about: z.string().trim().max(4000).optional(),
  person: person.optional(),
  moderation: z
    .strictObject({ voice: z.string().max(60), auto: z.boolean() })
    .optional(),
  paths: z.strictObject({ claude: path, codex: path }).partial().optional(),
  prompts: z
    .partialRecord(z.enum(promptNames), z.string().trim().max(6000))
    .optional(),
});
export interface Settings {
  autodetect: boolean;
  paths: Record<CliName, string>;
  prompts: Record<PromptName, string>;
  defaults: Record<PromptName, string>;
  about: string;
  person: Person;
  /** An empty voice means whichever one is active. */
  moderation: { voice: string; auto: boolean };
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
  name: "Practice",
  model: "Simulator",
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
  role: z.enum(["member", "moderator"]).optional(),
  candidates: z.array(id).min(2).max(5).optional(),
});
export type RequestSpec = z.infer<typeof request>;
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
  source: z.string(),
  withdraw: z.boolean(),
  base: z
    .string()
    .regex(/^https:\/\/[a-zA-Z0-9-]+\.github\.io\/[a-zA-Z0-9_-]+\/$/),

  approval: z.string().optional(),
});
export type Publication = z.infer<typeof publication>;
export const imageTypes = ["image/png", "image/jpeg", "image/webp"] as const;
/** Images never leave this computer. Models and public pages get the description. */
export const withoutImages = (text: string) =>
  text.replace(
    /!\[([^\]]*)\]\(\/images\/[^)]*\)/g,
    (_, alt) =>
      "[Image not included" + (alt.trim() ? ": " + alt.trim() : "") + "]",
  );
/** Links between questions only lead somewhere inside this notebook. */
export const forPublic = (text: string) =>
  withoutImages(text).replace(/\[([^\]]*)\]\(\/q\/[^)]*\)/g, "$1");
/** A past question that may already answer the one being written. */
export interface Similar {
  id: string;
  title: string;
  pointer: string;
  count: number;
  accepted: string | null;
  verified: number;
  hit?: string;
}
export function redact(s: string) {
  return s.replace(
    /(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{8,}|[\w.+-]+@[\w.-]+\.\w+|(?:password|secret|token|api[_-]?key|authorization)\s*[:=].*|(?:[a-z]:\\|\/(?:home|Users|etc|var)\/)\S+|[\w.-]+\.(?:internal|local|corp)\b|\b(?:10|127|192\.168)(?:\.\d{1,3}){2,3}\b|-----BEGIN .*PRIVATE KEY-----[\s\S]*/gi,
    "[redacted]",
  );
}
export interface Summary extends Draft {
  id: string;
  version: number;
  updated: string;
  bookmark: number;
  accepted: string | null;
  status: string;
  verified: number;
  published: number;
  count: number;
  created: string;
  viewed: string | null;
  deleted: string | null;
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
  vote: number;
  deleted: string | null;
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
  suggestions: Suggestion[];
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
  publication?: { slug: string; base: string; copy: Copy | null };
}
