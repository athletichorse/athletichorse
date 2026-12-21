/**
 * Shop-computer copy: putting a full copy of the data into this computer's database, and taking one out.
 * The copy has the same shape as the online nightly backup:
 *   { kind, version, created_at, tables: { <table>: [rows…] }, users: [{id, email, encrypted_password, created_at}], outbox?: [...] }
 */
import { gzipSync, gunzipSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";

const IDENT = /^[a-z_][a-z0-9_]*$/;
const q = (id) => {
  if (!IDENT.test(id)) throw new Error(`bad name ${id}`);
  return `"${id}"`;
};
/** Tables kept only online (never copied to or from a computer). */
export const SKIP = new Set(["local_devices"]);

export async function localTables(pool, all = false) {
  const r = await pool.query(`select table_name::text as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`);
  return r.rows.map((x) => x.t).filter((t) => all || !SKIP.has(t));
}

/**
 * Replace everything in this computer's database with the copy (one transaction: all or nothing).
 * Foreign keys and triggers are paused while loading (the copy is already consistent).
 * The outbox (work not sent yet) is only replaced when the copy carries one (restoring a backup).
 */
export async function loadCopy(pool, copy) {
  const have = await localTables(pool);
  const every = await localTables(pool, true); // emptied together, so no foreign key stops it
  const cx = await pool.connect();
  try {
    await cx.query("begin");
    await cx.query("set local session_replication_role = replica");
    if (every.length) await cx.query(`truncate ${every.map((t) => `public.${q(t)}`).join(", ")}`);
    let rows = 0;
    for (const t of have) {
      const list = copy.tables?.[t];
      if (!Array.isArray(list) || !list.length) continue;
      await cx.query(`insert into public.${q(t)} select * from jsonb_populate_recordset(null::public.${q(t)}, $1::jsonb)`, [JSON.stringify(list)]);
      rows += list.length;
    }
    if (Array.isArray(copy.users)) {
      await cx.query("delete from auth.users");
      if (copy.users.length) {
        await cx.query(`insert into auth.users (id, email, encrypted_password, created_at)
          select (u->>'id')::uuid, lower(u->>'email'), u->>'encrypted_password', coalesce((u->>'created_at')::timestamptz, now())
            from jsonb_array_elements($1::jsonb) u`, [JSON.stringify(copy.users)]);
      }
    }
    if (Array.isArray(copy.outbox)) {
      await cx.query("delete from local.outbox");
      if (copy.outbox.length) await cx.query("insert into local.outbox select * from jsonb_populate_recordset(null::local.outbox, $1::jsonb)", [JSON.stringify(copy.outbox)]);
    }
    // numbers made by the database (order no., etc.) carry on after the highest one in the copy
    const seqs = await cx.query(`
      select c.table_name::text as t, c.column_name::text as col, pg_get_serial_sequence(format('public.%I', c.table_name), c.column_name) as s
        from information_schema.columns c
       where c.table_schema = 'public' and c.column_default like 'nextval(%'`);
    for (const { t, col, s } of seqs.rows) {
      if (!s || SKIP.has(t)) continue;
      await cx.query(`select setval($1, coalesce((select max(${q(col)}) from public.${q(t)}), 0) + 1, false)`, [s]);
    }
    // counters used inside the database's own functions (invoice counters…): carry on from where the copy stands
    for (const x of Array.isArray(copy.sequences) ? copy.sequences : []) {
      if (!/^public\.[a-z_][a-z0-9_]*$/.test(String(x.name)) || x.value == null) continue;
      const ok = await cx.query("select to_regclass($1) is not null as ok", [x.name]);
      if (ok.rows[0].ok) await cx.query("select setval($1::text::regclass, greatest($2::bigint, (select last_value from pg_sequences where schemaname || '.' || sequencename = $1::text)), true)", [x.name, String(x.value)]);
    }
    await cx.query("commit");
    return { tables: have.length, rows };
  } catch (e) {
    await cx.query("rollback").catch(() => {});
    throw e;
  } finally {
    cx.release();
  }
}

/** A full copy of this computer's database (tables, logins, and work not sent yet). */
export async function dumpCopy(pool) {
  const tables = {};
  for (const t of await localTables(pool)) {
    const r = await pool.query(`select coalesce(jsonb_agg(x), '[]'::jsonb) as v from public.${q(t)} x`);
    tables[t] = r.rows[0].v;
  }
  const users = (await pool.query(`select coalesce(jsonb_agg(jsonb_build_object('id', id, 'email', email, 'encrypted_password', encrypted_password, 'created_at', created_at)), '[]'::jsonb) as v from auth.users`)).rows[0].v;
  const outbox = (await pool.query(`select coalesce(jsonb_agg(x order by id), '[]'::jsonb) as v from local.outbox x`)).rows[0].v;
  const sequences = (await pool.query(`select coalesce(jsonb_agg(jsonb_build_object('name', schemaname || '.' || sequencename, 'value', last_value)), '[]'::jsonb) as v from pg_sequences where schemaname = 'public'`)).rows[0].v;
  return { kind: "portal-backup", version: 1, created_at: new Date().toISOString(), tables, users, outbox, sequences };
}

export const writeCopyFile = (file, copy) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.part`;
  fs.writeFileSync(tmp, gzipSync(Buffer.from(JSON.stringify(copy), "utf8")));
  fs.renameSync(tmp, file);
};
export const readCopyFile = (file) => JSON.parse(gunzipSync(fs.readFileSync(file)).toString("utf8"));
