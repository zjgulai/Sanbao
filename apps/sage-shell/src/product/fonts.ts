/**
 * Sage product font contract (Figma final 2026-11-06: Manrope for Latin, Noto Sans SC for CJK).
 *
 * The woff2 binaries are build-sealed by scripts/fonts/font-assets.mjs into
 * lib/main/desktop-bundle.js and served by main under /assets/fonts/*; this module only owns
 * the @font-face declarations and the family stack consumed by renderer styles. Keep the url
 * paths and family names in sync with EXPECTED_FONTS in scripts/fonts/font-assets.mjs —
 * `node scripts/fonts/font-assets.mjs --check` enforces it.
 */
export const SAGE_FONT_FACE_CSS = [
  '@font-face{font-family:\'Manrope\';font-style:normal;font-weight:200 800;font-display:swap;src:url(/assets/fonts/manrope-var.woff2) format(\'woff2\')}',
  '@font-face{font-family:\'Noto Sans SC\';font-style:normal;font-weight:600;font-display:swap;src:url(/assets/fonts/noto-sans-sc-600.woff2) format(\'woff2\')}',
].join('\n')

/** System font stack for body, controls and forms; brand positions use SAGE_BRAND_FONT_FAMILY. */
export const SAGE_FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Manrope", "Microsoft YaHei", "Segoe UI", sans-serif'

/** Brand display font stack (Manrope + Noto Sans SC). */
export const SAGE_BRAND_FONT_FAMILY = '"Manrope", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
