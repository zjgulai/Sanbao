/**
 * The exact-key-set record extraction primitive (ADR-0570): the record must carry exactly the
 * expected keys — no more, no fewer — and unlike `exactRecord` it accepts null-prototype objects,
 * because the sealed evidence it validates is itself built with `Object.create(null)`. The snapshot
 * is rebuilt in expected-keys order. This is a different function from `exactRecord`: merging the
 * two would parameterize the prototype rule, which is precisely the complexity consolidation
 * exists to remove.
 */
import { types as utilTypes } from 'node:util'

export function exactKeyRecord(
  value: unknown,
  expectedKeys: readonly string[],
): Readonly<Record<string, unknown>> | undefined {
  try {
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      utilTypes.isProxy(value)
    ) {
      return undefined
    }
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return undefined

    const descriptors = Object.getOwnPropertyDescriptors(value)
    const keys = Reflect.ownKeys(descriptors)
    if (
      keys.length !== expectedKeys.length ||
      keys.some((key) => typeof key !== 'string' || !expectedKeys.includes(key))
    ) {
      return undefined
    }

    const snapshot: Record<string, unknown> = Object.create(null)
    for (const key of expectedKeys) {
      const descriptor = descriptors[key]
      if (
        descriptor === undefined ||
        !Object.hasOwn(descriptor, 'value') ||
        descriptor.enumerable !== true
      ) {
        return undefined
      }
      snapshot[key] = descriptor.value
    }
    return snapshot
  } catch {
    return undefined
  }
}
