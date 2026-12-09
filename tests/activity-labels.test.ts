import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ACTIVITY_LABELS, activityDetails, activityLabel } from "@/lib/activity-labels";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
}

describe("activity log names", () => {
  it("every audit(...) action has an English and Arabic name", () => {
    const missing = new Set<string>();
    for (const f of files("src")) {
      for (const m of readFileSync(f, "utf8").matchAll(/\baudit\(\s*[^,()]*,\s*"([^"]+)"/g)) if (!ACTIVITY_LABELS[m[1]]) missing.add(m[1]);
    }
    expect([...missing]).toEqual([]);
  });
  it("shows names and readable details", () => {
    expect(activityLabel("pos.sale", "ar")).toBe("بيع في الكاشير");
    expect(activityLabel("unknown.x", "en")).toBe("unknown.x");
    expect(activityDetails({ receipt_no: 12, note: "", lines: [1] })).toBe("receipt no: 12 · lines: [1]");
  });
});
