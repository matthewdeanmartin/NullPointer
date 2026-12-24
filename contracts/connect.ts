/** The public half of the home's certificate authority, as a download. */
export const trustPath = "/nullpointer-home.crt";
const file = trustPath.slice(1);

export const systems = ["windows", "debian", "fedora"] as const;
export type System = (typeof systems)[number];
export const systemNames: Record<System, string> = {
  windows: "Windows 10 or 11",
  debian: "Ubuntu, Debian or Mint",
  fedora: "Fedora",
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
export const trustCommands: Record<System, string> = {
  windows: `Import-Certificate -FilePath "$HOME\\Downloads\\${file}" -CertStoreLocation Cert:\\CurrentUser\\Root`,
  debian: nss("sudo apt install -y libnss3-tools libnss-mdns"),
  fedora: nss("sudo dnf install -y nss-tools nss-mdns"),
};
/** Takes it back. */
export const forgetCommands: Record<System, (hash: string) => string> = {
  windows: (sha1) => `Remove-Item Cert:\\CurrentUser\\Root\\${sha1}`,
  debian: () => forget,
  fedora: () => forget,
};
const forget = 'certutil -d "sql:$HOME/.pki/nssdb" -D -n "NullPointer home"';
export const systemOf = (agent = ""): System =>
  /fedora/i.test(agent)
    ? "fedora"
    : /linux/i.test(agent)
      ? "debian"
      : "windows";

/** Enough of the fingerprint for a person to compare on two screens. */
export const shortPrint = (sha256: string) =>
  sha256.replaceAll(":", "").slice(0, 16).match(/.{4}/g)?.join(" ") ?? "";
