import { test, expect, type Page } from "@playwright/test";
import { accessible } from "./accessible.ts";
import fastify, { type FastifyInstance } from "fastify";
import files from "@fastify/static";
import { resolve } from "node:path";

// Served under the same prefix as GitHub Pages, by a server with no app in it.
let app: FastifyInstance;
let site: string;
test.beforeAll(async () => {
  app = fastify();
  await app.register(files, {
    root: resolve("dist/pages"),
    prefix: "/NullPointer/",
  });
  site = (await app.listen({ host: "127.0.0.1", port: 0 })) + "/NullPointer/";
});
test.afterAll(() => app.close());
function watch(page: Page) {
  const problems: string[] = [];
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(r.status() + " " + r.url());
  });
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("request", (r) => {
    if (!r.url().startsWith(site) && !/^(blob|data):/.test(r.url()))
      problems.push("left the site: " + r.url());
  });
  return problems;
}
for (const colorScheme of ["light", "dark"] as const)
  test(`the product page is complete in ${colorScheme} mode`, async ({
    page,
  }) => {
    const problems = watch(page);
    await page.emulateMedia({ colorScheme });
    await page.goto(site);
    await page.locator(".split img").scrollIntoViewIfNeeded();
    for (const image of await page.locator("img").all())
      await expect
        .poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth))
        .toBeGreaterThan(0);
    await accessible(page);
    for (const link of await page.locator("a[href]").all()) {
      const url = new URL((await link.getAttribute("href"))!, site);
      if (!url.href.startsWith(site)) continue;
      expect((await page.request.get(url.href.split("#")[0]!)).status()).toBe(
        200,
      );
      if (url.hash && !url.hash.startsWith("#/"))
        await expect(page.locator(url.hash)).toHaveCount(1);
    }
    await page.setViewportSize({ width: 320, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    expect(problems).toEqual([]);
  });
