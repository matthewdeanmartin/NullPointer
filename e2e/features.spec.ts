import { test, expect, type Page } from "@playwright/test";
import { accessible } from "./accessible.ts";
import { withVoices } from "./setup.ts";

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
  await page.getByRole("button", { name: "Post and ask Socrates" }).click();
  await expect(page.locator(".comments .event").first()).toBeVisible();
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
  await press("Third idea", "Vote up").click();
  await expect(cards.first()).toContainText("Third idea");
  await expect(cards.first()).toContainText("#3");
  await expect(press("Third idea", "Vote up")).toHaveAttribute(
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
test("run a js block, and stop one that never ends", async ({ page }) => {
  const left: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("example.com")) left.push(r.url());
  });
  await ask(
    page,
    "What does this print?",
    [
      "```js\nconsole.log([3, 1, 2].sort(), new Map([['a', { b: 1 }]]));\nawait new Promise((r) => setTimeout(r, 20));\nsetTimeout(() => console.log('later'), 20);\n```",
      "```js\nwhile (true) {}\n```",
      "```js\nfor (const f of [() => fetch('https://example.com/'), () => fetch('/api/session'), () => importScripts('https://example.com/x.js'), () => indexedDB.open('x')]) {\n  try { await f(); console.log('ESCAPED'); } catch { console.log('blocked'); }\n}\ntry { document.title } catch (e) { throw e }\n```",
      "```js\nwhile (true) console.log('spam');\n```",
      "```python\nprint(1)\n```",
    ].join("\n\n"),
  );
  await post(page);
  const article = page.locator("article").first();
  const blocks = article.locator(".runner");
  await expect(blocks).toHaveCount(4);
  const output = article.locator("pre.output");
  await blocks.nth(0).getByRole("button", { name: "Run" }).click();
  await expect(output).toHaveText(
    '[ 1, 2, 3 ] Map { "a" => { b: 1 } }\nlater\n',
  );
  await expect(blocks.nth(0)).toContainText("Finished");
  await blocks.nth(1).getByRole("button", { name: "Run" }).click();
  await expect(blocks.nth(1)).toContainText("Running…");
  // The page still answers while the loop spins.
  await page.getByRole("button", { name: "Bookmark" }).click();
  await expect(page.getByRole("button", { name: "Bookmark" })).toHaveAttribute(
    ...(["aria-pressed", "true"] as const),
  );
  await blocks.nth(1).getByRole("button", { name: "Stop" }).click();
  await expect(blocks.nth(1)).toContainText("Stopped");
  await expect(page.locator("iframe")).toHaveCount(0);
  await blocks.nth(2).getByRole("button", { name: "Run" }).click();
  await expect(blocks.nth(2)).toContainText("Finished");
  await expect(output.nth(2)).not.toContainText("ESCAPED");
  await expect(output.nth(2)).toContainText("blocked");
  await expect(output.nth(2)).toContainText("document is not defined");
  await expect(output.nth(2)).toContainText("without a page or Node.js");
  await blocks.nth(3).getByRole("button", { name: "Run" }).click();
  await expect(blocks.nth(3)).toContainText("printed too much");
  await accessible(page);
  expect(left).toEqual([]);
});
test("moving between pages is announced, and fits a narrow screen", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("h1")).toBeVisible();
  for (const [name, title] of [
    ["Tags", "Tags"],
    ["Review", "Review"],
    [/^Profile: \d+ reputation, \d+ badges/, "Your profile"],
    [/^See all/, "Inbox"],
    ["Settings", "Settings"],
  ] as const) {
    if (title === "Inbox")
      await page.getByRole("button", { name: /^Inbox/ }).click();
    await page.getByRole("link", { name, exact: true }).first().click();
    await expect(page.locator("h1")).toBeFocused();
    await expect(page.locator("h1")).toHaveText(title);
    await expect(page).toHaveTitle(title + " · NullPointer");
  }
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of [
    ...["", "tags", "review", "users", "help", "settings", "profile"],
    "inbox",
  ]) {
    await page.goto("/" + path);
    await expect(page.locator("h1")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
  }
});
test("high contrast still shows what is selected", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/tags");
  const border = (name: string) =>
    page
      .getByRole("link", { name, exact: true })
      .evaluate((a) => getComputedStyle(a).borderBottomColor);
  expect(await border("Tags")).not.toBe(await border("Help"));
  const fill = (name: string) =>
    page
      .getByRole("button", { name, exact: true })
      .evaluate((b) => getComputedStyle(b).backgroundColor);
  expect(await fill("Popular")).not.toBe(await fill("New"));
});
test("watch and ignore tags, and see the timeline", async ({ page }) => {
  await ask(page, "How do I center a div?", "", "css-watch");
  await post(page);
  await ask(page, "Why is my loop slow in COBOL?", "", "cobol-skip");
  await post(page);
  await page
    .locator(".helper")
    .getByRole("button", { name: "Ask Socrates" })
    .click();
  const comment = page.locator(".comments .event").first();
  const read = comment.getByRole("button", { name: /^Vote up/ });
  await read.click();
  await expect(read).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Timeline" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("article")).toHaveCount(2);
  await expect(dialog.locator("article").first()).toContainText(
    "Socrates · Commented",
  );
  await accessible(page);
  await page.keyboard.press("Escape");
  await page.goto("/tags");
  // Right after each other. Leaving the page before both are saved would stop
  // the second one.
  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/settings") &&
      !!r.request().postData()?.includes("cobol-skip"),
  );
  await page.getByRole("button", { name: "Watch css-watch" }).click();
  await page.getByRole("button", { name: "Ignore cobol-skip" }).click();
  await saved;
  await expect(
    page.getByRole("button", { name: "Ignore cobol-skip" }),
  ).toHaveAttribute("aria-pressed", "true");
  await accessible(page);
  await page.goto("/");
  const list = page.locator(".listing");
  await expect(list.filter({ hasText: "center a div" })).toHaveClass(/watched/);
  await expect(list.filter({ hasText: "COBOL" })).toHaveCount(0);
  await accessible(page);
  await page.getByRole("button", { name: "Show them" }).click();
  await expect(list.filter({ hasText: "COBOL" })).toHaveCount(1);
  await page.getByRole("button", { name: "Hide them" }).click();
  await page.getByLabel("Filter").selectOption("watched");
  await expect(list).toHaveCount(1);
  // A search still finds what is ignored.
  await page.getByRole("searchbox").fill("COBOL");
  await page.getByRole("searchbox").press("Enter");
  await page.getByLabel("Filter").selectOption("all");
  await expect(list.filter({ hasText: "COBOL" })).toHaveCount(1);
});
test("delete permanently", async ({ page }) => {
  await ask(page, "Regrettable question");
  await post(page);
  const url = page.url();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  // Still there to read, but nothing in it can be used.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Regrettable question",
  );
  for (const name of ["Edit", "Post answer", "Vote up"])
    await expect(
      page.getByRole("button", { name, exact: true }).first(),
    ).toBeDisabled();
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
test("find a feature from Help and follow it", async ({ page, baseURL }) => {
  await withVoices(baseURL!, async () => {
    await page.goto("/help");
    await page.getByRole("searchbox", { name: "Find a feature" }).fill("codex");
    await page.getByRole("link", { name: "Connect Codex" }).click();
    await expect(page).toHaveURL(/model=codex/);
    await expect(
      page.getByRole("button", { name: "Codex", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
  });
  await page.getByRole("link", { name: /^Profile/ }).click();
  // Made to be read, so there is nothing to type in until asked.
  await expect(page.locator("main input, main textarea")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit profile" }).click();
  await page.getByLabel("About you").fill("Debian, Python 3.12");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true }).last()).toBeVisible();
  await page.reload();
  await expect(page.getByText("Debian, Python 3.12")).toBeVisible();
  await page.getByRole("button", { name: "Edit profile" }).click();
  await page.getByLabel("About you").fill("Something else");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Debian, Python 3.12")).toBeVisible();
  // Each field lines up with its button at the bottom.
  await page.getByRole("button", { name: "Edit profile" }).click();
  const bottom = async (l: ReturnType<Page["locator"]>) => {
    const box = (await l.boundingBox())!;
    return Math.round(box.y + box.height);
  };
  for (const [field, name] of [
    ["Add a skill", "Add"],
    ["Email for Gravatar", "Get it from Gravatar"],
    ["GitHub", "Import GitHub"],
  ] as const)
    expect(await bottom(page.getByLabel(field, { exact: true }))).toBe(
      await bottom(page.getByRole("button", { name, exact: true })),
    );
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
  await page.getByRole("button", { name: "Edit profile" }).click();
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
  await expect(page.locator(".skills")).toContainText(/Learning\s*ruby/);
  await accessible(page);
  await page.getByRole("button", { name: "Edit profile" }).click();
  await expect(page.getByLabel("Level ruby")).toHaveValue("learning");
  await expect(page.getByLabel("Level sql")).toHaveValue("comfortable");
  await page.getByRole("button", { name: "Remove GitHub" }).click();
  await expect(page.getByText("A fork")).toHaveCount(0);
  await expect(page.getByLabel("Level ruby")).toBeVisible();
});
test("show a picture, and see new replies from anywhere", async ({ page }) => {
  await page.goto("/profile");
  await page.getByRole("button", { name: "Edit profile" }).click();
  await accessible(page);
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  await page.locator("np-person input[type=file]").setInputFiles({
    ...{ name: "me.png", mimeType: "image/png" },
    buffer: Buffer.from(png, "base64"),
  });
  await expect(page.locator("header np-avatar img")).toBeVisible();
  await page.reload();
  const image = page.locator("header np-avatar img");
  await expect
    .poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBe(1);
  await page.getByRole("button", { name: "Edit profile" }).click();
  await page.getByRole("button", { name: "Use a pattern" }).click();
  await expect(image).toHaveCount(0);
  // A reply that is on screen is read. Marked as unread, it stays that way.
  await ask(page, "Why is the tray empty?");
  await page.getByRole("button", { name: "Post and ask Socrates" }).click();
  await expect(page.locator(".comments .event").first()).toBeVisible();
  const tray = page.getByRole("region", { name: "Newest replies" });
  await page.getByRole("button", { name: /^Inbox/ }).click();
  const line = tray.locator("np-message").first();
  await expect(line).toContainText("Why is the tray empty?");
  await expect(line).not.toHaveClass(/unread/);
  await line.getByRole("button", { name: /^Mark as unread/ }).click();
  await expect(line).toHaveClass(/unread/);
  await expect(
    page.getByRole("button", { name: /^Inbox: \d+ unread/ }),
  ).toBeVisible();
  await accessible(page);
  await page.keyboard.press("Escape");
  await expect(tray).toBeHidden();
  await page.goto("/tags");
  await page.getByRole("button", { name: /^Inbox: \d+ unread/ }).click();
  await tray.getByRole("button", { name: "Mark all read" }).click();
  await expect(line).not.toHaveClass(/unread/);
  await line.getByRole("link").click();
  await expect(page.locator("#heading")).toHaveText("Why is the tray empty?");
  await expect(tray).toBeHidden();
});
test("the footer says what this is and where it came from", async ({
  page,
}) => {
  await page.goto("/help");
  const footer = page.getByRole("contentinfo");
  for (const [name, address] of [
    ["GitHub", /NullPointer$/],
    ["GitHub Actions", /\/actions$/],
    [/^Commit [0-9a-f]{10}/, /\/commit\/[0-9a-f]{10}$/],
    ["AI credits", /\/ai\/$/],
    [/^Colophon/, /\/colophon\/$/],
  ] as const)
    await expect(
      footer.getByRole("link", { name, exact: true }),
    ).toHaveAttribute("href", address);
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
  // Now it passes, so the moderator votes for it. The author can vote too.
  await page.getByRole("button", { name: "Check my question" }).click();
  await expect(page.getByText(/voted up by\s+Socrates/)).toBeVisible();
  const votes = page.getByRole("group", { name: "Votes" }).first();
  await expect(votes).toContainText("1");
  await votes.getByRole("button", { name: "Vote up" }).click();
  await expect(votes).toContainText("2");
  await accessible(page);
  await reply.fill("It runs every night.");
  await reply.press("Control+Enter");
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Reject" }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByText("Your question is unchanged.")).toBeVisible();
  await page.getByRole("button", { name: "Bring back" }).click();
  await expect(card).toBeVisible();
});
