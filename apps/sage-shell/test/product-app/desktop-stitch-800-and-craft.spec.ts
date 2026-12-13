import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { MIN_WINDOW_WIDTH } from '../../src/main/shell/window-state.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'

const SHELL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

describe('Stitch 2.7 Wave 1 · 800px 极窄矩阵与 Craft 实色禁用态', () => {
  it('enforces MIN_WINDOW_WIDTH = 800 in window-state, createSageWindow, and excel-diff-window', () => {
    expect(MIN_WINDOW_WIDTH).toBe(800)
    const windowSource = readFileSync(join(SHELL_DIR, 'src/main/shell/window.ts'), 'utf8')
    expect(windowSource).toContain('minWidth: MIN_WINDOW_WIDTH')
    const excelWindowSource = readFileSync(join(SHELL_DIR, 'src/main/files/excel-diff-window.ts'), 'utf8')
    expect(excelWindowSource).toContain('minWidth: MIN_WINDOW_WIDTH')
    expect(excelWindowSource).toContain('minHeight: MIN_WINDOW_HEIGHT')
    expect(excelWindowSource).not.toMatch(/\b880\b/u)
  })

  it('aligns .sage-action-dock radius to 14px and covers 105/107/110 under @media (max-width: 800px)', () => {
    const editorialCss = readFileSync(
      join(SHELL_DIR, 'src/product/app/desktop/session/styles-session-editorial.ts'),
      'utf8',
    )
    expect(editorialCss).toContain('.sage-desktop .sage-action-dock {')
    expect(editorialCss).toContain('border-radius: 14px;')
    expect(editorialCss).not.toContain('.sage-desktop .sage-action-dock { background: var(--sage-surface); background: color-mix(in oklab, var(--sage-surface) 88%, transparent); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid var(--sage-border); border-left-width: 3px; border-left-style: solid; border-left-color: var(--sage-warning); border-radius: 10px;')
    expect(SAGE_DESKTOP_CSS).toContain('@media (max-width: 800px)')
    for (const selector of [
      '.sage-action-dock',
      '.approval-summary-lines .control-note',
      '.session-parallel-subruns',
      '.business-action-row',
      '.business-action-slot',
      '.business-action-hint',
      '.content-review-head',
      '.content-review-actions',
      '.review-finding-actions',
    ]) {
      expect(editorialCss, selector).toContain(selector)
    }
  })

  it('replaces disabled opacity rules with solid semantic raised/faint surfaces', () => {
    const disabledRules = [
      '.sage-desktop .parameter-field[aria-disabled="true"]',
      '.sage-desktop input.sg-toggle-input[type="checkbox"]:disabled',
      '.sage-desktop .sidebar-tree-matter:disabled',
    ]
    for (const ruleSelector of disabledRules) {
      const line = SAGE_DESKTOP_CSS.split('\n').find((item) => item.includes(ruleSelector))
      expect(line, ruleSelector).toBeDefined()
      expect(line, ruleSelector).not.toMatch(/opacity:/u)
      expect(line, ruleSelector).toContain('var(--sage-raised)')
      expect(line, ruleSelector).toContain('var(--sage-faint)')
    }
  })

  it('provides hover titles for collapsed sidebar quick entries', () => {
    const sidebarSource = readFileSync(
      join(SHELL_DIR, 'src/product/app/desktop/desktop-sidebar-shell.tsx'),
      'utf8',
    )
    expect(sidebarSource).toContain('aria-label="新任务" title="新任务"')
    expect(sidebarSource).toContain('aria-label="全部任务" title="全部任务"')
  })
})
