import vm from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createMobileApprovalBridge,
  detectPrivateLanIpv4,
  MOBILE_PAIR_MAX_CONSECUTIVE_FAILURES,
  MOBILE_PAIR_RATE_LIMIT_MAX_ATTEMPTS,
  resolveMobileApprovalBindEndpoint,
} from '../src/main/session/mobile-approval-bridge.js'
import { encodeQrMatrix, encodeQrSvg } from '../src/main/session/qr-svg.js'

const activeCleanups: Array<() => Promise<unknown>> = []
const realLanIp = detectPrivateLanIpv4()

afterEach(async () => {
  while (activeCleanups.length > 0) {
    const fn = activeCleanups.pop()
    if (fn !== undefined) {
      await fn().catch(() => undefined)
    }
  }
})

function assertFinderAt(modules: readonly (readonly boolean[])[], top: number, left: number): void {
  for (let r = 0; r < 7; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      const onOuterBorder = r === 0 || r === 6 || c === 0 || c === 6
      const onInnerSquare = r >= 2 && r <= 4 && c >= 2 && c <= 4
      expect(modules[top + r]?.[left + c]).toBe(onOuterBorder || onInnerSquare)
    }
  }
}

function assertQrInvariants(matrix: ReturnType<typeof encodeQrMatrix>): void {
  const { version, size, modules } = matrix
  expect(size).toBe(17 + 4 * version)
  expect(modules).toHaveLength(size)
  for (const row of modules) {
    expect(row).toHaveLength(size)
  }

  // Three 7x7 finder patterns
  assertFinderAt(modules, 0, 0)
  assertFinderAt(modules, size - 7, 0)
  assertFinderAt(modules, 0, size - 7)

  // 1-module white separators around finders
  for (let i = 0; i < 8; i += 1) {
    expect(modules[7]?.[i]).toBe(false)
    expect(modules[i]?.[7]).toBe(false)
    expect(modules[size - 8]?.[i]).toBe(false)
    expect(modules[size - 1 - i]?.[7]).toBe(false)
    expect(modules[7]?.[size - 1 - i]).toBe(false)
    expect(modules[i]?.[size - 8]).toBe(false)
  }

  // Timing patterns on row 6 and col 6 between separators
  for (let i = 8; i <= size - 9; i += 1) {
    const expected = i % 2 === 0
    expect(modules[6]?.[i]).toBe(expected)
    expect(modules[i]?.[6]).toBe(expected)
  }

  // Fixed dark module (4*version + 9, 8)
  expect(modules[4 * version + 9]?.[8]).toBe(true)
}

describe('qr-svg ISO/IEC 18004 encoder', () => {
  it('encodes Version 1 (21x21) and Version 2 (25x25) byte-mode payloads with valid QR invariants', () => {
    const v1 = encodeQrMatrix('http://1.2.3.4')
    expect(v1.version).toBe(1)
    expect(v1.size).toBe(21)
    assertQrInvariants(v1)

    const v2 = encodeQrMatrix('http://127.0.0.1:4321')
    expect(v2.version).toBe(2)
    expect(v2.size).toBe(25)
    assertQrInvariants(v2)
  })

  it('encodes Version 7+ (45x45+) payloads with symmetric BCH(18,6) version blocks and handles UTF-8', () => {
    const longUrl = `https://sage.local/?token=${'a'.repeat(85)}`
    const v7Plus = encodeQrMatrix(longUrl)
    expect(v7Plus.version).toBeGreaterThanOrEqual(7)
    assertQrInvariants(v7Plus)

    const { size, modules } = v7Plus
    // Top-right (6x3) and bottom-left (3x6) version info blocks must be transposes
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        expect(modules[i]?.[size - 11 + j]).toBe(modules[size - 11 + j]?.[i])
      }
    }

    const utf8 = encodeQrMatrix('http://192.168.1.42:8080/?tag=中文')
    expect(utf8.version).toBeGreaterThanOrEqual(3)
    assertQrInvariants(utf8)

    expect(() => encodeQrMatrix('x'.repeat(250))).toThrow()

    // Exact capacity boundary sweep across all supported Versions 1..10
    const samples = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213]
    samples.forEach((len, index) => {
      const mat = encodeQrMatrix('a'.repeat(len))
      expect(mat.version).toBe(index + 1)
      assertQrInvariants(mat)
    })
  })

  it('renders a standalone SVG with quiet zone and zero script or external asset references', () => {
    const svg = encodeQrSvg('http://192.168.1.42:51234')
    expect(svg.startsWith('<svg ')).toBe(true)
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('viewBox="0 0 ')
    expect(svg).not.toMatch(/<script/iu)
    expect(svg).not.toMatch(/\b(?:href|src|onload|onerror)\s*=/iu)
  })
})

