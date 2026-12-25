import { Component, input, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import {
  forgetCommands,
  macTrust,
  shortPrint,
  systemNames,
  systems,
  trustCommands,
  trustPath,
  type System,
} from "../contracts/connect.ts";
import type { Hub } from "../contracts/index.ts";
import { api, demo, desktop, outside, ready } from "./api";
import { Devices } from "./devices";
import { translate } from "./translations";

/** Everything it takes to use this NullPointer from another computer. */
@Component({
  selector: "np-connect",
  imports: [Devices, RouterLink],
  template: `
    <a routerLink="/settings" fragment="devices">← {{ t("Settings") }}</a>
    <h1>{{ t("Connect another computer") }}</h1>
    @if (demo || desktop() || outside() || (loaded() && !hub())) {
      <np-devices [lang]="lang()" />
    } @else if (hub(); as h) {
      <p>
        {{
          t(
            "Do this once for each computer. It has to be on your home network. Questions stay here, and the other computer opens them in its browser."
          )
        }}
      </p>
      @if (!h.address) {
        <p class="warning" role="alert">
          {{ t("Other computers cannot connect right now.") }}
          {{ t(h.problem) }}
        </p>
      } @else if (!h.announced) {
        <p class="warning">
          {{
            t(
              "This computer could not announce its name. The other one needs the line under “If the name is not found”."
            )
          }}
        </p>
      }
      <ol class="steps">
        <li>
          <h2>{{ t("Open this address on the other computer") }}</h2>
          <p class="address">{{ h.url }}</p>
          <p>
            {{
              t(
                "Its browser warns you, because it does not know this computer yet. Choose Advanced and continue, this one time."
              )
            }}
          </p>
        </li>
        <li>
          <h2>{{ t("Make it trust this one") }}</h2>
          @if (h.trust; as trust) {
            <p>
              {{
                t(
                  "The page there has the certificate and instructions. First check that it shows this number. If it does not, stop."
                )
              }}
            </p>
            <p class="address">{{ print(trust.sha256) }}</p>
            <div
              class="segments"
              role="group"
              [attr.aria-label]="t('Its system')"
            >
              @for (s of systems; track s) {
                <button
                  type="button"
                  [attr.aria-pressed]="system() === s"
                  (click)="system.set(s)"
                >
                  {{ names[s] }}
                </button>
              }
            </div>
            @let os = system();
            @if (os === "macos") {
              <p>{{ mac[lang() === "es" ? "es" : "en"] }}</p>
            } @else {
              <p>
                {{
                  os === "windows"
                    ? t(
                        "This is what it runs there, in PowerShell. Windows asks if you are sure."
                      )
                    : t("This is what it runs there, in a terminal.")
                }}
              </p>
              <pre tabindex="0">{{ commands[os] }}</pre>
              @if (os !== "windows") {
                <p>
                  {{
                    t(
                      "Firefox on Linux has its own list: Settings → Privacy & Security → Certificates → View Certificates → Authorities → Import."
                    )
                  }}
                </p>
              }
            }
            <p>
              {{ t("You can also carry the certificate over yourself:") }}
              <a [href]="file" download>{{ t("Download the certificate") }}</a>
            </p>
          } @else {
            <p class="warning">
              {{
                t(
                  "The certificate that signed this site was not found here. Run npm run local again."
                )
              }}
            </p>
          }
        </li>
        <li>
          <h2>{{ t("Pair its browser") }}</h2>
          <p>
            {{
              t(
                "Close the browser there and open the address again. When the warning is gone, get a code here and type it there."
              )
            }}
          </p>
          <np-devices [lang]="lang()" [short]="true" />
        </li>
      </ol>
      <details>
        <summary>{{ t("If the name is not found, or takes long") }}</summary>
        <p>
          {{
            t(
              "Some VPNs and routers hold up .local names. A line in the other computer's hosts file goes around that. It has to change when this computer's address does."
            )
          }}
        </p>
        <pre tabindex="0">{{ hosts(h) }}</pre>
      </details>
      @if (h.trust; as trust) {
        <details>
          <summary>
            {{ t("What trusting it means, and how to undo it") }}
          </summary>
          <p>
            {{
              t(
                "The other computer trusts sites with certificates issued by this computer. The signing key stays here."
              )
            }}
          </p>
          @let os = system();
          @if (os === "macos") {
            <p>
              {{
                t(
                  "To undo this, open Keychain Access, find the certificate with the matching fingerprint in the login keychain and delete it."
                )
              }}
            </p>
          } @else {
            <pre tabindex="0">{{ forget[os](trust.sha1) }}</pre>
          }
        </details>
      }
    }
  `,
})
export class Connect {
  lang = input("en");
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  demo = demo;
  desktop = desktop;
  outside = outside;
  hub = signal<Hub | undefined>(undefined);
  loaded = signal(false);
  systems = systems;
  names = systemNames;
  mac = macTrust;
  commands = trustCommands;
  forget = forgetCommands;
  file = trustPath;
  print = shortPrint;
  system = signal<System>("windows");
  hosts = (h: Hub) => {
    const line = `${h.address} ${new URL(h.url).hostname}`;
    return this.system() === "windows"
      ? `# ${this.t("PowerShell as administrator")}\nAdd-Content "$env:SystemRoot\\System32\\drivers\\etc\\hosts" "\`r\`n${line}"`
      : `echo "${line}" | sudo tee -a /etc/hosts`;
  };
  constructor() {
    if (!demo)
      void ready()
        .then(async () => {
          if (!outside())
            this.hub.set((await api<{ hub?: Hub }>("devices")).hub);
          this.loaded.set(true);
        })
        .catch(() => this.loaded.set(true));
  }
}
