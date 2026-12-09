/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'
import { CloudAccountSection } from '../../src/product/app/desktop/settings/cloud-account-section.js'

const disposers: Array<() => void> = []
afterEach(() => { disposers.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })
const account = { id: 'private-account-id', displayName: '测试账号', email: 'test@example.invalid' }
async function mount(auth: 'signed-in' | 'signed-out' | 'pending' = 'signed-in') {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(createElement(CloudAccountSection, { auth, busy: false })) })
  disposers.push(() => { act(() => root.unmount()); container.remove() })
  return { container, root }
}
async function click(container: HTMLElement, label: string) {
  const button = [...container.querySelectorAll('button')].find(item => item.textContent === label)
  expect(button).toBeDefined()
  await act(async () => { button!.click() })
}

describe('cloud account profile region', () => {
  it('keeps website opening independent from unlinked reads and retries', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ state: 'refused', code: 'desktop-account-not-linked' }))
      .mockResolvedValueOnce(Response.json({ state: 'opened' }))
      .mockResolvedValueOnce(Response.json({ state: 'read', data: account }))
    vi.stubGlobal('fetch', fetcher)
    const { container } = await mount()
    expect(container.textContent).toContain('请先在浏览器完成一次网站登录，再返回 Sage 重试。请使用同一个账号。')
    expect(fetcher).toHaveBeenCalledTimes(1)
    await click(container, '打开网站')
    expect(fetcher.mock.calls[1]?.[0]).toBe('/.sage/cloud-commerce')
    expect(JSON.parse(fetcher.mock.calls[1]?.[1].body)).toEqual({ action: 'open-website' })
    expect(fetcher.mock.calls[1]?.[1].method).toBe('POST')
    await click(container, '重新读取')
    expect(fetcher.mock.calls[2]?.[0]).toBe('/.sage/cloud-commerce?resource=account')
    expect(container.textContent).toContain(account.displayName)
    expect(container.textContent).toContain(account.email)
    expect(container.textContent).not.toContain(account.id)
  })
  it.each([
    ['cloud-session-stale', '登录状态已更新，请重新读取云账号。'],
    ['cloud-generation-stale', '数据根状态已变更，请重新读取云账号。'],
    ['cloud-not-configured', '云账号服务未配置'],
    ['cloud-signed-out', '请先登录 Sage'],
    ['desktop-token-scope-denied', '无权读取云账号'],
    ['cloud-unreachable', '网络连接失败'],
  ])('distinguishes %s without opening the website', async (code, text) => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ state: 'refused', code }))
    vi.stubGlobal('fetch', fetcher)
    const { container } = await mount()
    expect(container.textContent).toContain(text)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('keeps unknown read and website refusal codes in diagnostics, not visible copy', async () => {
    const readCode = 'desktop-account-disabled'
    const websiteCode = 'cloud-website-not-configured'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ state: 'refused', code: readCode }))
      .mockResolvedValueOnce(Response.json({ state: 'refused', code: websiteCode })))
    const { container } = await mount()
    expect(container.textContent).not.toContain(readCode)
    expect(container.querySelector(`[data-reason="${readCode}"]`)).not.toBeNull()
    await click(container, '打开网站')
    expect(container.textContent).toContain('网站未能打开')
    expect(container.textContent).not.toContain(websiteCode)
    expect(recentRefusals().some(item => item.code === websiteCode)).toBe(true)
    expect(recentRefusals().some(item => item.code === readCode)).toBe(true)
  })
  it('shows empty profile information without inventing an account', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ state: 'read', data: { ...account, displayName: '', email: '' } })))
    const { container } = await mount()
    expect(container.textContent).toContain('暂无云账号资料')
  })
  it('reports failed website opening without replacing the account result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ state: 'read', data: account }))
      .mockRejectedValueOnce(new Error('network')))
    const { container } = await mount()
    await click(container, '打开网站')
    expect(container.textContent).toContain('网站未能打开')
    expect(container.textContent).toContain(account.displayName)
  })
  it.each(['identity-refresh-unavailable', 'identity-refresh-rejected', 'identity-refresh-superseded'])('handles identity refusal %s', async code => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ code, stage: 'identity' }, { status: 401 })))
    const { container } = await mount()
    expect(container.textContent).toContain('请先登录 Sage')
    expect(container.querySelector(`[data-reason="${code}"]`)).not.toBeNull()
  })
  it('rejects malformed successful bodies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ state: 'read', data: null })))
    const { container } = await mount()
    expect(container.querySelector('[data-reason="cloud-response-invalid"]')).not.toBeNull()
  })
  it('drops a late read when sign-out starts', async () => {
    let resolve!: (response: Response) => void
    const fetcher = vi.fn().mockImplementation(() => new Promise<Response>(done => { resolve = done }))
    vi.stubGlobal('fetch', fetcher)
    const { container, root } = await mount()
    await act(async () => { root.render(createElement(CloudAccountSection, { auth: 'signed-in', busy: true })) })
    expect(fetcher.mock.calls[0]?.[1].signal.aborted).toBe(true)
    await act(async () => { resolve(Response.json({ state: 'read', data: account })) })
    expect(container.textContent).not.toContain(account.displayName)
  })
  it('does not start a read for a signed-out account', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const { container } = await mount('signed-out')
    expect(container.textContent).toContain('请先登录 Sage')
    expect(fetcher).not.toHaveBeenCalled()
  })
})
