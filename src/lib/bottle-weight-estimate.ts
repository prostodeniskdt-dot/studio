// Older seeds used this coefficient for every drink. Only detect potential
// legacy estimates. Never use it to populate a bottle profile.
export function resemblesLegacyEstimate(ml: number, tare: number, full: number) {
  return Math.abs(full - tare - ml * 0.93) < 0.51;
}
