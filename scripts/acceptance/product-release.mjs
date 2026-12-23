/** Wave S3 (ADR-0706): resolve the release DMG path from `packaging-sage/product.json`
 *  without hardcoding a shipped version number. */

export const PRODUCT_VERSION_SEMVER = /^\d+\.\d+\.\d+$/u

export function resolveDefaultReleaseDmg(config) {
  const version = typeof config?.version === 'string' ? config.version.trim() : ''
  if (!PRODUCT_VERSION_SEMVER.test(version)) {
    throw new Error(`packaging-sage/product.json version must match SemVer (^\\d+\\.\\d+\\.\\d+$) (got ${JSON.stringify(config?.version)})`)
  }
  const arch = typeof config?.arch === 'string' && config.arch.trim() !== '' ? config.arch.trim() : 'arm64'
  return `packaging-sage/release/Sage-${version}-${arch}.dmg`
}
