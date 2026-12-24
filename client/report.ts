import {
  Component,
  computed,
  input,
  model,
  output,
  signal,
  type OnInit,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { lightNames, report, type Diagnosis } from "../contracts/doctor.ts";
import { redact } from "../contracts/index.ts";
import { translate } from "./translations";

const form =
  "https://github.com/matthewdeanmartin/NullPointer/issues/new?template=bug.yml";
/** GitHub refuses addresses much longer than this. */
const longest = 7500;

/** What the form is opened with. Good news goes first when it gets too long. */
export function issueAddress(what: string, text: string) {
  const address = (report: string) => {
    const title = what.trim().split("\n")[0]!.slice(0, 80);
    const query = new URLSearchParams({ title, what, report });
    return `${form}&${query.toString()}`;
  };
  if (address(text).length <= longest) return address(text);
  const bad = text
    .split("\n")
    .filter((l) => !l.startsWith(`[${lightNames.green}]`))
    .filter((l) => !l.startsWith(`[${lightNames.gray}]`))
    .join("\n");
  return address(bad).length <= longest ? address(bad) : undefined;
}

/** Shows all that would be sent. Nothing leaves before GitHub's own button. */
@Component({
  selector: "np-report",
  imports: [FormsModule],
  template: `
    <section class="card stack" [attr.aria-label]="t('Report a problem')">
      <h2>{{ t("Report a problem") }}</h2>
      <p>
        {{
          t(
            "This opens a form on GitHub with the text below. Nothing is sent until you press the button there. The page is public, and you need a GitHub account."
          )
        }}
      </p>
      <label
        >{{ t("What happened?")
        }}<textarea
          rows="4"
          maxlength="4000"
          [(ngModel)]="what"
          [placeholder]="
            t('What you did, what you expected, and what you got.')
          "
        ></textarea>
      </label>
      @if (risky()) {
        <p class="warning">
          {{
            t(
              "This looks like it has an email address, a key or a private path in it. Everyone will be able to read it."
            )
          }}
        </p>
      }
      <label
        >{{ t("About your setup. Change or delete what you like.")
        }}<textarea rows="14" [(ngModel)]="text"></textarea>
      </label>
      <small>{{
        t(
          "Your questions, answers, keys, email addresses and the name of your home folder are left out. Versions, program places and settings are in, because they are what helps."
        )
      }}</small>
      <div class="row">
        @if (address(); as url) {
          <a
            class="button primary"
            target="_blank"
            rel="noopener noreferrer"
            [attr.aria-disabled]="what().trim() ? null : true"
            [href]="url"
            >{{ t("Continue on GitHub") }}</a
          >
        } @else {
          <button type="button" class="primary" (click)="copy()">
            {{ t("Copy it, then paste it on GitHub") }}
          </button>
          <a [href]="form" target="_blank" rel="noopener noreferrer">{{
            t("Open the form")
          }}</a>
        }
        <button type="button" (click)="closed.emit()">
          {{ t("Cancel") }}
        </button>
        <span role="status">{{ t(message()) }}</span>
      </div>
    </section>
  `,
})
export class ProblemReport implements OnInit {
  lang = input("en");
  seen = input.required<Diagnosis>();
  closed = output();
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  form = form;
  what = signal("");
  text = model("");
  message = signal("");
  risky = computed(() => {
    const all = this.what() + "\n" + this.text();
    return redact(all) !== all;
  });
  address = computed(() => issueAddress(this.what(), this.text()));
  ngOnInit() {
    this.text.set(redact(report(this.seen())));
  }
  async copy() {
    try {
      await navigator.clipboard.writeText(`${this.what()}\n\n${this.text()}`);
      this.message.set("Copied");
    } catch {
      this.message.set("Could not copy");
    }
  }
}
