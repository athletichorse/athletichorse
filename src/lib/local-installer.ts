/**
 * Shop-computer copy on Windows — the small installer file the owner downloads right after
 * registering a computer (made in the browser; the computer key is inside it: keep it safe).
 * It downloads and runs the real installer from this site (/api/local/install).
 */
export function installerCmd(siteUrl: string, key: string) {
  return [
    "@echo off",
    "title Shop Program - installing",
    `set "LC_URL=${siteUrl}"`,
    `set "LC_KEY=${key}"`,
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; iex ((New-Object Net.WebClient).DownloadString('${siteUrl}/api/local/install'))"`,
    "echo.",
    "pause",
    "",
  ].join("\r\n");
}
