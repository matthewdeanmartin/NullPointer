import {
  DestroyRef,
  Directive,
  ElementRef,
  SecurityContext,
  effect,
  inject,
  input,
} from "@angular/core";
import { DomSanitizer } from "@angular/platform-browser";
import { markdown } from "./markdown";
import { translate } from "./translations";

export type Ending = "end" | "time" | "output" | "stop";
export interface Line {
  kind: "log" | "warn" | "error" | "hint";
  text: string;
}
const kinds = ["log", "warn", "error", "hint"];
const limit = { seconds: 10, lines: 500, letters: 50_000 };

/**
 * Runs JavaScript in client/sandbox.html: a frame without access to this page,
 * and inside it a worker. Removing the frame ends the code, whatever it does.
 */
export function run(
  code: string,
  print: (line: Line) => void,
  ended: (how: Ending) => void,
) {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.hidden = true;
  frame.title = "Snippet";
  frame.src = new URL("sandbox.html", document.baseURI).href;
  const { port1, port2 } = new MessageChannel();
  let over = false;
  let lines = 0;
  let letters = 0;
  const finish = (how: Ending) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    port1.close();
    frame.remove();
    ended(how);
  };
  const timer = setTimeout(() => finish("time"), limit.seconds * 1000);
  port1.onmessage = ({ data }) => {
    if (over) return;
    if (data?.kind === "end") return finish("end");
    if (!kinds.includes(data?.kind)) return;
    const text = String(data.text ?? "").slice(0, limit.letters - letters);
    letters += text.length;
    print({ kind: data.kind, text });
    if (++lines >= limit.lines || letters >= limit.letters) finish("output");
  };
  frame.addEventListener(
    "load",
    // The frame has no origin that could be named here.
    () => frame.contentWindow?.postMessage(code, "*", [port2]),
    { once: true },
  );
  document.body.append(frame);
  return () => finish("stop");
}
const endings: Record<Ending, string> = {
  end: "Finished",
  time: "Stopped after 10 seconds.",
  output: "Stopped because it printed too much.",
  stop: "Stopped",
};
/** Shows Markdown, and gives each JavaScript block a Run button. */
@Directive({ selector: "[npText]" })
export class Snippets {
  npText = input.required<string>();
  npLang = input("en");
  private element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private sanitizer = inject(DomSanitizer);
  private running = new Set<() => void>();
  constructor() {
    effect(() => {
      const lang = this.npLang();
      this.stop();
      this.element.innerHTML =
        this.sanitizer.sanitize(
          SecurityContext.HTML,
          markdown(this.npText()),
        ) ?? "";
      // Wide code scrolls, so the keyboard has to reach it.
      for (const pre of this.element.querySelectorAll("pre")) pre.tabIndex = 0;
      for (const code of this.element.querySelectorAll<HTMLElement>(
        "pre > code:is(.language-js, .language-javascript, .language-mjs)",
      ))
        this.addRun(code, (key) => translate(key, lang));
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }
  private stop() {
    for (const stop of [...this.running]) stop();
  }
  private addRun(code: HTMLElement, t: (key: string) => string) {
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, name = "") =>
      Object.assign(document.createElement(tag), { className: name });
    const bar = make("div", "row runner");
    const button = make("button");
    button.type = "button";
    button.textContent = t("Run");
    const status = make("small");
    status.setAttribute("role", "status");
    bar.append(button, status);
    const output = make("pre", "output");
    output.tabIndex = 0;
    output.setAttribute("role", "group");
    output.setAttribute("aria-label", t("Output"));
    let stop: (() => void) | undefined;
    button.addEventListener("click", () => {
      if (stop) return stop();
      output.replaceChildren();
      bar.after(output);
      button.textContent = t("Stop");
      status.textContent = t("Running…");
      const end = run(
        code.textContent,
        ({ kind, text }) => {
          const line = make("span", kind);
          line.textContent =
            (kind === "hint"
              ? t("Snippets run plain JavaScript, without a page or Node.js.")
              : text) + "\n";
          output.append(line);
        },
        (how) => {
          this.running.delete(end);
          stop = undefined;
          button.textContent = t("Run again");
          status.textContent = t(endings[how]);
          if (!output.childNodes.length) output.textContent = t("No output");
        },
      );
      stop = end;
      this.running.add(end);
    });
    code.parentElement!.after(bar);
  }
}
