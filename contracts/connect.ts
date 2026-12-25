/** The public half of the home's certificate authority, as a download. */
export const trustPath = "/nullpointer-home.crt";
const file = trustPath.slice(1);

export const systems = ["windows", "macos", "debian", "fedora"] as const;
export type System = (typeof systems)[number];
type CommandSystem = Exclude<System, "macos">;
export const systemNames: Record<System, string> = {
  windows: "Windows 10 or 11",
  macos: "macOS",
  debian: "Ubuntu, Debian or Mint",
  fedora: "Fedora",
};
export const macTrust = {
  en: "Open Keychain Access with Spotlight. Select the login keychain and drag nullpointer-home.crt into it. Double-click the certificate. Check that the start of its SHA-256 fingerprint matches the number on the home computer. Only if it matches, expand Trust and set Secure Sockets Layer (SSL) to Always Trust. Close the window and confirm.",
  es: "Abre Acceso a Llaveros con Spotlight. Selecciona el llavero de inicio de sesión y arrastra nullpointer-home.crt a él. Haz doble clic en el certificado. Comprueba que el inicio de la huella SHA-256 coincide con el número del ordenador principal. Solo si coincide, abre Confiar y elige Confiar siempre para Secure Sockets Layer (SSL). Cierra la ventana y confirma.",
};
// Browsers on Linux keep their own list, apart from the system's.
const nss = (install: string) =>
  [
    install,
    'mkdir -p "$HOME/.pki/nssdb"',
    '[ -f "$HOME/.pki/nssdb/cert9.db" ] || certutil -d "sql:$HOME/.pki/nssdb" -N --empty-password',
    `certutil -d "sql:$HOME/.pki/nssdb" -A -t "C,," -n "NullPointer home" -i "$HOME/Downloads/${file}"`,
  ].join("\n");
/** Makes the other computer trust the file, once it is in Downloads. */
export const trustCommands: Record<CommandSystem, string> = {
  windows: `Import-Certificate -FilePath "$HOME\\Downloads\\${file}" -CertStoreLocation Cert:\\CurrentUser\\Root`,
  debian: nss("sudo apt install -y libnss3-tools libnss-mdns"),
  fedora: nss("sudo dnf install -y nss-tools nss-mdns"),
};
/** Takes it back. */
export const forgetCommands: Record<CommandSystem, (hash: string) => string> = {
  windows: (sha1) => `Remove-Item Cert:\\CurrentUser\\Root\\${sha1}`,
  debian: () => forget,
  fedora: () => forget,
};
const forget = 'certutil -d "sql:$HOME/.pki/nssdb" -D -n "NullPointer home"';
export const systemOf = (agent = ""): System =>
  /Macintosh/i.test(agent)
    ? "macos"
    : /fedora/i.test(agent)
      ? "fedora"
      : /linux/i.test(agent)
        ? "debian"
        : "windows";

/** Enough of the fingerprint for a person to compare on two screens. */
export const shortPrint = (sha256: string) =>
  sha256.replaceAll(":", "").slice(0, 16).match(/.{4}/g)?.join(" ") ?? "";
