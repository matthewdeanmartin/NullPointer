import type { Store } from "./store.ts";

/** Repositories on GitHub that are gaining stars under the author's tags. */
export interface Rising {
  name: string;
  url: string;
  about: string;
  stars: number;
  tag: string;
}
const day = 86_400_000;
const cut = (text: unknown, length: number) =>
  typeof text === "string" ? text.trim().slice(0, length) : "";

/** Watched tags first, then the ones used most. */
export function interests(s: Store) {
  const { watched, ignored } = s.following();
  const used = s
    .all(
      "SELECT l.tag,count(*) n FROM labels l JOIN questions q ON q.id=l.q WHERE q.deleted IS NULL AND q.site='main' GROUP BY l.tag ORDER BY n DESC,l.tag",
    )
    .map((r): string => r["tag"]);
  return (
    [...new Set([...watched, ...used])]
      .filter((t) => !ignored.includes(t))
      // GitHub topics look like this. Others would find nothing.
      .filter((t) => /^[a-z0-9][a-z0-9-]{0,49}$/.test(t))
      .slice(0, 3)
  );
}
/** Asks GitHub at most once a day, and again when the tags change. */
export async function rising(s: Store): Promise<Rising[]> {
  if (s.setting("rising.off") === "1") return [];
  const tags = interests(s);
  if (!tags.length) return [];
  const saved = s.setting("rising");
  const cache = saved
    ? (JSON.parse(saved) as { at: number; tags: string; items: Rising[] })
    : undefined;
  const key = tags.join(" ");
  if (cache?.tags === key && Date.now() - cache.at < day) return cache.items;
  const since = new Date(Date.now() - 90 * day).toISOString().slice(0, 10);
  const lists = await Promise.all(
    tags.map(async (tag): Promise<Rising[]> => {
      const url = new URL("https://api.github.com/search/repositories");
      url.search = new URLSearchParams({
        ...{ q: `topic:${tag} created:>${since}`, sort: "stars" },
        per_page: "3",
      }).toString();
      const response = await fetch(url, {
        ...{ redirect: "error", signal: AbortSignal.timeout(10_000) },
        headers: { "user-agent": "nullpointer", accept: "application/json" },
      });
      if (!response.ok) throw Error(String(response.status));
      const { items } = (await response.json()) as { items: any[] };
      return items.flatMap((r) =>
        /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(r.html_url)
          ? [
              {
                ...{ name: cut(r.full_name, 140), url: r.html_url, tag },
                ...{ about: cut(r.description, 200) },
                stars: Number(r.stargazers_count) || 0,
              },
            ]
          : [],
      );
    }),
  ).catch(() => undefined);
  // An outage is not worth a message. Show yesterday's, and try again in an hour.
  const items = lists
    ? [0, 1, 2]
        .flatMap((i) => lists.flatMap((l) => l[i] ?? []))
        .filter((r, i, all) => all.findIndex((x) => x.url === r.url) === i)
        .slice(0, 4)
    : (cache?.items ?? []);
  s.put(
    "rising",
    JSON.stringify({
      ...{ tags: key, items },
      at: lists ? Date.now() : Date.now() - day + 3_600_000,
    }),
  );
  return items;
}