describe('mobile-approval-bridge LAN opt-in and QR output', () => {
  it('stays bound to loopback 127.0.0.1 by default even when a LAN address is available', async () => {
    const bridge = createMobileApprovalBridge({
      resolveLanAddress: () => '192.168.1.42',
      listPendingApprovals: () => [],
      answerApproval: () => ({ ok: true }),
    })
    activeCleanups.push(() => bridge.revoke())

    const paired = await bridge.mintPairing('123456')
    expect(paired.running).toBe(true)
    expect(paired.lanEnabled).toBe(false)
    expect(paired.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u)
    expect(paired.qrSvg).toContain('<svg ')
    expect(bridge.status()).toMatchObject({
      running: true,
      lanEnabled: false,
      url: paired.url,
      qrSvg: paired.qrSvg,
    })
  })

  it('resolves LAN bind to the concrete private IPv4 interface and never 0.0.0.0', () => {
    expect(resolveMobileApprovalBindEndpoint({ allowLan: true, resolveLanAddress: () => '192.168.1.42' })).toEqual({
      bindHost: '192.168.1.42',
      advertiseHost: '192.168.1.42',
      lanEnabled: true,
    })
    expect(resolveMobileApprovalBindEndpoint({ allowLan: true, resolveLanAddress: () => null })).toEqual({
      bindHost: '127.0.0.1',
      advertiseHost: '127.0.0.1',
      lanEnabled: false,
    })
    expect(resolveMobileApprovalBindEndpoint({ allowLan: true, resolveLanAddress: () => '8.8.8.8' })).toEqual({
      bindHost: '127.0.0.1',
      advertiseHost: '127.0.0.1',
      lanEnabled: false,
    })
    // Even an explicit 0.0.0.0 host is sanitized to loopback instead of wildcard binding.
    expect(resolveMobileApprovalBindEndpoint({ host: '0.0.0.0', allowLan: false })).toEqual({
      bindHost: '127.0.0.1',
      advertiseHost: '127.0.0.1',
      lanEnabled: false,
    })
    expect(resolveMobileApprovalBindEndpoint({ host: '0.0.0.0', allowLan: true, resolveLanAddress: () => '192.168.1.42' })).toEqual({
      bindHost: '127.0.0.1',
      advertiseHost: '127.0.0.1',
      lanEnabled: false,
    })
  })

  const lanIt = realLanIp === null ? it.skip : it
  lanIt('binds only the resolved private LAN IPv4 interface and advertises its URL + qrSvg', async () => {
    const bridge = createMobileApprovalBridge({
      allowLan: true,
      resolveLanAddress: () => realLanIp,
      listPendingApprovals: () => [{ requestId: 'req-lan', toolName: 'bash', reason: 'test' }],
      answerApproval: () => ({ ok: true }),
    })
    activeCleanups.push(() => bridge.revoke())

    const paired = await bridge.mintPairing('654321')
    expect(paired.running).toBe(true)
    expect(paired.lanEnabled).toBe(true)
    expect(paired.url).toMatch(new RegExp(`^http://${realLanIp!.replace(/\./gu, '\\.')}:\\d+$`, 'u'))
    expect(paired.qrSvg).toContain('<svg ')

    const homeRes = await fetch(`${paired.url}/`)
    expect(homeRes.status).toBe(200)

    const revoked = await bridge.revoke()
    expect(revoked.running).toBe(false)
    expect(revoked.lanEnabled).toBe(false)
    expect(revoked.qrSvg).toBeNull()
  })

  lanIt('rebinds safely when effective bindHost changes between mintPairing calls', async () => {
    let currentIp: string | null = realLanIp
    const bridge = createMobileApprovalBridge({
      allowLan: true,
      resolveLanAddress: () => currentIp,
      listPendingApprovals: () => [],
      answerApproval: () => ({ ok: true }),
    })
    activeCleanups.push(() => bridge.revoke())

    const first = await bridge.mintPairing('121212')
    expect(first.lanEnabled).toBe(true)
    expect(first.url).toMatch(new RegExp(`^http://${realLanIp!.replace(/\./gu, '\\.')}:\\d+$`, 'u'))

    currentIp = null
    const second = await bridge.mintPairing('343434')
    expect(second.lanEnabled).toBe(false)
    expect(second.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u)
  })

  it('burns the current 6-digit OTP after five consecutive wrong pairing attempts', async () => {
    const bridge = createMobileApprovalBridge({
      resolveLanAddress: () => null,
      listPendingApprovals: () => [],
      answerApproval: () => ({ ok: true }),
    })
    activeCleanups.push(() => bridge.revoke())

    const paired = await bridge.mintPairing('123456')
    for (let i = 0; i < MOBILE_PAIR_MAX_CONSECUTIVE_FAILURES; i += 1) {
      const res = await fetch(`${paired.url}/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: '000000' }),
      })
      expect(res.status).toBe(401)
    }
    expect(bridge.status().pairingCode).toBeNull()
    const correctAfterBurn = await fetch(`${paired.url}/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: '123456' }),
    })
    expect(correctAfterBurn.status).toBe(401)
  })

  it('rate-limits /pair per IP with HTTP 429', async () => {
    const bridge = createMobileApprovalBridge({
      resolveLanAddress: () => null,
      listPendingApprovals: () => [],
      answerApproval: () => ({ ok: true }),
    })
    activeCleanups.push(() => bridge.revoke())

    const paired = await bridge.mintPairing('123456')
    for (let i = 0; i < MOBILE_PAIR_RATE_LIMIT_MAX_ATTEMPTS; i += 1) {
      const res = await fetch(`${paired.url}/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: '000000' }),
      })
      expect(res.status).toBe(401)
    }
    const limited = await fetch(`${paired.url}/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: '123456' }),
    })
    expect(limited.status).toBe(429)
    expect(await limited.json()).toEqual({ ok: false, code: 'pairing-rate-limited' })
  })

  it('falls back safely to 127.0.0.1 when allowLan is true but no valid private IPv4 resolves', async () => {
    const bridgeNull = createMobileApprovalBridge({
      allowLan: true,
      resolveLanAddress: () => null,
      listPendingApprovals: () => [],
      answerApproval: () => ({ ok: true }),
    })
    activeCleanups.push(() => bridgeNull.revoke())

    const resNull = await bridgeNull.mintPairing('111222')
    expect(resNull.running).toBe(true)
    expect(resNull.lanEnabled).toBe(false)
    expect(resNull.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u)
    expect(resNull.qrSvg).toContain('<svg ')

    const bridgePublicIp = createMobileApprovalBridge({
      allowLan: true,
      resolveLanAddress: () => '8.8.8.8',
      listPendingApprovals: () => [],
      answerApproval: () => ({ ok: true }),
    })
    activeCleanups.push(() => bridgePublicIp.revoke())

    const resPublic = await bridgePublicIp.mintPairing('333444')
    expect(resPublic.running).toBe(true)
    expect(resPublic.lanEnabled).toBe(false)
    expect(resPublic.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u)
  })

  it('renders pending approvals via DOM APIs (textContent + addEventListener) without innerHTML/onclick XSS vectors', async () => {
    const answered: Array<{ requestId: string; outcome: string }> = []
    const maliciousId = 'req-\');alert(1);//"'
    const maliciousTool = '<img src=x onerror=alert(1)>'
    const maliciousReason = '<script>window.__xss=1</script>"quote"'

    const bridge = createMobileApprovalBridge({
      resolveLanAddress: () => null,
      listPendingApprovals: () => [{ requestId: maliciousId, toolName: maliciousTool, reason: maliciousReason }],
      answerApproval: ({ requestId, outcome }) => {
        answered.push({ requestId, outcome })
        return { ok: true }
      },
    })
    activeCleanups.push(() => bridge.revoke())

    const paired = await bridge.mintPairing('987654')
    const baseUrl = paired.url!
    const html = await (await fetch(`${baseUrl}/`)).text()

    expect(html).not.toContain('.innerHTML')
    expect(html).not.toMatch(/\bonclick\s*=/iu)
    expect(html).toContain('document.createElement')
    expect(html).toContain('textContent')
    expect(html).toContain('addEventListener')

    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/u)
    expect(scriptMatch?.[1]).toBeTruthy()

    interface MockEl {
      tag: string
      className: string
      type: string
      value: string
      style: Record<string, string>
      children: MockEl[]
      listeners: Record<string, Array<() => unknown>>
      _text: string
      textContent: string
      appendChild(child: MockEl): MockEl
      addEventListener(event: string, fn: () => unknown): void
    }
    const makeEl = (tag: string): MockEl => {
      const el: MockEl = {
        tag,
        className: '',
        type: '',
        value: '',
        style: {},
        children: [],
        listeners: {},
        _text: '',
        get textContent() {
          return this._text
        },
        set textContent(next: string) {
          this._text = next
          if (next === '') this.children = []
        },
        appendChild(child: MockEl) {
          this.children.push(child)
          return child
        },
        addEventListener(event: string, fn: () => unknown) {
          ;(this.listeners[event] ??= []).push(fn)
        },
      }
      return el
    }

    const pairEl = makeEl('div')
    const codeEl = makeEl('input')
    codeEl.value = '987654'
    const pairBtnEl = makeEl('button')
    const listEl = makeEl('div')
    const byId: Record<string, MockEl> = { pair: pairEl, code: codeEl, pairBtn: pairBtnEl, list: listEl }
    const createdTags: string[] = []
    let alerted = false
    let pendingFetches = 0

    const context = vm.createContext({
      fetch: (url: string, init?: RequestInit) => {
        pendingFetches += 1
        return fetch(`${baseUrl}${url}`, init).finally(() => {
          pendingFetches -= 1
        })
      },
      alert: () => {
        alerted = true
      },
      document: {
        getElementById: (id: string) => byId[id] ?? null,
        createElement: (tag: string) => {
          createdTags.push(tag)
          return makeEl(tag)
        },
      },
    })
    vm.runInContext(scriptMatch![1]!, context)
    await (context as { pair: () => Promise<void> }).pair()
    for (let i = 0; i < 60 && (listEl.children.length === 0 || pendingFetches > 0); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }

    expect(alerted).toBe(false)
    expect(createdTags).toEqual(['div', 'strong', 'p', 'button', 'button'])
    expect(listEl.children).toHaveLength(1)
    const card = listEl.children[0]!
    expect(card.children[0]?.textContent).toBe(maliciousTool)
    expect(card.children[1]?.textContent).toBe(maliciousReason)

    const allowBtn = card.children[2]!
    await allowBtn.listeners.click?.[0]?.()
    for (let i = 0; i < 60 && (answered.length === 0 || pendingFetches > 0); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(alerted).toBe(false)
    expect(answered).toEqual([{ requestId: maliciousId, outcome: 'allowed-once' }])
  })
})
