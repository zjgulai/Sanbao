import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { SAGE_SESSION_CSS } from '../../src/product/app/desktop/session/styles-session.js'

const STYLES_SESSION_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../src/product/app/desktop/session/styles-session.ts',
)

describe('CUX-01 session stylesheet & token architecture (styles-session.ts)', () => {
  it('declares Editorial Task Canvas three-level hierarchy, Action Dock, Drawer, and markdown rules', () => {
    expect(SAGE_SESSION_CSS.length).toBeGreaterThan(800)
    expect(SAGE_SESSION_CSS).toContain('.sage-chat-user-bubble')
    expect(SAGE_SESSION_CSS).toContain('.sage-chat-card-l0')
    expect(SAGE_SESSION_CSS).toContain('.sage-chat-card-l1')
    expect(SAGE_SESSION_CSS).toContain('.sage-chat-card-l2')
    expect(SAGE_SESSION_CSS).toContain('[data-tone="warning"]')
    expect(SAGE_SESSION_CSS).toContain('[data-tone="danger"]')
    expect(SAGE_SESSION_CSS).toContain('[data-tone="brand"]')
    expect(SAGE_SESSION_CSS).toContain('[data-tone="success"]')
    expect(SAGE_SESSION_CSS).toContain('.sage-action-dock')
    expect(SAGE_SESSION_CSS).toContain('.sage-side-chat-drawer')
    expect(SAGE_SESSION_CSS).toContain('.reply-body code { padding: 0 4px; font-size: 12px; line-height: inherit;')
    expect(SAGE_SESSION_CSS).toContain('.md-code-header')
    expect(SAGE_SESSION_CSS).toContain('.md-code-lang')
    expect(SAGE_SESSION_CSS).toContain('.md-table-wrap')
  })

  it('guards streaming cursor and breathing dot to executing state and honors reduced motion', () => {
    expect(SAGE_SESSION_CSS).toContain('[data-executing="true"] .sage-streaming-cursor::after')
    expect(SAGE_SESSION_CSS).toContain('[data-executing="true"] .sage-status-dot')
    expect(SAGE_SESSION_CSS).toContain('.sage-desktop .sage-status-dot { display: inline-block;')
    expect(SAGE_SESSION_CSS).toContain('animation: none;')
    expect(SAGE_SESSION_CSS).toContain('@media (prefers-reduced-motion: reduce)')
  })

  it('keeps dark-mode WCAG AA safe text colors and 4px spacing grid without hardcoded colors or comments', () => {
    expect(SAGE_SESSION_CSS).not.toMatch(/(?:^|[;\s{])color:\s*var\(--sage-(?:warning|success)\)/u)
    expect(SAGE_SESSION_CSS).not.toContain('/*')
    expect(SAGE_SESSION_CSS).not.toMatch(/#[0-9a-f]{3,8}\b/iu)
    expect(SAGE_SESSION_CSS).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/iu)

    const sourceLines = readFileSync(STYLES_SESSION_PATH, 'utf8').split('\n').length
    expect(sourceLines).toBeLessThan(240)

    for (const match of SAGE_SESSION_CSS.matchAll(/(?:padding|margin|gap):\s*([^;]+);/gu)) {
      const value = match[1]!
      if (value.startsWith('var(') || value === 'auto') continue
      for (const pxMatch of value.matchAll(/(-?[0-9.]+)px\b/gu)) {
        const px = Math.abs(Number(pxMatch[1]))
        expect(px % 4, `non-4px spacing "${value}"`).toBe(0)
      }
    }
  })
})
