import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS module shared with the shop-computer sync program
import { describe as what, groupOps, mapIds, swapIds } from "../local/sync-core.mjs";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

describe("shop-computer copy: sending work", () => {
  it("maps the computer's new ids to the server's", () => {
    const m = mapIds({ id: A, po_no: 4, lines: [{ id: C }] }, { id: B, po_no: 9, lines: [{ id: C }] });
    expect([...m.entries()]).toEqual([[A, B]]);
  });
  it("swaps local ids in the work still to send", () => {
    const m = new Map([[A, B]]);
    expect(swapIds(`?id=eq.${A.toUpperCase()}`, m)).toBe(`?id=eq.${B}`);
    expect(swapIds(JSON.stringify({ p: { order_id: A, other: C } }), m)).toBe(JSON.stringify({ p: { order_id: B, other: C } }));
  });
  it("groups the requests of one button press", () => {
    const g = groupOps([{ id: 1, op: "x" }, { id: 2, op: "x" }, { id: 3, op: null }, { id: 4, op: null }, { id: 5, op: "y" }]);
    expect(g.map((x: { id: number }[]) => x.map((r) => r.id))).toEqual([[1, 2], [3], [4], [5]]);
  });
  it("describes a piece of work by its activity", () => {
    expect(what([{ path: "rpc/post_sale", method: "POST", body: "{}" }, { path: "audit_log", method: "POST", body: JSON.stringify({ action: "pos.sale" }) }])).toEqual({ action: "pos.sale" });
    expect(what([{ path: "company", method: "PATCH", body: "{}" }])).toEqual({ path: "company" });
  });
});
