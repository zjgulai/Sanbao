/** Field predicates shared by the device-local Source declaration files (schedule bindings,
 *  watch rules, webhook sources). A declaration is plain JSON the user wrote; each field is
 *  checked with one of these before the document is accepted. */

/** `null`, or a string no longer than `max`. */
export const nullableString = (value: unknown, max = 512): value is string | null =>
  value === null || (typeof value === 'string' && value.length <= max)

/** An absolute path a Source may hand to the workspace adoption step: no NUL, bounded length. */
export const adoptablePath = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('/') && !value.includes('\u0000') && value.length <= 4096
