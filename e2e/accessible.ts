import { expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/** WCAG 2.2 AA and axe's own advice, at every level of impact. */
export async function accessible(page: Page) {
  // Halfway down, the fixed header covers things that can be scrolled free.
  await page.evaluate(() => {
    scrollTo(0, 0);
  });
  const axe = new AxeBuilder({ page });
  // An open dialog blocks the page behind it, which axe does not know.
  if (await page.locator("dialog[open]").count()) axe.include("dialog[open]");
  const { violations } = await axe
    .withTags([
      ...["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      "best-practice",
    ])
    .analyze();
  expect(violations.map((v) => [v.id, v.nodes.map((n) => n.html)])).toEqual([]);
}
