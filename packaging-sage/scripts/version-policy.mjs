/** Wave S3 (ADR-0706): pure SemVer policy for `packaging-sage/product.json` version strings. */

export const PRODUCT_VERSION_SEMVER = /^\d+\.\d+\.\d+$/u

export function assertProductVersion(version, label = 'product config version') {
  if (typeof version !== 'string' || !PRODUCT_VERSION_SEMVER.test(version)) {
    throw new Error(`${label} must match SemVer MAJOR.MINOR.PATCH (^\\d+\\.\\d+\\.\\d+$); got ${JSON.stringify(version)}`)
  }
  return version
}
