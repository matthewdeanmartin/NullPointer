import {
  account,
  type GitHub,
  type Source,
  type StackOverflow,
} from "../contracts/person.ts";

export class LookupError extends Error {}
const today = () => new Date().toISOString().slice(0, 10);
/** Anything that is not text or a number is treated as missing. */
const cut = (text: unknown, length: number) =>
  (typeof text === "string" || typeof text === "number" ? String(text) : "")
    .trim()
    .slice(0, length);

async function read(url: string) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: { "user-agent": "nullpointer", accept: "application/json" },
  }).catch(() => {
    throw new LookupError("Could not reach the site. Check your connection.");
  });
  if (response.status === 404) throw new LookupError("No such profile.");
  if (response.status === 403 || response.status === 429)
    throw new LookupError(
      "The site allows only so many lookups. Try again in an hour.",
    );
  const data = await response.json().catch(() => undefined);
  // Stack Exchange reports its limits with status 400.
  if (data?.error_name === "throttle_violation")
    throw new LookupError(
      "The site allows only so many lookups. Try again in an hour.",
    );
  if (!response.ok || !data)
    throw new LookupError("The site did not send a profile.");
  return data;
}
const entities: Record<string, string> = {
  ...{ amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", hellip: "…" },
};
/** Profiles arrive as HTML. Voices and this page only need the words. */
export const words = (html: string) =>
  html
    .replace(/<(?:br|\/p|\/li|\/h\d)[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
      const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
      if (code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
      return entities[String(name).toLowerCase()] ?? all;
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();

async function github(login: string): Promise<GitHub> {
  const base = "https://api.github.com/users/" + login;
  const user = await read(base);
  const repos: any[] = [];
  // Newest first, so a very large account is described by its recent work.
  for (let page = 1; page <= 3; page++) {
    const more = await read(
      `${base}/repos?type=owner&sort=pushed&per_page=100&page=${page}`,
    );
    repos.push(...more);
    if (more.length < 100) break;
  }
  const own = repos.filter((r) => !r.fork && !r.private);
  const languages = new Map<string, number>();
  for (const { language } of own)
    if (language) languages.set(language, (languages.get(language) ?? 0) + 1);
  return {
    login: cut(user.login, 200),
    url: "https://github.com/" + user.login,
    name: cut(user.name, 200),
    bio: cut(user.bio, 1000),
    since: cut(user.created_at, 10),
    repos: own.length,
    stars: own.reduce((n, r) => n + (r.stargazers_count ?? 0), 0),
    languages: [...languages]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, repos]) => ({ name, repos })),
    projects: own
      .filter((r) => r.description && !r.archived)
      .sort((a, b) => b.stargazers_count - a.stargazers_count)
      .slice(0, 5)
      .map((r) => ({
        name: cut(r.name, 200),
        about: cut(r.description, 300),
        language: cut(r.language, 200),
        stars: r.stargazers_count,
      })),
    fetched: today(),
  };
}
async function stackoverflow(id: string): Promise<StackOverflow> {
  const base = "https://api.stackexchange.com/2.3/users/" + id;
  // The filter is Stack Exchange's name for "the usual fields, and about_me".
  const {
    items: [user],
  } = await read(base + "?site=stackoverflow&filter=!nNPvSNNdn6");
  if (!user) throw new LookupError("No such profile.");
  const { items: tags } = await read(
    base + "/top-tags?site=stackoverflow&pagesize=12",
  );
  return {
    id: user.user_id,
    url: "https://stackoverflow.com/users/" + user.user_id,
    name: cut(words(user.display_name ?? ""), 200),
    about: cut(words(user.about_me ?? ""), 3000),
    since: new Date(user.creation_date * 1000).toISOString().slice(0, 10),
    reputation: user.reputation,
    badges: {
      gold: user.badge_counts.gold,
      silver: user.badge_counts.silver,
      bronze: user.badge_counts.bronze,
    },
    tags: tags
      .filter((t: any) => t.answer_count)
      .map((t: any) => ({
        name: cut(t.tag_name, 200),
        score: t.answer_score,
        answers: t.answer_count,
      })),
    fetched: today(),
  };
}
/** Reads public pages only. No sign-in, and nothing is saved here. */
export async function lookUp(source: Source, who: string) {
  const name = account(source, who);
  if (!name)
    throw new LookupError(
      source === "github"
        ? "Enter a GitHub username or profile address."
        : "Enter a Stack Overflow profile address, or the number in it.",
    );
  return source === "github"
    ? { github: await github(name) }
    : { stackoverflow: await stackoverflow(name) };
}
