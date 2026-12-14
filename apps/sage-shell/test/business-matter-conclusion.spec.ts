import { describe, expect, it } from 'vitest'

import { conclusionOfMatterTerminal } from '../src/domain/business-matter.js'

describe('matter terminal / conclusion bridge', () => {
  it('maps the list word cancelled to the domain word stopped', () => {
    expect(conclusionOfMatterTerminal('cancelled')).toBe('stopped')
  })

  it('keeps completed and absent states honest', () => {
    expect(conclusionOfMatterTerminal('completed')).toBe('completed')
    expect(conclusionOfMatterTerminal(null)).toBeNull()
  })
})
