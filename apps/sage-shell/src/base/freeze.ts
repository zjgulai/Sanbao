/**
 * The one deep freeze of the shell (ADR-0558). It freezes an object graph through its own
 * data properties. An accessor is never invoked — freezing must not run code — so a getter's
 * result is not followed.
 */
export function freezeDeep<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor !== undefined && Object.hasOwn(descriptor, 'value')) freezeDeep(descriptor.value)
  }
  return Object.freeze(value)
}
