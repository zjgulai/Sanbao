/** Plugin-market batch A: live host verification — boot the shell host against a
 *  materialized throwaway root and confirm the generation-preinstalled
 *  `dsh-plugin-seller-protocol` is a live, enabled Loader row (ADR-0479 path:
 *  seed dependency + overlay mount, not runtime installBundle).
 *
 *  Usage: `SAGE_ROOT=<root> node scripts/probe-plugin-market.mjs` after `pnpm run materialize`.
 *  The probe is read-only against a throwaway root; it never touches `~/.sage`.
 */
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { isHostEvent } from '../lib/protocol.js'
import { readActiveProfile, resolveSagePaths } from '../lib/profile/paths.js'
import { resolveHostRuntime } from '../lib/main/runtime/runtime.js'

const paths = resolveSagePaths({ home: homedir(), ...(process.env.SAGE_ROOT === undefined ? {} : { root: process.env.SAGE_ROOT }) })
const activeProfile = await readActiveProfile(paths)
if (activeProfile === null) {
  process.stderr.write('probe-plugin-market: no active profile — run SAGE_ROOT=<root> pnpm run materialize\n')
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

  // 1. The runtime inventory fold (same feed the market card consumes).
  const inventory = await call('extensions/plugin-inventory', [{}])
  const entries = inventory !== null && typeof inventory === 'object' && Array.isArray(inventory.entries) ? inventory.entries : []
  check('extensions/plugin-inventory answers', entries.length > 0, String(entries.length) + ' rows')

  // 2. seller-protocol is a live enabled row — enabled means inject resolved and apply ran.
  const row = entries.find((entry) => entry.moduleName === 'dsh-plugin-seller-protocol')
  check('dsh-plugin-seller-protocol mounted', row !== undefined, JSON.stringify(row))
  check('dsh-plugin-seller-protocol enabled', row !== undefined && row.enabled === true,
    row === undefined ? 'absent' : 'enabled=' + String(row.enabled) + ' fiberPhase=' + String(row.fiberPhase))

  // 3. Boot preflight must not have denied the row (compatibility refusal is written to stderr).
  check('no compatibility preflight denial', !stderr.includes('disabling profile plugin'),
    stderr.includes('disabling profile plugin') ? stderr.split('\n').find((line) => line.includes('disabling')) : 'clean')

  // 4. The translator rides the 0.2.1 train now: the npm-published experimental package
  // mounts through the overlay row and must come back enabled — never a false mount claim
  // in either direction.
  const translator = entries.find((entry) => entry.moduleName.includes('translator'))
  check('translator mounted (pin 0.2.1-rc.5 ships @deepseek-ai/dsh-experimental-translator)',
    translator !== undefined, JSON.stringify(translator))
  check('translator enabled', translator !== undefined && translator.enabled === true,
    translator === undefined ? 'absent' : 'enabled=' + String(translator.enabled) + ' fiberPhase=' + String(translator.fiberPhase))
} catch (error) {
  check('probe run', false, error instanceof Error ? error.message : String(error))
}

if (child.connected) child.send({ type: 'shutdown' })
await new Promise((resolve) => { child.on('exit', resolve); setTimeout(() => { child.kill('SIGKILL'); resolve() }, 10_000) })
const failed = results.filter((row) => !row.ok)
if (failed.length > 0) {
  process.stderr.write('probe-plugin-market: ' + String(failed.length) + ' failure(s)\n' + stderr.slice(-3000) + '\n')
  process.exit(1)
}
process.stdout.write('probe-plugin-market: PASS\n')
