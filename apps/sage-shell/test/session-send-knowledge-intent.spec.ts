import { describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'

/** T-W2-05: the send route accepts exactly the three declared knowledge intents and rejects any
 *  shape that would let an empty array mean "default" or "none". */
describe('session send knowledge intent route', () => {
  const post = (body: unknown) => handleSageServiceRequest(
    new Request('dsh-app://app/.sage/session/send', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }),
    {
      callerBinding: { correlation: 'c-w2-05' },
      providers: createUnavailableFirstService(null, {
        sendSessionPrompt: (request) => Response.json({ state: 'refused', code: 'captured', request }),
      }),
    } as never,
  )

  it('forwards a valid explicit selection intent', async () => {
    const response = await post({
      matterRef: 'matter:1', workspaceRoot: '/work/demo', text: '任务',
      knowledgeSelection: { mode: 'explicit_selected', selectedKbIds: ['kb-a'], strictFailClosed: true },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ state: 'refused' })
  })

  it('rejects an empty explicit selection and an unresolved default', async () => {
    const empty = await post({
      matterRef: 'matter:1', workspaceRoot: '/work/demo', text: '任务',
      knowledgeSelection: { mode: 'explicit_selected', selectedKbIds: [], strictFailClosed: true },
    })
    expect(empty.status).toBe(400)
    expect(await empty.json()).toMatchObject({ code: 'invalid-session-request' })

    const unresolved = await post({
      matterRef: 'matter:1', workspaceRoot: '/work/demo', text: '任务',
      knowledgeSelection: { mode: 'use_default' },
    })
    expect(unresolved.status).toBe(400)
    expect(await unresolved.json()).toMatchObject({ code: 'invalid-session-request' })
  })

  it('accepts explicit_none without any list', async () => {
    const response = await post({
      matterRef: 'matter:1', workspaceRoot: '/work/demo', text: '任务',
      knowledgeSelection: { mode: 'explicit_none' },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ state: 'refused' })
  })
})
