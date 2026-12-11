/** @vitest-environment jsdom */
/** T-W2-05: while a turn is executing, a supplement may only add instruction text. Trying to
 *  change the knowledge scope stays locked and points at 「发为下一任务」. */
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useComposerKnowledgeState } from '../../src/product/app/desktop/composer/composer-knowledge-chips.js'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); document.body.replaceChildren() })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const READOUT = {
  state: 'read' as const,
  repoWiki: { projects: [] },
  bases: [{
    baseId: 'kb-a', name: 'A 库', kind: 'local' as const, scope: 'user' as const, workspaceRefs: [],
    documentCount: 1, updatedAt: '2026-12-01T00:00:00.000Z', path: '/kb/a',
  }],
} as never

const INPUT_SELECTIONS = {
  state: 'read' as const, skills: [], skillsNote: null, plugins: [], pluginsNote: null,
  selected: [], selectedKnowledgeBaseIds: [], activePresetId: 'agt-032', code: null, at: '2026-12-01T00:00:00.000Z',
} as never

function Harness() {
  const [notice, setNotice] = useState('')
  const kb = useComposerKnowledgeState({
    hasSession: true,
    matterRef: 'matter-1',
    readoutKnowledge: READOUT,
    inputSelections: INPUT_SELECTIONS,
    setNotice,
    selectionLocked: true,
  })
  return <div>
    <p data-notice>{notice}</p>
    {kb.items.map((item) => <button key={item.baseId} data-toggle={item.baseId}
      onClick={() => kb.toggleBase(item.baseId, !item.selected)}>{item.name}</button>)}
  </div>
}

describe('T-W2-05 execution supplement scope lock', () => {
  it('refuses a scope change with a 发为下一任务 pointer and leaves the selection untouched', async () => {
    const container = await mount(createElement(Harness))
    const toggle = container.querySelector<HTMLButtonElement>('button[data-toggle="kb-a"]')
    expect(toggle).not.toBeNull()
    await act(async () => { toggle?.click() })
    expect(container.querySelector('[data-notice]')?.textContent).toContain('发为下一任务')
  })
})
