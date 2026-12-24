import { Component, computed, input, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import {
  counts,
  findings,
  groups,
  heads,
  lightNames,
  names,
  report,
  worst,
  type Check,
  type Diagnosis,
  type Group,
  type Light,
} from "../contracts/doctor.ts";
import { redact } from "../contracts/index.ts";
import { api, demo, outdated } from "./api";
import { ProblemReport } from "./report";
import { run } from "./snippets";
import { translate } from "./translations";

const severity: Light[] = ["red", "yellow", "green", "gray"];

/** Every check as a light, with what to do about it. */
@Component({
  selector: "np-doctor",
  imports: [ProblemReport, RouterLink],
  template: `
    <h1>{{ t("Doctor") }}</h1>
    <p>
      {{
        t(
          "Checks what can go wrong and says what to do. It only looks and never changes anything. The report has no questions, answers or keys in it."
        )
      }}
    </p>
    <div class="row">
      <button
        type="button"
        class="primary"
        [disabled]="busy()"
        (click)="check()"
      >
        {{ t(busy() ? "Checking…" : "Check again") }}
      </button>
      @if (!demo) {
        <button type="button" [disabled]="busy()" (click)="check(true)">
          {{ t("Ask the internet too") }}
        </button>
      }
      <button type="button" [disabled]="busy() || !seen()" (click)="copy()">
        {{ t("Copy the report") }}
      </button>
      <button
        type="button"
        [disabled]="busy() || !seen()"
        (click)="telling.set(true)"
      >
        {{ t("Report a problem") }}
      </button>
      <span role="status">{{ t(message()) }}</span>
    </div>
    @if (!demo) {
      <p>
        <small>{{
          t(
            "Asking the internet looks for a new version at GitHub and asks OpenRouter whether your key works. That is free."
          )
        }}</small>
      </p>
    }
    @if (telling() && seen(); as s) {
      <np-report [lang]="lang()" [seen]="s" (closed)="telling.set(false)" />
    }
    @if (demo) {
      <p>
        {{
          t(
            "This is the demo, so only your browser is checked. The installed app checks much more."
          )
        }}
      </p>
    }
    @if (seen(); as s) {
      <div class="verdict row" role="status">
        <span class="light" [class]="overall()" aria-hidden="true"></span>
        <strong>{{ t(heads[overall()]) }}</strong>
        <span>
          @for (c of totals(); track c[0]) {
            @if (c[1]) {
              <span class="total">{{ c[1] }} × {{ t(lights[c[0]]) }}</span>
            }
          }
        </span>
      </div>
      @for (g of sections(); track g.key) {
        <h2>{{ t(g.title) }}</h2>
        <ul class="checks">
          @for (c of g.checks; track c.id) {
            <li>
              <span class="light" [class]="c.light" aria-hidden="true"></span>
              <div class="grow">
                <strong>{{ t(c.name) }}</strong>
                <span class="state">{{ t(lights[c.light]) }}</span>
                <p>
                  {{ t(text(c)[0]!) }}
                  @if (c.facts) {
                    <code>{{ c.facts }}</code>
                  }
                </p>
                @if (text(c)[1]; as todo) {
                  <p class="todo">
                    → {{ t(todo) }}
                    @if (c.command) {
                      <code class="token">{{ c.command }}</code>
                    }
                    @if (text(c)[2]; as page) {
                      <a
                        [routerLink]="page.split('#')[0]"
                        [fragment]="page.split('#')[1]"
                        >{{ t("Go there") }}</a
                      >
                    }
                  </p>
                }
              </div>
            </li>
          }
        </ul>
      }
    }
    @if (!demo) {
      <h2>{{ t("When NullPointer does not start") }}</h2>
      <p>
        {{
          t("The doctor also works in a terminal, in the NullPointer folder:")
        }}
        <code>npm run doctor</code>
      </p>
    }
  `,
})
export class Doctor {
  lang = input("en");
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  demo = demo;
  heads = heads;
  lights = lightNames;
  seen = signal<Diagnosis | null>(null);
  busy = signal(false);
  message = signal("");
  telling = signal(false);
  overall = computed(() => worst(this.seen()?.checks ?? []));
  totals = computed(() => counts(this.seen()?.checks ?? []));
  /** Problems first, and each group in its own place. */
  sections = computed(() =>
    (Object.keys(groups) as Group[]).flatMap((key) => {
      const checks = (this.seen()?.checks ?? [])
        .filter((c) => c.group === key)
        .sort((a, b) => severity.indexOf(a.light) - severity.indexOf(b.light));
      return checks.length ? [{ key, title: groups[key], checks }] : [];
    }),
  );
  text = (c: Check) => findings[c.say] as string[];
  constructor() {
    void this.check();
  }
  async check(online = false) {
    this.busy.set(true);
    this.message.set("");
    const [server, browser] = await Promise.all([
      demo
        ? undefined
        : api<Diagnosis>("doctor" + (online ? "?online=1" : "")).catch(
            (): Diagnosis => ({
              ...{ at: new Date().toISOString(), online },
              checks: [
                {
                  ...{ id: "running", group: "program", light: "red" },
                  ...{ name: names.running, say: "not-running" },
                  command: "npm start",
                },
              ],
            }),
          ),
      this.browser(),
    ]);
    const checks = [...(server?.checks ?? []), ...browser];
    // Compared here, because only this side sees both clocks.
    if (server) {
      const minutes = Math.round((Date.now() - Date.parse(server.at)) / 60_000);
      checks.push(
        Math.abs(minutes) >= 5
          ? this.mine("clock", "yellow", "clock-off", `${minutes} min`)
          : this.mine("clock", "green", "ok"),
      );
    }
    this.seen.set({
      ...{ at: server?.at ?? new Date().toISOString(), online, checks },
    });
    this.busy.set(false);
  }
  private mine(
    id: keyof typeof names,
    light: Light,
    say: Check["say"],
    facts?: string,
  ): Check {
    return {
      ...{ id, group: "browser", light, name: names[id], say },
      ...(facts ? { facts } : {}),
    };
  }
  /** What only the browser can tell. */
  private async browser(): Promise<Check[]> {
    const began = performance.now();
    await api("inbox").catch(() => {});
    const took = Math.round(performance.now() - began);
    let kept: boolean;
    try {
      localStorage.setItem("doctor", "1");
      kept = localStorage.getItem("doctor") === "1";
      localStorage.removeItem("doctor");
    } catch {
      kept = false;
    }
    const runs = await new Promise<boolean>((done) => {
      let said = false;
      const stop = run(
        "console.log(6 * 7)",
        (line) => (said ||= line.text.includes("42")),
        () => done(said),
      );
      setTimeout(() => {
        done(false);
        stop();
      }, 5000);
    });
    return [
      outdated()
        ? this.mine("version", "red", "version-old")
        : this.mine("version", "green", "ok"),
      took > 1500
        ? this.mine("speed", "yellow", "speed-slow", `${took} ms`)
        : this.mine("speed", "green", "ok", `${took} ms`),
      kept
        ? this.mine("storage", "green", "ok")
        : this.mine("storage", "yellow", "storage-off"),
      runs
        ? this.mine("sandbox", "green", "ok")
        : this.mine("sandbox", "yellow", "sandbox-off"),
    ];
  }
  async copy() {
    try {
      await navigator.clipboard.writeText(redact(report(this.seen()!)));
      this.message.set("Copied");
    } catch {
      this.message.set("Could not copy. Use npm run doctor -- --report");
    }
  }
}
