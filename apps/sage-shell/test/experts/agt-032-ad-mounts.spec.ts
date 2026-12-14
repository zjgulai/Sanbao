/** T-W4-08 (WP17.10): AGT-032 carries the AD skills and the AD knowledge pack.
 *
 * This is a read-only contract test. It does not claim the knowledge pack is
 * finalised (T-W4-07 is deferred); it asserts the mount exists so the expert
 * detail can display what is actually configured. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { EXPERT_PRESET_BUNDLES } from '../../src/product/experts/expert-skill-bundles.js'
import { presetSkillCatalog } from '../../src/product/app/desktop/extensions/preset-skills.js'

const recommendations = JSON.parse(readFileSync(
  new URL('../../../../assets/experts/expert-kb-recommendations.json', import.meta.url), 'utf8',
)) as { recommendations: Array<{ serverName: string; seats: Array<{ expertId: string; role: string }> }> }

describe('T-W4-08 AGT-032 AD mounts', () => {
  it('keeps the 53-seat bundle projection intact', () => {
    expect(Object.keys(EXPERT_PRESET_BUNDLES).length).toBe(53)
    expect(EXPERT_PRESET_BUNDLES['AGT-032']).toBeDefined()
  })

  it('mounts the AD skill set on AGT-032', () => {
    const skills = EXPERT_PRESET_BUNDLES['AGT-032'].coreSkills
    for (const id of ['amazon-ppc-campaign-manager', 'p2s-ad-attribution-modeling', 'ad-creative']) {
      expect(skills).toContain(id)
      expect(presetSkillCatalog().byId.get(id)).toBeDefined()
    }
  })

  it('binds the AD knowledge pack as the primary recommendation', () => {
    const adKb = recommendations.recommendations.find(item => item.serverName === 'kb-agent-qa')
    expect(adKb).toBeDefined()
    expect(adKb!.seats).toContainEqual(expect.objectContaining({ expertId: 'AGT-032', role: 'primary' }))
  })
})
