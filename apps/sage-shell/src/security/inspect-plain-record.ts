/**
 * The one plain-record inspector for security kernels (ADR-0568): accepts only a non-proxy object
 * with `Object.prototype`, string-only enumerable own value properties, and returns its values
 * with the insertion-ordered key list. Anything exotic — accessors, symbols, prototypes, proxies —
 * is `undefined`, because a kernel must validate what was written, not what a trap pretends.
 */
import { types as utilTypes } from 'node:util'

export interface PlainRecordSnapshot {
  readonly values: Readonly<Record<string, unknown>>
  readonly keys: readonly string[]
}

export function inspectPlainRecord(value: unknown): PlainRecordSnapshot | undefined {
  try {
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      utilTypes.isProxy(value) ||
      Object.getPrototypeOf(value) !== Object.prototype
    ) return undefined
    const descriptors = Object.getOwnPropertyDescriptors(value) as unknown as Record<PropertyKey, PropertyDescriptor>
    const keys = Reflect.ownKeys(descriptors)
    if (keys.some((key) => typeof key !== 'string')) return undefined
    const values: Record<string, unknown> = Object.create(null)
    const names: string[] = []
    for (const key of keys) {
      if (typeof key !== 'string') return undefined
      const descriptor = descriptors[key]
      if (descriptor === undefined || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) {
        return undefined
      }
      names.push(key)
      values[key] = descriptor.value
    }
    return { values, keys: names }
  } catch {
    return undefined
  }
}
