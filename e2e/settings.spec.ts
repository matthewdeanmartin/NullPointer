import { test, expect, type Page } from "@playwright/test";
import { accessible } from "./accessible.ts";
import { withVoices } from "./setup.ts";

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
    baseURL,
  }) => {
    await page.emulateMedia({ colorScheme });
    await apps(page, "signed-out");
    await withVoices(baseURL!, async () => {
      for (const path of ["help", "settings", "", "users", "tags", "profile"]) {
        await page.goto("/" + path);
        await expect(page.locator("h1")).toBeVisible();
        if (path === "settings") {
          await page
            .getByRole("button", { name: "Claude", exact: true })
            .click();
          await expect(page.getByText("Signed out")).toBeVisible();
        }
        await accessible(page);
      }
    });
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
  await page.getByRole("button", { name: "macOS" }).click();
  await expect(page.getByText(/Keychain Access/)).toHaveCount(2);
  await expect(page.getByText(/Firefox on Linux/)).toHaveCount(0);
  await page.getByRole("button", { name: "Pair a browser" }).click();
  await expect(page.getByText("ABCD-2345")).toBeVisible();
  await accessible(page);
});
test("the doctor finds what is wrong and says what to do", async ({
  page,
  browserName,
}) => {
  await page.goto("/help");
  await page.getByRole("link", { name: /See the doctor/ }).click();
  await expect(page.locator("h1")).toHaveText("Doctor");
  const row = (name: string) =>
    page.locator(".checks li").filter({
      has: page.getByText(name, { exact: true }),
    });
  await expect(row("Database")).toContainText("Good", { timeout: 25_000 });
  // The tests run in test mode, and it has noticed.
  await expect(row("Who answers")).toContainText("Look at this");
  await expect(row("Running snippets")).toContainText("Good");
  await expect(row("Browser storage")).toContainText("Good");
  await expect(row("Page and server")).toContainText("Good");
  await accessible(page);
  // WebKit authorizes the write from the click, without a separate permission.
  await page
    .context()
    .grantPermissions(
      browserName === "webkit"
        ? ["clipboard-read"]
        : ["clipboard-read", "clipboard-write"],
    );
  await page.getByRole("button", { name: "Copy the report" }).click();
  await expect(page.getByText("Copied")).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("[Look at this] Who answers: Test mode is on.");
  await page.getByRole("button", { name: "Report a problem" }).click();
  await page.getByLabel("What happened?").fill("It sings");
  const report = page.getByRole("link", { name: "Continue on GitHub" });
  await expect(report).toHaveAttribute("href", /template=bug\.yml.*It\+sings/);
  await accessible(page);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(report).toHaveCount(0);
  await row("Who answers").getByRole("link", { name: "Go there" }).click();
  await expect(page.getByLabel("Let Socrates play every voice")).toBeVisible();
  // Without a server it still says something useful.
  await page.route("**/api/doctor", (route) => route.abort());
  await page.goto("/doctor");
  await expect(row("Running copy")).toContainText("npm start", {
    timeout: 15_000,
  });
  await expect(page.getByText("Something is broken")).toBeVisible();
  await accessible(page);
});
test("a first visit asks who should answer", async ({ page, baseURL }) => {
  await apps(page, "ready");
  await withVoices(baseURL!, async () => {
    // Other tests have filled this archive, so it is shown empty.
    await page.route("**/api/archive?*", async (route) => {
      const data = await (await route.fetch()).json();
      await route.fulfill({ json: { ...data, items: [] } });
    });
    await page.goto("/");
    const box = page.locator("np-welcome");
    await expect(box).toContainText("Who should answer your questions?");
    const claude = box.getByRole("checkbox", { name: /Claude Code/ });
    // Installed and ready, and still nobody is chosen for you.
    await expect(claude).toBeEnabled();
    await expect(claude).not.toBeChecked();
    await expect(box.getByRole("checkbox", { name: /Codex/ })).toBeDisabled();
    await accessible(page);
    await claude.check();
    await box.getByRole("button", { name: "Let them answer" }).click();
    await expect(box).toContainText("Ask your first question");
    await page.route("**/api/profile/test", (route) =>
      route.fulfill({ json: { ok: true, seconds: 3, said: "Hello!" } }),
    );
    await box.getByRole("button", { name: /^Test/ }).click();
    await expect(box).toContainText("It counts toward your plan");
    await box.getByRole("button", { name: "Run the test" }).click();
    await expect(box).toContainText("It works.");
    await accessible(page);
    await box.getByRole("button", { name: "Close" }).last().click();
    await expect(box).toHaveCount(0);
    await page.reload();
    await expect(page.locator("h1")).toHaveText("Questions");
    await expect(box).toHaveCount(0);
    await page.goto("/settings");
    await page
      .getByRole("checkbox", { name: "Answers: Claude", exact: true })
      .uncheck();
    await expect(page.locator("np-roles").getByText("Saved")).toBeVisible();
  });
});
test("leaving test mode opens the requested model without reloading", async ({
  page,
}) => {
  try {
    await page.goto("/settings?model=openrouter");
    await page.getByRole("button", { name: "Turn off test mode" }).click();
    await expect(page.getByLabel("Model ID")).toHaveValue("openai/gpt-6-luna");
    await expect(page.getByLabel("OpenRouter API key")).toBeVisible();
  } finally {
    await page.getByLabel("Let Socrates play every voice").check();
    await expect(page.getByText("Test mode is on.")).toBeVisible();
  }
});
test("OpenRouter setup can find hosts and does not promise answers without a key", async ({
  page,
  baseURL,
}) => {
  await withVoices(baseURL!, async () => {
    await page.route("**/api/key", (r) =>
      r.fulfill({ json: { configured: false } }),
    );
    await page.route("**/api/profile", (r) => r.fulfill({ json: {} }));
    await page.route("**/api/hosts", (r) => r.fulfill({ json: ["azure"] }));
    await page.goto("/");
    await page
      .getByRole("link", { name: "Connect OpenRouter" })
      .first()
      .click();
    await expect(page.getByText("No key saved")).toBeVisible();
    await page.getByLabel("Model ID").fill("openai/gpt-5-nano");
    await page.getByRole("button", { name: "Save voice" }).click();
    await expect(
      page.getByText("Voice saved. Add an OpenRouter key to get answers."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Find hosts" }).click();
    await expect(page.getByLabel("Host", { exact: true })).toHaveValue(
      "openai",
    );
    await page.getByRole("button", { name: "azure", exact: true }).click();
    await expect(page.getByLabel("Host", { exact: true })).toHaveValue("azure");
  });
});
test("OpenRouter starts with a model and only assumes a known host", async ({
  page,
  baseURL,
}) => {
  await withVoices(baseURL!, async () => {
    await page.goto("/settings");
    await page.getByRole("button", { name: "OpenRouter", exact: true }).click();
    const model = page.getByLabel("Model ID");
    await expect(page.getByLabel("OpenRouter API key")).toBeVisible();
    const host = page.getByLabel("Host");
    await expect(model).toHaveValue("openai/gpt-6-luna");
    await expect(host).toHaveValue("openai");
    await model.fill("example/open-model");
    await expect(host).toHaveValue("");
    await host.fill("chosen");
    await model.fill("openai/gpt-6-luna");
    await expect(host).toHaveValue("chosen");
  });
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
  baseURL,
}) => {
  await apps(page, "ready");
  await withVoices(baseURL!, async () => {
    await page.goto("/");
    // Nobody is there to answer, and the page says so.
    await expect(page.getByText("Nobody answers yet")).toBeVisible();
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
    // For Codex a tick is enough.
    await answers("Codex").check();
    const saved = page.locator("np-roles").getByText("Saved");
    await expect(saved).toBeVisible();
    await page.getByRole("radio", { name: "Moderates: Codex" }).check();
    await expect(
      page.getByRole("button", { name: "Have nobody moderate" }),
    ).toBeVisible();
    await expect(saved).toBeVisible();
    await page.reload();
    await expect(answers("Codex")).toBeChecked();
    await accessible(page);
    await page.getByRole("link", { name: "Voices", exact: true }).click();
    await expect(page.getByText(/Claude · sonnet\s+· Signed in/)).toBeVisible();
    await expect(page.getByText(/Codex · gpt-6-luna/)).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Connect Claude" }),
    ).toHaveCount(0);
    await answers("Claude").uncheck();
    await answers("Codex").uncheck();
    await expect(saved).toBeVisible();
    await page.waitForLoadState("networkidle");
  });
  await page.goto("/settings");
  await expect(page.getByText("Test mode is on.")).toBeVisible();
  await page.getByRole("button", { name: "Turn off test mode" }).click();
  await expect(
    page.getByLabel("Let Socrates play every voice"),
  ).not.toBeChecked();
  await page.getByLabel("Let Socrates play every voice").check();
  await expect(page.getByText("Test mode is on.")).toBeVisible();
  await page.waitForLoadState("networkidle");
});
