import { request, type FullConfig, type Page } from "@playwright/test";
import { expect } from "@playwright/test";

async function set(base: string, testing: boolean) {
  const api = await request.newContext({ baseURL: base });
  const start = { headers: { "x-nullpointer": "start" } };
  const { session } = await (await api.get("/api/session", start)).json();
  const res = await api.post("/api/settings", {
    headers: { "x-nullpointer": session },
    data: { testing },
  });
  expect(res.ok()).toBe(true);
  await api.dispose();
}
/** Test mode, so Socrates answers and no test can reach a model. */
export default (config: FullConfig) =>
  set(config.projects[0]!.use.baseURL!, true);
/** For the few tests about real voices, which they never ask anything. */
export async function withVoices(base: string, run: () => Promise<void>) {
  await set(base, false);
  try {
    await run();
  } finally {
    await set(base, true);
  }
}
/** Socrates only answers after two replies. */
export async function answerFrom(page: Page) {
  const cards = page.locator("article.card");
  const before = await cards.count();
  const said = page.locator(".comments").first().locator(".event");
  await page
    .locator(".helper")
    .getByRole("button", { name: "Ask Socrates" })
    .click();
  await expect(said).toHaveCount(1);
  const reply = page.getByLabel("Add a comment").first();
  for (const [i, text] of ["It happens daily", "Only on Mondays"].entries()) {
    await reply.fill(text);
    await reply.press("Control+Enter");
    // Mine each time, and one from Socrates in between.
    await expect(said).toHaveCount(i ? 4 : 3);
  }
  await expect(cards).toHaveCount(before + 1);
}
