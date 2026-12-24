import { createHash } from "node:crypto";
import { z } from "zod";
import { imageTypes } from "../contracts/index.ts";
import type { PortraitSource } from "../contracts/roles.ts";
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
      const known = String(name).toLowerCase();
      return Object.hasOwn(entities, known) ? entities[known]! : all;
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
/**
 * Your own profile page can have an address without the number that the API
 * needs, and Stack Exchange has another number for the same person.
 */
async function numberFor(text: string) {
  const api = "https://api.stackexchange.com/2.3/users";
  const network =
    /^(?:https?:\/\/)?stackexchange\.com\/users\/(\d{1,10})\b/i.exec(
      text.trim(),
    )?.[1];
  if (network) {
    const { items } = await read(`${api}/${network}/associated?pagesize=100`);
    const found = (items ?? []).find(
      (i: any) => i.site_url === "https://stackoverflow.com",
    );
    if (!found) throw new LookupError("No such profile.");
    return String(found.user_id);
  }
  const slug =
    /^(?:https?:\/\/)?(?:www\.)?stackoverflow\.com\/users\/([a-z][a-z\d-]{0,80})\/?(?:[?#].*)?$/i
      .exec(text.trim())?.[1]
      ?.toLowerCase();
  if (!slug) return undefined;
  const { items } = await read(
    `${api}?site=stackoverflow&pagesize=100&sort=reputation&order=desc&inname=${encodeURIComponent(slug.replaceAll("-", " "))}`,
  );
  const same = (items ?? []).filter((i: any) =>
    String(i.link)
      .toLowerCase()
      .endsWith("/" + slug),
  );
  // Several people can share a name, and a guess could import a stranger.
  if (same.length !== 1)
    throw new LookupError(
      "That address has no number, and the name alone does not say who you are. On your Stack Overflow profile, search the site for user:me. The number that appears is yours.",
    );
  return String(same[0].user_id);
}
/** Reads public pages only. No sign-in, and nothing is saved here. */
export async function lookUp(source: Source, who: string) {
  const name =
    account(source, who) ??
    (source === "stackoverflow" ? await numberFor(who) : undefined);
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
/** Copies one public picture, so nobody is asked again when a page opens. */
export async function picture(source: PortraitSource, who: string) {
  let url: URL;
  if (source === "github") {
    const name = account("github", who);
    if (!name)
      throw new LookupError("Enter a GitHub username or profile address.");
    const user = await read("https://api.github.com/users/" + name);
    url = new URL(cut(user.avatar_url, 500), "https://github.com");
    if (url.origin !== "https://avatars.githubusercontent.com")
      throw new LookupError("There is no picture there.");
    url.searchParams.set("s", "256");
  } else {
    const email = z.email().safeParse(who.trim().toLowerCase()).data;
    if (!email) throw new LookupError("Enter an email address.");
    // Gravatar gets this hash and never the address. The address is not kept.
    const hash = createHash("sha256").update(email).digest("hex");
    url = new URL(`https://www.gravatar.com/avatar/${hash}?s=256&d=404&r=g`);
  }
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: { "user-agent": "nullpointer" },
  }).catch(() => {
    throw new LookupError("Could not reach the site. Check your connection.");
  });
  const type = imageTypes.find(
    (t) => response.headers.get("content-type")?.split(";")[0] === t,
  );
  if (!response.ok || !type)
    throw new LookupError("There is no picture there.");
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > 2 * 1024 * 1024)
    throw new LookupError("There is no picture there.");
  return { type, data };
}
