export function remainingAlphaVantageCalls(
  priorCallsToday: number,
  callsThisRun: number,
  cap = 23,
): number {
  return Math.max(0, cap - priorCallsToday - callsThisRun);
}
