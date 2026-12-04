/** W9-B-3 / ADR-0517 D5 + Wave 3 F06 (ADR-0521): market catalog payload contract.
 *  Every entry with a detail page must carry a governed install payload; explicit
 *  coming-soon entries without payloads stay visibly unconnected with zero phantom CTA. */
import { describe, expect, it } from 'vitest'

import {
  CONNECTOR_ENTRIES,
  SKILLS_DEFAULT,
  SKILLS_FEATURED,
  SKILLS_LATEST,
  type MarketEntry,
} from '../src/product/app/desktop/market/market-catalog.js'

const ALL_SKILL_ENTRIES: readonly MarketEntry[] = [...SKILLS_DEFAULT, ...SKILLS_FEATURED, ...SKILLS_LATEST]
const ALL_ENTRIES: readonly MarketEntry[] = [...ALL_SKILL_ENTRIES, ...CONNECTOR_ENTRIES]

describe('market catalog install payloads (ADR-0517 D5 + ADR-0521 F06)', () => {
  it('every entry with a detail page also carries an install payload', () => {
    for (const entry of ALL_ENTRIES) {
      if (entry.detail !== undefined) {
        expect(entry.install, `${entry.name} has a detail page but no install payload`).toBeDefined()
      }
    }
  })

  it('payload kinds are closed and carry valid SKILL.md or mcp-save structures', () => {
    for (const entry of ALL_ENTRIES) {
      const payload = entry.install
      if (payload === undefined) continue
      if (payload.kind === 'skill-files') {
        expect(payload.id).toMatch(/^[a-z0-9][a-z0-9-]{0,62}$/u)
        expect(payload.files.length).toBeGreaterThan(0)
        const skillMd = payload.files.find((file) => file.path === 'SKILL.md')
        expect(skillMd).toBeDefined()
        expect(skillMd!.content).toContain(`name: ${payload.id}`)
      } else {
        expect(payload.kind).toBe('mcp-save')
        expect(payload.save.action).toBe('save')
      }
    }
  })

  it('12 curated skills + GitHub & Context7 connectors carry governed payloads, while coming-soon entries stay unconnected', () => {
    const skillPayloads = ALL_SKILL_ENTRIES.filter((entry) => entry.install?.kind === 'skill-files')
    expect(skillPayloads).toHaveLength(12)
    const mcpPayloads = CONNECTOR_ENTRIES.filter((entry) => entry.install?.kind === 'mcp-save')
    expect(mcpPayloads.map((e) => e.name)).toEqual(['GitHub', 'Context7'])

    const payloadLess = ALL_ENTRIES.filter((entry) => entry.install === undefined)
    expect(payloadLess.length).toBeGreaterThanOrEqual(1)
    expect(CONNECTOR_ENTRIES.every((entry) => entry.install?.kind === 'mcp-save')).toBe(true)
    for (const entry of payloadLess) {
      expect(entry.detail, `${entry.name} must not expose a detail page without payload`).toBeUndefined()
    }
  })
})
