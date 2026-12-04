/** T6 (dsh-mcp-client 挂载): live host reproduction — boot the materialized profile with one
 *  saved MCP server row in the instance-local patch layer and prove the server's tools are
 *  registered model-visibly (`mcp/tools` reads the same `ctx.tools.schemas()` the model sees).
 *
 *  Usage: `SAGE_ROOT=<root> node scripts/probe-mcp.mjs` — the root must carry
 *  `cordis.local.patch.yml` with one mcp-client row (see test/docs note). Read/write against a
 *  throwaway root only.
 */
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { isHostEvent } from '../lib/protocol.js'
import { readActiveProfile, resolveSagePaths } from '../lib/profile/paths.js'
import { resolveHostRuntime } from '../lib/main/runtime/runtime.js'

const paths = resolveSagePaths({ home: homedir(), ...(process.env.SAGE_ROOT === undefined ? {} : { root: process.env.SAGE_ROOT }) })
const activeProfile = await readActiveProfile(paths)
if (activeProfile === null) {
  process.stderr.write('probe-mcp: no active profile — run SAGE_ROOT=<root> pnpm run materialize\n')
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
const ready = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('host not ready in 120s')), 120_000)
  child.on('message', (message) => {
    if (!isHostEvent(message)) return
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
  // The connection settles asynchronously; give the supervisor up to 20s to sync tools.
  let answer = null
  for (let attempt = 0; attempt < 10; attempt += 1) {
    answer = await call('mcp/tools', [{}])
    const servers = answer !== null && typeof answer === 'object' && Array.isArray(answer.servers) ? answer.servers : []
    if (servers.some((server) => Array.isArray(server.tools) && server.tools.length > 0)) break
    await new Promise((resolve) => setTimeout(resolve, 2_000))
  }
  const servers = answer !== null && typeof answer === 'object' && Array.isArray(answer.servers) ? answer.servers : []
  const probe = servers.find((server) => server.serverName === 'probe')
  check('mcp/tools answers with the saved server namespace', probe !== undefined,
    JSON.stringify(answer).slice(0, 300))
  check('the saved server registers model-visible tools', probe !== undefined && probe.tools.includes('mcp__probe__ping'),
    probe === undefined ? undefined : JSON.stringify(probe.tools).slice(0, 300))
} catch (error) {
  check('probe run', false, error instanceof Error ? error.message : String(error))
}

if (child.connected) child.send({ type: 'shutdown' })
await new Promise((resolve) => { child.on('exit', resolve); setTimeout(() => { child.kill('SIGKILL'); resolve() }, 10_000) })
const failed = results.filter((row) => !row.ok)
if (failed.length > 0) {
  process.stderr.write('probe-mcp: ' + String(failed.length) + ' failure(s)\n' + stderr.slice(-3000) + '\n')
  process.exit(1)
}
process.stdout.write('probe-mcp: PASS\n')
