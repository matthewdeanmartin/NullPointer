import { Component, input } from "@angular/core";
import { demo } from "./api";
import { translate } from "./translations";

/** Put in by server/build.ts. It ends in + when files had changed since. */
declare const BUILD_COMMIT: string;
const repo = "https://github.com/matthewdeanmartin/NullPointer";
/** The demo is part of the site, wherever that is. */
const site = demo ? "../" : "https://matthewdeanmartin.github.io/NullPointer/";

/** The product pages have the same links. See server/pages.ts. */
@Component({
  selector: "np-footer",
  template: `
    <footer>
      <nav [attr.aria-label]="t('About NullPointer')">
        <a [href]="repo" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a [href]="repo + '/actions'" target="_blank" rel="noopener noreferrer"
          >GitHub Actions</a
        >
        @if (commit) {
          <a
            [href]="repo + '/commit/' + commit.replace('+', '')"
            target="_blank"
            rel="noopener noreferrer"
            [title]="
              t(
                commit.endsWith('+')
                  ? 'Built from this commit, with changes that are not in it'
                  : 'Built from this commit'
              )
            "
            >{{ t("Commit") }} <code>{{ commit }}</code></a
          >
        }
        <a [href]="site + 'ai/'" target="_blank" rel="noopener noreferrer">{{
          t("AI credits")
        }}</a>
        <a
          [href]="site + 'colophon/'"
          target="_blank"
          rel="noopener noreferrer"
          >{{ t("Colophon and picture credits") }}</a
        >
        <a
          [href]="repo + '/blob/main/LICENSE'"
          target="_blank"
          rel="noopener noreferrer"
          >{{ t("MIT license") }}</a
        >
      </nav>
      <p>
        {{
          t(
            "An independent project, not affiliated with or endorsed by Anthropic, OpenAI, OpenRouter, Ollama or any question site."
          )
        }}
      </p>
    </footer>
  `,
})
export class Footer {
  lang = input("en");
  repo = repo;
  site = site;
  commit = typeof BUILD_COMMIT === "undefined" ? "" : BUILD_COMMIT;
  t = (key: string) => translate(key, this.lang());
}
