/** @vitest-environment jsdom */
/** MKB-09 (ADR-0588): `McpForm` cutover to `McpFormV2` — retires SSE, wires `/.sage/extensions/mcp`
 *  save/probe/delete/restart-host actions, redacted credential display, and preset templates. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ExtensionsPage } from '../../src/product/app/desktop/page.js'
import { McpForm, MCP_JSON_PARSE_ERROR_NOTICE, serverNamePreview } from '../../src/product/app/desktop/extensions/mcp-form.js'

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ state: 'read', mountNote: 'note', servers: [] }), { status: 200 })))
})
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}
const control = (container: HTMLElement, label: string): HTMLButtonElement => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const setInputValue = async (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
  await act(async () => {
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
const selectValue = async (select: HTMLSelectElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value)
  await act(async () => { select.dispatchEvent(new Event('change', { bubbles: true })) })
}

describe('the add-custom-MCP form V2 wrapper (MKB-09 / ADR-0588)', () => {
  it('retires SSE transport, keeps serverNamePreview helper, and renders presets + segmented tabs', async () => {
    expect(serverNamePreview('kb-agent-qa')).toBe('kb_agent_qa')
    expect(MCP_JSON_PARSE_ERROR_NOTICE).toContain('JSON 语法解析失败')

    const onClose = vi.fn()
    const container = await mount(createElement(McpForm, { onClose }))
    expect(container.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe('表单配置')
    const select = container.querySelector<HTMLSelectElement>('select.sg-select')!
    expect([...select.options].map((option) => option.value)).toEqual(['stdio', 'streamable-http'])
    expect(container.textContent).toContain('广告投放知识库')
    expect(container.textContent).toContain('NativeAgent知识库')
    expect(control(container, '取消')).not.toBeNull()
  })

  it('switches STDIO and Streamable-HTTP field sets and blocks retired SSE in JSON import', async () => {
    const container = await mount(createElement(McpForm, { onClose: vi.fn() }))
    const select = container.querySelector<HTMLSelectElement>('select.sg-select')!
    expect(select.value).toBe('stdio')
    expect(container.querySelector('input[placeholder="/path/to/venv/bin/python"]')).not.toBeNull()
    expect(container.querySelector('input[placeholder="/path/to/project/src"]')).not.toBeNull()

    await selectValue(select, 'streamable-http')
    expect(container.querySelector('input[placeholder="https://example.com/kb/mcp/"]')).not.toBeNull()

    const jsonTab = Array.from(container.querySelectorAll('[role="radio"]')).find((b) => b.textContent === 'JSON 导入') as HTMLElement
    await click(jsonTab)
    await setInputValue(container.querySelector('textarea')!, '{broken')
    await click(Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '解析并填入表单')!)
    expect(container.textContent).toContain(MCP_JSON_PARSE_ERROR_NOTICE)
    expect(container.querySelector('#mcp-form-v2-notice')?.getAttribute('role')).toBe('alert')
    expect(container.querySelector('textarea')?.getAttribute('aria-describedby')).toBe('mcp-form-v2-notice')

    await setInputValue(container.querySelector('textarea')!, JSON.stringify({
      mcpServers: { legacy: { type: 'sse', url: 'https://legacy.example/sse' } },
    }))
    await click(Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '解析并填入表单')!)
    expect(container.textContent).toContain('已停止支持 SSE')
  })

  it('probes via /.sage/extensions/mcp without saving, posts save, and shows named refusals', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) as { action?: string } : {}
      if (body.action === 'probe') {
        return new Response(JSON.stringify({
          state: 'probed',
          result: { ok: true, stage: 'list', toolNames: ['kb_search', 'kb_stats'], durationMs: 18 },
        }), { status: 200 })
      }
      return new Response(JSON.stringify({ state: 'refused', code: 'mcp-name-taken' }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const container = await mount(createElement(McpForm, { onClose: vi.fn() }))
    const idInput = container.querySelector<HTMLInputElement>('input[placeholder="例如：kb-agent-qa"]')!
    const cmdInput = container.querySelector<HTMLInputElement>('input[placeholder="/path/to/venv/bin/python"]')!
    await setInputValue(idInput, 'probe')
    await setInputValue(cmdInput, 'python3')

    const probeBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '测试连接')!
    await click(probeBtn)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ action: 'probe', serverName: 'probe' })
    expect(container.textContent).toContain('kb_search')

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '保存连接器')!
    await click(saveBtn)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      action: 'save',
      serverName: 'probe',
      transport: 'stdio',
      command: 'python3',
      autoCreateKnowledgeBase: { name: 'probe', bindRecommendedExperts: true },
    })
    expect(container.textContent).toContain('保存连接器失败')
    expect(container.textContent).toContain('已经存在相同内容')
    expect(container.querySelector('#mcp-form-v2-notice')?.getAttribute('role')).toBe('alert')
    expect(idInput.getAttribute('aria-describedby')).toBe('mcp-form-v2-notice')
  })

  it('edits an existing saved HTTP server with redacted credential badge without leaking raw secret', async () => {
    const container = await mount(createElement(McpForm, {
      onClose: vi.fn(),
      editingServer: {
        id: 'mcp-client-kb-nativo',
        serverName: 'kb-nativo',
        displayName: 'NativeAgent知识库',
        transport: 'streamable-http',
        state: 'mounted',
        tools: ['kb_search', 'kb_feedback'],
        credentialRefs: ['MCP_KB_NATIVO_AUTH'],
        editableConfig: {
          transport: 'streamable-http',
          url: 'https://agent.sagegogo.com/kb/mcp/',
          headerEntries: [{ name: 'Authorization', credentialRef: 'MCP_KB_NATIVO_AUTH', configured: true }],
        },
      },
    }))
    expect(container.querySelector<HTMLInputElement>('input[placeholder="例如：kb-agent-qa"]')?.disabled).toBe(true)
    expect(container.textContent).toContain('已写入凭据库 MCP_KB_NATIVO_AUTH')
    expect(container.querySelector('button')?.parentElement).not.toBeNull()
  })

  it('opens and closes cleanly from ExtensionsPage connector tab', async () => {
    const container = await mount(createElement(ExtensionsPage))
    expect(container.querySelector('h1')?.textContent).toBe('扩展管理')
    await click(control(container, '连接器'))
    await click(control(container, '添加连接'))
    expect(container.querySelector('[aria-label="添加自定义 MCP"]')).not.toBeNull()
    await click(control(container, '取消'))
    expect(container.querySelector('[aria-label="添加自定义 MCP"]')).toBeNull()
  })
})
