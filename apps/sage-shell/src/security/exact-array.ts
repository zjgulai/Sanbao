/**
 * The one strict array extraction primitive for security kernels (ADR-0569): accepts only a
 * non-proxy array with `Array.prototype`, a safe-integer length, exactly its index keys plus
 * `length` — no holes, no accessors, no extra or symbol keys — and returns a fresh snapshot.
 * `maxLength` is the caller's explicit cap; without it any length is accepted.
 */
import { types as utilTypes } from 'node:util'

export function exactArray(value: unknown, maxLength?: number): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(value) || utilTypes.isProxy(value)) return undefined
    if (Object.getPrototypeOf(value) !== Array.prototype) return undefined
    const descriptors = Object.getOwnPropertyDescriptors(value) as unknown as Record<
      PropertyKey,
      PropertyDescriptor
    >
    const lengthDescriptor = descriptors.length
    if (
      lengthDescriptor === undefined ||
      !Object.hasOwn(lengthDescriptor, 'value') ||
      typeof lengthDescriptor.value !== 'number' ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0 ||
      (maxLength !== undefined && lengthDescriptor.value > maxLength)
    ) {
      return undefined
    }
    const length = lengthDescriptor.value
    const keys = Reflect.ownKeys(descriptors)
    if (keys.length !== length + 1) return undefined
    const snapshot: unknown[] = []
    for (let index = 0; index < length; index += 1) {
      const descriptor = descriptors[String(index)]
      if (
        descriptor === undefined ||
        !Object.hasOwn(descriptor, 'value') ||
        descriptor.enumerable !== true
      ) {
        return undefined
      }
      snapshot.push(descriptor.value)
    }
    return snapshot
  } catch {
    return undefined
  }
}
