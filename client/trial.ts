import { Component, input, signal } from "@angular/core";
import type { Profile, Trial } from "../contracts/index.ts";
import { api } from "./api";
import { translate } from "./translations";

/** One small real turn, after saying what it costs. */
@Component({
  selector: "np-trial",
  template: `
    @switch (state()) {
      @case ("idle") {
        <button type="button" (click)="state.set('sure')">
          {{ t("Test") }}<span class="sr"> {{ voice().name }}</span>
        </button>
      }
      @case ("sure") {
        <div class="inset">
          <p>
            {{
              t(
                voice().provider === "ollama"
                  ? "This gives it one real turn on this computer. It costs nothing."
                  : "This gives it one real turn. It counts toward your plan or credit."
              )
            }}
          </p>
          <button type="button" class="primary" (click)="run()">
            {{ t("Run the test") }}
          </button>
          <button type="button" (click)="state.set('idle')">
            {{ t("Cancel") }}
          </button>
        </div>
      }
      @case ("busy") {
        <p role="status">{{ t("Waiting for its reply…") }}</p>
      }
      @default {
        @if (result(); as r) {
          <div [class]="r.ok ? 'success' : 'warning'" role="status">
            <b>{{ t(r.ok ? "It works." : "It did not work.") }}</b>
            {{ r.seconds }} s
            @if (r.said) {
              <p>“{{ r.said }}”</p>
            }
            @if (r.error) {
              <p>{{ t(r.error) }}</p>
            }
            <button type="button" class="link" (click)="state.set('idle')">
              {{ t("Close") }}
            </button>
          </div>
        }
      }
    }
  `,
})
export class VoiceTrial {
  voice = input.required<Profile>();
  lang = input("en");
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  state = signal<"idle" | "sure" | "busy" | "done">("idle");
  result = signal<Trial | null>(null);
  async run() {
    this.state.set("busy");
    try {
      this.result.set(
        await api<Trial>("profile/test", { id: this.voice().id }),
      );
    } catch {
      this.result.set({
        ...{ ok: false, seconds: 0 },
        error: "Could not complete the request.",
      });
    }
    this.state.set("done");
  }
}
