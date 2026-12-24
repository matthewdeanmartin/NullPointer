import { Component, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import {
  promptNames,
  type PromptName,
  type Settings,
} from "../contracts/index.ts";
import { api } from "./api";
import { translate } from "./translations";

export const promptText: Record<PromptName, [string, string]> = {
  boundaries: [
    "House rules",
    "What every voice is told first, including what it cannot do.",
  ],
  review: [
    "When to ask first",
    "When a voice should comment instead of answering.",
  ],
  answer: ["How to answer", "Used for answers and follow-ups."],
  moderator: [
    "How to moderate",
    "Used when a voice checks your question instead of answering it.",
  ],
  judge: ["Judge rubric", "Used to compare anonymous answers."],
  peer: ["Peer review rubric", "Used when voices grade each other's answers."],
  closer: ["When to close", "Used when voices vote to close a question."],
};
@Component({
  selector: "np-prompts",
  imports: [FormsModule],
  template: `
    @if (settings(); as s) {
      <div class="segments">
        @for (n of names; track n) {
          <button
            type="button"
            [attr.aria-pressed]="name === n"
            (click)="name = n"
          >
            {{ t(text[n][0])
            }}{{ s.prompts[n] === s.defaults[n] ? "" : " · " + t("edited") }}
          </button>
        }
      </div>
      <label
        >{{ t(text[name][0])
        }}<textarea
          rows="13"
          maxlength="6000"
          [(ngModel)]="draft[name]"
          (ngModelChange)="saved.set('')"
        ></textarea>
      </label>
      <small>{{ t(text[name][1]) }}</small>
      <div class="row">
        <button
          type="button"
          class="primary"
          [disabled]="draft[name].trim() === s.prompts[name]"
          (click)="save(draft[name])"
        >
          {{ t("Save prompt") }}
        </button>
        <button
          type="button"
          [disabled]="
            s.prompts[name] === s.defaults[name] &&
            draft[name] === s.defaults[name]
          "
          (click)="save('')"
        >
          {{ t("Restore default") }}
        </button>
        <span role="status">{{ t(saved()) }}</span>
      </div>
    }
  `,
})
export class Prompts {
  lang = input("en");
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  names = promptNames;
  text = promptText;
  name: PromptName = "boundaries";
  settings = signal<Settings | null>(null);
  draft = {} as Record<PromptName, string>;
  saved = signal("");
  constructor() {
    void api<Settings>("settings")
      .then((s) => {
        this.draft = { ...s.prompts };
        this.settings.set(s);
      })
      .catch(() => {});
  }
  async save(value: string) {
    const name = this.name;
    try {
      const s = await api<Settings>("settings", {
        prompts: { [name]: value },
      });
      this.draft[name] = s.prompts[name];
      this.settings.set(s);
      this.saved.set("Saved");
    } catch {
      this.saved.set("Could not save");
    }
  }
}
