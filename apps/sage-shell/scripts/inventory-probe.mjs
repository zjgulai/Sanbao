#!/usr/bin/env node
/** Read-only re-observation probe (ADR-0276/0277): compose the production runtime inventory
 *  against a given Sage root and write the full result as JSON. Zero writes to the root; the
 *  host child is stopped on every path.
 *
 *  Usage: SAGE_ROOT=<isolated-root> node scripts/inventory-probe.mjs <output.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { readFile, readdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { performance } from 'node:perf_hooks'

import electronPath from 'electron'

import { ShellHostProcess } from '../lib/main/runtime/host-process.js'
import { resolveHostRuntime } from '../lib/main/runtime/runtime.js'
import { createHostLiveInventoryProjectionProvider } from '../lib/main/runtime/runtime-inventory.js'
import { createRuntimeInventoryProvider } from '../lib/main/runtime/runtime-inventory-provider.js'
import { readActiveProfile, resolveSagePaths } from '../lib/profile/paths.js'
import { createBundledCapabilityRegistryProvider } from '../lib/security/capability-registry-provider.js'
import { loadSessionPromptCapabilityRegistry } from '../lib/main/runtime/publication-bundle.js'

// Segmentation instrumentation (ADR-independent measurement aid): wraps the injected ports with
// per-call counters and prints an ms breakdown to stderr. stdout JSON and the output file stay
// byte-identical to the uninstrumented probe. Sync ports stay sync: several contracts here are
// deliberately synchronous (readFileBytes, registry.read), and an async wrapper turns their
// Buffer/snapshot returns into Promises, which the provider then rejects as unavailable.
const segments = new Map()
const recordSegment = (name, start) => {
  const entry = segments.get(name) ?? { calls: 0, ms: 0 }
  entry.calls += 1
  entry.ms += performance.now() - start
  segments.set(name, entry)
}
const segmentCall = (name, fn) => (...args) => {
  const start = performance.now()
  try {
    const value = fn(...args)
    if (value instanceof Promise) return value.finally(() => recordSegment(name, start))
    recordSegment(name, start)
    return value
  } catch (error) {
    recordSegment(name, start)
    throw error
  }
}
const reportSegments = (label) => {
  for (const [name, { calls, ms }] of [...segments.entries()].sort()) {
    process.stderr.write(`[probe-segment] ${label} ${name}: ${ms.toFixed(1)}ms (${calls} calls)\n`)
  }
}

const root = process.env.SAGE_ROOT
const outputPath = process.argv[2]
if (root === undefined || root === '' || outputPath === undefined) {
  process.stderr.write('usage: SAGE_ROOT=<isolated-root> node scripts/inventory-probe.mjs <output.json>\n')
  process.exit(2)
}

const paths = resolveSagePaths({ home: homedir(), platform: process.platform, root })
const t0 = performance.now()
const activeProfile = await readActiveProfile(paths)
const readActiveProfileMs = performance.now() - t0
process.stderr.write(`[probe-segment] readActiveProfile: ${readActiveProfileMs.toFixed(1)}ms\n`)
if (activeProfile === null) {
  process.stderr.write('no active profile in the given root; run materialize first\n')
  process.exit(1)
}

const capabilityRegistryPublication = loadSessionPromptCapabilityRegistry()
const runtime = resolveHostRuntime({ execPath: electronPath, paths, activeProfile, env: process.env })
const host = new ShellHostProcess(runtime)
try {
  const tStart = performance.now()
  await host.start()
  const hostStartMs = performance.now() - tStart
  process.stderr.write(`[probe-segment] host.start: ${hostStartMs.toFixed(1)}ms\n`)
  const inventory = createRuntimeInventoryProvider({
    paths,
    hostProjection: createHostLiveInventoryProjectionProvider({
      paths,
      host,
      clock: { now: () => new Date().toISOString() },
    }),
    pmapFs: {
      readFileBytes: segmentCall('pmapFs.readFileBytes', (path) => readFile(path)),
      listDirectory: segmentCall('pmapFs.listDirectory', async (path) => (await readdir(path, { withFileTypes: true })).map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory(),
        isFile: entry.isFile(),
        isSymbolicLink: entry.isSymbolicLink(),
      }))),
      realpath: segmentCall('pmapFs.realpath', (path) => realpath(path)),
    },
    readFileBytes: segmentCall('policyReads.readFileBytes', (path) => readFileSync(path)),
    runtimeEffective: { read: segmentCall('runtimeEffective.read', () => host.readRuntimeEffective()) },
    // Mirror the production composition (ADR-0285): the shipped published registry snapshot, if
    // present and kernel-valid, supersedes the bundled empty default — same as main/index.ts.
    registry: { read: segmentCall('registry.read', () => createBundledCapabilityRegistryProvider(
      capabilityRegistryPublication.ok ? capabilityRegistryPublication.snapshotBody : undefined,
    ).read()) },
  })
  const tRead = performance.now()
  const result = await inventory.read()
  const readTotalMs = performance.now() - tRead
  process.stderr.write(`[probe-segment] provider.read total: ${readTotalMs.toFixed(1)}ms\n`)
  reportSegments('inside')
  segments.clear()
  writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 })
  if (result.kind === 'available') {
    process.stdout.write(`inventory available: descriptor=${result.descriptor.runtimeDescriptorDigest} evidence=${result.evidence.inventoryEvidenceDigest}\n`)
    process.exitCode = 0
  } else {
    process.stdout.write(`inventory unavailable: ${result.code} (${result.reason})\n`)
    process.exitCode = 1
  }
} finally {
  await host.stop()
}
