/**
 * The one record guard of the shell (ADR-0550): a non-null object that is not an array.
 *
 * `base/` holds zero-import, platform-neutral primitives, so the renderer bundle, the main
 * process and the host child process all share this definition. Stricter questions — own
 * enumerable keys only, plain prototype, no proxy — are not this guard's job; the security
 * kernels answer them with their own inspectors.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
