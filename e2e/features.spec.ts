import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function ask(page: Page, title: string, body = "", tags = "") {
  await page.goto("/");
  await page.getByRole("button", { name: "Ask a question" }).first().click();
  await page.locator("#pointer").fill("Programming");
  await page.locator("#title").fill(title);
  if (body) await page.getByLabel("Details · Markdown").fill(body);
  if (tags) await page.locator("input[formcontrolname=tags]").fill(tags);
}
const post = (page: Page) =>
  page.getByRole("button", { name: "Post question" }).click();
async function answer(page: Page, text: string) {
  await page.getByLabel("Your answer").fill(text);
  await page.getByRole("button", { name: "Post answer" }).click();
  await expect(
    page.locator("article.card").filter({ hasText: text }),
  ).toBeVisible();
}
async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations
      .filter((v) => ["serious", "critical"].includes(v.impact || ""))
      .map((v) => [v.id, v.nodes.map((n) => n.html)]),
  ).toEqual([]);
}
test("a repeated question is found while typing and the draft is recoverable", async ({
  page,
}) => {
  await ask(page, "Why does webpack rebuild everything?");
  await post(page);
  await answer(page, "Enable the filesystem cache");
  const original = page.url();
  await ask(page, "webpack rebuilds everything on save");
  const box = page.getByRole("region", {
    name: "You may have asked this before",
  });
  await expect(box).toContainText("Why does webpack rebuild everything?");
  await expect(box).toContainText("Has answers");
  await accessible(page);
  await box.getByRole("button", { name: /Same question/ }).click();
  await expect(page).toHaveURL(original);
  await page.goto("/");
  await page.getByRole("button", { name: /Deleted questions/ }).click();
  await page.getByRole("link", { name: "webpack rebuilds everything" }).click();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("This question is deleted.")).toHaveCount(0);
});
test("format, highlight, preview and add an image", async ({ page }) => {
  await ask(page, "How do I read a file in Zig?");
  const area = page.getByLabel("Details · Markdown");
  const preview = page.getByRole("region", { name: "Preview" });
  await area.fill("important");
  await area.selectText();
  await area.press("Control+b");
  await expect(area).toHaveValue("**important**");
  await expect(preview.locator("strong")).toHaveText("important");
  await area.press("Control+z");
  await expect(area).toHaveValue("important");
  await area.fill("```python\nprint('hi')\n```\n\n");
  await expect(preview.locator(".hljs-string")).toHaveText("'hi'");
  await area.press("Control+End");
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  await page.locator("np-editor input[type=file]").setInputFiles({
    name: "dot.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  const image = preview.locator("img");
  await expect(image).toHaveAttribute("alt", /describe this image/i);
  await expect
    .poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBe(1);
  // The description is selected, so typing replaces it.
  await page.keyboard.type("a red dot");
  await expect(image).toHaveAttribute("alt", "a red dot");
  await accessible(page);
  await page.getByRole("button", { name: "Post and ask Practice" }).click();
  await expect(page.getByText("Practice answer.")).toBeVisible();
  await page.getByRole("button", { name: "Details" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("[Image not included: a red dot]");
  await expect(dialog).not.toContainText("/images/");
  await accessible(page);
});
test("compare revisions and edits", async ({ page }) => {
  await ask(page, "Why is nginx slow?", "Version 1.24 on Debian");
  await post(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Details · Markdown").fill("Version 1.26 on Debian");
  await post(page);
  await page.getByRole("button", { name: "Revision history" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("del")).toHaveText(/24/);
  await expect(dialog.locator("ins")).toHaveText(/26/);
  await accessible(page);
  await page.keyboard.press("Escape");
  await answer(page, "Raise worker_connections");
  const card = page.locator("article.card");
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card
    .getByRole("textbox", { name: "Edit" })
    .fill("Raise worker_processes");
  await card.getByRole("button", { name: "Save" }).click();
  await card.getByRole("button", { name: "Edit history" }).click();
  await expect(dialog.locator("ins")).toContainText("processes");
});
test("votes and evidence order answers without renumbering them", async ({
  page,
}) => {
  await ask(page, "How do I exit vim?");
  await post(page);
  for (const text of ["First idea", "Second idea", "Third idea"])
    await answer(page, text);
  const cards = page.locator("article.card");
  const press = (text: string, name: string) =>
    cards.filter({ hasText: text }).getByRole("button", { name, exact: true });
  await press("Third idea", "Helped").click();
  await expect(cards.first()).toContainText("Third idea");
  await expect(cards.first()).toContainText("#3");
  await expect(press("Third idea", "Helped")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await press("Second idea", "Record outcome").click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(cards.first()).toContainText("Second idea");
  await page.getByLabel("Sort answers").selectOption("oldest");
  await expect(cards.first()).toContainText("First idea");
  await press("First idea", "Delete").click();
  await expect(cards).toHaveCount(2);
  await page.getByRole("button", { name: /Deleted replies/ }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Restore" })
    .click();
  await expect(cards).toHaveCount(3);
});
test("merge tags, then search with filters", async ({ page }) => {
  await ask(page, "How do closures work?", "", "ecma");
  await post(page);
  await ask(page, "What is hoisting?", "", "ecmascript");
  await post(page);
  await page.getByRole("link", { name: "Tags", exact: true }).click();
  await page
    .locator(".tile")
    .filter({ has: page.getByRole("link", { name: "ecma", exact: true }) })
    .getByRole("button", { name: "Edit" })
    .click();
  await page.getByLabel("Other tag").fill("ecmascript");
  await page.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(page.getByText("Also: ecma")).toBeVisible();
  await page.goto("/?tag=ecma");
  await expect(page.locator(".listing")).toHaveCount(2);
  const search = async (term: string) => {
    await page.goto("/");
    await page.getByRole("searchbox").fill(term);
    await page.getByRole("searchbox").press("Enter");
  };
  await search("[ecma] -hoisting");
  await expect(page.locator(".listing")).toHaveCount(1);
  await expect(page.locator(".listing")).toContainText("closures");
  await search("is:nonsense closures");
  await expect(page.getByText("Not a search filter:")).toBeVisible();
  await accessible(page);
});
test("delete permanently", async ({ page }) => {
  await ask(page, "Regrettable question");
  await post(page);
  const url = page.url();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await accessible(page);
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete permanently" })
    .click();
  await expect(page.locator("h1")).toHaveText("Questions");
  expect((await page.request.get(url)).ok()).toBe(true);
  await page.goto(url);
  await expect(page.getByRole("alert")).toBeVisible();
});
test("find a feature from Help and follow it", async ({ page }) => {
  await page.goto("/help");
  await page.getByRole("searchbox", { name: "Find a feature" }).fill("codex");
  await page.getByRole("link", { name: "Connect Codex" }).click();
  await expect(page).toHaveURL(/model=codex/);
  await expect(
    page.getByRole("button", { name: "Codex", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Profile", exact: true }).click();
  await page.getByLabel("About you").fill("Debian, Python 3.12");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true }).last()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("About you")).toHaveValue("Debian, Python 3.12");
});
test("import a profile, take its suggestions and correct one", async ({
  page,
}) => {
  const found = {
    ...{ login: "octocat", url: "https://github.com/octocat", name: "Octo" },
    ...{ bio: "Mascot", since: "2011-01-25", repos: 8, stars: 40 },
    languages: [{ name: "Ruby", repos: 5 }],
    projects: [{ name: "spoon", about: "A fork", language: "Ruby", stars: 9 }],
    fetched: "2026-12-23",
  };
  await page.route("**/api/lookup", (route) =>
    route.fulfill({
      json: route.request().postDataJSON().who.includes("octocat")
        ? { github: found }
        : { problem: "No such profile." },
    }),
  );
  await page.goto("/profile");
  const name = page.getByLabel("GitHub", { exact: true });
  await name.fill("nobody");
  await page.getByRole("button", { name: "Import GitHub" }).click();
  await expect(page.getByRole("alert")).toContainText("No such profile.");
  await name.fill("octocat");
  await page.getByRole("button", { name: "Import GitHub" }).click();
  await expect(page.getByText("A fork")).toBeVisible();
  await page.getByRole("button", { name: "+ ruby · Comfortable" }).click();
  await page.getByLabel("Level ruby").selectOption("learning");
  await page.getByLabel("Add a skill").fill("SQL");
  await page.getByLabel("Add a skill").press("Enter");
  await page.getByLabel("Experience").selectOption("some");
  await accessible(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true }).last()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Level ruby")).toHaveValue("learning");
  await expect(page.getByLabel("Level sql")).toHaveValue("comfortable");
  await page.getByRole("button", { name: "Remove GitHub" }).click();
  await expect(page.getByText("A fork")).toHaveCount(0);
  await expect(page.getByLabel("Level ruby")).toBeVisible();
});
test("an older server is called out", async ({ page }) => {
  await page.route("**/api/session", async (route) => {
    const { session } = await (await route.fetch()).json();
    await route.fulfill({ json: { session } });
  });
  await page.goto("/");
  await expect(page.getByText(/an older copy is still running/)).toBeVisible();
});
test("a moderator asks, then suggests an edit that the author finishes", async ({
  page,
}) => {
  await ask(page, "Why is my report slow?");
  await post(page);
  await page.getByRole("button", { name: "Check my question" }).click();
  await expect(page.getByText("what exactly is slow or failing")).toBeVisible();
  const reply = page.getByLabel("Add a comment").first();
  await reply.fill("The totals query takes 40 s. I expected 2 s.");
  await reply.press("Control+Enter");
  const card = page.getByRole("region", { name: "Suggested edit" });
  await expect(card.locator("ins")).toContainText("40 s");
  await accessible(page);
  await card.getByRole("button", { name: "Use this edit" }).click();
  await expect(page.getByLabel("Details · Markdown")).toHaveValue(/40 s/);
  await post(page);
  await expect(card).toHaveCount(0);
  await expect(page.locator("article").first()).toContainText("40 s");
  await page.getByRole("button", { name: "Check my question" }).click();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Reject" }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByText("Your question is unchanged.")).toBeVisible();
  await page.getByRole("button", { name: "Bring back" }).click();
  await expect(card).toBeVisible();
});
