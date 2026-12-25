import {
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { DestroyRef } from "@angular/core";
import { RouterLink } from "@angular/router";
import { starters } from "../contracts/roles.ts";
import { clis, type CliName, type Profile } from "../contracts/index.ts";
import { api, outside } from "./api";
import { Avatar } from "./avatar";
import { cache } from "./connection";
import { load, save, settings } from "./settings";
import { translate } from "./translations";
import { VoiceTrial } from "./trial";

const apps = { claude: "Claude Code", codex: "Codex" };
/** The first visit: who should answer? Nobody is chosen for you. */
@Component({
  selector: "np-welcome",
  imports: [Avatar, RouterLink, VoiceTrial],
  template: `
    <section class="card stack welcome">
      <h2>{{ t("Welcome. Who should answer your questions?") }}</h2>
      @if (!chosen()) {
        <p>
          {{
            t(
              "Choose one or more. They answer separately, and you can change this at any time."
            )
          }}
        </p>
        @for (a of found(); track a.id) {
          <label class="who">
            <input
              type="checkbox"
              [checked]="picked().includes(a.id)"
              [disabled]="!a.ready"
              (change)="toggle(a.id)"
            />
            <np-avatar [bot]="a.id" [size]="32" />
            <span
              >{{ a.name }}<br /><small>{{ t(a.state) }}</small></span
            >
            @if (!a.ready && !looking()) {
              <a routerLink="/settings" [queryParams]="{ model: a.id }">{{
                t("Set up")
              }}</a>
            }
          </label>
        }
        <p>
          <small>{{
            t(
              "They run with the app and sign-in on this computer, and count toward your plan."
            )
          }}</small>
        </p>
        <div class="row">
          <button
            type="button"
            class="primary"
            [disabled]="!picked().length || busy()"
            (click)="start()"
          >
            {{ t("Let them answer") }}
          </button>
          <a
            routerLink="/settings"
            [queryParams]="{ model: 'openrouter' }"
            fragment="models"
            >{{ t("Connect OpenRouter") }}</a
          >
          <a
            routerLink="/settings"
            [queryParams]="{ model: 'ollama' }"
            fragment="models"
            >{{ t("Connect Ollama") }}</a
          >
          <button type="button" class="link" (click)="look()">
            {{ t("Just look around, without a model") }}
          </button>
          <button type="button" class="link" (click)="leave.emit()">
            {{ t("Not now") }}
          </button>
        </div>
      } @else {
        <p>
          {{
            t(
              "Done. Ask your first question, or test them first to be sure that they reply."
            )
          }}
        </p>
        @for (v of chosen(); track v.id) {
          <div class="who">
            <np-avatar [bot]="v.id" [size]="32" /> <b>{{ v.name }}</b>
            <np-trial [voice]="v" [lang]="lang()" />
          </div>
        }
        <div class="row">
          <button type="button" class="primary" (click)="ask.emit()">
            {{ t("Ask a question") }}
          </button>
          <button type="button" class="link" (click)="leave.emit()">
            {{ t("Close") }}
          </button>
        </div>
      }
      <p role="status">{{ t(message()) }}</p>
    </section>
  `,
})
export class Welcome {
  lang = input("en");
  voices = input<Profile[]>([]);
  changed = output();
  ask = output();
  leave = output();
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  picked = signal<CliName[]>([]);
  chosen = signal<Profile[] | null>(null);
  busy = signal(false);
  looking = signal(true);
  message = signal("");
  found = computed(() =>
    clis.map((id) => {
      const app = cache()?.apps.find((a) => a.id === id);
      const state = this.looking()
        ? "Checking…"
        : !app?.found
          ? "Not installed"
          : app.auth === "ready"
            ? "Installed and signed in"
            : app.auth === "signed-out"
              ? "Signed out"
              : "Could not check sign-in";
      const ready = !this.looking() && !!app?.found && app.auth === "ready";
      return { id, name: apps[id], state, ready };
    }),
  );
  constructor() {
    let gone = false;
    inject(DestroyRef).onDestroy(() => (gone = true));
    void Promise.all([
      load(),
      cache() ? undefined : api("cli").then((data) => cache.set(data)),
    ])
      .catch(() => {})
      .finally(() => {
        if (!gone) this.looking.set(false);
      });
  }
  outside = outside;
  toggle(id: CliName) {
    this.picked.update((all) =>
      all.includes(id) ? all.filter((x) => x !== id) : [...all, id],
    );
  }
  async start() {
    this.busy.set(true);
    this.message.set("");
    try {
      const names: Profile[] = [];
      for (const id of this.picked()) {
        const p = this.voices().find((v) => v.id === id);
        if (!p) continue;
        const ready = { ...p, model: p.model || starters[id]! };
        await api("profile", ready);
        names.push(ready);
      }
      const answering = [
        ...new Set([...settings()!.answering, ...names.map((n) => n.id)]),
      ];
      if (!(await save({ answering }))) throw Error("save");
      this.chosen.set(names);
      this.changed.emit();
    } catch {
      this.message.set("Could not save");
    } finally {
      this.busy.set(false);
    }
  }
  async look() {
    if (await save({ testing: true })) this.changed.emit();
    else this.message.set("Could not save");
  }
}
