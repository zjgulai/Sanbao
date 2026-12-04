import { createHash } from 'node:crypto'

/**
 * The one URN minter for digest-addressed security records (ADR-0565):
 * `urn:sage:<namespace>:sha256:<hex>` over the record's canonical text.
 */
export function hashUrn(namespace: string, canonical: string): string {
  const digest = createHash('sha256').update(canonical, 'utf8').digest('hex')
  return `urn:sage:${namespace}:sha256:${digest}`
}
