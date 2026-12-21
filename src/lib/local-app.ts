import "server-only";

/**
 * Shop-computer copy on Windows: what the installer and the program updates download.
 * The program itself is packed by scripts/local-bundle.mjs into the private storage bucket "local-app"
 * (latest.json + parts); the tools below are public downloads. Changing a tool here changes it for
 * new installs, with no new installer.
 */
export const LOCAL_APP_BUCKET = "local-app";

export const LOCAL_TOOLS = {
  node: { version: "22.12.0", url: "https://nodejs.org/dist/v22.12.0/node-v22.12.0-win-x64.zip" },
  pg: { version: "17.12.0", url: "https://registry.npmjs.org/@embedded-postgres/windows-x64/-/windows-x64-17.12.0-beta.19.tgz" },
  vcredist: { url: "https://aka.ms/vs/17/release/vc_redist.x64.exe" },
};

export type LocalAppLatest = { version: string; size: number; sha256: string; parts: string[]; built_at: string };

/** Program folder on the shop computer (inside the user's own AppData, no admin needed). */
export const LOCAL_APP_FOLDER = "ShopProgram";
export const LOCAL_APP_PORT = 3000;
export const LOCAL_APP_DB_PORT = 54329;

/** The launcher on the shop computer: starts the database and the current program version, restarts it after an update. */
export function launcherCmd() {
  return [
    "@echo off",
    "title Shop Program - keep this window open",
    'cd /d "%~dp0"',
    'set "ROOT=%~dp0"',
    'set "PATH=%ROOT%node;%ROOT%pgsql\\bin;%PATH%"',
    `curl.exe -s -o nul -m 3 http://127.0.0.1:${LOCAL_APP_PORT}/api/ping && (start "" http://localhost:${LOCAL_APP_PORT} & exit /b 0)`,
    `pg_ctl -D "%ROOT%pgdata" status >nul 2>&1 || pg_ctl -D "%ROOT%pgdata" -l "%ROOT%data\\database.log" -o "-p ${LOCAL_APP_DB_PORT} -h 127.0.0.1" -w start`,
    `set "DATABASE_URL=postgres://postgres@127.0.0.1:${LOCAL_APP_DB_PORT}/postgres"`,
    'set "LOCAL_HOME=%ROOT%data"',
    'set "LOCAL_APP_ROOT=%ROOT%"',
    `set "LOCAL_PORT=${LOCAL_APP_PORT}"`,
    'set "LOCAL_OPEN_BROWSER=1"',
    ":run",
    'set /p VER=<"%ROOT%current.txt"',
    'node "%ROOT%app\\%VER%\\local\\start.mjs"',
    'if %ERRORLEVEL%==3 (set "LOCAL_OPEN_BROWSER=0" & goto run)',
    "echo The program stopped. It starts again in 10 seconds...",
    "timeout /t 10 >nul",
    "goto run",
    "",
  ].join("\r\n");
}

/**
 * The installer (PowerShell). Runs from the small .cmd file downloaded on Company → Computer copy,
 * which sets LC_URL (this site) and LC_KEY (the computer's key). Safe to run again: it only adds
 * what is missing and keeps the data.
 */
