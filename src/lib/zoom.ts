/** Page sizes the side menu offers (percent of normal). */
export const ZOOM_STEPS = [80, 90, 100, 110, 125, 150] as const;
/** The saved page size from the cookie, or normal. */
export function readZoom(v: string | undefined): number {
  const n = Number(v);
  return (ZOOM_STEPS as readonly number[]).includes(n) ? n : 100;
}
