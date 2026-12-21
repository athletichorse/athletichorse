# Shop-computer copy (works without internet)

The same program, with the same pages, running on a shop computer against its own database.
It keeps working when the internet is down.

## Pieces

| File | What it does |
|---|---|
| `start.mjs` | Starts everything. It prepares the database (every file in `supabase/migrations`, once each), then starts the database service, the sync program and the program on http://localhost:3000. |
| `agent.mjs` | The sync program, reachable on 127.0.0.1 only. It checks for the internet every 30 s, downloads the data when it is due, and keeps the backups. |
| `sync-core.mjs` | The pure parts of sending: grouping, matching ids, describing work. Unit-tested in `tests/local-sync.test.ts`. |
| `data-copy.mjs` | Loads a full copy of the data into this computer's database, or takes one out. It uses the same shape as the online nightly backup. |
| `../scripts/e2e/fake-supabase.mjs` | The database service. With `LOCAL_MODE=1`, every change made on the computer is also written to `local.outbox` so it can be sent later. |

## Online side

- **Company → Computer copy** (`/company/local`, permission `local.devices`) registers a computer. Its key is shown once; only the key's hash is stored. Cancelling a computer stops it at once.
- `GET /api/local/pull` (with `Authorization: Bearer <key>`) returns:
  - the list of tables
  - the staff logins (email + password hash)
  - the number counters

  `?table=name` returns one table's rows.
- `POST /api/local/push` takes one button press's requests and does them in order, each once only, then sends the website the stock that changed.

## On the computer

- **Computer settings** (`/local`, permission `local.settings`) offers:
  - when to download: every 5 min / daily / weekly / by hand
  - update now
  - backups: back up now, restore, and a second folder for a USB stick
- Every page has a top line showing online or offline, what is waiting to be sent, and when the data was last downloaded.
- **Sending work (phase 2):** what is done on the computer goes to the online program as soon as it can be reached, every 30 s.
  - It goes in order, each button press's requests together (`x-local-op`).
  - Each request is done once only: the server remembers its `uid` in `local_applied`.
  - Rows made here carry their own id and time. A sale or return keeps the time it happened.
  - Ids the server makes differently (inside functions) are matched from the two answers (`local.idmap`, `sync-core.mjs`) and swapped in the work still to send. After a download, they are also swapped in requests from screens opened earlier.
  - What the server refuses goes to **Needs review** (`/local/review`) with the reason, where it can be sent again or cancelled. The rest of that button press waits with it.
  - Right after a send, the data is downloaded again, so the real numbers (invoice numbers etc.) come back.
- Data is **never** downloaded while work is still waiting to be sent, because the download would wipe it.
- The number counters (invoice counter, order numbers…) are copied with the data, so the computer carries on from the same place.
- Online-only work (staff logins, photos) answers "needs internet".
- Backups: one a day, one before every download, one before every restore. The last 14 days are kept, plus a copy in the second folder when one is set.

## Windows install and program updates (phase 3)

- **Package:** `scripts/local-bundle.mjs` builds the program a second time as a self-contained program (`BUILD_STANDALONE=1` → `.next-local`, placeholder settings, the online build is untouched).
  - It adds `local/*.mjs`, the local database service, `supabase/migrations` and `pg`, then makes `program.tar.gz` in parts under 40 MB, plus `latest.json` (version, sha256).
  - On Vercel, production builds run it from `vercel-build` with `--upload`. It puts the parts in the private storage bucket `local-app` and then `latest.json`, and keeps 3 versions. A problem there never stops the website going live.
- **Online:**
  - `GET /api/local/app` (computer key) returns the latest version, one-hour download links and the tools (Node.js, PostgreSQL from `@embedded-postgres/windows-x64`, the VC++ runtime). The tools are listed in `src/lib/local-app.ts`.
  - `GET /api/local/install` serves the installer (PowerShell). `?file=start.cmd` serves the launcher. Neither has a key inside.
- **Installer:** right after registering a computer, **Download the Windows installer** makes `install-shop-program.cmd` in the browser, with the site address and the key inside.
  - Double-click it on the shop computer. It installs into `%LOCALAPPDATA%\ShopProgram`, needs no admin (except the VC++ runtime, if missing) and is safe to run again:
    - `node\`, `pgsql\`, `pgdata\` (port 54329, this computer only)
    - `app\<version>\`, `current.txt`, `data\` (config, backups, logs)
    - `start.cmd`
  - It adds desktop and Startup shortcuts, "Shop Program".
- **Launcher (`start.cmd`):** starts the database and the program in `current.txt`, and opens the browser. Exit code 3 means start again with the new version. If the program is already running, it only opens the browser.
- **Updates:** the sync program checks every hour.
  - It downloads a new version in the background, checks its sha256 and unpacks it.
  - It switches to it at 2–5 am, when the program is opened (if already downloaded), or on **Update the program now** (`/local`).
  - It never switches while work is waiting to be sent. It makes a backup first.
  - New database files run on the next start.

## Run it (development)

```
DATABASE_URL=postgres://…/portal_local LOCAL_CLOUD_URL=https://<online address> LOCAL_DEVICE_KEY=lc_… node local/start.mjs
```

On the first run, `local/data/` (git-ignored) gets:
- `config.json`: address, key, schedule
- `secrets.json`: made for this computer
- `state.json`
- `backups/`
- `logs/`

Tested by `scripts/e2e/local.mjs`, which is part of `check-all.sh`.
