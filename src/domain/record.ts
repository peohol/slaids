/** Om en verdi utenfra er et objekt med navngitte felt: ikke `null`, og ikke en liste. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
