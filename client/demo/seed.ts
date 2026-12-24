import type { Draft } from "../../contracts/index.ts";
import type { Article, Journey } from "../../contracts/journey.ts";

/** Sample threads, written for the demo. "me" is the author. */
export interface Seed {
  id: string;
  days: number;
  draft: Draft;
  posts: {
    by: string;
    text: string;
    /** Index of the answer a comment belongs to. */
    on?: number;
    answer?: boolean;
    vote?: number;
    was?: string;
  }[];
  accepted?: number;
  outcomes?: {
    on: number;
    result: string;
    environment: string;
    note: string;
  }[];
  saved?: boolean;
  /** Voices whose check it passed. */
  voters?: string[];
  links?: string[];
}
const q = (
  pointer: string,
  kind: Draft["kind"],
  title: string,
  tags: string[],
  body: string,
): Draft => ({ pointer, kind, title, tags, body });

/** A made-up person, so the page is not empty. */
export const sampleJourney = (): { journey: Journey; articles: Article[] } => ({
  journey: {
    ...{ name: "Sam Sample", place: "Lisbon" },
    headline: "I make old systems talk to new ones",
    about:
      "I started with spreadsheets and never quite stopped. This is a sample, and nobody here is real.",
    links: [{ label: "Example", url: "https://example.com/" }],
    seeking: { on: false, text: "" },
    stops: [
      {
        ...{ id: "s1", kind: "job", title: "Integration developer" },
        ...{ place: "A shipping company", from: "2022-04", to: "", url: "" },
        text: "Nightly imports, mostly. The one from the sample thread went from 3 h 40 min to 26 min.",
      },
      {
        ...{ id: "s2", kind: "moment", title: "First pull request merged" },
        ...{ place: "", from: "2019-06", to: "", url: "", text: "One typo." },
      },
      {
        ...{ id: "s3", kind: "job", title: "Help desk", place: "A school" },
        ...{ from: "2016", to: "2022-03", url: "" },
        text: "Learned to ask what someone expected before asking what happened.",
      },
    ],
  },
  articles: [
    {
      ...{ id: "hello-world", slug: "hello-world", posted: 1 },
      title: "Hello world, here is who I am",
      body: "I kept solving the same problems twice. Now I write the question down first.\n\nThis post is a sample, like the rest of the demo.",
      ...{ created: "2026-12-01 09:00:00", updated: "2026-12-01 09:00:00" },
    },
  ],
});
export const seeds: Seed[] = [
  {
    id: "slow-dedupe",
    voters: ["Socrates"],
    days: 2,
    draft: q(
      "Programming",
      "debugging",
      "Why does removing duplicates from a list take 9 seconds?",
      ["python", "performance"],
      "20,000 rows, and I expected well under a second. `cProfile` puts all of the time in this function:\n\n```python\ndef dedupe(items):\n    out = []\n    for x in items:\n        if x not in out:\n            out.append(x)\n    return out\n```",
    ),
    posts: [
      {
        by: "Tomas",
        text: "Two things would settle this: what type are the items, and does the order of the result matter?",
      },
      { by: "me", text: "Order matters. Each item is a list of integers." },
      {
        by: "Tomas",
        answer: true,
        vote: 1,
        was: "`x not in out` scans the whole list for every item. Keep a `set` beside the list and test membership there.\n\n```python\ndef dedupe(items):\n    seen = set()\n    out = []\n    for x in items:\n        if x not in seen:\n            seen.add(x)\n            out.append(x)\n    return out\n```",
        text: "`x not in out` scans the whole list for every item, so doubling the rows roughly quadruples the time. Test membership in a `set` instead. Lists cannot go in a set, so use a tuple of each one as the key.\n\n```python\ndef dedupe(items):\n    seen = set()\n    out = []\n    for x in items:\n        key = tuple(x)\n        if key not in seen:\n            seen.add(key)\n            out.append(x)\n    return out\n```\n\nTo check it, compare `dedupe(items)` with the old version on the first 500 rows. The results should be equal. Then time the full list.",
      },
      {
        by: "Tomas",
        on: 2,
        text: "Updated. The first version put the lists themselves in the set, which Python does not allow. The key is now `tuple(x)`.",
      },
    ],
    accepted: 2,
    outcomes: [
      {
        on: 2,
        result: "worked",
        environment: "Python 3.12",
        note: "9.1 s down to 0.02 s. Same output on all 20,000 rows.",
      },
      {
        on: 2,
        result: "failed",
        environment: "Python 3.12",
        note: "TypeError: unhashable type: 'list'",
      },
    ],
  },
  {
    id: "rewrite-service",
    days: 5,
    saved: true,
    draft: q(
      "Programming",
      "comparison",
      "Should I rewrite our import service in Rust or keep fixing the Python one?",
      ["architecture", "python"],
      "It is the slowest part of our nightly run, and two of us know a little Rust.",
    ),
    posts: [
      {
        by: "Socrates",
        text: "If both options worked equally well on the first day, what would make you regret each of them a year from now?",
      },
      {
        by: "me",
        text: "With Rust, being the only person who can fix it at 2 a.m. With Python, still missing the 6 a.m. deadline.",
      },
      {
        by: "Socrates",
        text: 'You wrote "still missing the 6 a.m. deadline". How could you check that on its own, changing nothing else?',
      },
      {
        by: "me",
        text: "I profiled one night. 80% of the time is spent waiting on one query per row.",
      },
      {
        by: "me",
        answer: true,
        text: "**Keep Python and fix the query.** The language was not the slow part.\n\nI replaced one `SELECT` per row with a single join and a bulk insert. The import went from 3 h 40 min to 26 min.\n\nI would look at Rust again only if a profile shows time spent in our own code.",
      },
    ],
    accepted: 4,
    outcomes: [
      {
        on: 4,
        result: "worked",
        environment: "Production, two weeks",
        note: "Finished before 1 a.m. every night.",
      },
    ],
  },
  {
    id: "sqlite-locked",
    days: 9,
    draft: q(
      "Programming",
      "debugging",
      'What causes "database is locked" when two scripts share one SQLite file?',
      ["sqlite", "databases"],
      "A web app reads and writes the file. A scheduled script also writes to it every minute. A few times an hour one of them stops with:\n\n```text\nsqlite3.OperationalError: database is locked\n```",
    ),
    posts: [
      {
        by: "Ines",
        answer: true,
        vote: 1,
        text: "SQLite allows one writer at a time. The second one fails when the first holds the lock longer than it is willing to wait. Three settings fix most cases:\n\n```sql\nPRAGMA journal_mode = WAL;   -- readers no longer block the writer\nPRAGMA busy_timeout = 5000;  -- wait up to 5 s, set on every connection\nBEGIN IMMEDIATE;             -- take the write lock at the start\n```\n\n`BEGIN IMMEDIATE` matters when a transaction reads first and writes later. Without it, SQLite can fail at once and ignore the timeout.\n\nKeep write transactions short, and do no network calls inside one. WAL needs every process to be on the same computer, so it is not for a network drive.",
      },
      {
        by: "me",
        on: 0,
        text: "Do I need to set WAL each time I connect?",
      },
      {
        by: "Ines",
        on: 0,
        text: "No. WAL is stored in the file, so once is enough. `busy_timeout` belongs to the connection, so set that every time.",
      },
    ],
    accepted: 0,
    outcomes: [
      {
        on: 0,
        result: "worked",
        environment: "SQLite 3.45, Debian 12",
        note: "No lock errors in nine days.",
      },
    ],
  },
  {
    id: "tofu-crisp",
    days: 14,
    draft: q(
      "Cooking",
      "general",
      "How do I keep tofu crisp after adding the sauce?",
      ["tofu", "texture"],
      "I press it, pan-fry it until golden and toss it in a soy glaze. It is soft again within two minutes.",
    ),
    posts: [
      {
        by: "Ines",
        answer: true,
        vote: 1,
        text: "Water in the glaze soaks the crust. Coat the tofu in cornstarch before frying, and reduce the glaze **in a separate pan** until it coats a spoon. Turn off the heat, add the tofu, toss for a few seconds and serve.",
      },
      {
        by: "Tomas",
        answer: true,
        text: "A different approach: do not toss it at all. Put the sauce on the plate and set the tofu on top. It stays crisp for the whole meal.",
      },
    ],
    outcomes: [
      {
        on: 0,
        result: "partial",
        environment: "Firm tofu, 28 cm pan",
        note: "Crisp for about ten minutes. Good enough for dinner, not for leftovers.",
      },
    ],
  },
  {
    id: "undo-pushed-commit",
    days: 21,
    draft: q(
      "Programming",
      "general",
      "How do I undo a commit I already pushed to a shared branch?",
      ["git"],
      "Other people may have pulled it.",
    ),
    posts: [
      {
        by: "Tomas",
        answer: true,
        text: "Add a new commit that reverses it. The history stays intact, so nobody else has to do anything special.\n\n```bash\ngit log --oneline -5      # find the commit\ngit revert <commit>\ngit push\n```\n\nAvoid `git reset` followed by a force push here. It rewrites history that others may already have.\n\nIf the commit contained a password or key, reverting is not enough because the old commit is still readable. Replace the secret first.",
      },
    ],
    accepted: 0,
  },
  {
    id: "grid-overflow",
    days: 0,
    draft: q(
      "Programming",
      "debugging",
      "Why does my CSS grid overflow on phones?",
      ["css"],
      "The page scrolls sideways when a card contains a long code line.\n\n```css\n.layout {\n  display: grid;\n  grid-template-columns: 1fr 1fr;\n}\n```",
    ),
    posts: [
      {
        by: "Socrates",
        text: "What did you expect to happen instead, and what is that expectation based on?",
      },
    ],
  },
];
