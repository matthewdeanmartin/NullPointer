import { Component, input, output, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import type {
  Profile,
  Settings,
  Suggestion,
  Thread,
} from "../contracts/index.ts";
import { api } from "./api";
import { Changes } from "./changes";
import { translate } from "./translations";

const fields = [
  ["title", "Title"],
  ["body", "Details"],
  ["tags", "Tags"],
  ["kind", "Question type"],
] as const;
/** A proposed rewrite, shown as changes. The author decides. */
@Component({
  selector: "np-suggestion",
  imports: [Changes],
  template: `
    <div
      class="suggestion"
      role="region"
      [attr.aria-label]="t('Suggested edit')"
    >
      <h2>{{ t("Suggested edit") }}</h2>
      <p>
        <b>{{ suggestion().author }}</b> · {{ suggestion().why }}
      </p>
      @for (c of changes(); track c.label) {
        <h3>{{ t(c.label) }}</h3>
        <np-changes [before]="c.before" [after]="c.after" [lang]="lang()" />
      }
      <div class="row">
        <button type="button" class="primary" (click)="use.emit(suggestion())">
          {{ t("Use this edit") }}
        </button>
        <button type="button" (click)="dismiss.emit(suggestion())">
          {{ t("Reject") }}
        </button>
        <small>{{
          t("It opens in the editor, so you can change it before posting.")
        }}</small>
      </div>
    </div>
  `,
})
export class SuggestedEdit {
  suggestion = input.required<Suggestion>();
  question = input.required<Thread>();
  lang = input("en");
  use = output<Suggestion>();
  dismiss = output<Suggestion>();
  t = (key: string) => translate(key, this.lang());
  changes() {
    const { content } = this.suggestion();
    const show = (value: string | string[] = "") =>
      Array.isArray(value) ? value.join(", ") : value;
    return fields
      .filter(([key]) => content[key] !== undefined)
      .map(([key, label]) => ({
        label,
        before: show(this.question()[key]),
        after: show(content[key]),
      }));
  }
}
@Component({
  selector: "np-moderation",
  imports: [FormsModule],
  template: `
    <p>
      {{
        t(
          "A moderator helps you improve a question. It suggests edits and asks for what is missing. It never closes or blocks anything."
        )
      }}
    </p>
    @if (settings(); as s) {
      <label
        ><input
          type="checkbox"
          [ngModel]="s.moderation.auto"
          (ngModelChange)="save({ auto: $event })"
        />
        {{ t("Check each new question when I post it") }}</label
      >
      <label
        >{{ t("Moderator")
        }}<select
          [ngModel]="s.moderation.voice"
          (ngModelChange)="save({ voice: $event })"
        >
          <option value="">{{ t("Whoever is active") }}</option>
          @for (p of voices(); track p.id) {
            @if (p.model) {
              <option [value]="p.id">{{ p.name }}</option>
            }
          }
        </select></label
      >
      <small
        >{{
          t(
            "A small, quick model is enough for this. Each check counts as one turn."
          )
        }}
        <span role="status">{{ t(message()) }}</span></small
      >
    }
  `,
})
export class Moderation {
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
  async save(change: Partial<Settings["moderation"]>) {
    const moderation = { ...this.settings()!.moderation, ...change };
    try {
      this.settings.set(await api<Settings>("settings", { moderation }));
      this.message.set("Saved");
    } catch {
      this.message.set("Could not save");
    }
  }
}
