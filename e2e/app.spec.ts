import { test, expect, type Page } from "@playwright/test";
import { accessible } from "./accessible.ts";
import { withVoices } from "./setup.ts";
test("offline archive, moderation and recovery", async ({ page }) => {
  const bugs: string[] = [];
  page.on("pageerror", (e) => {
    bugs.push(e.message);
    console.log(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).first();
  await page.goto("/");
  await page.getByText("No questions here yet").waitFor({ timeout: 4000 });
  await button("Ask a question").click();
  await page.locator("#pointer").fill("Programming");
  await page.locator("#title").fill("Why is my Python program slow?");
  await page.getByText("Saved locally").waitFor({ timeout: 4000 });
  await page.reload();
  await expect(page.locator("#title")).toHaveValue(
    "Why is my Python program slow?",
  );
  await button("Post and ask Socrates").click();
  await expect(
    page.getByText(/what number would be fast enough/).first(),
  ).toBeVisible();
  await expect(page.getByText("Waiting for you").first()).toBeVisible();
  const reply = page.getByLabel("Add a comment").first();
  await reply.fill("The loop takes 1s, I expected 30ms");
  await expect(page.getByText(/^Goes to\s+Socrates/)).toBeVisible();
  await reply.press("Control+Enter");
  await expect(
    page.getByText('You wrote "The loop takes 1s', { exact: false }),
  ).toBeVisible();
  await expect(button("Ask Socrates")).toBeVisible();
  await button("Details").click();
  await expect(page.getByRole("dialog")).toContainText("1. read_thread");
  await expect(page.getByRole("dialog")).toContainText("2. post_comment");
  await page.keyboard.press("Escape");
  await page
    .getByLabel("Your answer")
    .fill("Use node:sqlite to reproduce E.TEST+42");
  await button("Post answer").click();
  await page
    .getByRole("button", { name: "Accept", exact: true })
    .last()
    .click();
  await page.getByRole("button", { name: "Record outcome" }).last().click();
  await page.getByLabel("What happened").fill("PRIVATE_SENTINEL");
  await button("Save").click();
  await expect(page.getByText(/PRIVATE_SENTINEL/).first()).toBeVisible();
  await accessible(page);
  await page.locator("nav a").first().click();
  await page.getByRole("searchbox").fill("E.TEST+42");
  await page.getByLabel("Literal search").check();
  await button("Search").click();
  await expect(
    page.locator(".listing").getByRole("link", { name: /Why is/ }),
  ).toHaveAttribute("href", /#/);
  await page.setViewportSize({ width: 350, height: 850 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    350,
  );
  expect(bugs).toEqual([]);
});
test("Spanish language and local export of edited public text only", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Language").selectOption("es");
  await expect(
    page.getByRole("heading", { name: "Preguntas", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Idioma").selectOption("en");
  await page
    .getByRole("button", { name: /Ask a question/ })
    .first()
    .click();
  await page.locator("#pointer").fill("Cooking");
  await page.locator("#title").fill("PRIVATE_TITLE");
  await page.getByRole("button", { name: "Post question" }).click();
  await expect(page.locator("details")).toHaveCount(0);
  await expect(page.getByText("Publish your site")).toHaveCount(0);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("link", { name: "Publish your site" }).click();
  await page
    .getByLabel("Pages destination")
    .fill("https://example.github.io/food/");
  const pages = page.getByLabel("Review public text");
  const option = pages.locator("option").filter({ hasText: "PRIVATE_TITLE" });
  await pages.selectOption(await option.getAttribute("value"));
  await page.getByLabel("Title", { exact: true }).fill("Crispy tofu");
  await page.getByRole("button", { name: "Build Hugo preview" }).click();
  await expect(
    page.locator("article").getByText("Crispy tofu", { exact: true }),
    // Hugo builds the site twice here, which takes longer on a busy computer.
  ).toBeVisible({ timeout: 15_000 });
  await page
    .getByRole("button", { name: "Approve and export locally" })
    .click();
  await expect(page.getByText(/Exported to/)).toBeVisible({ timeout: 15_000 });
});

test("find a rare tag, edit its description and open filtered Home", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Ask a question", exact: true })
    .first()
    .click();
  await page.locator("#pointer").fill("Cooking");
  await page.locator("#title").fill("Why whisk tofu?");
  await page.locator("input[formcontrolname=tags]").fill("tofu, silken, whisk");
  await page.getByRole("button", { name: "Post question" }).click();
  await page.getByRole("link", { name: "Tags", exact: true }).click();
  await page.getByRole("searchbox", { name: "Filter by tag name" }).fill("ILK");
  await expect(page.locator(".tile")).toHaveCount(1);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("dialog").locator("textarea").fill("Soft tofu");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Soft tofu")).toBeVisible();
  await page.getByRole("link", { name: "silken" }).click();
  await expect(page).toHaveURL(/\?tag=silken/);
  await expect(page.locator(".badgeInfo")).toContainText("Soft tofu");
  await expect(page.locator(".listing")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".listing")).toHaveCount(1);
  await page.getByRole("button", { name: "Remove silken" }).click();
  await expect(page.locator(".badgeInfo")).toHaveCount(0);
});
test("save a local user and show who a comment reaches, without contacting a provider", async ({
  page,
  baseURL,
}) => {
  await withVoices(baseURL!, () => real(page));
});
async function real(page: Page) {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Ollama", exact: true }).click();
  await page.getByLabel("Model ID").fill("local-demo");
  await page.getByRole("button", { name: "Save voice" }).click();
  const answers = (name: string) =>
    page.getByRole("checkbox", { name: "Answers: " + name, exact: true });
  await expect(answers("Ollama")).toBeChecked();
  // Claude and Codex are there too, and off.
  for (const name of ["Claude", "Codex"])
    await expect(answers(name)).not.toBeChecked();
  await page.getByRole("link", { name: "Voices", exact: true }).click();
  await page.getByRole("button", { name: "Add voice" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Display name").fill("Pat");
  await dialog
    .getByRole("combobox", { name: "Provider", exact: true })
    .selectOption("ollama");
  await dialog.getByLabel("Character card").fill("Use precise examples.");
  await dialog.getByRole("button", { name: "Save voice" }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(answers("Pat")).toBeChecked();
  await page.getByRole("radio", { name: "Moderates: Pat" }).check();
  await expect(page.locator("np-roles").getByText("Saved")).toBeVisible();
  await accessible(page);
  await page.getByRole("link", { name: "Questions", exact: true }).click();
  await page
    .getByRole("button", { name: "Ask a question", exact: true })
    .first()
    .click();
  await page.locator("#pointer").fill("Cooking");
  await page.locator("#title").fill("Why salt water?");
  // Both answer, unless one is left out of this question.
  await expect(
    page.getByRole("button", { name: "Post and ask 2 voices" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Ollama", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Post and ask Pat" }),
  ).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Post question" }).click();
  await expect(page.getByRole("button", { name: "Ask Pat" })).toBeVisible();
  const comment = page.getByLabel("Add a comment").first();
  await comment.fill("@pat any thoughts?");
  await expect(page.getByText(/^Goes to\s+Pat/)).toBeVisible();
  await comment.fill("");
  await page.getByRole("button", { name: "Revision history" }).click();
  await expect(dialog).toContainText("Why salt water?");
  await page.keyboard.press("Escape");
  // It was posted without asking anyone, and the page says so.
  await expect(page.getByText("Nobody has been asked yet.")).toBeVisible();
  // The other tests share this profile.
  await page.getByRole("link", { name: "Voices", exact: true }).click();
  for (const name of ["Pat", "Ollama"]) await answers(name).uncheck();
  await page.getByRole("button", { name: "Have nobody moderate" }).click();
  await expect(page.getByText("Nobody moderates until")).toBeVisible();
  await expect(page.locator("np-roles").getByText("Saved")).toBeVisible();
  await page.waitForLoadState("networkidle");
}
