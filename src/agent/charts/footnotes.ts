/** Collapse many per-date FX-drop footnotes into one (N4). */
export function collapseFxDropFootnotes(droppedDates: string[]): string | null {
  if (droppedDates.length === 0) {
    return null;
  }
  if (droppedDates.length === 1) {
    return `Dropped ${droppedDates[0]}: FX rate unavailable.`;
  }
  const first = droppedDates[0]!;
  const last = droppedDates[droppedDates.length - 1]!;
  return `Dropped ${droppedDates.length} dates with unavailable FX rates (${first}–${last}).`;
}
