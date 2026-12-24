import { test, expect, type Page } from "@playwright/test";
import { accessible } from "./accessible.ts";

async function ask(page: Page, title: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Ask a question" }).first().click();
  await page.locator("#pointer").fill("Programming");
  await page.locator("#title").fill(title);
  await page.getByRole("button", { name: "Post question" }).click();
  await expect(page.locator("#heading")).toHaveText(title);
}
test("close, reopen, offer a bounty and award it", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  // Five points each, and a bounty costs 25.
  for (let i = 1; i <= 5; i++) await ask(page, `Practice question ${i}`);
  await page.getByRole("button", { name: "Ask Practice" }).click();
  const card = page.locator("article.card");
  await expect(card).toContainText("Practice answer");
  await card.getByRole("button", { name: "Close answer" }).click();
  await dialog.getByLabel("Reason").selectOption("opinion");
  await dialog.getByLabel("Note").fill("No evidence");
  await accessible(page);
  await dialog.getByRole("button", { name: "Close answer" }).click();
  await expect(card).toContainText("Closed: Opinion-based");
  await expect(card).toContainText("No evidence");
  await expect(page.getByText("Answers (0)")).toBeVisible();
  await accessible(page);
  await card.getByRole("button", { name: "Reopen" }).click();
  await expect(page.getByText("Answers (1)")).toBeVisible();
  await page.getByRole("button", { name: "Offer a bounty" }).click();
  await accessible(page);
  await dialog.getByRole("button", { name: "Offer a bounty" }).click();
  await expect(page.getByText("Bounty 25")).toBeVisible();
  await expect(card).toHaveCount(2);
  await accessible(page);
  await card.first().getByRole("button", { name: "Award bounty" }).click();
  await expect(page.getByText("Bounty +25")).toBeVisible();
  await page.goto("/users");
  await expect(
    page.locator(".tile").filter({ hasText: "Bounty Hunter" }),
  ).toHaveCount(1);
  await accessible(page);
});
test("mark a duplicate and undo it", async ({ page }) => {
  await ask(page, "Why does zsh ignore my aliases?");
  await ask(page, "zsh ignores aliases in scripts");
  await page.getByRole("button", { name: "Duplicate", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "This is the same question" })
    .first()
    .click();
  await expect(page.getByText("You asked this before:")).toBeVisible();
  await page.getByRole("link", { name: "Why does zsh ignore" }).click();
  await expect(page.getByText("Times asked: 2")).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Not a duplicate" }).click();
  await expect(page.getByText("You asked this before:")).toHaveCount(0);
});
test("ask several at once, with the best record first", async ({ page }) => {
  await ask(page, "Who should answer this?");
  const id = page.url().split("/").at(-1)!;
  // Real models are not contacted here, so the server's part is played.
  await page.route("**/api/account", async (route) => {
    const data = await (await route.fetch()).json();
    for (const p of data.profiles)
      if (["claude", "ollama"].includes(p.id)) p.model = "test";
    data.answering = ["practice"];
    data.reputation = { claude: 5, ollama: 140 };
    data.tagged = { claude: { sql: 5 }, ollama: { sql: 140 } };
    await route.fulfill({ json: data });
  });
  await page.route("**/api/q/" + id, async (route) => {
    const data = await (await route.fetch()).json();
    await route.fulfill({ json: { ...data, tags: ["sql"] } });
  });
  let sent: unknown;
  await page.route("**/panel", async (route) => {
    sent = route.request().postDataJSON();
    const { url, headers } = {
      url: route.request().url().replace("/panel", ""),
      headers: route.request().headers(),
    };
    delete headers["content-length"];
    delete headers["content-type"];
    await route.fulfill({
      response: await page.request.get(url, { headers }),
    });
  });
  await page.reload();
  const first = page.locator(".helper").first();
  await expect(first).toContainText("Ollama");
  await expect(first).toContainText("Best record here: 140 [sql]");
  await page.getByRole("button", { name: "Ask several" }).click();
  const dialog = page.getByRole("dialog");
  await accessible(page);
  await dialog
    .getByRole("checkbox", { name: /Practice/ })
    .uncheck({ timeout: 5000 });
  for (const name of [/Ollama/, /Claude/])
    await dialog.getByRole("checkbox", { name }).check({ timeout: 5000 });
  await dialog.getByRole("button", { name: "Ask (2)" }).click();
  await expect(dialog).toBeHidden();
  expect(sent).toEqual({ who: ["ollama", "claude"] });
  // The page may still be asking for something.
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
test("a voice grades an answer from memory", async ({ page }) => {
  await ask(page, "What keeps bread soft?");
  const id = page.url().split("/").at(-1)!;
  await page.getByLabel("Your answer").fill("Wrap the loaf in a towel");
  await page.getByRole("button", { name: "Post answer" }).click();
  await page.getByRole("button", { name: "Record outcome" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Worked").first()).toBeVisible();
  // It would come back in a week.
  await page.route("**/api/review", (route) =>
    route.fulfill({
      json: {
        ...{ waiting: [], untried: [], closed: [], next: null },
        recall: [{ id, title: "What keeps bread soft?" }],
      },
    }),
  );
  await page.goto("/review");
  const card = page.locator("article.card");
  await expect(card).not.toContainText("towel");
  await card.getByLabel("Answer it from memory").fill("Wrap it in a towel");
  await card.getByRole("button", { name: "Grade my answer" }).click();
  await expect(card).toContainText("Practice grade.");
  await expect(card).toContainText("Wrap the loaf in a towel");
  await accessible(page);
});
test("turn on peer review and votes to close, then improve a question", async ({
  page,
}) => {
  await page.goto("/settings");
  const box = page.locator("np-peers");
  await expect(box.getByRole("combobox", { name: /^When/ })).toHaveValue("off");
  const close = box.getByLabel("Let voices close my questions");
  await expect(close).not.toBeChecked();
  await expect(box.getByText("Who reviews")).toHaveCount(0);
  await box.getByRole("combobox", { name: /^When/ }).selectOption("asked");
  await box.getByRole("checkbox", { name: /Practice/ }).check();
  await close.check();
  await box
    .getByRole("group", { name: "Who votes" })
    .getByRole("checkbox", { name: /Practice/ })
    .check();
  await box.getByLabel("Votes needed").selectOption("1");
  await expect(box.getByText("Saved")).toBeVisible();
  await accessible(page);
  // A subscription does not start working by itself after one click.
  await box.getByRole("combobox", { name: /^When/ }).selectOption("auto");
  await expect(box.getByText("Let them start by themselves")).toHaveCount(0);
  await box.getByRole("combobox", { name: /^When/ }).selectOption("asked");
  await page.reload();
  await expect(box.getByLabel("Votes needed")).toHaveValue(/1/);
  await ask(page, "My script is not working");
  await expect(
    page.getByText("Closed: Needs details or clarity"),
  ).toBeVisible();
  await expect(page.getByText("Say what exactly is slow")).toBeVisible();
  await expect(page.getByText("Voted by Practice")).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Details · Markdown").fill("It prints KeyError: id");
  await page.getByRole("button", { name: "Post question" }).click();
  await expect(page.getByText("Closed: Needs")).toHaveCount(0);
  await expect(page.getByText("Votes on this question (1)")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close question" })
    .click();
  await page.getByRole("button", { name: "Reopen" }).click();
  await expect(page.getByText("Closed: Needs")).toHaveCount(0);
  await page.goto("/settings");
  await box.getByRole("combobox", { name: /^When/ }).selectOption("off");
  await close.uncheck();
  await expect(box.getByText("Saved")).toBeVisible();
});
test("an answer shows what its peers thought", async ({ page }) => {
  await ask(page, "Why is the sky blue?");
  await page.getByRole("button", { name: "Ask Practice" }).click();
  const card = page.locator("article.card");
  await expect(card).toHaveCount(1);
  const id = page.url().split("/").at(-1)!;
  // Practice is the only voice here, and nobody grades their own answer.
  await page.route("**/api/q/" + id, async (route) => {
    const data = await (await route.fetch()).json();
    const answer = data.posts[0].id;
    const scores = {
      ...{ correct: 0, responsive: 3, explained: 1, usable: 2, honest: 3 },
    };
    data.peers = [
      { answer, author: "Tomas", vote: -1, scores, why: "The angle is wrong." },
    ];
    await route.fulfill({ json: data });
  });
  await page.reload();
  await card.getByText("Peer review: ▲ 0 · ▼ 1").click();
  await expect(card).toContainText("correct 0/3 · responsive 3/3");
  await expect(card).toContainText("The angle is wrong.");
  await accessible(page);
});
test("the review queues show what is left to do", async ({ page }) => {
  await ask(page, "Is this answer any good?");
  await page.getByRole("button", { name: "Ask Practice" }).click();
  await expect(page.locator("article.card")).toHaveCount(1);
  await page.getByRole("link", { name: "Review", exact: true }).click();
  await expect(page.getByText("Nothing to remember today.")).toBeVisible();
  await page.getByRole("button", { name: /Answers to try/ }).click();
  await accessible(page);
  await page.getByRole("link", { name: "Is this answer any good?" }).click();
  await expect(page.locator("#heading")).toHaveText("Is this answer any good?");
});
