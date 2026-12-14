import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { PRESET_SKILL_BODY_IDS, presetSkillHasBody } from '../src/product/experts/preset-skill-bodies.js'

/**
 * T-W2-04: `preset-skill-bodies.ts` is a renderer-safe copy of "which pilot skills carry a
 * `SKILL.md` body". The asset directory is the source of truth; this test fails on drift so a
 * declaration-only skill can never be silently labelled as available.
 */
describe('preset skill body parity', () => {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
  const pilotSkillsDir = join(repoRoot, 'assets', 'experts', 'pilot-skills')

  it('lists exactly the pilot skill directories that ship a SKILL.md body', () => {
    const assetIds = readdirSync(pilotSkillsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .filter((entry) => existsSync(join(pilotSkillsDir, entry.name, 'SKILL.md')))
      .map((entry) => entry.name)
      .sort()

    expect([...PRESET_SKILL_BODY_IDS].sort()).toEqual(assetIds)
  })

  it('answers body availability by id and refuses unknown declarations', () => {
    expect(presetSkillHasBody('ecommerce-quarterly-strategy')).toBe(true)
    expect(presetSkillHasBody('p2s-agentic-pnl-analyst')).toBe(true)
    expect(presetSkillHasBody('p2s-agentrouter-kg-guided')).toBe(false)
    expect(presetSkillHasBody('')).toBe(false)
  })
})
