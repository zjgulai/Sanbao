/** T4 (dsh-schedule 挂载): live host reproduction — create a real Session, arm an `after`
 *  reminder, and verify the service delivers it back into that Session at the due time.
 *
 *  Usage: `SAGE_ROOT=<root> node scripts/probe-schedule.mjs` after `pnpm run materialize`.
 *  The probe is read/write against a throwaway root only; it never touches `~/.sage`.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { isHostEvent, SHELL_HOST_PROTOCOL_VERSION } from '../lib/protocol.js'
import { readActiveProfile, resolveSagePaths } from '../lib/profile/paths.js'
import { resolveHostRuntime } from '../lib/main/runtime/runtime.js'

const paths = resolveSagePaths({ home: homedir(), ...(process.env.SAGE_ROOT === undefined ? {} : { root: process.env.SAGE_ROOT }) })
const activeProfile = await readActiveProfile(paths)
if (activeProfile === null) {
  process.stderr.write('probe-schedule: no active profile — run SAGE_ROOT=<root> pnpm run materialize\n')
  process.exit(1)
}
const runtime = resolveHostRuntime({ execPath: process.execPath, paths, activeProfile, env: process.env })

const child = spawn(runtime.node, [runtime.entry, runtime.sageRoot, runtime.profileDir], {
  cwd: runtime.profileDir,
  env: runtime.env,
  stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe', 'ipc'],
})
let stderr = ''
child.stderr.setEncoding('utf8')
child.stderr.on('data', (chunk) => { stderr += chunk })

const pending = new Map()
let callSeq = 0
const events = []
const ready = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('host not ready in 120s')), 120_000)
  child.on('message', (message) => {
    if (!isHostEvent(message)) return
    events.push(message)
    if (message.type === 'ready') { clearTimeout(timer); resolve(message); return }
    if (message.type === 'fatal' || message.type === 'runtime-invalidated') {
      reject(new Error('host ' + message.type + (message.message === undefined ? '' : ': ' + message.message)))
      return
    }
    if (message.type === 'bridge-result') {
      const state = pending.get(message.callId)
      if (state === undefined) return
      pending.delete(message.callId)
      clearTimeout(state.timer)
      message.ok === true ? state.resolve(message.result) : state.resolve({ __refused: true, code: message.code })
    }
  })
  child.on('error', reject)
  child.on('exit', (code) => reject(new Error('host exited early code=' + String(code))))
})

const call = (endpoint, payload = []) => new Promise((resolve, reject) => {
  const callId = 'probe-' + String(++callSeq)
  const state = { resolve, reject, timer: setTimeout(() => { pending.delete(callId); reject(new Error(endpoint + ' timed out')) }, 60_000) }
  pending.set(callId, state)
  child.send({ type: 'bridge-call', callId, endpoint, payload })
})

const results = []
const check = (label, ok, detail) => {
  results.push({ label, ok })
  process.stdout.write((ok ? 'PASS ' : 'FAIL ') + label + (detail === undefined ? '' : ' — ' + String(detail)) + '\n')
}

try {
  await ready
  // 1. A real Session — the delivery must land in ITS inbox, not a synthetic id.
  const cwd = mkdtempSync(join('/private/tmp', 'sage-schedule-cwd-'))
  const created = await call('session/create', [{ cwd }])
  check('session/create returns a session', created !== null && typeof created === 'object' && typeof created.sessionId === 'string',
    JSON.stringify(created).slice(0, 200))
  const sessionId = created.sessionId
  if (sessionId === undefined) throw new Error('no sessionId — cannot continue')

  const empty = await call('schedule/catalog', [{}])
  check('schedule/catalog answers (service mounted)', empty !== null && typeof empty === 'object' && Array.isArray(empty.entries),
    JSON.stringify(empty).slice(0, 200))

  // 2. Arm a reminder due in ~8 seconds.
  const armed = await call('schedule/create', [{ sessionId, title: '探针提醒', prompt: 'T4 探针：请回复 pong', after_seconds: 8 }])
  const record = armed !== null && typeof armed === 'object' ? armed.record : undefined
  check('schedule/create returns a committed record', record !== undefined && typeof record.id === 'string',
    JSON.stringify(armed).slice(0, 200))
  if (record === undefined) throw new Error('create refused — cannot continue')

  const listed = await call('schedule/catalog', [{}])
  const row = Array.isArray(listed.entries) ? listed.entries.find((entry) => entry.id === record.id) : undefined
  check('catalog lists the armed reminder with its Session binding', row !== undefined && row.sessionId === sessionId && row.status === 'active',
    JSON.stringify(row).slice(0, 200))

  // 3. Wait past the due time, then read the durable delivery receipt.
  await new Promise((resolve) => setTimeout(resolve, 15_000))
  const after = await call('schedule/catalog', [{}])
  const delivered = Array.isArray(after.entries) ? after.entries.find((entry) => entry.id === record.id) : undefined
  check('catalog reports a durably acknowledged delivery', delivered !== undefined && typeof delivered.lastDeliveryAt === 'string',
    JSON.stringify(delivered).slice(0, 200))

  const history = await call('schedule/history', [{ sessionId, id: record.id, limit: 10 }])
  const receipts = history !== null && typeof history === 'object' && Array.isArray(history.records) ? history.records : []
  check('delivery history records the inbox message id', receipts.length > 0 && receipts.every((item) => typeof item.messageId === 'string' && typeof item.deliveredAt === 'string'),
    JSON.stringify(history).slice(0, 300))

  // 4. The Session's own page must contain the follow-up the reminder delivered.
  const page = await call('session/page', [{ sessionId, maxMessages: 50 }])
  const pageText = JSON.stringify(page)
  check('session/page shows the delivered follow-up in the Session', pageText.includes('探针提醒') || pageText.includes('T4 探针') || receipts.some((item) => pageText.includes(item.messageId)),
    pageText.slice(0, 400))

  // 5. Delete cleans the row up.
  const deleted = await call('schedule/delete', [{ sessionId, id: record.id }])
  check('schedule/delete removes the row', deleted !== null && typeof deleted === 'object' && deleted.deleted === true,
    JSON.stringify(deleted).slice(0, 200))
} catch (error) {
  check('probe run', false, error instanceof Error ? error.message : String(error))
}

if (child.connected) child.send({ type: 'shutdown' })
await new Promise((resolve) => { child.on('exit', resolve); setTimeout(() => { child.kill('SIGKILL'); resolve() }, 10_000) })
const failed = results.filter((row) => !row.ok)
if (failed.length > 0) {
  process.stderr.write('probe-schedule: ' + String(failed.length) + ' failure(s)\n' + stderr.slice(-3000) + '\n')
  process.exit(1)
}
process.stdout.write('probe-schedule: PASS\n')
