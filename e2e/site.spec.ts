import { test, expect } from "@playwright/test";
import fastify from "fastify";
import files from "@fastify/static";
import { resolve } from "node:path";

test("demo search, links and tag archives under Pages prefix", async ({
  page,
}) => {
  const app = fastify();
  await app.register(files, {
    root: resolve("dist/demo"),
    prefix: "/NullPointer/",
  });
  const url = await app.listen({ host: "127.0.0.1", port: 0 });
  try {
    const errors: string[] = [];
    page.on("response", (response) => {
      if (response.status() >= 400) errors.push(response.url());
    });
    await page.goto(url + "/NullPointer/");
    await expect(page.getByText("Read-only demo")).toBeVisible();
    await page.getByRole("searchbox").fill("excluded");
    await page.getByRole("button", { name: "Search" }).click();
    await page.locator("#matches a").click({ timeout: 5000 });
    await expect(page.getByText(/Moderator comment/)).toBeVisible();
    await page.getByRole("link", { name: "Python", exact: true }).click();
    await expect(page.locator("article")).toHaveCount(1);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
