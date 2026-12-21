/**
 * Shop-computer copy — the pure parts of sending work to the online program (unit-tested).
 *
 * Work done on the computer is kept as the database requests it made (local.outbox). Rows the
 * computer's database created with its own new ids (inside functions) get other ids online, so after
 * each piece is done online, the two answers are compared and every local id is swapped for the online
 * one in the work still to send.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Walks the computer's answer and the server's answer side by side; adds local id → online id pairs. */
export function mapIds(local, cloud, map = new Map()) {
  if (typeof local === "string" && typeof cloud === "string") {
    if (UUID.test(local) && UUID.test(cloud) && local.toLowerCase() !== cloud.toLowerCase()) map.set(local.toLowerCase(), cloud.toLowerCase());
    return map;
  }
  if (Array.isArray(local) && Array.isArray(cloud)) {
    for (let i = 0; i < Math.min(local.length, cloud.length); i++) mapIds(local[i], cloud[i], map);
    return map;
  }
  if (local && cloud && typeof local === "object" && typeof cloud === "object") {
    for (const k of Object.keys(local)) if (k in cloud) mapIds(local[k], cloud[k], map);
  }
  return map;
}

/** Swaps every local id in a request (path, query or body text) for its online id. */
export function swapIds(text, map) {
  if (!text || !map.size) return text;
  return text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (m) => map.get(m.toLowerCase()) ?? m);
}

/** Work is sent in pieces: the requests one button press made (same op), in order; no op → alone. */
export function groupOps(rows) {
  const out = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && r.op && last[0].op === r.op) last.push(r);
    else out.push([r]);
  }
  return out;
}

/** What one piece of work was, for the review page: the activity it wrote, else the table / function. */
export function describe(group) {
  for (const r of group) {
    if (r.path === "audit_log" && r.method === "POST") {
      try {
        const b = JSON.parse(r.body);
        const row = Array.isArray(b) ? b[0] : b;
        if (row?.action) return { action: String(row.action) };
      } catch { /* not JSON */ }
    }
  }
  const main = group.find((r) => r.path !== "audit_log") ?? group[0];
  return { path: main.path.replace(/^rpc\//, "") };
}
