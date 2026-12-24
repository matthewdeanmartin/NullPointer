import { z } from "zod";

/** Who the voices are talking to. The author decides every level. */
export const experiences = ["", "new", "some", "deep"] as const;
export const levels = ["learning", "comfortable", "strong"] as const;
export type Level = (typeof levels)[number];
const short = z.string().trim().max(200);
const count = z.int().nonnegative();
const github = z.strictObject({
  ...{ login: short, url: z.url(), name: short, bio: z.string().max(1000) },
  ...{ since: short, repos: count, stars: count },
  /** Counted over their own repositories, by main language. */
  languages: z.array(z.strictObject({ name: short, repos: count })).max(12),
  projects: z
    .array(
      z.strictObject({
        ...{ name: short, about: z.string().max(300) },
        ...{ language: short, stars: count },
      }),
    )
    .max(6),
  fetched: short,
});
const stackoverflow = z.strictObject({
  ...{ id: count, url: z.url(), name: short, about: z.string().max(3000) },
  ...{ since: short, reputation: count },
  badges: z.strictObject({ gold: count, silver: count, bronze: count }),
  /** Score and number of answers they gave under each tag. */
  tags: z
    .array(z.strictObject({ name: short, score: z.int(), answers: count }))
    .max(12),
  fetched: short,
});
export const sources = ["github", "stackoverflow"] as const;
export type Source = (typeof sources)[number];
export const person = z.strictObject({
  experience: z.enum(experiences),
  skills: z
    .array(
      z.strictObject({
        name: z.string().trim().toLowerCase().min(1).max(60),
        level: z.enum(levels),
      }),
    )
    .max(60),
  github: github.nullable(),
  stackoverflow: stackoverflow.nullable(),
});
export type Person = z.infer<typeof person>;
export type GitHub = z.infer<typeof github>;
export type StackOverflow = z.infer<typeof stackoverflow>;
export const nobody: Person = {
  experience: "",
  skills: [],
  github: null,
  stackoverflow: null,
};

/** Accepts a name, a number or a pasted profile address. */
export function account(source: Source, text: string) {
  const value = text.trim().replace(/^@/, "");
  return source === "github"
    ? /^(?:https?:\/\/(?:www\.)?github\.com\/)?([a-z\d](?:[a-z\d-]{0,38}))\/?$/i.exec(
        value,
      )?.[1]
    : /^(?:(?:https?:\/\/)?(?:www\.)?stackoverflow\.com\/users\/|user:)?(\d{1,10})(?:[/?#].*)?$/i.exec(
        value,
      )?.[1];
}
/**
 * Starting points, not judgments. Scores on answers show that other people
 * found them useful. A pile of repositories shows only that a language is
 * familiar, so GitHub alone never suggests "strong".
 */
export function suggest(
  p: Pick<Person, "github" | "stackoverflow" | "skills">,
) {
  const known = new Set(p.skills.map((s) => s.name));
  const found = new Map<string, Level>();
  for (const { name, score, answers } of p.stackoverflow?.tags ?? [])
    if (score >= 100 && answers >= 10) found.set(name.toLowerCase(), "strong");
    else if (score >= 10) found.set(name.toLowerCase(), "comfortable");
  for (const { name, repos } of p.github?.languages ?? [])
    if (repos >= 3 && !found.has(name.toLowerCase()))
      found.set(name.toLowerCase(), "comfortable");
  return [...found]
    .filter(([name]) => !known.has(name))
    .map(([name, level]) => ({ name, level }));
}
const said = {
  "": undefined,
  new: "new to this kind of work",
  some: "has some experience",
  deep: "very experienced",
};
/** Short enough to go with every thread. */
export function introduce(p: Person) {
  const at = (level: Level) => {
    const names = p.skills.filter((s) => s.level === level).map((s) => s.name);
    return names.length ? names : undefined;
  };
  const about = {
    experience: said[p.experience],
    strong_in: at("strong"),
    comfortable_with: at("comfortable"),
    learning: at("learning"),
  };
  return Object.values(about).some(Boolean) ? about : undefined;
}
