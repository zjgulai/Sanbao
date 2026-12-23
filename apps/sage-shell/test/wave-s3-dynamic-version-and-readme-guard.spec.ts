/** @vitest-environment jsdom */
/**
 * Wave S3 (ADR-0706): dynamic version single-source guard + README completeness & link guard.
 *
 * README forensic baseline (2026-12-23): the root README has been 212 lines across its entire
 * git history (the longest version); no 117-line tail was ever truncated. This guard locks the
 * current tail structure, required sections, reachable relative links and internal-ID hygiene.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { act, createElement, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { checkDocsLinkIntegrity } from '../../../scripts/gates/docs-links.mjs'
import { D04_05_FORBIDDEN_RULES } from '../../../scripts/gates/gate-ui-terminology.mjs'
import { assertProductVersion } from '../../../packaging-sage/scripts/version-policy.mjs'
import { resolveDefaultReleaseDmg } from '../../../scripts/acceptance/product-release.mjs'

import {
  CURRENT_SAGE_CONTRACT_EPOCH,
  protocolNegotiationHeaders,
  resolveDefaultDesktopVersionFrom,
  resolveSageDesktopVersion,
} from '../src/main/commerce/desktop-protocol.js'
import { LoginPage } from '../src/product/app/desktop/login-page.js'
import { SettingsUpdaterSection } from '../src/product/app/desktop/settings/settings-updater-section.js'
import { ProfilePane } from '../src/product/app/desktop/settings/settings-profile-pane.js'
import { DesktopLocaleProvider } from '../src/product/app/desktop/ui/i18n.js'
import { isValidSageProductVersion, resolveSageDisplayVersion } from '../src/product/shipped-version.js'
import { M4_DIAGNOSTICS_FIXTURE } from '../src/web-harness/harness-scenario-presets-m4.js'

const TEST_DIR = dirname(fileURLToPath(import.meta.url))
const SHELL_ROOT = join(TEST_DIR, '..')
const REPO_ROOT = join(SHELL_ROOT, '..', '..')
const PRODUCT_CONFIG_PATH = join(REPO_ROOT, 'packaging-sage', 'product.json')
const PRODUCT_CONFIG = JSON.parse(readFileSync(PRODUCT_CONFIG_PATH, 'utf8')) as {
  readonly version: string
  readonly build: string
}
const PRODUCT_VERSION = PRODUCT_CONFIG.version

const cleanups: Array<() => void> = []
const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function findBareUrlFullWidthPunctuationViolations(text: string): string[] {
  const fullWidthPunctuation = /[\u3000-\u303f\uff00-\uffef]/u
  const bareUrl = /https?:\/\/[A-Za-z0-9\-._~:/?#@!$&'*+,;=%]+/gu
  const violations: string[] = []
  for (const [index, line] of text.split('\n').entries()) {
    for (const match of line.matchAll(bareUrl)) {
      const start = match.index ?? 0
      const before = start > 0 ? line[start - 1] : ''
      const after = line[start + match[0].length] ?? ''
      if (fullWidthPunctuation.test(before) || fullWidthPunctuation.test(after)) {
        violations.push(`L${index + 1}: 裸 URL 紧邻全角标点（${before}${match[0]}${after}）`)
      }
    }
  }
  return violations
}

async function mount(element: ReactElement): Promise<HTMLElement> {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(element)
  })
  cleanups.push(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })
  return container
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
  document.body.replaceChildren()
})

describe('Wave S3 README completeness and link guard', () => {
  it('keeps the complete tail headings, >=200-line baseline, reachable links and zero leaked internal IDs', async () => {
    const readmePath = join(REPO_ROOT, 'README.md')
    const text = readFileSync(readmePath, 'utf8')
    const lineCount = text.trimEnd().split('\n').length
    expect(lineCount).toBeGreaterThanOrEqual(200)

    for (const heading of [
      '## 产品展示',
      '## 数据与安全',
      '## 发布状态与版本策略',
      '## 路线图、贡献方式与 License',
      '### 当前重点',
      '### 贡献方式',
      '### 历史资料',
      '### License',
    ]) {
      expect(text).toContain(heading)
    }
    expect(text).toContain(PRODUCT_VERSION)

    const linkResult = checkDocsLinkIntegrity({
      docs: [{ path: 'README.md', text }],
      fileExists: (repoRelativePath) => existsSync(join(REPO_ROOT, repoRelativePath)),
    })
    expect(linkResult.violations).toEqual([])
    expect(linkResult.passed).toBe(true)

    // README is architecture prose, not seller UI copy: protocol terms such as MCP are
    // legitimate here. Guard against leaked internal seller IDs/codes (all other D04-05 rules).
    for (const rule of D04_05_FORBIDDEN_RULES) {
      if (rule.id === 'RULE-INTERNAL-PROTOCOL-JARGON') continue
      const globalPattern = new RegExp(
        rule.pattern.source,
        rule.pattern.flags.includes('g') ? rule.pattern.flags : `${rule.pattern.flags}g`,
      )
      expect([...text.matchAll(globalPattern)].map((match) => match[0]), rule.id).toEqual([])
    }
  })

  it('forbids bare URLs adjacent to full-width punctuation in README', () => {
    const text = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8')
    expect(findBareUrlFullWidthPunctuationViolations(text)).toEqual([])
    expect(
      findBareUrlFullWidthPunctuationViolations(
        '| 公开发布 | 官方下载页 https://sagegogo.com/pages/download.html；自动更新源 https://sagegogo.com/releases/latest-mac.json |',
      ),
    ).not.toEqual([])
  })
})

describe('Wave S3 dynamic version single source (product.json)', () => {
  it('accepts simulated product.json versions 0.3.0 and 0.2.12 and rejects malformed versions', async () => {
    expect(assertProductVersion('0.3.0')).toBe('0.3.0')
    expect(assertProductVersion('0.2.12')).toBe('0.2.12')
    expect(isValidSageProductVersion('0.3.0')).toBe(true)
    expect(isValidSageProductVersion('0.2.12')).toBe(true)
    for (const invalid of ['', '0.2', 'v0.3.0', '0.3.0-beta', 'abc']) {
      expect(() => assertProductVersion(invalid)).toThrow(/SemVer/u)
    }

    for (const simulated of ['0.3.0', '0.2.12']) {
      const temp = makeTempDir('sage-s3-product-config-')
      const simulatedPath = join(temp, 'product.json')
      writeFileSync(simulatedPath, JSON.stringify({ ...PRODUCT_CONFIG, version: simulated }), 'utf8')
      const loadedVersion = execFileSync(process.execPath, [
        '--input-type=module',
        '-e',
        `import { loadConfig } from ${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'packaging-sage', 'scripts', 'lib.mjs')).href)}; process.stdout.write(String(loadConfig(${JSON.stringify(simulatedPath)}).version))`,
      ], { encoding: 'utf8' }).trim()
      expect(loadedVersion).toBe(simulated)
      expect(resolveDefaultReleaseDmg({ version: simulated, arch: 'arm64' })).toBe(
        `packaging-sage/release/Sage-${simulated}-arm64.dmg`,
      )
      expect(resolveDefaultDesktopVersionFrom(['0.1.11', simulated])).toBe(simulated)
      expect(resolveSageDesktopVersion(simulated)).toBe(simulated)
      expect(protocolNegotiationHeaders(simulated)).toEqual({
        'X-Sage-Desktop-Version': simulated,
        'X-Sage-Contract-Epoch': CURRENT_SAGE_CONTRACT_EPOCH,
      })
      expect(resolveSageDisplayVersion({ appVersion: simulated })).toBe(simulated)
    }

    expect(() => resolveDefaultReleaseDmg({ version: 'bad', arch: 'arm64' })).toThrow(/SemVer/u)
    expect(resolveSageDisplayVersion()).toBe(PRODUCT_VERSION)
    expect(M4_DIAGNOSTICS_FIXTURE.appVersion).toBe(PRODUCT_VERSION)
  })

  it('renders 01 login footer, 78 settings profile/updater and 25 updater version dynamically for 0.3.0 and 0.2.12', async () => {
    for (const simulated of ['0.3.0', '0.2.12']) {
      const login = await mount(
        createElement(
          DesktopLocaleProvider,
          { locale: 'zh' },
          createElement(LoginPage, {
            busy: false,
            notice: null,
            appVersion: simulated,
            onLogin: () => undefined,
          }),
        ),
      )
      expect(login.querySelector('.first-run-version')?.textContent).toContain(`Sage v${simulated}`)
      vi.restoreAllMocks()

      const profile = await mount(
        createElement(
          DesktopLocaleProvider,
          { locale: 'zh' },
          createElement(ProfilePane, {
            account: { auth: 'signed-in', busy: false, onAction: () => undefined },
            diagnostics: {
              appVersion: simulated,
              harnessVersion: '2.0.10',
              dataRoot: '~/.sage',
              manifestSha256Short: 'abc1234',
            } as never,
          }),
        ),
      )
      expect(profile.textContent).toContain(`0600 已封印 · Sage v${simulated}`)
      expect(profile.textContent).toContain(`Sage v${simulated} ·`)

      const updater = await mount(
        createElement(
          DesktopLocaleProvider,
          { locale: 'zh' },
          createElement(SettingsUpdaterSection, {
            updater: {
              state: 'idle',
              currentVersion: simulated,
              availableVersion: null,
              releaseNotes: null,
              feedUrl: null,
              checkedAt: null,
              reason: null,
            } as never,
          }),
        ),
      )
      expect(updater.textContent).toContain(`当前版本 ${simulated}`)
    }
  })
})
