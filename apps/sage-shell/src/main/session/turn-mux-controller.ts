/**
 * Re-export of the canonical base TurnMux/single-flight primitives (`ADR-0666`).
 * Host and main both consume `base/turn-mux-controller.ts` so there is one implementation.
 */
export * from '../../base/turn-mux-controller.js'
