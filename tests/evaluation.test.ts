import { describe, expect, it } from "vitest";
import { evaluationScore } from "@/lib/evaluation";

describe("staff evaluation score", () => {
  it("70% numbers + 30% rating", () => {
    expect(evaluationScore(8000, 10000, 90)).toEqual({ numbers: 80, total: 83 });
  });
  it("caps the numbers at 100 and needs both parts for a total", () => {
    expect(evaluationScore(15000, 10000, 50)).toEqual({ numbers: 100, total: 85 });
    expect(evaluationScore(500, null, 80)).toEqual({ numbers: null, total: null });
    expect(evaluationScore(500, 1000, null)).toEqual({ numbers: 50, total: null });
  });
});
