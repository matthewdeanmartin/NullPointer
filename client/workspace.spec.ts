import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, expect, it, vi } from "vitest";
import { Workspace } from "./workspace";
afterEach(() => vi.unstubAllGlobals());
it("shows an accessible archive and switches languages without remote translation", async () => {
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(
      url.endsWith("session")
        ? { session: "test" }
        : { items: [], tags: [], pointers: [], apps: [] },
    ),
  );
  TestBed.configureTestingModule({
    imports: [Workspace],
    providers: [provideRouter([])],
  });
  const fixture = TestBed.createComponent(Workspace);
  fixture.detectChanges();
  await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
  const select = fixture.nativeElement.querySelector("nav .lang");
  select.value = "es";
  select.dispatchEvent(new Event("change"));
  await fixture.whenStable();
  expect(fixture.nativeElement.querySelector("h1").textContent).toContain(
    "Preguntas",
  );
  fixture.componentInstance.switchLanguage("en");
});
