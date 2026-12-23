import { Component, computed, input } from "@angular/core";
import { diffWordsWithSpace } from "diff";
import { translate } from "./translations";

/** Shows what was added and removed. Uses ins and del, so it reads without colour. */
@Component({
  selector: "np-changes",
  template: `@if (before() === after()) {
      <small>{{ t("No change") }}</small>
    } @else {
      <pre
        class="diff"
      >@for (p of parts(); track $index) {@if (p.added) {<ins>{{ p.value }}</ins>} @else if (p.removed) {<del>{{ p.value }}</del>} @else {<span>{{ p.value }}</span>}}</pre>
    }`,
})
export class Changes {
  before = input("");
  after = input("");
  lang = input("en");
  t = (key: string) => translate(key, this.lang());
  parts = computed(() => {
    const [a, b] = [this.before(), this.after()];
    return (
      diffWordsWithSpace(a, b, { timeout: 1000 }) ?? [
        { value: a, removed: true, added: false },
        { value: b, added: true, removed: false },
      ]
    ).filter((p) => p.value);
  });
}
