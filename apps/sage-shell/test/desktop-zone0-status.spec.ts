import { describe, expect, it } from 'vitest'

import { SHELL_RUNTIME_LABEL } from '../src/product/app/desktop/page.js'

describe('Zone 0 status pod', () => {
  it('uses the 已就绪 label for a ready runtime', () => {
    expect(SHELL_RUNTIME_LABEL.ready).toBe('已就绪')
    expect(SHELL_RUNTIME_LABEL.recovering).toBe('恢复中')
    expect(SHELL_RUNTIME_LABEL.unavailable).toBe('未连接')
  })
})
