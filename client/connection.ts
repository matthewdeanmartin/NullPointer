import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import type { Cli, CliName, Settings } from "../contracts/index.ts";
import { api, outside } from "./api";
import { translate } from "./translations";

type Login = { running?: CliName; last?: { name: CliName; ok: boolean } };
const about = {
  claude: {
    app: "Claude Code",
    company: "Anthropic",
    login: "claude auth login",
    install: "https://code.claude.com/docs/en/setup",
    terms: "https://code.claude.com/docs/en/legal-and-compliance",
    plan: "Sign in with a Claude plan",
    api: "Sign in with API billing",
  },
  codex: {
    app: "Codex",
    company: "OpenAI",
    login: "codex login",
    install: "https://learn.chatgpt.com/docs/codex/cli",
    terms: "https://learn.chatgpt.com/docs/auth",
    plan: "Sign in with ChatGPT",
    api: "",
  },
};
// Kept between visits so opening Settings again does not start more programs.
export const cache = signal<{ apps: Cli[]; others: string[] } | null>(null);

@Component({
  selector: "np-connection",
  imports: [FormsModule],
  template: `
    <div class="connection" [attr.aria-busy]="checking()">
      <div class="row">
        <strong>{{ info().app }}</strong>
        <span
          class="pill"
          [class.off]="app()?.auth !== 'ready'"
          role="status"
          >{{ t(state()) }}</span
        >
        <div class="grow"></div>
        <button type="button" (click)="check()" [disabled]="checking()">
          {{ t(app() ? "Check again" : "Check now") }}
        </button>
      </div>
      @if (app(); as a) {
        @if (a.found) {
          <p>
            <small
              >{{ a.path }} · {{ a.version }}
              @if (a.method) {
                · {{ t(a.method) }}
              }
            </small>
          </p>
          @if (a.instructions) {
            <p class="warning">
              {{ t("Codex also sends this file with every request:") }}
              {{ a.instructions }}
            </p>
          }
          @if (a.auth !== "ready" && outside()) {
            <p>
              {{ t("Sign in on the computer that runs NullPointer.") }}
            </p>
          } @else if (a.auth !== "ready") {
            @if (waiting()) {
              <p role="status">
                {{ t("Finish signing in on the page that opened.") }}
              </p>
              <button type="button" (click)="cancel()">
                {{ t("Cancel") }}
              </button>
            } @else {
              <div class="row">
                <button
                  type="button"
                  class="primary"
                  (click)="signIn('subscription')"
                >
                  {{ t(info().plan) }}
                </button>
                @if (info().api) {
                  <button type="button" (click)="signIn('api')">
                    {{ t(info().api) }}
                  </button>
                }
              </div>
              @if (failed()) {
                <p class="warning" role="alert">
                  {{ t("Sign-in did not finish. You can run it yourself:") }}
                  <code>{{ info().login }}</code>
                </p>
              }
              <p>
                <small
                  >{{ t("Or run this in a terminal, then check again:") }}
                  <code>{{ info().login }}</code></small
                >
              </p>
            }
          }
        } @else {
          <p>
            {{ t("Not found on this computer.") }}
            <a [href]="info().install" target="_blank" rel="noopener noreferrer"
              >{{ t("Install") }} {{ info().app }}</a
            >
          </p>
        }
      }
      @if (error()) {
        <p class="warning" role="alert">{{ t(error()) }}</p>
      }
      <p>
        <small
          >{{
            t(
              "NullPointer starts your own unmodified copy. It can read and post in NullPointer and has no access to your files, shell or the web. Sign-in happens on the company's page. NullPointer never sees your password, code or token. Requests count toward your plan."
            )
          }}
          <a [href]="info().terms" target="_blank" rel="noopener noreferrer"
            >{{ info().company }} · {{ t("Terms") }}</a
          ></small
        >
      </p>
      @if (settings(); as s) {
        <label
          ><input
            type="checkbox"
            [ngModel]="s.autodetect"
            (ngModelChange)="save({ autodetect: $event })"
          />
          {{ t("Find installed apps automatically") }}</label
        >
        <div class="row" [hidden]="outside()">
          <label class="grow"
            >{{ t("Program location")
            }}<input
              [(ngModel)]="path"
              [placeholder]="t('Leave blank to search')"
          /></label>
          <button
            type="button"
            [disabled]="path.trim() === s.paths[id()]"
            (click)="savePath()"
          >
            {{ t("Save location") }}
          </button>
        </div>
      }
      @if (others().length) {
        <p>
          <small
            >{{ t("Also installed, not supported yet:") }}
            {{ others().join(", ") }}</small
          >
        </p>
      }
    </div>
  `,
})
export class Connection {
  id = input.required<CliName>();
  lang = input("en");
  outside = outside;
  t = (key: string) => translate(key, this.lang());
  settings = signal<Settings | null>(null);
  checking = signal(false);
  waiting = signal(false);
  failed = signal(false);
  error = signal("");
  path = "";
  info = computed(() => about[this.id()]);
  app = computed(() => cache()?.apps.find((a) => a.id === this.id()));
  others = computed(() => cache()?.others ?? []);
  state = computed(() => {
    if (this.checking()) return "Checking…";
    const app = this.app();
    if (!app) return "Not checked";
    if (!app.found) return "Not installed";
    return {
      ready: "Signed in",
      "signed-out": "Signed out",
      unknown: "Could not check sign-in",
    }[app.auth];
  });
  private timer?: ReturnType<typeof setTimeout>;
  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
    effect(() => {
      this.path = this.settings()?.paths[this.id()] ?? "";
      this.failed.set(false);
      this.error.set("");
    });
    void this.guard(async () => {
      const s = await api<Settings>("settings");
      this.settings.set(s);
      if (s.autodetect && !cache()) await this.check();
    });
  }
  private async guard(fn: () => Promise<void>) {
    this.error.set("");
    try {
      await fn();
    } catch {
      this.error.set("Could not complete this step. Check the location.");
    }
  }
  check() {
    return this.guard(async () => {
      this.checking.set(true);
      try {
        const data = await api("cli");
        cache.set(data);
        if (data.login.running) this.poll();
      } finally {
        this.checking.set(false);
      }
    });
  }
  save(change: object) {
    return this.guard(async () =>
      this.settings.set(await api("settings", change)),
    );
  }
  savePath() {
    return this.guard(async () => {
      this.settings.set(
        await api("settings", { paths: { [this.id()]: this.path.trim() } }),
      );
      await this.check();
    });
  }
  signIn(method: string) {
    this.failed.set(false);
    return this.guard(async () => {
      await api("cli/login", { id: this.id(), method });
      this.poll();
    });
  }
  cancel() {
    return this.guard(async () => {
      await api("cli/cancel", {});
    });
  }
  private poll() {
    this.waiting.set(true);
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () =>
        void this.guard(async () => {
          const s = await api<Login>("cli/login");
          if (s.running) return this.poll();
          this.waiting.set(false);
          this.failed.set(!s.last?.ok);
          await this.check();
        }),
      1000,
    );
  }
}
