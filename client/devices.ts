import { Component, input, signal } from "@angular/core";
import type { Device, Hub } from "../contracts/index.ts";
import { RouterLink } from "@angular/router";
import { shortPrint } from "../contracts/connect.ts";
import { api, demo, desktop, outside, ready } from "./api";
import { translate } from "./translations";

/** Lets browsers on other computers in, and shows which ones may come. */
@Component({
  selector: "np-devices",
  imports: [RouterLink],
  template: `
    @if (outside()) {
      <p>
        {{
          t(
            "You are using this NullPointer from another computer. Pairing is done on the computer that runs it."
          )
        }}
      </p>
    } @else if (demo || desktop()) {
      <p>
        {{
          t(
            "The website version can be opened from other computers in your home."
          )
        }}
      </p>
    } @else {
      @if (hub(); as h) {
        @if (!short()) {
          <p>
            @if (h.address) {
              {{ t("Other computers in your home can open") }}
              <code>{{ h.url }}</code>
            } @else {
              {{ t("Other computers cannot connect right now.") }}
              {{ t(h.problem) }}
            }
          </p>
          @if (h.trust; as trust) {
            <p>
              {{ t("The number to compare:") }}
              <code>{{ print(trust.sha256) }}</code>
            </p>
          }
          <p>
            <a class="button primary" routerLink="/connect">{{
              t("Connect another computer")
            }}</a>
          </p>
        }
        @if (code(); as c) {
          <div class="success">
            <p>
              {{ t("Open the address there and type this code:") }}
            </p>
            <p class="code">{{ c }}</p>
            <small>{{
              t(
                "It works once, and for five minutes. Do not send it to anyone."
              )
            }}</small>
          </div>
        }
        <button type="button" (click)="pair()">
          {{ t("Pair a browser") }}
        </button>
      } @else {
        <p>
          {{
            t(
              "Only this computer can use this NullPointer. To let others in your home in, run this in its folder:"
            )
          }}
          <code>npm run local:hub</code>
        </p>
      }
      @for (d of devices(); track d.id) {
        <div class="row event">
          <span class="grow"
            ><b>{{ d.name }}</b
            ><br /><small
              >{{ t("Last used") }}: {{ d.used ?? t("never") }}</small
            ></span
          >
          <button
            type="button"
            [attr.aria-label]="t('Revoke') + ' ' + d.name"
            (click)="revoke(d)"
          >
            {{ t("Revoke") }}
          </button>
        </div>
      }
      <p role="status">{{ t(message()) }}</p>
    }
  `,
})
export class Devices {
  lang = input("en");
  /** Only the code and the list, for a page that says the rest. */
  short = input(false);
  print = shortPrint;
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  demo = demo;
  desktop = desktop;
  outside = outside;
  hub = signal<Hub | undefined>(undefined);
  devices = signal<Device[]>([]);
  code = signal("");
  message = signal("");
  constructor() {
    if (!demo) void this.work(() => this.show("devices"));
  }
  private async show(path: string, data?: object) {
    await ready();
    if (outside()) return;
    const { hub, devices } = await api<{ hub?: Hub; devices: Device[] }>(
      path,
      data,
    );
    this.hub.set(hub);
    this.devices.set(devices);
  }
  private async work(fn: () => Promise<void>) {
    this.message.set("");
    await fn().catch(() => {
      this.message.set("Could not complete the request.");
    });
  }
  pair() {
    void this.work(async () => {
      this.code.set((await api<{ code: string }>("devices/code", {})).code);
    });
  }
  revoke({ id }: Device) {
    void this.work(() => this.show("devices/revoke", { id }));
  }
}
