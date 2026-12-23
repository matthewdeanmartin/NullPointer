import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// CI has no vendor apps or logins, so their reported state is supplied here.
async function apps(page: Page, auth: string) {
  await page.route("**/api/cli", (route) =>
    route.fulfill({
      json: {
        apps: [
          {
            id: "claude",
            found: true,
            path: "/opt/example/claude",
            version: "9.9.9",
            auth,
            method: auth === "ready" ? "Claude subscription" : undefined,
          },
          { id: "codex", found: false, auth: "unknown" },
        ],
        others: ["gemini"],
        login: {},
      },
    }),
  );
}
for (const colorScheme of ["light", "dark"] as const)
  test(`help and settings are accessible in ${colorScheme} mode`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await apps(page, "signed-out");
    for (const path of ["help", "settings", "", "users", "tags", "profile"]) {
      await page.goto("/" + path);
      await expect(page.locator("h1")).toBeVisible();
      if (path === "settings") {
        await page.getByRole("button", { name: "Claude", exact: true }).click();
        await expect(page.getByText("Signed out")).toBeVisible();
      }
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations
          .filter((v) => ["serious", "critical"].includes(v.impact || ""))
          .map((v) => [path, v.id, v.nodes.map((n) => n.target)]),
      ).toEqual([]);
    }
  });
test("OpenRouter starts with a model and only assumes a known host", async ({
  page,
}) => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "OpenRouter", exact: true }).click();
  const model = page.getByLabel("Model ID");
  const host = page.getByLabel("Host");
  await expect(model).toHaveValue("openai/gpt-6-luna");
  await expect(host).toHaveValue("openai");
  await model.fill("example/open-model");
  await expect(host).toHaveValue("");
  await host.fill("chosen");
  await model.fill("openai/gpt-6-luna");
  await expect(host).toHaveValue("chosen");
});
test("an edited rubric appears in Help and can be restored", async ({
  page,
}) => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "When to ask first" }).click();
  const rubric = page.getByRole("textbox", { name: "When to ask first" });
  await rubric.fill("Reject puns.");
  await page.getByRole("button", { name: "Save prompt" }).click();
  await expect(page.getByText("Saved", { exact: true }).last()).toBeVisible();
  await page.getByRole("link", { name: "Help", exact: true }).click();
  await expect(page.getByText("Reject puns.")).toBeVisible();
  await expect(page.getByText("This is your edited text.")).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("button", { name: /When to ask first/ }).click();
  await page.getByRole("button", { name: "Restore default" }).click();
  await expect(rubric).toHaveValue(/What each type needs/);
});
test("connect an app from the home page and choose its effort", async ({
  page,
}) => {
  await apps(page, "ready");
  await page.goto("/");
  await page.getByRole("link", { name: "Connect Claude" }).click();
  await expect(page.getByText("Signed in", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Model ID")).toHaveValue("sonnet");
  await page.getByLabel("Effort").selectOption("low");
  await page.getByRole("button", { name: "Save & activate" }).click();
  await expect(page.locator("select.mode")).toHaveValue("claude");
  await page.reload();
  await expect(page.getByLabel("Effort")).toHaveValue("low");
  await page.getByRole("link", { name: "Voices", exact: true }).click();
  await expect(page.getByText(/Claude · sonnet\s+· Signed in/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect Claude" })).toHaveCount(
    0,
  );
  await page.locator("select.mode").selectOption("practice");
  await expect(page.locator("select.mode")).toHaveValue("practice");
});