export function installScript() {
  const q = (s: string) => s.replace(/'/g, "''");
  return String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
function Say($m) { Write-Host ''; Write-Host ('== ' + $m) -ForegroundColor Cyan }
try {
$Url = $env:LC_URL.TrimEnd('/')
$Key = $env:LC_KEY
$Root = Join-Path $env:LOCALAPPDATA '${q(LOCAL_APP_FOLDER)}'
$H = @{ Authorization = ('Bearer ' + $Key) }
Say 'Checking this computer key and the latest program version'
$info = Invoke-RestMethod -Uri ($Url + '/api/local/app') -Headers $H
New-Item -ItemType Directory -Force -Path $Root, "$Root\downloads", "$Root\app", "$Root\data" | Out-Null

if (-not (Test-Path "$env:windir\System32\vcruntime140.dll")) {
  Say 'Installing Microsoft Visual C++ runtime (Windows may ask for permission)'
  $vc = "$Root\downloads\vc_redist.x64.exe"
  Invoke-WebRequest -Uri $info.tools.vcredist.url -OutFile $vc -UseBasicParsing
  Start-Process -FilePath $vc -ArgumentList '/install','/quiet','/norestart' -Verb RunAs -Wait
  Remove-Item $vc -Force
}

if (-not (Test-Path "$Root\node\node.exe")) {
  Say 'Downloading Node.js'
  $z = "$Root\downloads\node.zip"
  Invoke-WebRequest -Uri $info.tools.node.url -OutFile $z -UseBasicParsing
  Remove-Item "$Root\downloads\node" -Recurse -Force -ErrorAction SilentlyContinue
  Expand-Archive -Path $z -DestinationPath "$Root\downloads\node" -Force
  $inner = Get-ChildItem "$Root\downloads\node" -Directory | Select-Object -First 1
  Move-Item $inner.FullName "$Root\node"
  Remove-Item $z, "$Root\downloads\node" -Recurse -Force
}

if (-not (Test-Path "$Root\pgsql\bin\postgres.exe")) {
  Say 'Downloading the database (PostgreSQL)'
  $t = "$Root\downloads\pg.tgz"
  Invoke-WebRequest -Uri $info.tools.pg.url -OutFile $t -UseBasicParsing
  Remove-Item "$Root\downloads\pg" -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force -Path "$Root\downloads\pg" | Out-Null
  tar.exe -xzf $t -C "$Root\downloads\pg"
  if ($LASTEXITCODE -ne 0) { throw 'Could not unpack the database' }
  Move-Item "$Root\downloads\pg\package\native" "$Root\pgsql"
  Remove-Item $t, "$Root\downloads\pg" -Recurse -Force
}

if (-not (Test-Path "$Root\pgdata\PG_VERSION")) {
  Say 'Preparing the database'
  & "$Root\pgsql\bin\initdb.exe" -D "$Root\pgdata" -U postgres -A trust -E UTF8 --locale=C | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'Could not prepare the database' }
}

$ver = $info.version
if (-not (Test-Path "$Root\app\$ver\version.json")) {
  Say ('Downloading the program (' + $ver + ')')
  $f = "$Root\downloads\program.tar.gz"
  $out = [IO.File]::Create($f)
  foreach ($u in $info.parts) {
    $p = "$Root\downloads\part"
    Invoke-WebRequest -Uri $u -OutFile $p -UseBasicParsing
    $b = [IO.File]::ReadAllBytes($p); $out.Write($b, 0, $b.Length); Remove-Item $p
  }
  $out.Close()
  if ((Get-FileHash $f -Algorithm SHA256).Hash.ToLower() -ne $info.sha256) { throw 'The download is damaged. Run the installer again.' }
  Remove-Item "$Root\app\$ver" -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force -Path "$Root\app\$ver" | Out-Null
  tar.exe -xzf $f -C "$Root\app\$ver"
  if ($LASTEXITCODE -ne 0) { throw 'Could not unpack the program' }
  Remove-Item $f
}
[IO.File]::WriteAllText("$Root\current.txt", $ver)

$cfgFile = "$Root\data\config.json"
$cfg = [ordered]@{ mode = 'auto'; backupDir2 = $null }
if (Test-Path $cfgFile) {
  $old = Get-Content $cfgFile -Raw | ConvertFrom-Json
  if ($old.mode) { $cfg.mode = $old.mode }
  if ($old.backupDir2) { $cfg.backupDir2 = $old.backupDir2 }
}
$cfg.cloudUrl = $Url
$cfg.deviceKey = $Key
[IO.File]::WriteAllText($cfgFile, ($cfg | ConvertTo-Json))

$launcher = Invoke-RestMethod -Uri ($Url + '/api/local/install?file=start.cmd')
[IO.File]::WriteAllText("$Root\start.cmd", $launcher)

$sh = New-Object -ComObject WScript.Shell
foreach ($d in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Startup'))) {
  $l = $sh.CreateShortcut((Join-Path $d 'Shop Program.lnk'))
  $l.TargetPath = "$Root\start.cmd"
  $l.WorkingDirectory = $Root
  $l.WindowStyle = 7
  $l.Save()
}
Say 'Done. The program is starting and will open in the browser (first time: about a minute).'
Start-Process -FilePath "$Root\start.cmd" -WorkingDirectory $Root -WindowStyle Minimized
} catch {
  Write-Host ''
  Write-Host ('Install stopped: ' + $_.Exception.Message) -ForegroundColor Red
  exit 1
}
`;
}
