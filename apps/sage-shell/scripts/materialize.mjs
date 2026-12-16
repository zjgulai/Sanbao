import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { ensureSageDirectories, resolveSagePaths } from '../lib/profile/paths.js'
import { materializeProfile } from '../lib/profile/materialize.js'
import {
  createPluginApplyInputs,
  readPluginInstallLedger,
} from '../lib/profile/plugin-generation-inputs.js'
import {
  compareArtifactSetDigest,
  readRecordedArtifactSetDigest,
} from '../lib/profile/artifact-set-recording.js'
import { createGenerationMatrixOverlayMinter } from '../lib/main/runtime/generation-matrix-overlay.js'

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
const root = process.env.SAGE_ROOT
const paths = resolveSagePaths({
  home: homedir(),
  ...(root === undefined ? {} : { root }),
})

await ensureSageDirectories(paths)
// T17 (ADR-0486): the install ledger is a generation INPUT, not a one-shot mutation — a
// manual rematerialize replays every staged plugin through the identical applyInputs seam
// the app route uses, or a `pnpm run materialize` would silently uninstall them.
const ledger = await readPluginInstallLedger(paths.root)
if (ledger.state !== 'read') {
  process.stderr.write('sage shell: plugin install ledger unreadable — refusing to materialize a generation that would silently drop staged plugins\n')
  process.exit(1)
}
if (ledger.entries.length > 0) {
  process.stdout.write(`sage shell: replaying ${ledger.entries.length} staged plugin install(s) into the new generation\n`)
}
// T19 (ADR-0490): the dev-lineage mint — the staged generation publishes its own matrix
// revision when the shipped artifact cannot pair its descriptor. A clean root gets
// `covered-by-shipped` and no local file; a real skip names its cause on stderr.
const mintOverlay = createGenerationMatrixOverlayMinter({ now: () => new Date().toISOString() })
const profile = await materializeProfile({
  seedDir: `${shellRoot}seed`,
  shellRoot,
  paths,
  applyInputs: createPluginApplyInputs(
    Object.fromEntries(ledger.entries.map((entry) => [entry.name, entry.spec])),
  ),
  mintCompatibilityOverlay: async (request) => {
    const mint = await mintOverlay(request)
    if (mint.kind === 'skipped') {
      process.stderr.write(`sage shell: generation matrix overlay skipped (${mint.code}${mint.detail === undefined ? '' : `: ${mint.detail}`})\n`)
      return []
    }
    process.stdout.write(`sage shell: generation matrix overlay minted (matrix ${mint.matrixId})\n`)
    return mint.files
  },
})
process.stdout.write(`sage shell: profile ${profile.generation} ready at ${profile.profileDir}\n`)
process.stdout.write(`sage shell: host entry ${profile.hostEntry}\n`)

// The materializer builds the baseline active generation. Runtime capabilities patch
// initialization and pairing reconcile stay on their normal boot-time lifecycle (index.ts)
// where they run with the live main process configuration.

// The digest this root will report at boot must still be the one the shipped compatibility matrix
// was published against. Without this, a drifting install only shows up later as
// `matrix-pair-not-found` on a send — which is how the same failure was found four times.
//
// This warns rather than refusing: a developer root is not a shippable artifact, and blocking
// `materialize` would make the check something people route around. The packaging chain is where
// the same comparison refuses.
const recorded = readRecordedArtifactSetDigest(
  (relPath) => {
    try {
      return readFileSync(join(repoRoot, relPath), 'utf8')
    } catch {
      return null
    }
  },
)
if (recorded === undefined) {
  process.stdout.write(
    'sage shell: the compatibility recording is missing; the runtime pair cannot be checked\n',
  )
} else {
  const mismatch = compareArtifactSetDigest(profile.artifactSetDigest, recorded)
  if (mismatch === null) {
    process.stdout.write(`sage shell: runtime pair matches the recording (${profile.artifactSetDigest})\n`)
  } else {
    process.stdout.write(`sage shell: WARNING — ${mismatch}\n`)
  }
}