test("the credits and colophon stand on their own", async ({ page }) => {
  const problems = watch(page);
  await page.goto(site);
  await page.getByRole("link", { name: "AI credits" }).click();
  await expect(page.locator("h1")).toHaveText("AI credits");
  await expect(page.locator("ol li").first()).toContainText("Codex");
  await expect(page.locator("body")).not.toContainText("{{");
  await expect(
    page.getByRole("contentinfo").getByRole("link", { name: /^Commit/ }),
  ).toHaveAttribute("href", /\/commit\/[0-9a-f]{10}$/);
  await accessible(page);
  await page.getByRole("link", { name: "Colophon" }).first().click();
  await expect(page.locator("h1")).toHaveText("Colophon");
  await accessible(page);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  const humans = await page.request.get(site + "humans.txt");
  expect(await humans.text()).toContain("Matthew Martin");
  // For bots, every address in the short guide has to lead somewhere.
  const guide = await (await page.request.get(site + "llms.txt")).text();
  const own = "https://matthewdeanmartin.github.io/NullPointer/";
  const links = [...guide.matchAll(/\]\((https:[^)]+)\)/g)]
    .map(([, url]) => url!)
    .filter((url) => url.startsWith(own));
  expect(links.length).toBeGreaterThan(6);
  for (const url of links)
    expect((await page.request.get(url.replace(own, site))).status()).toBe(200);
  const full = await page.request.get(site + "llms-full.txt");
  expect(await full.text()).toContain("# User guide");
  expect(await full.text()).not.toMatch(/\]\((?!https?:)/);
  expect(problems).toEqual([]);
});
test("the demo holds a conversation without leaving the browser", async ({
  page,
}) => {
  const problems = watch(page);
  await page.goto(site);
  await page.getByRole("link", { name: "Try the demo" }).click();
  await expect(page.getByText("This is a demo.")).toBeVisible();
  await expect(page.locator(".listing")).toHaveCount(6);
  await accessible(page);
  await page.getByRole("button", { name: "Ask a question" }).first().click();
  await page.locator("#pointer").fill("Programming");
  await page.locator("#title").fill("Why is my SQLite database locked?");
  const similar = page.getByRole("link", { name: /What causes "database/ });
  expect(await similar.evaluate((a: HTMLAnchorElement) => a.href)).toBe(
    site + "demo/#/q/sqlite-locked",
  );
  await page.locator("#title").fill("Why is my nightly export slow?");
  await page.getByRole("button", { name: "Post and ask 3 voices" }).click();
  await expect(
    page.getByText(/what number would be fast enough\?/),
  ).toBeVisible();
  // Everyone who answers did, each with a face.
  await expect(page.locator("article.card")).toContainText(["Tomas"]);
  await expect(page.locator(".helper np-avatar > svg")).toHaveCount(3);
  const reply = page.getByLabel("Add a comment").first();
  await reply.fill("It spends an hour compressing. Ten minutes would do.");
  await reply.press("Control+Enter");
  await expect(
    page.getByText('You wrote "It spends an hour compressing"', {
      exact: false,
    }),
  ).toBeVisible();
  const address = page.url();
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Why is my nightly export slow?");
  expect(page.url()).toBe(address);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.locator(".listing")).toHaveCount(6);
  expect(problems).toEqual([]);
});
test("the demo opens a linked thread and explains what it cannot do", async ({
  page,
}) => {
  const problems = watch(page);
  await page.goto(site + "demo/#/q/slow-dedupe");
  await expect(
    page.getByText("unhashable type", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit history" }).click();
  await expect(page.getByRole("dialog").locator("ins").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await accessible(page);
  await page.goto(site + "demo/#/doctor");
  await expect(page.getByText("only your browser is checked")).toBeVisible();
  await expect(page.locator(".checks li").first()).toContainText("Good");
  for (const name of ["Help", "Voices", "Tags"]) {
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.locator("h1")).toHaveText(name);
  }
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("radio", { name: "Moderates: Ines" }).check();
  await page
    .getByRole("checkbox", { name: "Answers: Tomas", exact: true })
    .uncheck();
  await expect(page.locator("np-roles").getByText("Saved")).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Back up database" }).click();
  await expect(page.getByRole("alert")).toContainText("installed app");
  expect(problems).toEqual([]);
});
test("the demo runs a snippet and keeps a timeline", async ({ page }) => {
  const problems = watch(page);
  await page.goto(site + "demo/#/q/grid-overflow");
  await page.getByLabel("Your answer").fill("```js\nconsole.log(6 * 7)\n```");
  await page.getByRole("button", { name: "Post answer" }).click();
  const card = page.locator("article.card");
  await card.getByRole("button", { name: "Run" }).click();
  await expect(card.locator("pre.output")).toHaveText("42\n");
  await card.getByRole("button", { name: "Vote up" }).click();
  await page.getByRole("button", { name: "Timeline" }).click();
  const newest = page.getByRole("dialog").locator("article").first();
  await expect(newest).toContainText("You · Voted · ▲");
  expect(problems).toEqual([]);
});
test("the demo asks again about a solved question", async ({ page }) => {
  const problems = watch(page);
  await page.goto(site + "demo/#/review");
  const card = page.locator("article.card");
  await expect(card).toContainText("database is locked");
  await card.getByLabel("Answer it from memory").fill("Use WAL and a timeout");
  await card.getByRole("button", { name: "Show the answer" }).click();
  await expect(card).toContainText("BEGIN IMMEDIATE");
  await accessible(page);
  await card.getByRole("button", { name: "I had it" }).click();
  await expect(page.getByText("The next one comes back on")).toBeVisible();
  expect(problems).toEqual([]);
});
test("the sample archive searches and links under its own folder", async ({
  page,
}) => {
  const problems = watch(page);
  await page.goto(site + "archive/");
  await expect(page.getByText("Sample archive")).toBeVisible();
  await page.getByRole("searchbox").fill("excluded");
  await page.getByRole("button", { name: "Search" }).click();
  await page.locator("#matches a").click({ timeout: 5000 });
  await expect(page.getByText(/Moderator comment/)).toBeVisible();
  await page.getByRole("link", { name: "Python", exact: true }).click();
  await expect(page.locator("article")).toHaveCount(1);
  expect(problems).toEqual([]);
});
