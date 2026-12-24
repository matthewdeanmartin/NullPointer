import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";

/** Retakes the product page's pictures from the demo. Run npm run pages:serve first. */
const port = process.env["PORT"] ?? 4318;
const site = `http://127.0.0.1:${port}/NullPointer/demo/#/q/`;
const file = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const browser = await chromium.launch();
for (const [name, thread, width, height, hide] of [
  ["thread.png", "slow-dedupe", 1280, 860, ""],
  ["socrates.png", "rewrite-service", 900, 760, "aside{display:none}"],
] as const) {
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: "light",
    deviceScaleFactor: 1.5,
  });
  // The same look in December as in the rest of the year.
  await page.addInitScript(() => {
    localStorage.setItem("look", "off");
  });
  await page.goto(site + thread);
  await page.locator("#heading").waitFor();
  await page.addStyleTag({
    content: `.demoBar,.primary-nav{display:none!important}${hide}`,
  });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: file(name) });
}
await browser.close();
