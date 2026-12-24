/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MCP_PRESET_TEMPLATES, parseMcpDraftJson } from '../../src/product/app/desktop/extensions/mcp-preset-templates.js'
import { mcpFormV2DraftToWriteRequest, resolveKnownMcpPresetRef } from '../../src/product/app/desktop/extensions/mcp-actions.js'
import { SAGE_DESKTOP_MCP_CSS } from '../../src/product/app/desktop/extensions/styles-mcp.js'
import { McpFormV2, type McpFormV2Draft } from '../../src/product/app/desktop/extensions/mcp-form-v2.js'

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('MKB-03 MCP templates, CSS scale, and McpFormV2', () => {
  it('ships kb-agent-qa, kb-agent-qa-prod, kb-nativo and content-audit presets with zero machine paths or real secrets', () => {
    const rawJson = JSON.stringify(MCP_PRESET_TEMPLATES)
    expect(rawJson).not.toContain('/Users/')
    expect(rawJson).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{12,}/u)

    const ad = MCP_PRESET_TEMPLATES.find((p) => p.id === 'kb-agent-qa')
    const adProd = MCP_PRESET_TEMPLATES.find((p) => p.id === 'kb-agent-qa-prod')
    const nativo = MCP_PRESET_TEMPLATES.find((p) => p.id === 'kb-nativo')
    const audit = MCP_PRESET_TEMPLATES.find((p) => p.id === 'content-audit')
    expect(ad?.displayName).toBe('广告投放知识库')
    expect(ad?.draft.cwd).toContain('<AD_PROJECT_ROOT>')
    expect(adProd?.displayName).toBe('广告投放知识库（云端）')
    expect(adProd?.draft.url).toBe('https://ad.sagegogo.com/mcp/')
    expect(nativo?.displayName).toBe('跨境团队协同知识库')
    expect(nativo?.draft.url).toBe('https://agent.sagegogo.com/kb/mcp/')
    expect(audit?.displayName).toBe('守衡 · 内容审核')
    expect(audit?.draft.url).toBe('https://ca.luteos.com/mcp')

    expect(resolveKnownMcpPresetRef('kb-agent-qa')).toBe('kb-agent-qa')
    expect(resolveKnownMcpPresetRef('kb-agent-qa-prod')).toBe('kb-agent-qa')
    expect(resolveKnownMcpPresetRef('kb_nativo_prod')).toBe('kb-nativo')
    expect(resolveKnownMcpPresetRef('content-audit')).toBe('content-audit')
    expect(resolveKnownMcpPresetRef('content-audit-prod')).toBe('content-audit')
    expect(resolveKnownMcpPresetRef('audit_brand_content')).toBe('content-audit')
  })

  it('enforces <= 220 lines and DESIGN.md scale on SAGE_DESKTOP_MCP_CSS', () => {
    const lines = SAGE_DESKTOP_MCP_CSS.trim().split('\n')
    expect(lines.length).toBeLessThanOrEqual(220)

    const fontScale = new Set([11, 12, 13, 14, 16, 20, 28])
    const radiusScale = new Set([6, 10, 14, 999])
    for (const match of SAGE_DESKTOP_MCP_CSS.matchAll(/font-size:\s*([0-9.]+)px/gu)) {
      expect(fontScale.has(Number(match[1]))).toBe(true)
    }
    for (const match of SAGE_DESKTOP_MCP_CSS.matchAll(/border-radius:\s*([0-9.]+)px/gu)) {
      expect(radiusScale.has(Number(match[1]))).toBe(true)
    }
  })

  it('preserves each argument through JSON import, probe, save and editing', async () => {
    const args = ['--label', '客户 资料', '"quoted"', 'C:\\data\\file', '', '  literal  ', '$HOME', 'two\nlines']
    const onProbe = vi.fn(async (_draft: McpFormV2Draft) => ({ ok: true, durationMs: 1 }))
    const onSave = vi.fn(async (_draft: McpFormV2Draft) => ({ ok: true, restartRequired: false }))
    const root = await mount(createElement(McpFormV2, { onClose: vi.fn(), onProbe, onSave }))
    const button = (label: string) => Array.from(root.querySelectorAll('button')).find((entry) => entry.textContent === label)!
    await act(async () => { button('粘贴导入').click() })
    await act(async () => {
      setInputValue(root.querySelector('textarea')!, JSON.stringify({ mcpServers: { probe: { command: 'node', args } } }))
    })
    await act(async () => { button('解析并填入表单').click() })
    await act(async () => { button('测试连接').click() })
    expect(onProbe.mock.calls[0]?.[0].args).toEqual(args)
    await act(async () => { button('保存连接器').click() })
    expect(onSave.mock.calls[0]?.[0].args).toEqual(args)

    const fields = root.querySelectorAll<HTMLTextAreaElement>('[aria-label^="参数 "]')
    expect(Array.from(fields, (field) => field.value)).toEqual(args)
    await act(async () => { setInputValue(fields[1]!, '更新后的 资料') })
    await act(async () => { button('添加参数').click() })
    await act(async () => { button('移除参数 1').click() })
    await act(async () => { button('保存连接器').click() })
    expect(onSave.mock.calls.at(-1)?.[0].args).toEqual(['更新后的 资料', ...args.slice(2), ''])

    const draft = onSave.mock.calls.at(-1)![0]
    const reopened = await mount(createElement(McpFormV2, { editingServer: draft, onClose: vi.fn(), onProbe, onSave }))
    const saveAgain = Array.from(reopened.querySelectorAll('button')).find((entry) => entry.textContent === '保存连接器')!
    await act(async () => { saveAgain.click() })
    expect(onSave.mock.calls.at(-1)?.[0].args).toEqual(draft.args)
  })

  it.each([undefined, {}, { EMPTY: '', PADDED: '  exact value  ', AUTH: '${credential:MCP_TEST_AUTH}' }])(
    'keeps omitted, empty and explicit env distinct through the form (%j)', async (env) => {
      const parsed = parseMcpDraftJson(JSON.stringify({ mcpServers: { probe: { command: 'node', ...(env === undefined ? {} : { env }) } } }))
      expect(parsed.ok).toBe(true)
      if (!parsed.ok) throw new Error('Expected a valid MCP draft')
      const onProbe = vi.fn(async (_draft: McpFormV2Draft) => ({ ok: true, durationMs: 1 }))
      const onSave = vi.fn(async (_draft: McpFormV2Draft) => ({ ok: true, restartRequired: false }))
      const root = await mount(createElement(McpFormV2, { editingServer: parsed.draft, onClose: vi.fn(), onProbe, onSave }))
      for (const label of ['测试连接', '保存连接器']) {
        const button = Array.from(root.querySelectorAll('button')).find((entry) => entry.textContent === label)!
        await act(async () => { button.click() })
      }
      for (const [action, draft] of [['probe', onProbe.mock.calls[0]![0]], ['save', onSave.mock.calls[0]![0]]] as const) {
        const request = mcpFormV2DraftToWriteRequest(action, draft)
        expect(Object.hasOwn(request, 'env')).toBe(env !== undefined)
        expect('env' in request ? request.env : undefined).toEqual(env)
      }
    },
  )

  it.each([{ env: null }, { env: [] }, { env: { BAD: 1 } }])('rejects malformed env instead of clearing stored values ($env)', ({ env }) => {
    expect(parseMcpDraftJson(JSON.stringify({ mcpServers: { probe: { command: 'node', env } } })))
      .toEqual({ ok: false, reason: 'mcp-json-invalid' })
  })

  it('F04: announces field errors as alerts and links each error to its field', async () => {
    const root = await mount(createElement(McpFormV2, {
      onClose: vi.fn(),
      onProbe: vi.fn(async () => ({ ok: true, durationMs: 1 })),
      onSave: vi.fn(async () => ({ ok: true, restartRequired: false })),
    }))
    const button = (label: string) => Array.from(root.querySelectorAll('button')).find((entry) => entry.textContent === label)!
    await act(async () => { button('保存连接器').click() })
    let notice = root.querySelector('#mcp-form-v2-notice')!
    expect(notice.getAttribute('role')).toBe('alert')
    expect(notice.getAttribute('data-reason')).toBe('mcp-name-invalid')
    expect(notice.textContent).toContain('连接器标识')
    expect(root.querySelector('input[placeholder="例如：cross-border-sop-kb"]')?.getAttribute('aria-describedby')).toBe('mcp-form-v2-notice')

    await act(async () => { (root.querySelector('.sg-mcp-preset-card') as HTMLElement).click() })
    notice = root.querySelector('#mcp-form-v2-notice')!
    expect(notice.getAttribute('role')).toBe('status')
    expect(notice.hasAttribute('data-reason')).toBe(false)

    await act(async () => { button('粘贴导入').click() })
    await act(async () => { setInputValue(root.querySelector('textarea')!, '{broken') })
    await act(async () => { button('解析并填入表单').click() })
    notice = root.querySelector('#mcp-form-v2-notice')!
    expect(notice.getAttribute('role')).toBe('alert')
    expect(notice.getAttribute('data-reason')).toBe('mcp-json-invalid')
    expect(root.querySelector('textarea')?.getAttribute('aria-describedby')).toBe('mcp-form-v2-notice')
  })

  it('imports JSON losslessly, masks sensitive headers, probes via onProbe without saving, and confirms restart or dirty discard', async () => {
    const onProbe = vi.fn(async () => ({
      ok: true,
      stage: 'list' as const,
      toolNames: ['kb_search', 'kb_stats'],
      durationMs: 42,
    }))
    const onSave = vi.fn(async (draft: McpFormV2Draft) => ({
      ok: true,
      serverName: draft.serverName,
      restartRequired: true,
    }))
    const onRestartHost = vi.fn(async () => ({ ok: true }))
    const onClose = vi.fn()

    const root = await mount(createElement(McpFormV2, {
      onClose,
      onProbe,
      onSave,
      onRestartHost,
    }))

    // Switch to JSON tab and import stdio + cwd fixture
    const jsonTab = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('粘贴导入'))
    expect(jsonTab).toBeDefined()
    await act(async () => { jsonTab?.click() })

    const textarea = root.querySelector('textarea')
    expect(textarea).not.toBeNull()
    await act(async () => {
      setInputValue(textarea!, JSON.stringify({
        mcpServers: {
          'kb-nativo': {
            type: 'streamable-http',
            url: 'https://agent.sagegogo.com/kb/mcp/',
            headers: {
              Authorization: 'Bearer test-fake-secret',
            },
          },
        },
      }))
    })
    const applyJsonBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('解析并填入表单'))
    await act(async () => { applyJsonBtn?.click() })

    const pwInput = root.querySelector<HTMLInputElement>('input[type="password"]')
    expect(pwInput).not.toBeNull()
    expect(pwInput?.value).toBe('Bearer test-fake-secret')

    // Rejects retired sse JSON cleanly
    await act(async () => { jsonTab?.click() })
    await act(async () => {
      setInputValue(root.querySelector('textarea')!, JSON.stringify({
        mcpServers: { legacy: { type: 'sse', url: 'https://legacy.example/sse' } },
      }))
    })
    const applyAfterSse = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('解析并填入表单'))
    await act(async () => { applyAfterSse?.click() })
    expect(root.textContent).toContain('旧版连接方式已停用')

    // Switch back to form and click Test Connection -> calls onProbe, NEVER onSave
    const formTab = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('表单配置'))
    await act(async () => { formTab?.click() })
    const probeBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('测试连接'))
    expect(probeBtn).toBeDefined()
    await act(async () => { probeBtn?.click() })
    expect(onProbe).toHaveBeenCalledTimes(1)
    expect(onSave).not.toHaveBeenCalled()
    expect(root.textContent).toContain('kb_search')
    expect(root.textContent).toContain('42 ms')

    // Save triggers restart notice banner and confirmation dialog on restart click
    const saveBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === '保存连接器')
    await act(async () => { saveBtn?.click() })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(root.textContent).toContain('需要重启 Sage 后新连接才会生效')

    const restartBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('立即重启 Sage'))
    await act(async () => { restartBtn?.click() })
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull()

    // Cancel restart dialog, then trigger dirty discard confirm on close
    const cancelBtn = document.querySelector<HTMLButtonElement>('[role="alertdialog"] [data-role="cancel"]')
    await act(async () => { cancelBtn?.click() })
    const closeBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === '关闭')
    await act(async () => { closeBtn?.click() })
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull()
  })

  it('MCP-PROD-01: distinguishes timeout-recovered save from mcp-save-timeout and remint-stage-failed', async () => {
    const draft: McpFormV2Draft = {
      serverName: 'kb-agent-qa-prod',
      displayName: '广告投放知识库',
      transport: 'streamable-http',
      command: '',
      args: [],
      cwd: '',
      env: [],
      envMode: 'preserve',
      additionalWritableRoots: [],
      url: 'https://ad.sagegogo.com/mcp/',
      headers: [],
      autoCreateKnowledgeBase: false,
    }
    const onProbe = vi.fn(async () => ({ ok: true, durationMs: 1 }))

    const rootRecovered = await mount(createElement(McpFormV2, {
      editingServer: draft,
      onClose: vi.fn(),
      onProbe,
      onSave: vi.fn(async () => ({
        ok: true,
        serverName: draft.serverName,
        restartRequired: true,
        recoveredAfterTimeout: true,
      })),
    }))
    const saveRecoveredBtn = Array.from(rootRecovered.querySelectorAll('button')).find((b) => b.textContent === '保存连接器')!
    await act(async () => { saveRecoveredBtn.click() })
    expect(rootRecovered.querySelector('.sg-mcp-banner')?.textContent).toContain('配置已保存，需要重启 Sage 后新连接才会生效。')
    expect(rootRecovered.querySelector('#mcp-form-v2-notice')?.textContent).toContain('保存响应超时，但已核实连接')

    for (const code of ['mcp-save-timeout', 'remint-stage-failed']) {
      const rootFailed = await mount(createElement(McpFormV2, {
        editingServer: draft,
        onClose: vi.fn(),
        onProbe,
        onSave: vi.fn(async () => ({ ok: false, code })),
      }))
      const saveFailedBtn = Array.from(rootFailed.querySelectorAll('button')).find((b) => b.textContent === '保存连接器')!
      await act(async () => { saveFailedBtn.click() })
      const notice = rootFailed.querySelector('#mcp-form-v2-notice')!
      expect(notice.getAttribute('role')).toBe('alert')
      expect(notice.getAttribute('data-reason')).toBe(code)
      expect(rootFailed.querySelector('.sg-mcp-banner')).toBeNull()
    }
  })
})
