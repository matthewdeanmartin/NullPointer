import { Component, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { isCli, type Profile, type Settings } from "../contracts/index.ts";
import type {
  ClosingSettings,
  LimitSettings,
  PeerSettings,
} from "../contracts/review.ts";
import { api } from "./api";
import { translate } from "./translations";

/** What voices may do to each other and to your questions. Off at first. */
@Component({
  selector: "np-peers",
  imports: [FormsModule],
  template: `
    @if (settings(); as s) {
      <h3 id="peer">{{ t("Peer review") }}</h3>
      <p>
        {{
          t(
            "Voices grade each other's answers with a rubric. They do not see who wrote an answer or what other reviewers said, and they skip their own. Their votes are shown apart from yours and earn no reputation."
          )
        }}
      </p>
      <label
        >{{ t("When")
        }}<select
          [ngModel]="s.peer.mode"
          (ngModelChange)="save({ peer: { mode: $event } })"
        >
          <option value="off">{{ t("Off") }}</option>
          <option value="asked">{{ t("Only when I ask") }}</option>
          <option value="auto">{{ t("After each new answer") }}</option>
        </select></label
      >
      @if (s.peer.mode !== "off") {
        <fieldset>
          <legend>{{ t("Who reviews") }}</legend>
          @for (p of ready(); track p.id) {
            <label
              ><input
                type="checkbox"
                [checked]="s.peer.voices.includes(p.id)"
                [disabled]="full(s.peer.voices, p.id)"
                (change)="
                  save({ peer: { voices: toggled(s.peer.voices, p.id) } })
                "
              />
              {{ p.name }} · {{ p.model }}</label
            >
          }
        </fieldset>
        <label
          ><input
            type="checkbox"
            [ngModel]="s.peer.comment"
            (ngModelChange)="save({ peer: { comment: $event } })"
          />
          {{
            t("Also comment, but only when an answer has something to fix")
          }}</label
        >
        <small>{{
          t(
            "Each reviewer takes one turn per round, and that turn counts toward its limits or cost. Nobody replies to a review, so voices cannot start talking to each other."
          )
        }}</small>
      }
      @if (s.peer.mode === "auto" && hasApps(s.peer.voices)) {
        <label
          ><input
            type="checkbox"
            [ngModel]="s.peer.apps"
            (ngModelChange)="save({ peer: { apps: $event } })"
          />
          {{ t("Let Claude and Codex start by themselves too") }}</label
        >
        <small>{{
          t(
            "Without this they review only when you ask. Their terms may expect each turn to come from you."
          )
        }}</small>
      }
      <h3 id="closing">{{ t("Votes to close") }}</h3>
      <p>
        {{
          t(
            "Voices vote on each new question, as strict sites do. A closed question gets no answers until you improve it and they vote to open it, or you overrule them. Your decision is final."
          )
        }}
      </p>
      <label
        ><input
          type="checkbox"
          [ngModel]="s.closing.on"
          (ngModelChange)="save({ closing: { on: $event } })"
        />
        {{ t("Let voices close my questions") }}</label
      >
      @if (s.closing.on) {
        <fieldset>
          <legend>{{ t("Who votes") }}</legend>
          @for (p of ready(); track p.id) {
            <label
              ><input
                type="checkbox"
                [checked]="s.closing.voices.includes(p.id)"
                [disabled]="full(s.closing.voices, p.id)"
                (change)="
                  save({ closing: { voices: toggled(s.closing.voices, p.id) } })
                "
              />
              {{ p.name }} · {{ p.model }}</label
            >
          }
        </fieldset>
        <label
          >{{ t("Votes needed")
          }}<select
            [ngModel]="s.closing.votes"
            (ngModelChange)="save({ closing: { votes: $event } })"
          >
            @for (n of [1, 2, 3, 4, 5]; track n) {
              <option [ngValue]="n">{{ n }}</option>
            }
          </select></label
        >
        <small>{{
          t("With fewer voters than that, all of them must agree.")
        }}</small>
      }
      <h3 id="limits">{{ t("Limits") }}</h3>
      <p>
        {{
          t(
            "However voices are set up, they stop here and wait for you. Doing anything on a question lets them go on."
          )
        }}
      </p>
      <label
        >{{ t("Turns on one question while you are away")
        }}<input
          type="number"
          min="6"
          max="50"
          [ngModel]="s.limits.perQuestion"
          (change)="limit('perQuestion', $any($event.target))"
      /></label>
      <label
        >{{ t("Reviews and close votes per day, on all questions")
        }}<input
          type="number"
          min="0"
          max="500"
          [ngModel]="s.limits.perDay"
          (change)="limit('perDay', $any($event.target))"
      /></label>
      <p role="status">{{ t(message()) }}</p>
    }
  `,
})
export class Peers {
  lang = input("en");
  voices = input<Profile[]>([]);
  settings = signal<Settings | null>(null);
  message = signal("");
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  constructor() {
    void api<Settings>("settings")
      .then((s) => this.settings.set(s))
      .catch(() => {});
  }
  ready() {
    return this.voices().filter((p) => p.model);
  }
  hasApps(chosen: string[]) {
    return this.voices().some(
      (p) => chosen.includes(p.id) && isCli(p.provider),
    );
  }
  /** Keeps the number inside what the server accepts. */
  limit(key: keyof LimitSettings, field: HTMLInputElement) {
    const [min, max] = [Number(field.min), Number(field.max)];
    const wanted = Math.round(Number(field.value)) || min;
    const value = Math.min(max, Math.max(min, wanted));
    field.value = String(value);
    this.save({ limits: { [key]: value } });
  }
  full(chosen: string[], id: string) {
    return chosen.length >= 5 && !chosen.includes(id);
  }
  toggled(chosen: string[], id: string) {
    // Leaves out voices that no longer exist.
    const known = chosen.filter((c) => this.voices().some((p) => p.id === c));
    return known.includes(id) ? known.filter((c) => c !== id) : [...known, id];
  }
  private saving: Promise<unknown> = Promise.resolve();
  /** Shown at once and sent in order, so quick changes do not undo each other. */
  save(change: {
    peer?: Partial<PeerSettings>;
    closing?: Partial<ClosingSettings>;
    limits?: Partial<LimitSettings>;
  }) {
    const now = this.settings()!;
    const peer = { ...now.peer, ...change.peer };
    const closing = { ...now.closing, ...change.closing };
    const limits = { ...now.limits, ...change.limits };
    this.settings.set({ ...now, peer, closing, limits });
    this.message.set("");
    this.saving = this.saving.then(async () => {
      try {
        await api(
          "settings",
          change.peer ? { peer } : change.limits ? { limits } : { closing },
        );
        this.message.set("Saved");
      } catch {
        this.message.set("Could not save");
        // Go back to what is really in effect.
        await api<Settings>("settings")
          .then((s) => this.settings.set(s))
          .catch(() => {});
      }
    });
  }
}
