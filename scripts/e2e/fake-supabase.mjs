#!/usr/bin/env node
/**
 * DEV/TEST ONLY — a small local stand-in for Supabase so the real app can be
 * driven end-to-end against a local Postgres that has our migrations applied.
 * Implements just the parts the app uses:
 *   /rest/v1/<table>   (select/filters/order/range/count/single, insert/upsert/update/delete)
 *   /rest/v1/rpc/<fn>
 *   /auth/v1/token, /auth/v1/user, /auth/v1/logout, /auth/v1/admin/users[/id]
 *   /storage/v1/bucket[/id], /storage/v1/object/<bucket>/<path>, /storage/v1/object/public/<bucket>/<path> (kept in memory)
 * Like the real project (RLS on, no policies), only the service-role key can read data.
 *
 * LOCAL_MODE=1 (the shop-computer copy, see local/): every change made through it is also written to
 * local.outbox, in the same transaction, so it can be sent to the online program later; staff logins
 * can't be created or changed here (that needs the internet).
 *
 * Usage: DATABASE_URL=postgres://… JWT_SECRET=… PORT=54321 node scripts/e2e/fake-supabase.mjs
 *        node scripts/e2e/fake-supabase.mjs --keys   (prints anon + service keys for the secret)
 */
import http from "node:http";
import crypto from "node:crypto";
import pg from "pg";
import { swapIds } from "../../local/sync-core.mjs";

