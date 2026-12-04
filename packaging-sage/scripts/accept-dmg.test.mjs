import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  assertDmgReceipt,
  buildLaunchEnvironment,
  classifyLaunchLog,
  detachTargets,
  devicesForImage,
  parseArgs,
  parseAttachResult,
  readInstalledSourceCommit,
  liveProcessRows,
  parseProcessRows,
  waitForOwnedProcessGroup,
} from './accept-dmg.mjs'
import { loadConfig, signingTimestampFor } from './lib.mjs'
import { withMutationFixture } from '../../scripts/lib/mutation-fixture.mjs'

const scriptsRoot = fileURLToPath(new URL('.', import.meta.url))

test('parses the bounded acceptance CLI', () => {
  assert.deepEqual(parseArgs(['--dmg', '/release/Sage.dmg', '--evidence', '/staging/evidence']), {
    dmg: '/release/Sage.dmg',
    evidence: '/staging/evidence',
    timeoutMs: 90_000,
  })
  assert.deepEqual(parseArgs(['--help']), { help: true })
  assert.throws(() => parseArgs(['--dmg', '/release/Sage.dmg']), /usage/u)
  assert.throws(() => parseArgs(['--dmg', '/release/Sage.dmg', '--evidence', '/staging/evidence', '--timeout-ms', '12']), /10000/u)
  assert.throws(() => parseArgs(['--unknown']), /unknown argument/u)
})

test('accepts an explicit source commit and rejects absent or malformed values', () => {
  const argv = ['--dmg', '/release/Sage.dmg', '--evidence', '/staging/evidence']
  const expected = 'a'.repeat(40)
  assert.equal(parseArgs([...argv, '--expect-source-commit', expected]).expectSourceCommit, expected)
  for (const value of ['', 'HEAD', 'abc123', 'g'.repeat(40), 'a'.repeat(41)]) {
    assert.throws(() => parseArgs([...argv, '--expect-source-commit', value]), /40 lowercase hex/u)
  }
  assert.throws(() => parseArgs([...argv, '--expect-source-commit']), /requires a value/u)
})

