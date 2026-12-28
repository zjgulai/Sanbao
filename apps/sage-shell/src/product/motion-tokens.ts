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

export const SAGE_Z_INDEX_TOKEN_NAMES = Object.freeze([
  'z-canvas',
  'z-sticky',
  'z-composer',
  'z-action-dock',
  'z-drawer',
  'z-modal',
  'z-portal',
  'z-toast',
  'z-lockscreen',
] as const)

export type SageZIndexTokenName = (typeof SAGE_Z_INDEX_TOKEN_NAMES)[number]

export const SAGE_Z_INDEX_TOKENS: Readonly<Record<SageZIndexTokenName, string>> = Object.freeze({
  'z-canvas': '0',
  'z-sticky': '10',
  'z-composer': '20',
  'z-action-dock': '30',
  'z-drawer': '40',
  'z-modal': '50',
  'z-portal': '60',
  'z-toast': '70',
  'z-lockscreen': '80',
})

export function renderSageMotionTokenCss(): string {
  const declarations = [
    ...SAGE_MOTION_TOKEN_NAMES.map((name) => `  --${name}: ${SAGE_MOTION_TOKENS[name]};`),
    ...SAGE_Z_INDEX_TOKEN_NAMES.map((name) => `  --${name}: ${SAGE_Z_INDEX_TOKENS[name]};`),
    '  --atelier-s0: var(--sage-sidebar);',
    '  --atelier-s1: var(--sage-canvas);',
    '  --atelier-s2: var(--sage-surface);',
    '  --atelier-s3: var(--sage-raised);',
    '  --atelier-s4: var(--sage-s4);',
    '  --atelier-ink: var(--sage-ink);',
    '  --atelier-border: var(--sage-border);',
    '  --atelier-hairline: var(--sage-divider-hairline);',
    '  --atelier-accent: var(--sage-brand);',
  ].join('\n')
  const reduced = SAGE_MOTION_TOKEN_NAMES
    .map((name) => `    --${name}: 0.01ms linear;`)
    .join('\n')
  return `:root {\n${declarations}\n}\n@media (prefers-reduced-motion: reduce) {\n  :root {\n${reduced}\n  }\n}`
}
