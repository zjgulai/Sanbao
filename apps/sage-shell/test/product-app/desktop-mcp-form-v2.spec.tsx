/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MCP_PRESET_TEMPLATES } from '../../src/product/app/desktop/extensions/mcp-preset-templates.js'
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
  it('ships kb-agent-qa and kb-nativo presets with zero machine paths or real secrets', () => {
    const rawJson = JSON.stringify(MCP_PRESET_TEMPLATES)
    expect(rawJson).not.toContain('/Users/')
    expect(rawJson).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{12,}/u)

    const ad = MCP_PRESET_TEMPLATES.find((p) => p.id === 'kb-agent-qa')
    const nativo = MCP_PRESET_TEMPLATES.find((p) => p.id === 'kb-nativo')
    expect(ad?.displayName).toBe('广告投放知识库')
    expect(ad?.draft.cwd).toContain('<AD_PROJECT_ROOT>')
    expect(nativo?.displayName).toBe('NativeAgent知识库')
    expect(nativo?.draft.url).toBe('https://agent.sagegogo.com/kb/mcp/')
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
    const jsonTab = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('JSON 导入'))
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
    expect(root.textContent).toContain('SSE')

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
    expect(root.textContent).toContain('重启 Sage 以挂载')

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
})
