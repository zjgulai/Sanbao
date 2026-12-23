import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { updateRuntimeCapabilities } from '../src/main/runtime/runtime-capabilities-store.js'
import { createMobileApprovalBridge, detectPrivateLanIpv4 } from '../src/main/session/mobile-approval-bridge.js'
import { encodeQrMatrix, encodeQrSvg } from '../src/product/qr-encoder.js'
import { resolveSagePaths } from '../src/profile/paths.js'

const tempRoots: string[] = []
const closeFns: Array<() => Promise<unknown>> = []

function makePaths() {
  const dir = mkdtempSync(join(tmpdir(), 'sage-e2e11-'))
  tempRoots.push(dir)
  const home = join(dir, 'home')
  const root = join(dir, 'sage-root')
  mkdirSync(home, { recursive: true })
  mkdirSync(root, { recursive: true })
  return resolveSagePaths({ home, root })
}

afterEach(async () => {
  while (closeFns.length > 0) {
    await closeFns.pop()?.().catch(() => undefined)
  }
  while (tempRoots.length > 0) {
    rmSync(tempRoots.pop()!, { recursive: true, force: true })
  }
})

describe('E2E-11: mobile approval bridge LAN opt-in, QR encoder, and Bucket E cleanup', () => {
  it('encodes standard ISO/IEC 18004 QR matrix and SVG with valid finder modules', () => {
    const matrix = encodeQrMatrix('http://192.168.50.88:41234')
    expect(matrix.size).toBeGreaterThanOrEqual(21)
    expect(matrix.modules[0]?.[0]).toBe(true)
    expect(matrix.modules[3]?.[3]).toBe(true)
    const svg = encodeQrSvg('http://192.168.50.88:41234')
    expect(svg).toContain('<svg ')
    expect(svg).toContain('<path d="M')
  })

  it('supports runtime allowLan override on mintPairing without recreating the bridge', async () => {
    const paths = makePaths()
    const capRes = await updateRuntimeCapabilities(
      paths,
      { mobilePairingAllowLan: true, mobilePairingAction: 'mint' },
      async ({ writePatch }) =>
        (writePatch() ? { kind: 'applied' as const, generation: 'gen-e2e11' } : { kind: 'refused' as const, code: 'remint-patch-write-failed' }),
    )
    expect(capRes.ok).toBe(true)
    if (capRes.ok) expect(capRes.config.mobilePairing.allowLan).toBe(true)

    const lanIp = detectPrivateLanIpv4()
    const bridge = createMobileApprovalBridge({
      allowLan: false,
      resolveLanAddress: () => lanIp,
      listPendingApprovals: () => [],
      answerApproval: () => ({ ok: true }),
    })
    closeFns.push(() => bridge.revoke())

    const loopback = await bridge.mintPairing('123456')
    expect(loopback.running).toBe(true)
    expect(loopback.lanEnabled).toBe(false)
    expect(loopback.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u)

    const lan = await bridge.mintPairing('654321', { allowLan: true })
    expect(lan.running).toBe(true)
    if (lanIp !== null) {
      expect(lan.lanEnabled).toBe(true)
      expect(lan.url).toMatch(new RegExp(`^http://${lanIp.replace(/\./gu, '\\.')}:\\d+$`, 'u'))
    } else {
      expect(lan.lanEnabled).toBe(false)
      expect(lan.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u)
    }
    expect(lan.qrSvg).toContain('<svg ')

    const revoked = await bridge.revoke()
    expect(revoked.running).toBe(false)
    expect(revoked.url).toBeNull()
  })

  it('verifies Bucket E E01 SSE absence and E02 settings-leaves/mobile-page removal', () => {
    const mcpForm = readFileSync(join(process.cwd(), 'src/product/app/desktop/extensions/mcp-form.tsx'), 'utf8')
    expect(mcpForm).not.toMatch(/value\s*=\s*['"]sse['"]/u)

    const mainIndex = readFileSync(join(process.cwd(), 'src/main/index.ts'), 'utf8')
    expect(mainIndex).not.toContain('settingsLeaves')
    expect(mainIndex).not.toContain('settings-leaves')

    expect(existsSync(join(process.cwd(), 'src/main/settings/settings-leaves.ts'))).toBe(false)
    expect(existsSync(join(process.cwd(), 'src/product/app/desktop/settings/mobile-page.tsx'))).toBe(false)
  })
})
