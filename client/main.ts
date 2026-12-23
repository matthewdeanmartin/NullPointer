import { bootstrapApplication } from "@angular/platform-browser";
import { Component } from "@angular/core";
import {
  provideRouter,
  RouterOutlet,
  withHashLocation,
  withInMemoryScrolling,
} from "@angular/router";
import { demo } from "./api";
import { Workspace } from "./workspace";

@Component({
  selector: "np-root",
  imports: [RouterOutlet],
  template: "<router-outlet />",
})
class Root {}
bootstrapApplication(Root, {
  providers: [
    provideRouter(
      [
        ...[
          "",
          "tags",
          "users",
          "saved",
          "settings",
          "publish",
          "inbox",
          "profile",
          "help",
          "q/:id",
        ].map((path) => ({
          path,
          component: Workspace,
          canDeactivate: [(w: Workspace) => w.flush()],
        })),
        { path: "**", redirectTo: "" },
      ],
      // A static host has no page for /q/something, so the demo uses #/q/…
      ...(demo ? [withHashLocation()] : []),
      withInMemoryScrolling({
        scrollPositionRestoration: "enabled",
        anchorScrolling: "enabled",
      }),
    ),
  ],
});
