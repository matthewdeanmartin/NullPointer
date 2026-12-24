import { execFileSync, spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Installs what was just packaged and runs the smoke test on the installed
 * copy. For CI and throwaway machines: it changes the system.
 */
/** Checks a program that is already there, without installing anything. */
const looking = process.argv[2] === "--look";
if (!looking && !process.env["CI"])
  throw Error("This installs software. Set CI=1 to agree.");
const bundle = fileURLToPath(
  new URL("../src-tauri/target/release/bundle/", import.meta.url),
);
const only = (folder: string, end: string) => {
  const found = readdirSync(join(bundle, folder)).filter((f) =>
    f.endsWith(end),
  );
  const [file, ...others] = found;
  if (!file || others.length)
    throw Error(`Expected one ${end}, found ${found.join(", ")}`);
  return join(bundle, folder, file);
};
const run = (file: string, args: string[]) => {
  console.log("$", file, ...args);
  execFileSync(file, args, { stdio: "inherit" });
};
/** Reads the installed window the way a screen reader would, then closes it. */
async function look(program: string) {
  const home = mkdtempSync(join(tmpdir(), "np-look-"));
  const app = spawn(program, [], {
    env: {
      ...process.env,
      NULLPOINTER_HOME: join(home, "profile"),
      WEBVIEW2_USER_DATA_FOLDER: join(home, "webview"),
    },
    stdio: "inherit",
  });
  const left = new Promise((done) => app.once("exit", done));
  try {
    run("powershell.exe", [
      "-NoProfile",
      "-Command",
      `$ErrorActionPreference = 'Stop'
      Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
      $id = [Windows.Automation.AutomationElement]::ProcessIdProperty
      $name = [Windows.Automation.AutomationElement]::NameProperty
      $all = [Windows.Automation.TreeScope]::Descendants
      function Has($window, $text) {
        $want = New-Object Windows.Automation.PropertyCondition $name, $text
        $null -ne $window.FindFirst($all, $want)
      }
      $mine = New-Object Windows.Automation.PropertyCondition $id, ${app.pid}
      foreach ($try in 1..60) {
        Start-Sleep -Milliseconds 500
        $window = [Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $mine)
        if ($window -and (Has $window 'No questions here yet') -and (Has $window 'Ask a question')) {
          Write-Output 'ok  the installed app shows an empty archive'
          $window.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Close()
          exit 0
        }
      }
      throw 'The page never appeared'`,
    ]);
    const late = setTimeout(() => app.kill(), 15_000);
    const code = await left;
    clearTimeout(late);
    if (code !== 0) throw Error("The app left with " + code);
    console.log("ok  it closes cleanly");
  } finally {
    app.kill();
  }
}
const smoke = fileURLToPath(new URL("smoke.ts", import.meta.url));
if (looking) await look(process.argv[3] ?? "");
else if (process.platform === "win32") {
  const folder = join(mkdtempSync(join(tmpdir(), "np-install-")), "app");
  // NSIS reads everything after /D= as the folder, so it goes last.
  run(only("nsis", "-setup.exe"), ["/S", "/D=" + folder]);
  await look(join(folder, "nullpointer.exe"));
  run(join(folder, "uninstall.exe"), ["/S"]);
} else {
  const root = process.getuid?.() === 0;
  const admin = (file: string, ...args: string[]) => {
    if (root) run(file, args);
    else run("sudo", [file, ...args]);
  };
  const seen = (program: string) =>
    // A window manager, so the test can close the window as a person would.
    run("xvfb-run", [
      ...["-a", "dbus-run-session", "sh", "-c"],
      ...['openbox & sleep 1; exec "$@"', "sh", process.execPath],
      ...[smoke, program],
    ]);
  admin("apt-get", "install", "-y", only("deb", ".deb"));
  seen("/usr/bin/nullpointer");
  admin("apt-get", "remove", "-y", "null-pointer");
  const image = only("appimage", ".AppImage");
  chmodSync(image, 0o755);
  process.env["APPIMAGE_EXTRACT_AND_RUN"] = "1";
  seen(image);
  // Only its contents: this machine has no rpm database to install into.
  run("rpm", ["-qlp", only("rpm", ".rpm")]);
}
