import { afterEach, describe, expect, it, vi } from "vitest";
import {
  account,
  introduce,
  nobody,
  person,
  suggest,
  type Person,
} from "../contracts/person.ts";
import { lookUp, words } from "./people.ts";

afterEach(() => vi.unstubAllGlobals());
function site(pages: Record<string, [number, unknown]>) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    const hit = Object.entries(pages).find(([part]) => url.includes(part));
    const [status, body] = hit?.[1] ?? [404, {}];
    return Response.json(body, { status });
  });
  return asked;
}
const repo = (name: string, language: string | null, more = {}) => ({
  ...{ name, language, description: "About " + name, stargazers_count: 1 },
  ...{ fork: false, private: false, archived: false },
  ...more,
});
describe("reading public profiles", () => {
  it("counts a GitHub user's own work and leaves out forks and contact details", async () => {
    const asked = site({
      "/repos": [
        200,
        [
          repo("a", "Python", { stargazers_count: 9 }),
          repo("b", "Python"),
          repo("c", "Go"),
          repo("d", "C", { fork: true, stargazers_count: 999 }),
          repo("e", null, { description: null }),
          repo("f", "Python", { archived: true }),
        ],
      ],
      "/users/octocat": [
        200,
        {
          ...{ login: "octocat", name: "Octo", bio: "Hi", email: "a@b.test" },
          ...{ location: "Sea", created_at: "2011-01-25T18:44:36Z" },
        },
      ],
    });
    const found = await lookUp("github", "https://github.com/octocat/");
    expect(found.github).toMatchObject({
      ...{ login: "octocat", since: "2011-01-25", repos: 5, stars: 13 },
      languages: [
        { name: "Python", repos: 3 },
        { name: "Go", repos: 1 },
      ],
    });
    expect(found.github!.projects.map((p) => p.name)).toEqual(["a", "b", "c"]);
    expect(JSON.stringify(found)).not.toMatch(/a@b.test|Sea/);
    expect(asked).toHaveLength(2);
    expect(person.parse({ ...nobody, ...found })).toBeTruthy();
  });
  it("reads Stack Overflow tags and turns its HTML into words", async () => {
    site({
      "/top-tags": [
        200,
        {
          items: [
            { tag_name: "python", answer_score: 340, answer_count: 51 },
            { tag_name: "vba", answer_score: 0, answer_count: 0 },
          ],
        },
      ],
      "/users/7?": [
        200,
        {
          items: [
            {
              ...{ user_id: 7, display_name: "A &amp; B", reputation: 9001 },
              about_me:
                "<p>I like <b>SQL</b> &#39;n&#39; tea</p><p>Ask away</p>",
              badge_counts: { gold: 1, silver: 2, bronze: 3 },
              creation_date: 1_220_000_000,
            },
          ],
        },
      ],
    });
    const url = "https://stackoverflow.com/users/7/a-b?tab=profile";
    const found = await lookUp("stackoverflow", url);
    expect(found.stackoverflow).toMatchObject({
      ...{ name: "A & B", about: "I like SQL 'n' tea\nAsk away" },
      ...{ since: "2008-08-29", reputation: 9001 },
      tags: [{ name: "python", score: 340, answers: 51 }],
    });
    expect(person.parse({ ...nobody, ...found })).toBeTruthy();
    expect(words("&constructor; &amp;")).toBe("&constructor; &");
    expect(words("&#99999999999; &unknown; <script>x</script>")).toBe(
      "&#99999999999; &unknown; x",
    );
  });
  it("finds the number behind a name or a Stack Exchange address", async () => {
    const link = (path: string) => "https://stackoverflow.com/users/" + path;
    const asked = site({
      "inname=ada%20example": [
        200,
        {
          items: [
            { user_id: 8, link: link("8/ada-example-jr") },
            { user_id: 7, link: link("7/ada-example") },
          ],
        },
      ],
      "inname=sam": [
        200,
        {
          items: [
            { user_id: 1, link: link("1/sam") },
            { user_id: 2, link: link("2/sam") },
          ],
        },
      ],
      "/users/900/associated": [
        200,
        {
          items: [
            { site_url: "https://superuser.com", user_id: 3 },
            { site_url: "https://stackoverflow.com", user_id: 7 },
          ],
        },
      ],
      "/top-tags": [200, { items: [] }],
      "/users/7?": [
        200,
        {
          items: [
            {
              ...{ user_id: 7, display_name: "Ada", reputation: 1 },
              badge_counts: { gold: 0, silver: 0, bronze: 0 },
              creation_date: 1_220_000_000,
            },
          ],
        },
      ],
    });
    for (const who of [
      ...["https://stackoverflow.com/users/ada-example", "user:7"],
      "https://stackexchange.com/users/900/ada-example",
      "stackoverflow.com/users/7/ada-example",
    ])
      expect((await lookUp("stackoverflow", who)).stackoverflow!.id).toBe(7);
    // Two people have this one, and a guess could import a stranger.
    await expect(
      lookUp("stackoverflow", "https://stackoverflow.com/users/sam"),
    ).rejects.toThrow("user:me");
    expect(asked.length).toBeGreaterThan(8);
  });
  it("explains what went wrong, and never asks for a strange address", async () => {
    const asked = site({
      limited: [403, {}],
      "/users/8": [200, { items: [] }],
    });
    const problem = (s: "github" | "stackoverflow", who: string) =>
      lookUp(s, who).then(
        () => "",
        (e: unknown) => (e as Error).message,
      );
    expect(await problem("github", "nobody-here")).toBe("No such profile.");
    expect(await problem("github", "limited")).toContain("Try again");
    expect(await problem("stackoverflow", "8")).toBe("No such profile.");
    const before = asked.length;
    for (const bad of ["../repos/x", "a b", "https://evil.test/octocat", ""])
      expect(await problem("github", bad)).toContain("Enter");
    expect(await problem("stackoverflow", "jon")).toContain("Enter");
    expect(asked).toHaveLength(before);
    expect(account("github", "@octocat")).toBe("octocat");
  });
});
describe("what it means", () => {
  const p: Person = {
    ...nobody,
    skills: [{ name: "python", level: "learning" }],
    github: {
      ...{ login: "o", url: "https://github.com/o", name: "", bio: "" },
      ...{ since: "2011", repos: 90, stars: 5, projects: [], fetched: "" },
      languages: [
        { name: "Go", repos: 80 },
        { name: "C", repos: 1 },
        { name: "SQL", repos: 4 },
      ],
    },
    stackoverflow: {
      ...{ id: 1, url: "https://stackoverflow.com/users/1", name: "" },
      ...{ about: "", since: "", reputation: 1, fetched: "" },
      badges: { gold: 0, silver: 0, bronze: 0 },
      tags: [
        { name: "python", score: 900, answers: 90 },
        { name: "sql", score: 150, answers: 20 },
        { name: "css", score: 12, answers: 2 },
        { name: "perl", score: 1, answers: 1 },
      ],
    },
  };
  it("suggests from evidence and never overrides the author", () => {
    expect(suggest(p)).toEqual([
      { name: "sql", level: "strong" },
      { name: "css", level: "comfortable" },
      // Many repositories show familiarity, not strength.
      { name: "go", level: "comfortable" },
    ]);
  });
  it("introduces the author by their own choices only", () => {
    expect(introduce(p)).toEqual({ learning: ["python"] });
    expect(introduce(nobody)).toBeUndefined();
    expect(introduce({ ...nobody, experience: "deep" })).toEqual({
      experience: "very experienced",
    });
  });
});
