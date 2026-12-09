/** Evaluation score: 70% from sales against the target (capped at 100) + 30% from the manager's rating. */
export function evaluationScore(sales: number, target: number | null, rating: number | null): { numbers: number | null; total: number | null } {
  const numbers = target && target > 0 ? Math.min(100, Math.max(0, Math.round((sales / target) * 1000) / 10)) : null;
  if (numbers === null || rating === null) return { numbers, total: null };
  return { numbers, total: Math.round((numbers * 0.7 + rating * 0.3) * 10) / 10 };
}
