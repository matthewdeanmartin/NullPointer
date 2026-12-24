import { test, expect, type Page } from "@playwright/test";
import { accessible } from "./accessible.ts";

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
      await accessible(page);
    }
  });
test("the hub's guide has a certificate, commands and a code", async ({
  page,
}) => {
  // The tests run without a hub, so its part is played.
  await page.goto("/connect");
  await expect(page.getByText("npm run local:hub")).toBeVisible();
  await accessible(page);
  const hub = {
    ...{ url: "https://nullpointer.local/", address: "192.168.1.48" },
    ...{ problem: "", announced: true },
    trust: { sha256: "AB:CD:EF:01:23:45:67:89:FF", sha1: "A1B2" },
  };
  await page.route("**/api/devices", (route) =>
    route.fulfill({ json: { hub, devices: [] } }),
  );
  await page.route("**/api/devices/code", (route) =>
    route.fulfill({ json: { code: "ABCD-2345" } }),
  );
  await page.goto("/settings");
  await page.getByRole("link", { name: "Connect another computer" }).click();
  await expect(page.getByText("ABCD EF01 2345 6789")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Download the certificate" }),
  ).toHaveAttribute("href", "/nullpointer-home.crt");
  await expect(page.locator("pre").first()).toContainText("Import-Certificate");
  await page.getByRole("button", { name: /Ubuntu/ }).click();
  await expect(page.locator("pre").first()).toContainText("libnss3-tools");
  await page.getByText("What trusting it means").click();
  await expect(page.getByText(/-D -n "NullPointer home"/)).toBeVisible();
  await page.getByRole("button", { name: "Pair a browser" }).click();
  await expect(page.getByText("ABCD-2345")).toBeVisible();
  await accessible(page);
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
  await page.getByRole("button", { name: "Save voice" }).click();
  const answers = (name: string) =>
    page.getByRole("checkbox", { name: "Answers: " + name, exact: true });
  await expect(answers("Claude")).toBeChecked();
  await page.reload();
  await expect(page.getByLabel("Effort")).toHaveValue("low");
  await page.getByRole("link", { name: "Voices", exact: true }).click();
  await expect(page.getByText(/Claude · sonnet\s+· Signed in/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect Claude" })).toHaveCount(
    0,
  );
  await answers("Practice").check();
  await answers("Claude").uncheck();
  await expect(page.locator("np-roles").getByText("Saved")).toBeVisible();
  await page.waitForLoadState("networkidle");
});
