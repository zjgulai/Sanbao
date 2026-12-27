import { useEffect, useState, type ReactNode } from 'react'

import { resolveProductAssetUrl } from '../../../asset-url.js'
import { resolveExpertSealDomain } from '../../../experts/expert-seal-palette.js'
import { SAGE_STYLE_NAMES, type SageStyleName } from '../../../theme-tokens.js'

export type ThemedAvatarPack = 'photo' | 'iso' | 'collage' | 'flat' | 'line'

export const SAGE_STYLE_AVATAR_PACK: Readonly<Record<SageStyleName, ThemedAvatarPack>> = {
  sage: 'photo',
  'sharp-electric': 'iso',
  'fashion-editorial': 'collage',
  'comfortable-legible': 'flat',
  'minimal-focus': 'line',
  dark: 'photo',
}

const STYLE_SET: ReadonlySet<string> = new Set(SAGE_STYLE_NAMES)
const isSageStyleName = (raw: string | undefined): raw is SageStyleName => raw !== undefined && STYLE_SET.has(raw)

const THEMED_EXPERT_ID = /^(?:AGT-(?:00[1-9]|0[1-4]\d|050)|MGT-00[1-3])$/u

export function readDocumentSageStyle(): SageStyleName {
  if (typeof document === 'undefined') return 'fashion-editorial'
  const raw = document.documentElement.dataset.sageStyle
  return isSageStyleName(raw) ? raw : 'fashion-editorial'
}

/** Reactive subscription to <html data-sage-style> changes via MutationObserver (0 idle frames). */
export function useActiveSageStyle(): SageStyleName {
  const [style, setStyle] = useState<SageStyleName>(() => readDocumentSageStyle())
  useEffect(() => {
    setStyle(readDocumentSageStyle())
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined
    const observer = new MutationObserver(() => {
      setStyle(readDocumentSageStyle())
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-sage-style'] })
    return () => observer.disconnect()
  }, [])
  return style
}

export function resolveExpertAvatarUrl(expertId: string, style: SageStyleName, fallback?: string): string {
  const upper = expertId.trim().toUpperCase()
  if (THEMED_EXPERT_ID.test(upper)) {
    return resolveProductAssetUrl(`/assets/experts/themed/${SAGE_STYLE_AVATAR_PACK[style]}/${upper.toLowerCase()}.webp`)
  }
  return fallback === undefined ? '' : resolveProductAssetUrl(fallback)
}

export function ExpertPortrait({
  expertId,
  alias,
  fallbackUrl,
  size = 24,
  styleOverride,
  className = 'expert-avatar-mini',
  decorative = true,
}: {
  readonly expertId: string
  readonly alias: string
  readonly fallbackUrl?: string
  readonly size?: number
  readonly styleOverride?: SageStyleName
  readonly className?: string
  readonly decorative?: boolean
}): ReactNode {
  const liveStyle = useActiveSageStyle()
  const activeStyle = styleOverride ?? liveStyle
  const upper = expertId.trim().toUpperCase()
  const domain = resolveExpertSealDomain(upper)
  const src = resolveExpertAvatarUrl(upper, activeStyle, fallbackUrl)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const usable = src !== '' && src !== failedSrc
  const initial = Array.from(alias.trim())[0] ?? '专'
  const sealClass = `${className} expert-mineral-seal`
  if (!usable) {
    return (
      <span
        className={`${sealClass} is-fallback`}
        data-seal-domain={String(domain)}
        data-expert-id={upper}
        data-avatar-kind="expert"
        aria-hidden={decorative ? 'true' : undefined}>
        <span className="expert-seal-glyph">{initial}</span>
      </span>
    )
  }
  return (
    <img
      className={sealClass}
      data-seal-domain={String(domain)}
      data-expert-id={upper}
      data-avatar-kind="expert"
      src={src}
      alt={decorative ? '' : alias}
      width={size}
      height={size}
      decoding="async"
      onError={() => setFailedSrc(src)}
    />
  )
}
