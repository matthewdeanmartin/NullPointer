import MarkdownIt from "markdown-it";
import { imageSource, pageAddress } from "./api";
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import makefile from "highlight.js/lib/languages/makefile";
import php from "highlight.js/lib/languages/php";
import powershell from "highlight.js/lib/languages/powershell";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

for (const [name, language] of Object.entries({
  ...{ bash, c, cpp, csharp, css, diff, dockerfile, go, ini, java },
  ...{ javascript, json, kotlin, makefile, php, powershell, python },
  ...{ ruby, rust, sql, typescript, xml, yaml },
}))
  hljs.registerLanguage(name, language);

const question = /^\/q\/[\w-]+$/;
const local = /^\/images\/[0-9a-f-]{36}$/;
const parser = new MarkdownIt({
  html: false,
  linkify: false,
  // Only named languages. Guessing colours prose and logs at random.
  highlight: (code, language) =>
    hljs.getLanguage(language)
      ? hljs.highlight(code, { language, ignoreIllegals: true }).value
      : "",
});
parser.validateLink = (url) =>
  /^(https?:\/\/|#)/i.test(url) || local.test(url) || question.test(url);
parser.renderer.rules["link_open"] = (tokens, i, opts, _, self) => {
  const token = tokens[i]!;
  token.attrSet("rel", "noopener noreferrer");
  const href = String(token.attrGet("href") ?? "");
  if (question.test(href)) token.attrSet("href", pageAddress(href));
  return self.renderToken(tokens, i, opts);
};
// Images saved in this NullPointer are shown. A remote one would tell its server
// that you opened the page, so only its description appears.
parser.renderer.rules["image"] = (tokens, i) => {
  const token = tokens[i]!;
  const src = String(token.attrGet("src") ?? "");
  const alt = parser.utils.escapeHtml(token.content);
  return local.test(src) && imageSource(src)
    ? `<img src="${imageSource(src)}" alt="${alt}">`
    : `[${alt}]`;
};
// Templates call this on every change, so keep recent results.
const recent = new Map<string, string>();
export function markdown(text: string) {
  let html = recent.get(text);
  if (html === undefined) {
    html = parser.render(text);
    if (recent.size > 200) recent.delete(recent.keys().next().value!);
    recent.set(text, html);
  }
  return html;
}
