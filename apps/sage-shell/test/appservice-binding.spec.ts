import { describe, expect, it } from 'vitest'
import { FramePolicy } from '../src/main/shell/frame-policy.js'
import { verifySageServiceCaller } from '../src/main/appservice-binding.js'

const good = new URL('dsh-app://app/.sage/state')
const readyPolicy = (): FramePolicy => {
  const policy = new FramePolicy({ onContamination: () => {} })
  policy.ownedNavigationIntent('dsh-app://app/index.html')
  policy.onNavigationCommitted({ isMainFrame: true, url: 'dsh-app://app/index.html', singleFrameTree: true })
  return policy
}

function req(
  url: URL,
  options: { readonly method?: string; readonly origin?: string; readonly referer?: string } = {},
): Request {
  const headers: Record<string, string> = {}
  if (options.origin !== undefined) headers.origin = options.origin
  if (options.referer !== undefined) headers.referer = options.referer
  return new Request(url.toString(), { method: options.method ?? 'GET', headers })
}

describe('verifySageServiceCaller (CB1 complete)', () => {
  it('1. sage-service-url: 非精确 sage URL → null，query 合法、fragment/foreign host 拒绝', () => {
    const clean = readyPolicy()
    expect(verifySageServiceCaller(new URL('dsh-app://evil/.sage/state'), req(good, { origin: 'dsh-app://app' }), clean)).toBeNull()
    expect(verifySageServiceCaller(new URL('dsh-app://app/.sage/state#frag'), req(good, { origin: 'dsh-app://app' }), clean)).toBeNull()
    const queried = new URL('dsh-app://app/.sage/extensions/catalog?v=2&mode=sources')
    expect(verifySageServiceCaller(queried, req(queried), clean, { readVerifiedOrigin: () => 'dsh-app://app' })?.correlation).toEqual(expect.any(String))
  })

  it('2. origin-required: Origin 必合；缺失时必须经 main-owned readVerifiedOrigin 证明 dsh-app://app', () => {
    const clean = readyPolicy()
    const postUrl = new URL('dsh-app://app/.sage/actions')
    expect(verifySageServiceCaller(good, req(good, { origin: 'dsh-app://evil' }), clean)).toBeNull()
    expect(verifySageServiceCaller(good, req(good), clean)).toBeNull()
    expect(verifySageServiceCaller(good, req(good), clean, { readVerifiedOrigin: () => null })).toBeNull()
    expect(verifySageServiceCaller(good, req(good), clean, { readVerifiedOrigin: () => 'dsh-app://evil' })).toBeNull()
    expect(verifySageServiceCaller(good, req(good, { origin: 'dsh-app://evil' }), clean, { readVerifiedOrigin: () => 'dsh-app://app' })).toBeNull()
    expect(verifySageServiceCaller(good, req(good, { origin: 'dsh-app://app' }), clean)?.correlation).toEqual(expect.any(String))
    expect(verifySageServiceCaller(postUrl, req(postUrl, { method: 'POST', origin: 'dsh-app://app' }), clean)?.correlation).toEqual(expect.any(String))
    expect(verifySageServiceCaller(good, req(good), clean, { readVerifiedOrigin: () => 'dsh-app://app' })?.correlation).toEqual(expect.any(String))
    expect(verifySageServiceCaller(postUrl, req(postUrl, { method: 'POST' }), clean, { readVerifiedOrigin: () => 'dsh-app://app' })?.correlation).toEqual(expect.any(String))
  })

  it('3. frame-ready & frame-not-contaminated: 未就绪或已污染均返回 null', () => {
    const unready = new FramePolicy({ onContamination: () => {} })
    expect(verifySageServiceCaller(good, req(good, { origin: 'dsh-app://app' }), unready)).toBeNull()

    const contaminated = readyPolicy()
    contaminated.onFrameCreated(false)
    expect(verifySageServiceCaller(good, req(good, { origin: 'dsh-app://app' }), contaminated)).toBeNull()
  })

  it('4. active-session & read-policy: 将 frameGeneration、sessionRef 与 readPolicyBound 绑定入 CallerBinding', () => {
    const clean = readyPolicy()
    const bound = verifySageServiceCaller(good, req(good, { origin: 'dsh-app://app' }), clean, {
      readActiveSession: () => ({ sessionRef: 'sess-cb1' }),
      hasReadPolicy: () => true,
    })
    expect(bound).toMatchObject({
      correlation: expect.any(String),
      frameGeneration: 1,
      sessionRef: 'sess-cb1',
      readPolicyBound: true,
    })
    const signedOut = verifySageServiceCaller(good, req(good, { origin: 'dsh-app://app' }), clean, {
      readActiveSession: () => null,
      hasReadPolicy: () => false,
    })
    expect(signedOut).toMatchObject({
      correlation: expect.any(String),
      frameGeneration: 1,
      sessionRef: null,
      readPolicyBound: false,
    })
  })
})
