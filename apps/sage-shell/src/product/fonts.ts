/**
 * Sage product font contract (Figma final 2026-11-06: Manrope for Latin, Noto Sans SC for CJK).
 *
 * The woff2 binaries are build-sealed by scripts/fonts/font-assets.mjs into
 * lib/main/desktop-bundle.js and served by main under /assets/fonts/*; this module only owns
 * the @font-face declarations and the family stack consumed by renderer styles. Keep the url
 * paths and family names in sync with EXPECTED_FONTS in scripts/fonts/font-assets.mjs —
 * `node scripts/fonts/font-assets.mjs --check` enforces it.
 */
const LATIN_RANGE = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'

export const SAGE_FONT_FACE_CSS = [
  `@font-face{font-family:'Manrope';font-style:normal;font-weight:200 800;font-display:swap;src:url(/assets/fonts/manrope-var.woff2) format('woff2');unicode-range:${LATIN_RANGE}}`,
  `@font-face{font-family:'Space Grotesk';font-style:normal;font-weight:300 700;font-display:swap;src:url(/assets/fonts/space-grotesk-var.woff2) format('woff2');unicode-range:${LATIN_RANGE}}`,
  `@font-face{font-family:'Atkinson Hyperlegible';font-style:normal;font-weight:400;font-display:swap;src:url(/assets/fonts/atkinson-hyperlegible-400.woff2) format('woff2');unicode-range:${LATIN_RANGE}}`,
  `@font-face{font-family:'Atkinson Hyperlegible';font-style:normal;font-weight:700;font-display:swap;src:url(/assets/fonts/atkinson-hyperlegible-700.woff2) format('woff2');unicode-range:${LATIN_RANGE}}`,
  `@font-face{font-family:'Geist';font-style:normal;font-weight:400 700;font-display:swap;src:url(/assets/fonts/geist-var.woff2) format('woff2');unicode-range:${LATIN_RANGE}}`,
  `@font-face{font-family:'Cousine';font-style:normal;font-weight:400;font-display:swap;src:url(/assets/fonts/cousine-400.woff2) format('woff2');unicode-range:${LATIN_RANGE}}`,
  '@font-face{font-family:\'Noto Sans SC\';font-style:normal;font-weight:600;font-display:swap;src:url(/assets/fonts/noto-sans-sc-600.woff2) format(\'woff2\')}',
].join('\n')

/** System font stack with Latin/numeral webfont override; brand positions use SAGE_BRAND_FONT_FAMILY. */
export const SAGE_FONT_FAMILY = '"Manrope", -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", "Segoe UI", sans-serif'

/** Brand display font stack (Manrope + Noto Sans SC). */
export const SAGE_BRAND_FONT_FAMILY = '"Manrope", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'

export const SAGE_MONO_FONT_FAMILY = '"Cousine", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'

const uiStack = (latin: string) => `"${latin}", -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif`
const brandStack = (latin: string) => `"${latin}", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`
const BRAND_FONT_TARGETS = ':is(.sg-page-title, .page-header h1, .home-hero-title, .first-run-tagline, .expert-name, .sg-metric-card-value, .sage-assistant-h2, .sage-assistant-h3, .expert-metrics-grid dd, .usage-domain-cell dd)'

/** Per-theme typography rules synced with html[data-sage-style] (5 OFL theme packs). */
export const SAGE_STYLE_FONT_CSS = [
  `:root[data-sage-style="sharp-electric"] body:not(:has(.sage-desktop[data-font-style="serif"])), :root[data-sage-style="sharp-electric"] .sage-desktop:not([data-font-style="serif"]) { font-family: ${uiStack('Space Grotesk')}; }`,
  `:root[data-sage-style="sharp-electric"] .sage-desktop:not([data-font-style="serif"]) ${BRAND_FONT_TARGETS} { font-family: ${brandStack('Space Grotesk')}; }`,
  `:root[data-sage-style="comfortable-legible"] body:not(:has(.sage-desktop[data-font-style="serif"])), :root[data-sage-style="comfortable-legible"] .sage-desktop:not([data-font-style="serif"]) { font-family: ${uiStack('Atkinson Hyperlegible')}; }`,
  `:root[data-sage-style="comfortable-legible"] .sage-desktop:not([data-font-style="serif"]) ${BRAND_FONT_TARGETS} { font-family: ${brandStack('Atkinson Hyperlegible')}; }`,
  `:root[data-sage-style="minimal-focus"] body:not(:has(.sage-desktop[data-font-style="serif"])), :root[data-sage-style="minimal-focus"] .sage-desktop:not([data-font-style="serif"]) { font-family: ${uiStack('Geist')}; }`,
  `:root[data-sage-style="minimal-focus"] .sage-desktop:not([data-font-style="serif"]) ${BRAND_FONT_TARGETS} { font-family: ${brandStack('Geist')}; }`,
  `.sage-desktop :is(code, pre, .diff-hunk pre, .edit-draft-field textarea, .edit-draft-diff-body) { font-family: ${SAGE_MONO_FONT_FAMILY}; }`,
  `:root[data-sage-style="minimal-focus"] .sage-desktop :is(.sidebar-badge, .sg-count-badge, .sage-tone-badge, .market-badge, .review-badge, .wf-status-pill, .wf-pill, .sg-feature-gate-badge) { font-family: ${SAGE_MONO_FONT_FAMILY}; }`,
].join('\n')