test('binds installed metadata to the requested commit and defaults to repository HEAD', async () => {
  await withMutationFixture({ prefix: 'sage-accept-source' }, ({ tmp }) => {
    const installedApp = join(tmp, 'Sage.app')
    const resources = join(installedApp, 'Contents', 'Resources')
    mkdirSync(resources, { recursive: true })
    const metadata = join(resources, 'sage-build.json')
    const head = execFileSync('git', ['-C', scriptsRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    writeFileSync(metadata, JSON.stringify({ source: { commit: head } }))
    assert.equal(readInstalledSourceCommit(installedApp), head)
    assert.equal(readInstalledSourceCommit(installedApp, head), head)
    assert.throws(() => readInstalledSourceCommit(installedApp, '0'.repeat(40)), /source.commit must match/u)
    assert.throws(() => readInstalledSourceCommit(installedApp, 'HEAD'), /40 lowercase hex/u)
    writeFileSync(metadata, '{}')
    assert.throws(() => readInstalledSourceCommit(installedApp, head), /source.commit/u)
    writeFileSync(metadata, '{')
    assert.throws(() => readInstalledSourceCommit(installedApp, head), SyntaxError)
    assert.throws(() => readInstalledSourceCommit(join(tmp, 'missing.app'), head), /ENOENT/u)
  })
})

test('selects the unique mounted slice instead of the first plist entity', () => {
  const value = {
    'system-entities': [
      { 'dev-entry': '/dev/disk9' },
      { 'dev-entry': '/dev/disk9s1', 'content-hint': 'GUID_partition_scheme' },
      { 'dev-entry': '/dev/disk9s2', 'mount-point': '/tmp/sage-accept' },
    ],
  }
  assert.deepEqual(parseAttachResult(value, '/tmp/sage-accept'), {
    device: '/dev/disk9s2',
    mountpoint: '/tmp/sage-accept',
  })
  assert.throws(() => parseAttachResult(value, '/tmp/sage-accept-2'), /unexpected path/u)
})

test('rejects malformed or ambiguous hdiutil attachment ownership', () => {
  assert.throws(() => parseAttachResult({}, '/tmp/sage-accept'), /system-entities/u)
  assert.throws(() => parseAttachResult({ 'system-entities': [
    { 'dev-entry': '/dev/disk1s1', 'mount-point': '/tmp/one' },
    { 'dev-entry': '/dev/disk2s1', 'mount-point': '/tmp/two' },
  ] }, '/tmp/one'), /exactly one/u)
  assert.throws(() => parseAttachResult({ 'system-entities': [
    { 'dev-entry': '/tmp/not-a-device', 'mount-point': '/tmp/sage-accept' },
  ] }, '/tmp/sage-accept'), /exact disk device/u)
})

test('finds only devices owned by the exact image path', () => {
  const info = {
    images: [
      { 'image-path': '/release/Sage.dmg', 'system-entities': [{ 'dev-entry': '/dev/disk7' }, { 'dev-entry': '/dev/disk7s1' }] },
      { 'image-path': '/release/Sage-copy.dmg', 'system-entities': [{ 'dev-entry': '/dev/disk8' }] },
    ],
  }
  assert.deepEqual(devicesForImage(info, '/release/Sage.dmg'), ['/dev/disk7', '/dev/disk7s1'])
  assert.deepEqual(devicesForImage(info, '/release/Sage'), [])
  assert.deepEqual(devicesForImage({}, '/release/Sage.dmg'), [])
})

test('falls back from a partition device to its whole disk when detaching', () => {
  assert.deepEqual(detachTargets('/dev/disk6s1'), ['/dev/disk6s1', '/dev/disk6'])
  assert.deepEqual(detachTargets('/dev/disk6'), ['/dev/disk6'])
})

test('validates the exact DMG receipt including signing and volume closure', () => {
  const config = loadConfig()
  const appTreeSha256 = 'c'.repeat(64)
  const entries = [
    { path: 'Applications', type: 'symlink', mode: '777', target: '/Applications' },
    { path: 'Sage.app', type: 'directory', mode: '755', treeSha256: appTreeSha256 },
  ]
  const artifact = { name: config.dmg.fileName, bytes: 123, sha256: 'd'.repeat(64) }
  const receipt = {
    schemaVersion: 'sage.dmg-receipt.v1',
    phase: 'dmg',
    product: config.productName,
    bundleId: config.bundleId,
    version: config.version,
    build: config.build,
    architecture: config.arch,
    distribution: config.distribution,
    artifact: { type: 'file', ...artifact },
    app: { name: 'Sage.app', treeSha256: appTreeSha256 },
    signing: {
      mode: config.signing.mode,
      identityCommonName: config.signing.identityCommonName,
      certificateSha256: 'a'.repeat(64),
      certificateSha1: 'b'.repeat(40),
      timestamp: signingTimestampFor(config.signing.mode),
      hardenedRuntime: config.signing.hardenedRuntime,
      appSandbox: config.signing.appSandbox,
      notarized: config.signing.notarized,
    },
    volume: {
      format: config.dmg.format,
      name: config.dmg.volumeName,
      readOnly: true,
      entries,
      treeSha256: createHash('sha256').update(JSON.stringify(entries)).digest('hex'),
    },
  }
  assert.equal(assertDmgReceipt(receipt, config, artifact), receipt)
  assert.throws(() => assertDmgReceipt({ ...receipt, extra: true }, config, artifact), /receipt keys/u)
  assert.throws(() => assertDmgReceipt({ ...receipt, app: { ...receipt.app, treeSha256: 'e'.repeat(64) } }, config, artifact), /app and volume/u)
  assert.throws(() => assertDmgReceipt({ ...receipt, signing: { ...receipt.signing, certificateSha1: 'bad' } }, config, artifact), /SHA-1/u)
  assert.throws(() => assertDmgReceipt({ ...receipt, volume: { ...receipt.volume, readOnly: false } }, config, artifact), /read-only/u)

  // ADR-0492 + B5: a v3 receipt carries the window layout plus the Gatekeeper guide file as the
  // third volume entry. The v1/v2 receipts stay valid — they are the shapes of images already
  // built before the guide existed.
  const layoutEntries = [
    { path: '.DS_Store', type: 'file', mode: '644', bytes: 16388, sha256: 'e'.repeat(64) },
    { path: '.background', type: 'directory', mode: '755', treeSha256: 'f'.repeat(64) },
    ...entries,
  ]
  const volumeOf = (list) => ({ ...receipt.volume, entries: list, treeSha256: createHash('sha256').update(JSON.stringify(list)).digest('hex') })
  const layoutReceipt = { ...receipt, schemaVersion: 'sage.dmg-receipt.v2', volume: volumeOf(layoutEntries) }
  assert.equal(assertDmgReceipt(layoutReceipt, config, artifact), layoutReceipt)
  const guideEntry = { path: '打开 Sage 前请阅读.txt', type: 'file', mode: '644', bytes: 815, sha256: '1'.repeat(64) }
  const guideEntries = [...layoutEntries.slice(0, 2), guideEntry, ...layoutEntries.slice(2)]
  const guideReceipt = { ...receipt, schemaVersion: 'sage.dmg-receipt.v3', volume: volumeOf(guideEntries) }
  assert.equal(assertDmgReceipt(guideReceipt, config, artifact), guideReceipt)
  // The version and the volume shape must agree in both directions.
  assert.throws(() => assertDmgReceipt({ ...layoutReceipt, schemaVersion: 'sage.dmg-receipt.v1' }, config, artifact), /entry count/u)
  assert.throws(() => assertDmgReceipt({ ...receipt, schemaVersion: 'sage.dmg-receipt.v2' }, config, artifact), /entry count/u)
  assert.throws(() => assertDmgReceipt({ ...layoutReceipt, schemaVersion: 'sage.dmg-receipt.v3' }, config, artifact), /entry count/u)
  assert.throws(() => assertDmgReceipt({ ...receipt, schemaVersion: 'sage.dmg-receipt.v3' }, config, artifact), /entry count/u)
  assert.throws(() => assertDmgReceipt({ ...receipt, schemaVersion: 'sage.dmg-receipt.v4' }, config, artifact), /schemaVersion/u)
  const renamed = [{ ...layoutEntries[0], path: '.DS_Store2' }, ...layoutEntries.slice(1)]
  assert.throws(() => assertDmgReceipt({ ...layoutReceipt, volume: volumeOf(renamed) }, config, artifact))
  const renamedGuide = [{ ...guideEntries[0] }, { ...guideEntries[1] }, { ...guideEntry, path: '请先阅读.txt' }, ...guideEntries.slice(3)]
  assert.throws(() => assertDmgReceipt({ ...guideReceipt, volume: volumeOf(renamedGuide) }, config, artifact))
})

test('filters exact process-group members without claiming unrelated processes', () => {
  const rows = [
    '  101   101 S    /Applications/Sage.app/Contents/MacOS/Sage',
    '  102   101 S    Sage Helper',
    '  201   201 S    unrelated',
    '',
  ].join('\n')
  assert.deepEqual(parseProcessRows(rows, 101), [
    { pid: 101, pgid: 101, command: '/Applications/Sage.app/Contents/MacOS/Sage', state: 'S', defunct: false },
    { pid: 102, pgid: 101, command: 'Sage Helper', state: 'S', defunct: false },
  ])
  assert.deepEqual(parseProcessRows(rows, 999), [])
})

test('a zombie row is parsed but not counted as a live member of the group', () => {
  // `ps` prints `<defunct>` (or `<command> <defunct>`) for a process that has already exited and
  // is only waiting to be reaped. It cannot be signalled and holds no port, so cleanup must not
  // call it an orphan — that assertion failed a complete acceptance run on 2026-10-24. The row
  // still parses, because the evidence should show that it was there.
  // The state column is what decides. Command text is a rendering detail: macOS prints an
  // exited-but-unreaped process as either `<defunct>` or `(Sage)`, and the first version of this
  // parse matched the text — so a zombie rendered as `(Sage)` counted as a live orphan and failed
  // a complete acceptance run (2026-10-24).
  const rows = [
    '  300   300 Z    <defunct>',
    '  301   300 Z    (Sage)',
    '  302   300 S    /Applications/Sage.app/Contents/MacOS/Sage',
    '',
  ].join('\n')
  const parsed = parseProcessRows(rows, 300)
  assert.equal(parsed.length, 3)
  assert.deepEqual(parsed.map(row => row.defunct), [true, true, false])
  // Only the live row survives the cleanup assertion.
  assert.deepEqual(liveProcessRows(parsed), [
    { pid: 302, pgid: 300, command: '/Applications/Sage.app/Contents/MacOS/Sage', state: 'S', defunct: false },
  ])
  // A group made only of zombies is gone for the purpose of the orphan claim — under either
  // rendering of the command.
  assert.deepEqual(liveProcessRows(parseProcessRows('  300   300 Z    <defunct>', 300)), [])
  assert.deepEqual(liveProcessRows(parseProcessRows('  300   300 Z    (Sage)', 300)), [])
  assert.deepEqual(liveProcessRows(parseProcessRows('  300   300 ?Es  (Sage)', 300)), [])
})

test('requires one phase-correct profile state before one Host ready marker', () => {
  assert.deepEqual(classifyLaunchLog('', 'installed'), { ready: false })
  assert.deepEqual(classifyLaunchLog('sage shell: bundled profile installed\n', 'installed'), { ready: false })
  assert.deepEqual(
    classifyLaunchLog('sage shell: bundled profile installed\nsage shell: host ready, dsh 1.0.0\n', 'installed'),
    { ready: true, profileMarker: 'sage shell: bundled profile installed', hostReady: true },
  )
  assert.deepEqual(
    classifyLaunchLog('sage shell: bundled profile existing\nsage shell: host ready, dsh 1.0.0\n', 'existing'),
    { ready: true, profileMarker: 'sage shell: bundled profile existing', hostReady: true },
  )
  assert.throws(() => classifyLaunchLog('sage shell: host ready, dsh 1.0.0\n', 'installed'), /before/u)
  assert.throws(() => classifyLaunchLog('sage shell: bundled profile existing\nsage shell: host ready, dsh 1.0.0\n', 'installed'), /unexpected/u)
  assert.throws(() => classifyLaunchLog('sage shell: bundled profile installed\nsage shell: bundled profile installed\n', 'installed'), /more than once/u)
})

test('waits for the detached child PGID and scrubs injected launch variables', () => {
  const observations = [999, 999, 101]
  let pauses = 0
  assert.equal(waitForOwnedProcessGroup(101, () => observations.shift(), () => { pauses += 1 }, 4), 101)
  assert.equal(pauses, 2)
  assert.throws(() => waitForOwnedProcessGroup(101, () => 999, () => {}, 2), /did not settle/u)
  assert.deepEqual(buildLaunchEnvironment({
    HOME: '/Users/test',
    TMPDIR: '/tmp/test',
    LANG: 'zh_CN.UTF-8',
    NODE_OPTIONS: '--require attacker.js',
    ELECTRON_RUN_AS_NODE: '1',
    SAGE_FIXTURE_PROJECTION: '1',
    DYLD_INSERT_LIBRARIES: '/tmp/attack.dylib',
  }, '/tmp/fresh-sage-root'), {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    SAGE_ROOT: '/tmp/fresh-sage-root',
    HOME: '/Users/test',
    TMPDIR: '/tmp/test',
    LANG: 'zh_CN.UTF-8',
  })
})

test('orchestrator contains no broad process-name cleanup', () => {
  const source = readFileSync(join(scriptsRoot, 'accept-dmg.mjs'), 'utf8')
  assert.doesNotMatch(source, /\b(?:pkill|killall)\b/u)
  assert.match(source, /process\.kill\(-pgid,/u)
  assert.match(source, /detached: true/u)
  assert.doesNotMatch(source, /\bopen\s+-a\b/u)
})

test('every codesign --extract-certificates call attaches its value with =', () => {
  // First packaged acceptance (2026-10-10): the space-separated form does NOT consume the next
  // argv element as the option value — codesign reads it as a positional file argument and
  // reports "<prefix>: No such file or directory" with zero certificates written. Only the
  // `--extract-certificates=<prefix>` form produces `<prefix>0`.
  const offenders = []
  for (const root of [scriptsRoot, join(scriptsRoot, '..')]) {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.(?:mjs|sh)$/u.test(entry.name)) continue
      if (entry.name === 'accept-dmg.test.mjs') continue
      const source = readFileSync(join(root, entry.name), 'utf8')
      for (const [index, line] of source.split('\n').entries()) {
        if (line.includes('--extract-certificates') && !line.includes('--extract-certificates=')) {
          offenders.push(`${entry.name}:${index + 1}`)
        }
      }
    }
  }
  assert.deepEqual(offenders, [])
})

test('packaged live phases make renderer console errors blocking', () => {
  const source = readFileSync(join(scriptsRoot, '..', '..', 'apps', 'sage-shell', 'test', 'support', 'desktop-live-check.mjs'), 'utf8')
  assert.match(source, /assert\.deepEqual\(consoleErrors, \[\]\)/u)
})
