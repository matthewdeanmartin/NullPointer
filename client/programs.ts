import { Component, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { api, desktop } from "./api";
import { translate } from "./translations";

interface Token {
  id: string;
  name: string;
  created: string;
  used: string | null;
}
/** Tokens for other programs, with examples that work when pasted. */
@Component({
  selector: "np-programs",
  imports: [FormsModule],
  template: `
    <p>
      {{
        t(
          "Scripts and other programs can read your posted questions, answers and posts. They cannot change anything. This stays closed until you make a token."
        )
      }}
    </p>
    @if (desktop()) {
      <p>
        {{
          t(
            "The desktop app has no web server, so programs can only connect to the website version."
          )
        }}
      </p>
    } @else {
      @if (fresh()) {
        <div class="success">
          <p>
            {{ t("Copy this token now. It is not shown again.") }}
          </p>
          <pre tabindex="0" class="token">{{ fresh() }}</pre>
        </div>
      }
      <form class="row" (ngSubmit)="create()">
        <label class="grow"
          >{{ t("What is it for?")
          }}<input
            name="name"
            maxlength="60"
            [(ngModel)]="name"
            [placeholder]="t('Backup script')"
        /></label>
        <button [disabled]="!name.trim()">{{ t("Make a token") }}</button>
      </form>
      @for (k of tokens(); track k.id) {
        <div class="row event">
          <span class="grow"
            ><b>{{ k.name }}</b
            ><br /><small
              >{{ t("Last used") }}: {{ k.used ?? t("never") }}</small
            ></span
          >
          <button type="button" (click)="revoke(k)">{{ t("Revoke") }}</button>
        </div>
      }
      <details>
        <summary>{{ t("Examples") }}</summary>
        <pre tabindex="0">{{ examples() }}</pre>
      </details>
      <p role="status">{{ t(message()) }}</p>
    }
  `,
})
export class Programs {
  lang = input("en");
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  desktop = desktop;
  tokens = signal<Token[]>([]);
  fresh = signal("");
  message = signal("");
  name = "";
  examples = () => {
    const at = location.origin;
    const auth = `-H "Authorization: Bearer ${this.fresh() || "np_…"}"`;
    return [
      `curl ${auth} "${at}/rest/v1/questions?search=is:verified"`,
      `curl ${auth} ${at}/rest/v1/openapi.json`,
      `curl ${auth} ${at}/graphql -H "Content-Type: application/json" \\\n  -d '{"query": "{ questions(search: \\"[sqlite]\\") { items { title full { answers { text accepted result } } } } }"}'`,
    ].join("\n\n");
  };
  constructor() {
    void this.work(async () => {
      this.tokens.set(await api<Token[]>("tokens"));
    });
  }
  private async work(fn: () => Promise<void>) {
    this.message.set("");
    await fn().catch(() => {
      this.message.set("Could not complete the request.");
    });
  }
  create() {
    void this.work(async () => {
      const { token, tokens } = await api<{ token: string; tokens: Token[] }>(
        "tokens",
        { name: this.name.trim() },
      );
      this.fresh.set(token);
      this.tokens.set(tokens);
      this.name = "";
    });
  }
  revoke({ id }: Token) {
    void this.work(async () => {
      this.tokens.set(await api<Token[]>("tokens/revoke", { id }));
      this.fresh.set("");
    });
  }
}
