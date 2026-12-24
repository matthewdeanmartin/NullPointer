import { test, expect, type Page } from "@playwright/test";
import { accessible } from "./accessible.ts";

const look = (page: Page, value: string) =>
  page.addInitScript((v) => {
    localStorage.setItem("look", v);
  }, value);
async function start(page: Page, title: string, from = "/") {
  await page.goto(from);
  await page.getByRole("button", { name: "Ask a question" }).first().click();
  await page.locator("#pointer").fill("Programming");
  await page.locator("#title").fill(title);
}
test("answer your own question while asking, and accept two answers", async ({
  page,
}) => {
  await start(page, "Why is my cat on the keyboard?");
  await expect(page.getByLabel("Your answer")).toHaveCount(0);
  const reveal = page.getByRole("button", { name: /Answer your own question/ });
  await reveal.click();
  await expect(reveal).toHaveAttribute("aria-expanded", "true");
  await page.getByLabel("Your answer").fill("It is warm.");
  await page.getByRole("button", { name: "Post question" }).click();
  const cards = page.locator("article.card");
  await expect(cards).toContainText(["It is warm."]);
  await page.getByRole("button", { name: "Ask Practice" }).click();
  await expect(cards).toHaveCount(2);
  const accept = page.getByRole("button", { name: "Accept", exact: true });
  await accept.first().click();
  await expect(accept).toHaveCount(1);
  await accept.first().click();
  await expect(cards.locator(".pill", { hasText: "Accepted" })).toHaveCount(2);
});
test("tell your story, then publish only the parts you tick", async ({
  page,
}) => {
  await page.goto("/journey");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Ada Example");
  await page
    .getByLabel(/^Links/)
    .fill("Code https://example.org/ada\nnot a link");
  await page.getByLabel("I am open to work").check();
  await page.getByLabel("What you are looking for").fill("QUIET_SEARCH");
  await page.getByRole("button", { name: "Add a stop" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Compiler person");
  await page.getByLabel("From", { exact: true }).fill("2020-02");
  await accessible(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("Ada Example");
  await expect(page.getByRole("link", { name: "Code" })).toBeVisible();
  await expect(page.locator(".path")).toContainText("2020-02 – now · Job");
  await page.getByRole("button", { name: "Write a post" }).click();
  await page.getByLabel("Title").fill("Hello world");
  await page.getByLabel("Post · Markdown").fill("Here is **who** I am.");
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("Hello world");
  await expect(page.locator(".post strong")).toHaveText("who");
  await accessible(page);
  await page.goto("/publish");
  await expect(page.getByLabel("Who you are")).not.toBeChecked();
  await page.getByLabel("Who you are").check();
  await page.getByLabel("Post: Hello world").check();
  await page.getByLabel("Say that you are open to work").check();
  await expect(page.getByText(/the people you work for/)).toBeVisible();
  await page.getByLabel("Say that you are open to work").uncheck();
  await page
    .getByLabel("Pages destination")
    .fill("https://example.github.io/ada/");
  await page.getByRole("button", { name: "Build Hugo preview" }).click();
  const files = page.getByLabel("Inspect all files");
  await expect(files).toBeVisible({ timeout: 15_000 });
  await files.selectOption("about/index.html");
  await expect(page.locator("article.card")).toContainText("Ada Example");
  await expect(page.locator("article.card")).not.toContainText("QUIET_SEARCH");
  await expect(page.locator("article.card")).not.toContainText("Compiler");
});
test("the basement is another place", async ({ page }) => {
  await start(page, "How do I sort upstairs?");
  await page.getByRole("button", { name: "Post question" }).click();
  await page.getByRole("link", { name: "Meta", exact: true }).click();
  await expect(page.locator("h1")).toContainText("The basement");
  await expect(page.locator("html")).toHaveClass(/meta/);
  await expect(page.getByText("How do I sort upstairs?")).toHaveCount(0);
  await accessible(page);
  await start(page, "How do I make a backup?", "/meta");
  await page.getByRole("button", { name: "Post question" }).click();
  await expect(page.locator("html")).toHaveClass(/meta/);
  await expect(page.getByRole("button", { name: /bounty/ })).toHaveCount(0);
  await page.getByRole("link", { name: "← The basement" }).click();
  await expect(page.locator(".listing")).toHaveCount(1);
  await page.getByRole("link", { name: "Back upstairs" }).click();
  await expect(page.locator("html")).not.toHaveClass(/meta/);
  await expect(page.getByText("How do I make a backup?")).toHaveCount(0);
  await expect(page.getByText("How do I sort upstairs?")).toBeVisible();
});
test("hats are earned, worn and seen, and snow can stop", async ({ page }) => {
  await look(page, "hats");
  await start(page, "Is it snowing?");
  await page.getByRole("button", { name: "Post question" }).click();
  await expect(page.locator(".snow i").first()).toBeAttached();
  await page.getByRole("link", { name: "RoHATSu" }).click();
  await accessible(page);
  await page.getByRole("button", { name: "Wear: Just Showed Up" }).click();
  await expect(
    page.getByRole("button", { name: "Wearing it: Just Showed Up" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Snow" }).click();
  await expect(page.locator(".snow")).toHaveCount(0);
  await page.goto("/users");
  await expect(
    page.getByRole("img", { name: "Hat: Just Showed Up" }),
  ).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => {
    localStorage.setItem("snow", "on");
  });
  await page.reload();
  await expect(page.locator(".snow")).toBeHidden();
});
test("April has a way back, and stays readable", async ({ page }) => {
  await page.goto("/settings");
  await page.getByLabel("Season").selectOption("retro");
  await expect(page.locator("html")).toHaveClass(/retro/);
  for (const path of ["/", "/settings", "/tags", "/help"]) {
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
    await accessible(page);
  }
  await page.getByRole("button", { name: "Back to the present" }).click();
  await expect(page.locator("html")).not.toHaveClass(/retro/);
});
test("a token opens the API until it is revoked", async ({ page }) => {
  await page.goto("/settings");
  await page.getByLabel("What is it for?").fill("Test");
  await page.getByRole("button", { name: "Make a token" }).click();
  const token = await page.locator("pre.token").textContent();
  const ask = async () =>
    (
      await page.request.get("/rest/v1/questions", {
        headers: { authorization: "Bearer " + token },
      })
    ).status();
  expect(await ask()).toBe(200);
  await page.reload();
  await expect(page.locator("pre.token")).toHaveCount(0);
  await page.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(0);
  expect(await ask()).toBe(401);
});
test("look a word up, and see what GitHub suggests", async ({ page }) => {
  await page.route("**/api/rising", (route) =>
    route.fulfill({
      json: [
        {
          ...{ name: "octo/fast", url: "https://github.com/octo/fast" },
          ...{ about: "Quick", stars: 1234, tag: "sqlite" },
        },
      ],
    }),
  );
  await page.goto("/");
  await expect(page.locator(".rising")).toContainText("★ 1,234 · sqlite");
  await accessible(page);
  await page.goto("/help");
  await page.getByRole("link", { name: /^Glossary/ }).click();
  await expect(page.locator("h1")).toHaveText("Glossary");
  await expect(page.locator("dt", { hasText: "Pointer" })).toBeVisible();
  await accessible(page);
});
