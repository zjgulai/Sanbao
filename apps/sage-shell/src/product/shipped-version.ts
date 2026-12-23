/**
 * Wave S3 (ADR-0706): single build/runtime version resolution for desktop UI surfaces.
 *
 * `packaging-sage/product.json` is the only machine-readable product version source. Packaging
 * stamps it into `app-runtime/package.json` (read at runtime through `app.getVersion()`), the
 * main process injects it into the document `<meta name="sage-app-version">`, and the renderer
 * and web-harness esbuild builds define `__SAGE_PRODUCT_VERSION__` from `product.json`. UI
 * fallbacks must never hardcode a shipped release number.
 */
declare const __SAGE_PRODUCT_VERSION__: string | undefined

export const SAGE_VERSION_SEMVER_PATTERN = /^\d+\.\d+\.\d+$/u

export const SAGE_FALLBACK_APP_VERSION = '0.0.0'

export interface SageVersionDocumentLike {
  querySelector(selector: string): { getAttribute(name: string): string | null } | null
}

export function isValidSageProductVersion(value: unknown): value is string {
  return typeof value === 'string' && SAGE_VERSION_SEMVER_PATTERN.test(value.trim())
}

export function readDocumentSageVersion(doc?: SageVersionDocumentLike | null): string | null {
  if (doc === undefined || doc === null) return null
  const content = doc.querySelector('meta[name="sage-app-version"]')?.getAttribute('content')?.trim() ?? ''
  return content !== '' ? content : null
}

export function resolveSageDisplayVersion(input?: {
  readonly appVersion?: string | null | undefined
  readonly documentVersion?: string | null | undefined
}): string {
  const explicit = typeof input?.appVersion === 'string' ? input.appVersion.trim() : ''
  if (explicit !== '') return explicit
  const documentVersion = typeof input?.documentVersion === 'string' ? input.documentVersion.trim() : ''
  if (documentVersion !== '') return documentVersion
  const buildVersion = typeof __SAGE_PRODUCT_VERSION__ === 'string' ? __SAGE_PRODUCT_VERSION__.trim() : ''
  if (buildVersion !== '') return buildVersion
  return SAGE_FALLBACK_APP_VERSION
}

export function resolveDocumentDisplayVersion(appVersion?: string | null | undefined): string {
  return resolveSageDisplayVersion({
    appVersion,
    documentVersion: typeof document === 'undefined' ? null : readDocumentSageVersion(document),
  })
}
