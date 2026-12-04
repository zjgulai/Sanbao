import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { PRODUCT_CLAIMS } from '../../src/product/app/desktop/product-claims.js'

/** W6 (ADR-0507): 首启三件套与 DMG 窗口同源。`apps/sage-shell/config/first-run-copy.json` 是规范源
 *  （DMG 说明由 render-dmg-guide.mjs 渲染，committed txt 的新鲜度由
 *  packaging-sage/tests/dmg-window-layout-test.mjs 钉住）；本 spec 钉住应用侧常量与
 *  规范源逐键相等，并确认首启页面真的渲染这些常量而不是各自的字面量。 */
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')
const copy = JSON.parse(readFileSync(join(repoRoot, 'apps', 'sage-shell', 'config', 'first-run-copy.json'), 'utf8')) as {
  readonly claims: Record<string, string>
}

describe('first-run copy source (W6)', () => {
  it('app claims equal the canonical claims key by key', () => {
    for (const [key, value] of Object.entries(PRODUCT_CLAIMS)) {
      expect(copy.claims[key], `claims.${key}`).toBe(value)
    }
  })

  it('surfaces render PRODUCT_CLAIMS instead of second-home literals', () => {
    const dir = join(repoRoot, 'apps', 'sage-shell', 'src', 'product', 'app', 'desktop')
    const settings = readFileSync(join(dir, 'settings', 'settings-view.tsx'), 'utf8')
    const login = readFileSync(join(dir, 'login-page.tsx'), 'utf8')
    const reasonCopy = readFileSync(join(dir, 'ui', 'reason-copy.ts'), 'utf8')
    const workspacePages = readFileSync(join(dir, 'workspace', 'workspace-and-matter-pages.tsx'), 'utf8')
    for (const source of [settings, login, reasonCopy, workspacePages]) {
      expect(source).toContain('PRODUCT_CLAIMS')
    }
    // The literals the claims replaced must not survive as parallel homes (ADR-0009).
    expect(settings).not.toContain("'本机自签名，未公证'")
    expect(login).not.toContain('试用身份的任务和数据只保存在这台电脑上。')
    expect(reasonCopy).not.toContain('「设置 › 帮助与诊断」导出诊断包')
    expect(workspacePages).not.toContain('「设置 › 帮助与诊断」导出诊断包')
  })
})
