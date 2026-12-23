import { bootstrapApplication } from "@angular/platform-browser";
import { Component } from "@angular/core";
import {
  provideRouter,
  RouterOutlet,
  withInMemoryScrolling,
} from "@angular/router";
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
      withInMemoryScrolling({
        scrollPositionRestoration: "enabled",
        anchorScrolling: "enabled",
      }),
    ),
  ],
});
