# Shop-computer copy (works without internet)

The same program, with the same pages, running on a shop computer against its own database.
It keeps working when the internet is down.

## Pieces

| File | What it does |
|---|---|
| `start.mjs` | Starts everything. It prepares the database (every file in `supabase/migrations`, once each), then starts the database service, the sync program and the program on http://localhost:3000. |
| `agent.mjs` | The sync program, reachable on 127.0.0.1 only. It checks for the internet every 30 s, downloads the data when it is due, and keeps the backups. |
| `data-copy.mjs` | Loads a full copy of the data into this computer's database, or takes one out. It uses the same shape as the online nightly backup. |
| `../scripts/e2e/fake-supabase.mjs` | The database service. With `LOCAL_MODE=1`, every change made on the computer is also written to `local.outbox` so it can be sent later. |

## Online side

- **Company → Computer copy** (`/company/local`, permission `local.devices`) registers a computer. Its key is shown once; only the key's hash is stored. Cancelling a computer stops it at once.
- `GET /api/local/pull` (with `Authorization: Bearer <key>`) returns the list of tables and the staff logins (email + password hash). `?table=name` returns one table's rows.

## On the computer

- **Computer settings** (`/local`, permission `local.settings`) offers:
  - when to download: every 5 min / daily / weekly / by hand
  - update now
  - backups: back up now, restore, and a second folder for a USB stick
- Every page has a top line showing online or offline, what is waiting to be sent, and when the data was last downloaded.
- Data is **never** downloaded while work made on the computer is waiting to be sent, because the download would wipe it. Sending that work to the online program is phase 2.
- Backups: one a day, one before every download, one before every restore. The last 14 days are kept, plus a copy in the second folder when one is set.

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