const SECRET = process.env.JWT_SECRET || "local-e2e-secret-not-for-production-0123456789";
const b64u = (b) => Buffer.from(b).toString("base64url");
function sign(payload) {
  const head = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64u(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
function verify(token) {
  const [h, b, s] = String(token || "").split(".");
  if (!h || !b || !s) return null;
  const want = crypto.createHmac("sha256", SECRET).update(`${h}.${b}`).digest("base64url");
  if (want.length !== s.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(s))) return null;
  const p = JSON.parse(Buffer.from(b, "base64url").toString());
  if (p.exp && p.exp < Date.now() / 1000) return null;
  return p;
}
export const keys = {
  anon: sign({ role: "anon", iss: "e2e" }),
  service: sign({ role: "service_role", iss: "e2e" }),
};
if (process.argv.includes("--keys")) {
  console.log(JSON.stringify(keys));
  process.exit(0);
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const IDENT = /^[a-z_][a-z0-9_]*$/;
const q = (id) => {
  if (!IDENT.test(id)) throw httpErr(400, `bad identifier ${id}`);
  return `"${id}"`;
};
function httpErr(status, message, code = "PGRST000") {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

async function setupAuth() {
  await pool.query(`
    create extension if not exists pgcrypto;
    alter table auth.users add column if not exists email text unique;
    alter table auth.users add column if not exists encrypted_password text;
    alter table auth.users add column if not exists created_at timestamptz default now();`);
}

// ---------------------------------------------------------------- PostgREST
function splitTop(s) {
  // split "a,b,(c,d)" on top-level commas, respecting quotes and parentheses
  const out = [];
  let cur = "", depth = 0, inQ = false;
  for (const ch of s) {
    if (ch === '"') inQ = !inQ;
    if (!inQ && ch === "(") depth++;
    if (!inQ && ch === ")") depth--;
    if (!inQ && depth === 0 && ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur !== "") out.push(cur);
  return out;
}
const unquote = (v) => (v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v);

/** PostgREST logic trees: or=(a.eq.1,and(b.gt.2,c.ilike.*x*)) and and=(…), nested. */
function logicTree(kind, inner, args) {
  const parts = splitTop(inner.replace(/^\(/, "").replace(/\)$/, "")).map((x) => {
    const m = /^(not\.)?(or|and)(\(.*\))$/.exec(x);
    if (m) { const c = logicTree(m[2], m[3], args); return m[1] ? `not (${c})` : c; }
    const d = x.indexOf(".");
    return oneCond(q(x.slice(0, d)), x.slice(d + 1), args);
  });
  return `(${parts.join(kind === "or" ? " or " : " and ")})`;
}

function buildWhere(params, args) {
  const conds = [];
  for (const [key, raw] of params) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(key)) continue;
    if (key === "or" || key === "and") { conds.push(logicTree(key, raw, args)); continue; }
    conds.push(oneCond(q(key), raw, args));
  }
  return conds.length ? `where ${conds.join(" and ")}` : "";
}

function oneCond(col, raw, args) {
  {
    let v = raw, neg = false;
    if (v.startsWith("not.")) {
      neg = true;
      v = v.slice(4);
    }
    const dot = v.indexOf(".");
    const op = v.slice(0, dot), val = v.slice(dot + 1);
    let c;
    const p = () => {
      args.push(val);
      return `$${args.length}`;
    };
    switch (op) {
      case "eq": c = `${col} = ${p()}`; break;
      case "neq": c = `${col} <> ${p()}`; break;
      case "gt": c = `${col} > ${p()}`; break;
      case "gte": c = `${col} >= ${p()}`; break;
      case "lt": c = `${col} < ${p()}`; break;
      case "lte": c = `${col} <= ${p()}`; break;
      case "like": args.push(val.replaceAll("*", "%")); c = `${col}::text like $${args.length}`; break;
      case "ilike": args.push(val.replaceAll("*", "%")); c = `${col}::text ilike $${args.length}`; break;
      case "is":
        if (val === "null") c = `${col} is null`;
        else if (val === "true" || val === "false") c = `${col} is ${val}`;
        else throw httpErr(400, `bad is.${val}`);
        break;
      case "in": {
        const items = splitTop(val.replace(/^\(/, "").replace(/\)$/, "")).map(unquote);
        args.push(items);
        c = `${col}::text = any($${args.length}::text[])`;
        break;
      }
      default:
        throw httpErr(400, `operator ${op} not supported by the e2e stand-in`);
    }
    return neg ? `not (${c})` : c;
  }
}

function buildSelect(sel) {
  if (!sel || sel === "*") return "*";
  return splitTop(sel.replace(/\s+/g, "")).map((c) => {
    if (c.includes("(")) throw httpErr(400, "embedded selects are not supported by the e2e stand-in");
    return q(c);
  }).join(", ");
}

function buildOrder(order) {
  if (!order) return "";
  return "order by " + splitTop(order).map((part) => {
    const [col, ...mods] = part.split(".");
    let s = q(col);
    if (mods.includes("desc")) s += " desc";
    if (mods.includes("nullsfirst")) s += " nulls first";
    if (mods.includes("nullslast")) s += " nulls last";
    return s;
  }).join(", ");
}

async function primaryKey(table) {
  const r = await pool.query(
    `select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
      where i.indrelid = $1::regclass and i.indisprimary order by a.attnum`, [`public.${table}`]);
  return r.rows.map((x) => x.attname);
}

function pgErrToHttp(e) {
  const status = e.code === "23505" ? 409 : e.code === "23503" || e.code === "23514" || e.code === "22P02" || e.code === "P0001" ? 400 : e.status || 400;
  return { status, body: { code: e.code || "PGRST000", message: e.message, details: e.detail ?? null, hint: e.hint ?? null } };
}

async function rest(req, url, body, cx = pool) {
  const auth = verify((req.headers.authorization || "").replace(/^Bearer /, "")) || verify(req.headers.apikey);
  if (!auth || auth.role !== "service_role") {
    // RLS on, no policies: anon/authenticated see nothing and can change nothing.
    return { status: req.method === "GET" || req.method === "HEAD" ? 200 : 401, body: req.method === "GET" ? [] : { code: "42501", message: "permission denied (RLS)" } };
  }
  const path = url.pathname.replace(/^\/rest\/v1\//, "");
  const params = [...url.searchParams.entries()];
  const prefer = String(req.headers.prefer || "");
  const wantObject = String(req.headers.accept || "").includes("vnd.pgrst.object");

  if (path.startsWith("rpc/")) {
    const fn = q(path.slice(4));
    const argsObj = body ? JSON.parse(body) : {};
    const names = Object.keys(argsObj);
    const vals = names.map((n) => {
      const v = argsObj[n];
      return v !== null && typeof v === "object" && !Array.isArray(v) ? JSON.stringify(v)
        : Array.isArray(v) && v.length && typeof v[0] === "object" ? JSON.stringify(v)
        : v;
    });
    const call = `public.${fn}(${names.map((n, i) => `${q(n)} => $${i + 1}`).join(", ")})`;
    // functions that return rows (returns table / setof) answer with an array, like PostgREST
    const set = await cx.query("select bool_or(proretset) as s from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace", [path.slice(4)]);
    if (set.rows[0]?.s) {
      const lim = Number(url.searchParams.get("limit")), off = Number(url.searchParams.get("offset"));
      const page = `${Number.isFinite(lim) && lim > 0 ? ` limit ${Math.floor(lim)}` : ""}${off > 0 ? ` offset ${Math.floor(off)}` : ""}`;
      const r = await cx.query(`select * from ${call}${page}`, vals);
      return { status: 200, body: r.rows };
    }
    const r = await cx.query(`select ${call} as r`, vals);
    return { status: 200, body: r.rows[0]?.r ?? null };
  }

  const table = path;
  q(table);
  const args = [];
  const where = buildWhere(params, args);
  const sp = url.searchParams;

  if (req.method === "GET" || req.method === "HEAD") {
    const sel = buildSelect(sp.get("select"));
    const order = buildOrder(sp.get("order"));
    const limit = sp.get("limit") ? `limit ${Number(sp.get("limit"))}` : "";
    const offset = sp.get("offset") ? `offset ${Number(sp.get("offset"))}` : "";
    const r = await cx.query(`select ${sel} from public.${q(table)} ${where} ${order} ${limit} ${offset}`, args);
    const headers = {};
    if (prefer.includes("count=exact")) {
      const c = await cx.query(`select count(*)::int as n from public.${q(table)} ${where}`, args);
      const from = Number(sp.get("offset") || 0);
      headers["content-range"] = `${r.rows.length ? `${from}-${from + r.rows.length - 1}` : "*"}/${c.rows[0].n}`;
    }
    if (wantObject) {
      if (r.rows.length !== 1) return { status: 406, headers, body: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${r.rows.length} rows`, hint: null } };
      return { status: 200, headers, body: r.rows[0] };
    }
    return { status: 200, headers, body: req.method === "HEAD" ? undefined : r.rows };
  }

  const returning = prefer.includes("return=representation") ? "returning *" : "";
  const finish = (rows) => {
    if (!returning) return { status: req.method === "POST" ? 201 : 204, body: undefined };
    if (wantObject) {
      if (rows.length !== 1) return { status: 406, body: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } };
      return { status: 200, body: rows[0] };
    }
    return { status: 200, body: rows };
  };

  if (req.method === "POST") {
    const data = JSON.parse(body || "[]");
    const rows = Array.isArray(data) ? data : [data];
    if (!rows.length) return finish([]);
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const colList = cols.map(q).join(", ");
    let conflict = "";
    if (prefer.includes("resolution=merge-duplicates") || prefer.includes("resolution=ignore-duplicates")) {
      const target = sp.get("on_conflict") ? sp.get("on_conflict").split(",") : await primaryKey(table);
      const updates = cols.filter((c) => !target.includes(c));
      conflict = prefer.includes("ignore-duplicates") || !updates.length
        ? `on conflict (${target.map(q).join(", ")}) do nothing`
        : `on conflict (${target.map(q).join(", ")}) do update set ${updates.map((c) => `${q(c)} = excluded.${q(c)}`).join(", ")}`;
    }
    const r = await cx.query(
      `insert into public.${q(table)} (${colList}) select ${colList} from json_populate_recordset(null::public.${q(table)}, $1) ${conflict} ${returning}`,
      [JSON.stringify(rows)]);
    return finish(r.rows);
  }

  if (req.method === "PATCH") {
    const data = JSON.parse(body || "{}");
    const cols = Object.keys(data);
    if (!cols.length) return finish([]);
    args.push(JSON.stringify(data));
    const r = await cx.query(
      `update public.${q(table)} set (${cols.map(q).join(", ")}) = (select ${cols.map(q).join(", ")} from json_populate_record(null::public.${q(table)}, $${args.length})) ${where} ${returning}`,
      args);
    return finish(r.rows);
  }

  if (req.method === "DELETE") {
    const r = await cx.query(`delete from public.${q(table)} ${where} ${returning}`, args);
    return finish(r.rows);
  }
  throw httpErr(405, "method not allowed");
}

/**
 * Shop-computer copy: run the change in a transaction and, if it changed anything (a transaction id
 * was given) and worked, keep it in local.outbox to send to the online program later.
 */
const LOCAL = process.env.LOCAL_MODE === "1";
/** Shop-computer copy: ids made here that now have their online id (after a download), kept fresh for 2 s. */
let idMap = { at: 0, map: new Map() };
async function activeIds() {
  if (Date.now() - idMap.at < 2000) return idMap.map;
  try {
    const r = await pool.query("select local_id::text as l, cloud_id::text as c from local.idmap where active");
    idMap = { at: Date.now(), map: new Map(r.rows.map((x) => [x.l, x.c])) };
  } catch { idMap = { at: Date.now(), map: new Map() }; }
  return idMap.map;
}
const colCache = new Map();
/** Columns a new row gets from the database by itself: a new id, the time it was made. */
async function autoCols(table) {
  if (!colCache.has(table)) {
    const r = await pool.query(`select column_name::text as c, data_type::text as t from information_schema.columns
      where table_schema = 'public' and table_name = $1 and column_default is not null and column_name in ('id', 'created_at')`, [table]);
    colCache.set(table, { id: r.rows.some((x) => x.c === "id" && x.t === "uuid"), created_at: r.rows.some((x) => x.c === "created_at") });
  }
  return colCache.get(table);
}
/**
 * The request as it will be sent online later: new rows carry the id and time made here (so later work
 * can point at them, and reports keep the real time); a sale or return keeps the time it happened.
 */
async function sendable(req, url, body) {
  const path = url.pathname.replace(/^\/rest\/v1\//, "");
  if (!body) return body;
  try {
    const data = JSON.parse(body);
    // (not for "insert or update" requests: an existing row must keep its id and time)
    if (req.method === "POST" && !path.startsWith("rpc/") && !String(req.headers.prefer || "").includes("resolution=")) {
      const a = await autoCols(path);
      if (!a.id && !a.created_at) return body;
      const now = new Date().toISOString();
      const fix = (r) => ({ ...(a.id && r.id == null ? { id: crypto.randomUUID() } : {}), ...(a.created_at && r.created_at == null ? { created_at: now } : {}), ...r });
      return JSON.stringify(Array.isArray(data) ? data.map(fix) : fix(data));
    }
    if (/^rpc\/(post_sale|post_return)$/.test(path) && data.p && typeof data.p === "object" && !data.p.issued_at) {
      return JSON.stringify({ ...data, p: { ...data.p, issued_at: new Date().toISOString() } });
    }
  } catch { /* not JSON: sent as is */ }
  return body;
}

/**
 * Shop-computer copy: run the change in a transaction and, if it changed anything (a transaction id
 * was given) and worked, keep it in local.outbox to send to the online program later, with the answer
 * it got here (to match the ids made here with the ones made online).
 */
async function restLogged(req, url, body0) {
  const body = await sendable(req, url, body0);
  const cx = await pool.connect();
  try {
    await cx.query("begin");
    const out = await rest(req, url, body, cx);
    const x = await cx.query("select pg_current_xact_id_if_assigned() as x");
    if (out.status < 400 && x.rows[0].x !== null) {
      await cx.query("insert into local.outbox (method, path, query, body, prefer, op, result) values ($1, $2, $3, $4, $5, $6, $7)",
        [req.method, url.pathname.replace(/^\/rest\/v1\//, ""), url.search, body || null, String(req.headers.prefer || "") || null,
         String(req.headers["x-local-op"] || "") || null, out.body === undefined ? null : JSON.stringify(out.body)]);
    }
    await cx.query("commit");
    return out;
  } catch (e) {
    await cx.query("rollback").catch(() => {});
    throw e;
  } finally {
    cx.release();
  }
}

// ---------------------------------------------------------------- GoTrue
const userObj = (row) => ({
  id: row.id, aud: "authenticated", role: "authenticated", email: row.email,
  app_metadata: { provider: "email" }, user_metadata: {}, created_at: row.created_at, email_confirmed_at: row.created_at,
});
function session(row) {
  const now = Math.floor(Date.now() / 1000);
  const access = sign({ sub: row.id, role: "authenticated", aud: "authenticated", email: row.email, iat: now, exp: now + 86400 });
  return { access_token: access, token_type: "bearer", expires_in: 86400, expires_at: now + 86400, refresh_token: sign({ sub: row.id, typ: "refresh", iat: now }), user: userObj(row) };
}

async function authApi(req, url, body) {
  const p = url.pathname.replace(/^\/auth\/v1/, "");
  const json = body ? JSON.parse(body) : {};
  const bearer = verify((req.headers.authorization || "").replace(/^Bearer /, ""));
  const isService = bearer?.role === "service_role";

  if (p === "/token" && url.searchParams.get("grant_type") === "password") {
    const r = await pool.query(`select id, email, created_at from auth.users where email = lower($1) and encrypted_password = extensions.crypt($2, encrypted_password)`, [json.email, json.password]);
    if (!r.rows.length) return { status: 400, body: { error: "invalid_grant", error_description: "Invalid login credentials", code: "invalid_credentials", msg: "Invalid login credentials" } };
    return { status: 200, body: session(r.rows[0]) };
  }
  if (p === "/token" && url.searchParams.get("grant_type") === "refresh_token") {
    const rt = verify(json.refresh_token);
    if (!rt) return { status: 400, body: { error: "invalid_grant", msg: "Invalid Refresh Token" } };
    const r = await pool.query(`select id, email, created_at from auth.users where id = $1`, [rt.sub]);
    return r.rows.length ? { status: 200, body: session(r.rows[0]) } : { status: 400, body: { error: "invalid_grant" } };
  }
  if (p === "/user" && req.method === "GET") {
    if (!bearer?.sub) return { status: 401, body: { code: 401, msg: "invalid JWT" } };
    const r = await pool.query(`select id, email, created_at from auth.users where id = $1`, [bearer.sub]);
    return r.rows.length ? { status: 200, body: userObj(r.rows[0]) } : { status: 401, body: { msg: "user not found" } };
  }
  if (p === "/logout") return { status: 204, body: undefined };

  if (p.startsWith("/admin/users")) {
    if (LOCAL && req.method !== "GET") return { status: 503, body: { code: "needs_internet", msg: "needs_internet" } };
    if (!isService) return { status: 401, body: { msg: "service role required" } };
    const id = p.split("/")[3];
    if (req.method === "POST" && !id) {
      const exists = await pool.query(`select 1 from auth.users where email = lower($1)`, [json.email]);
      if (exists.rows.length) return { status: 422, body: { code: "email_exists", msg: "A user with this email address has already been registered" } };
      const r = await pool.query(`insert into auth.users (email, encrypted_password) values (lower($1), extensions.crypt($2, extensions.gen_salt('bf', 6))) returning id, email, created_at`, [json.email, json.password]);
      return { status: 200, body: userObj(r.rows[0]) };
    }
    if (req.method === "PUT" && id) {
      if (json.password) await pool.query(`update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 6)) where id = $1`, [id, json.password]);
      const r = await pool.query(`select id, email, created_at from auth.users where id = $1`, [id]);
      return { status: 200, body: userObj(r.rows[0]) };
    }
    if (req.method === "DELETE" && id) {
      await pool.query(`delete from auth.users where id = $1`, [id]);
      return { status: 200, body: {} };
    }
  }
  return { status: 404, body: { msg: `e2e stand-in: ${req.method} ${p} not implemented` } };
}

// ---------------------------------------------------------------- server
// ---------------------------------------------------------------- storage (in memory, enough for uploads and showing them)
const buckets = new Set();
const files = new Map(); // "bucket/path" → { type, data }
function filePart(raw, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || "");
  if (!m) return { type: contentType || "application/octet-stream", data: raw };
  const boundary = Buffer.from("--" + (m[1] || m[2]));
  let start = 0;
  while (true) {
    const i = raw.indexOf(boundary, start);
    if (i < 0) break;
    const headEnd = raw.indexOf("\r\n\r\n", i);
    const next = raw.indexOf(boundary, i + boundary.length);
    if (headEnd < 0 || next < 0) break;
    const head = raw.subarray(i, headEnd).toString();
    const ct = /content-type:\s*([^\r\n]+)/i.exec(head);
    if (ct && !/text\/plain/i.test(ct[1])) return { type: ct[1].trim(), data: raw.subarray(headEnd + 4, next - 2) };
    start = next;
  }
  return { type: "application/octet-stream", data: raw };
}
function storageApi(req, url, raw) {
  const p = url.pathname.replace(/^\/storage\/v1/, "");
  // shop-computer copy: files (photos) are kept online only
  if (LOCAL && req.method !== "GET") return { status: 503, body: { statusCode: "503", error: "needs_internet", message: "needs_internet" } };
  if (p.startsWith("/bucket")) {
    const id = decodeURIComponent(p.split("/")[2] || "");
    if (req.method === "GET" && id) return buckets.has(id) ? { status: 200, body: { id, name: id, public: true } } : { status: 404, body: { statusCode: "404", error: "Bucket not found", message: "Bucket not found" } };
    if (req.method === "POST") { const b = JSON.parse(raw.toString() || "{}"); buckets.add(b.id || b.name); return { status: 200, body: { name: b.id || b.name } }; }
    return { status: 200, body: [...buckets].map((n) => ({ id: n, name: n })) };
  }
  const pub = /^\/object\/public\/(.+)$/.exec(p);
  if (pub) {
    const f = files.get(decodeURIComponent(pub[1]));
    return f ? { status: 200, raw: f.data, headers: { "content-type": f.type } } : { status: 404, body: { message: "not found" } };
  }
  // signed links (private buckets): POST /object/sign/<bucket> {paths, expiresIn} → GET /object/sign/<bucket>/<path>?token=
  const sign = /^\/object\/sign\/([^/]+)(?:\/(.+))?$/.exec(p);
  if (sign && req.method === "POST" && !sign[2]) {
    const b = JSON.parse(raw.toString() || "{}");
    return { status: 200, body: (b.paths || []).map((x) => files.has(`${sign[1]}/${x}`) ? { path: x, signedURL: `/object/sign/${sign[1]}/${x}?token=e2e`, error: null } : { path: x, signedURL: null, error: "not found" }) };
  }
  const got = sign && req.method === "GET" ? `${sign[1]}/${decodeURIComponent(sign[2] || "")}` : req.method === "GET" ? /^\/object\/(?:authenticated\/)?(.+)$/.exec(p)?.[1] : null;
  if (got) {
    const f = files.get(decodeURIComponent(got));
    return f ? { status: 200, raw: f.data, headers: { "content-type": f.type } } : { status: 404, body: { statusCode: "404", error: "not_found", message: "Object not found" } };
  }
  const obj = /^\/object\/(.+)$/.exec(p);
  if (obj && (req.method === "POST" || req.method === "PUT")) {
    const key = decodeURIComponent(obj[1]);
    files.set(key, filePart(raw, req.headers["content-type"]));
    return { status: 200, body: { Key: key, Id: crypto.randomUUID() } };
  }
  return { status: 404, body: { message: "not found" } };
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const raw = Buffer.concat(chunks);
    let body = raw.toString();
    let url = new URL(req.url, "http://localhost");
    if (LOCAL && url.pathname.startsWith("/rest/v1/")) {
      // a screen opened before the last download may still use an id made here: use its online id
      const m = await activeIds();
      if (m.size) { url = new URL(swapIds(url.pathname + url.search, m), "http://localhost"); body = swapIds(body, m); }
    }
    let out;
    if (url.pathname.startsWith("/storage/v1/")) {
      out = storageApi(req, url, raw);
      if (out.raw) { res.writeHead(out.status, out.headers); res.end(out.raw); return; }
      res.writeHead(out.status, { "content-type": "application/json" }); res.end(JSON.stringify(out.body)); return;
    }
    try {
      if (url.pathname.startsWith("/rest/v1/") && LOCAL && req.method !== "GET" && req.method !== "HEAD") out = await restLogged(req, url, body);
      else if (url.pathname.startsWith("/rest/v1/")) out = await rest(req, url, body);
      else if (url.pathname.startsWith("/auth/v1/")) out = await authApi(req, url, body);
      else out = { status: 404, body: { msg: "not found" } };
    } catch (e) {
      out = pgErrToHttp(e);
      if (process.env.E2E_LOG) console.error("ERR", req.method, url.pathname, url.search, e.message);
    }
    if (process.env.E2E_LOG) console.log(out.status, req.method, url.pathname + url.search);
    res.writeHead(out.status, { "content-type": "application/json", ...(out.headers || {}) });
    res.end(out.body === undefined ? "" : JSON.stringify(out.body));
  });
});

await setupAuth();
const port = Number(process.env.PORT || 54321);
server.listen(port, () => console.log(`fake supabase on http://localhost:${port}`));
