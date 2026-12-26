/** Atelier 3.0 calibrated motion tokens (ADR-0721).
 *  Lives in `product/` beside `theme-tokens.ts` so `main/shell/desktop-document.ts`
 *  consumes it without any forbidden `main -> desktop` reverse import. */
export const SAGE_MOTION_TOKEN_NAMES = Object.freeze([
  'spring-stage',
  'spring-pill',
  'tactile-press',
] as const)

export type SageMotionTokenName = (typeof SAGE_MOTION_TOKEN_NAMES)[number]

export const SAGE_MOTION_TOKENS: Readonly<Record<SageMotionTokenName, string>> = Object.freeze({
  'spring-stage': '300ms cubic-bezier(0.22, 1, 0.36, 1)',
  'spring-pill': '200ms cubic-bezier(0.25, 1.04, 0.32, 1)',
  'tactile-press': '90ms ease-out',
})

export function renderSageMotionTokenCss(): string {
  const declarations = SAGE_MOTION_TOKEN_NAMES
    .map((name) => `  --${name}: ${SAGE_MOTION_TOKENS[name]};`)
    .join('\n')
  const reduced = SAGE_MOTION_TOKEN_NAMES
    .map((name) => `    --${name}: 0.01ms linear;`)
    .join('\n')
  return `:root {\n${declarations}\n}\n@media (prefers-reduced-motion: reduce) {\n  :root {\n${reduced}\n  }\n}`
}
