# Sage internal macOS packaging

This directory is the only packaging namespace for the Sage product. It does not call, source,
copy, or reinterpret the legacy `packaging/` chain.

## Accepted product inputs

- product: `Sage`
- bundle identifier: `com.lute.sage`
- product version / build: read from `product.json` (currently `0.2.10` / `1`)
- architecture: `arm64`
- distribution: `release` for the notarized batch; `internal` remains valid for self-signed batches
- signing: `developer-id` mode with secure timestamp and hardened runtime (ADR-0538)
- notarization: enabled via `notarytool` + `stapler` for `signing.notarized: true` batches (ADR-0539)

The single machine-readable source is [`product.json`](product.json). Changing identity, version,
architecture, signing mode, or distribution target is a separate product decision, not a command-line
override. `loadConfig` enforces the consistency rules: `notarized: true` requires `developer-id` mode
with `hardenedRuntime: true`, and `distribution: "release"` requires `trialBuild: false` with
notarization configured.

## Current scope and honest boundary

This directory now contains the DMG-00 through DMG-06 code paths and contracts:

- discover the repository and pinned Electron bytes dynamically;
- require a prebuilt production app runtime and an attested profile template;
- reject native Mach-O inputs that do not contain the configured `arm64` architecture;
- create the Sage outer/helper bundle identity and install `Sage.icns`;
- remove Electron's unused camera, microphone, Bluetooth, and unrestricted ATS declarations;
- generate a deterministic leaf-to-root signing plan;
- provide an explicit-execute local signing path;
- provide an explicit-execute UDZO create, verify, mount, copy, and seal-check path;
- provide a real installed-copy first-launch/restart acceptance harness;
- write relative-path artifact manifests and SHA-256 digests.

The DMG-01/02 producer is also isolated here. It derives a reachable JavaScript graph from the
built Electron main entry, creates an offline pnpm dependency closure whose symlinks remain inside
the output, and invokes Sage's existing `materializeProfile` against a temporary Sage root. The
active generation is copied into the exact `template-manifest.json + profile/` contract consumed by
`bundled-profile.ts`.

Development-artifact pruning applies only to product-owned build output. Retained third-party
published packages keep their shipped content, including legitimate `src/`, `scripts/`, TypeScript,
source maps, and prose. The only package-aware platform projection is exact
`node-pty@1.2.0-beta.15`: it keeps `prebuilds/darwin-arm64/pty.node` and removes only the registered
non-target prebuild directories and `third_party/conpty`. An unknown version, missing/extra physical
package location, missing expected path, invalid retained payload, ELF, PE, or non-arm64 Mach-O fails
closed.

It does **not** yet prove a runnable release by itself. DMG-01/02 require a completed Sage source
build and the real producer/consumer contract below to pass; DMG-06 must still perform a real
empty-root launch/restart acceptance after assembly and signing. A Pages build, fixture, current user
profile, old renderer, or legacy DSH DMG is not acceptable input or completion evidence.

All mutable outputs are constrained to ignored `packaging-sage/staging/` and
`packaging-sage/release/` directories. Product source and secrets are never copied into a manifest.

`Contents/Resources/sage-build.json` uses metadata schema v4. `inputs.*` records the pre-sign raw
digests of the runtime, profile template, Electron base, icon, and packaging definition;
`assembly.*` records signing-normalized runtime/profile digests. Normalization operates only on a
private copy and removes only Mach-O signature superblobs; every other byte, size, mode, path,
directory, and symlink remains in the digest. `source.commit` is HEAD context, while
`source.relevantTrackedWorktreeClean` honestly records scoped tracked/untracked dirtiness. A dirty
local build is not reproducible from the commit alone; the input and packaging-definition byte
digests are the artifact provenance.

The profile input is the build-time bundle consumed by Sage's first-run installer: it contains
exactly `template-manifest.json` and `profile/`. Packaging verifies the template manifest, profile
receipt rows, attestation shape and digest bindings before copying it. It does not accept a current
user data root or `profile-current.json`.

Signing posture is mode-dependent (ADR-0538/0539). `local-self-signed` deliberately disables
hardened runtime and App Sandbox, so no entitlements file is applied; `developer-id` signs every
target with `--timestamp` (Apple secure timestamp), `--options runtime`, and
`entitlements.plist` (Electron hardened-runtime allowances). `signing.notarized: true` additionally
requires the `notarization.keychainProfile` contract and the `notarize.sh` staple step before DMG
assembly — stapling rewrites bundle bytes, so all post-signature tree digests are computed after
staple and recorded in `sage.notarization-receipt.v1` receipts, one per target (`app`, `dmg`).

The runtime stays unpacked at `Contents/Resources/app`; this foundation does not introduce ASAR.
Native `.node`, `.dylib`, and executable Mach-O files remain individually visible to the architecture
check and leaf-to-root signing plan.

## Commands

First complete the existing Sage build. The producer deliberately rejects TypeScript's empty
`SAGE_DESKTOP_BUNDLE` placeholder and never runs or repairs the build itself:

```bash
pnpm --dir apps/sage-shell build
```

Run the default quick packaging contracts:

```bash
pnpm run test:packaging-sage
```

This command first proves that all registered filesystem test entrypoints match the manifest, then
runs only the `pure` entries. It does not run the producer, assembler, signing, notarization, DMG,
packaged acceptance, or read `packaging-sage/staging/input`. The other registered layers are
`platform`, `input`, and `live`; they require an explicit command and are not part of the default
quick gate. The manifest and its fail-closed discovery self-test can be checked directly with:

```bash
node --test scripts/gates/sage-packaging-contracts.test.mjs
```

The pure set includes the isolated pnpm-installer-artifact fixture and the local-signing recovery
contract with a fake security runner. Neither invokes pnpm, SecurityAgent, `security`, `codesign`,
the producer, or the assembler; each cleans only its uniquely owned test temporary root.

Produce the reviewed DMG-01/02 inputs. Existing inputs require the explicit `--replace` switch:

```bash
bash packaging-sage/produce-inputs.sh --replace
```

The outputs are:

- `packaging-sage/staging/input/app-runtime`
- `packaging-sage/staging/input/profile-template`

Run the existing bundled-profile implementation against those produced bytes:

```bash
node packaging-sage/tests/producer-contract-test.mjs
```

Assemble an unsigned app from explicit inputs (use the roots the producer actually wrote — with
`PACKAGING_STAGING_ROOT` overridden, literal `packaging-sage/staging/...` paths point at any stale
in-repo leftover and will silently package the wrong build; observed 2026-10-12):

```bash
bash packaging-sage/assemble.sh \
  --app-runtime "$PACKAGING_STAGING_ROOT/input/app-runtime" \
  --profile-template "$PACKAGING_STAGING_ROOT/input/profile-template"
```

Inspect the signing order without modifying the app:

```bash
bash packaging-sage/sign.sh --app packaging-sage/staging/Sage.app --plan
```

`sign-local.sh` is the only wrapper that provisions the internal signing identity. It creates an
ephemeral private keychain and the exact `Sage Local Code Signing` self-signed certificate, asks
SecurityAgent for interactive approval when adding and removing code-signing trust, delegates only
the artifact signing transaction to `sign.sh`, and then removes the trust and deletes the keychain.
The command is not successful until both trust removal and keychain deletion complete; a cleanup
failure returns non-zero and retains exact recovery material and commands:

```bash
bash packaging-sage/sign-local.sh \
  --app packaging-sage/staging/Sage.app \
  --execute
```

`sign.sh` itself never creates a certificate, changes trust, or deletes a keychain. Execute mode
requires an already resolved exact identity/fingerprint; for `local-self-signed` it additionally
requires one explicit regular non-symlink `--keychain` (no default-search-list fallback), while
`developer-id` resolves the identity from the standard search list. The certificate policy is
mode-dispatched: self-signed certificates must satisfy the three local assertions, Developer ID
certificates must match the `Developer ID Application: <name> (<TEAMID>)` CN pattern and verify
through `security verify-cert -p codeSign` to an Apple-trusted root.

If trust cleanup cannot be proven, recovery destroys the private key, P12, and temporary keychain
first, then retains only the public certificate and durable journal needed for exact user-domain
trust removal. The current CLI implementation still passes short-lived random keychain/P12
passphrases through local process arguments because the `security` subcommands lack a uniform secure
non-interactive password channel. The `0700` work root, early deletion, and short lifetime reduce but
do not eliminate same-user process observation; removing that residual hardening gap requires a
separately reviewed native Security.framework helper.

The signing receipt is artifact-specific; its schema, timestamp semantics, and hardened-runtime
expectations derive from `product.json` `signing.mode` via `scripts/lib.mjs`
(`sage.local-signing-receipt.v2` + `timestamp:"none"` for `local-self-signed`,
`sage.developer-id-signing-receipt.v1` + `timestamp:"secure"` for `developer-id`). It binds the
product facts, signed app raw tree, executed signing-plan digest, embedded leaf certificate
SHA-256/SHA-1/CN, outer designated requirement, and the configured
hardened-runtime/App-Sandbox/notarization facts. Verification regenerates the plan and checks every
Mach-O, framework, helper, and outer app for the same signer and the mode-expected
runtime/timestamp/entitlement state. A receipt from a different Sage build cannot be reused for DMG
creation.

Inspect the DMG operation without creating one:

```bash
bash packaging-sage/dmg.sh --app packaging-sage/staging/Sage.app --plan
```

For a notarized batch the app must be notarized and stapled **before** `dmg.sh --execute`: the
script refuses to assemble a DMG whose installed-copy evidence lacks
`Sage.app.notarization-receipt.json`, and `write-dmg-receipt` binds the post-staple app tree
digest. Notarize the staged app first:

```bash
bash packaging-sage/notarize.sh --app packaging-sage/staging/Sage.app --plan
bash packaging-sage/notarize.sh --app packaging-sage/staging/Sage.app --execute
```

`notarize.sh` submits `ditto -c -k --keepParent` output to `notarytool submit --wait` under the
`sage-notary` keychain profile, staples on `Accepted`, validates with `stapler validate`, then
writes and verifies `Sage.app.notarization-receipt.json` (`sage.notarization-receipt.v1`). A
submission watchdog bounds the wait; a non-Accepted status fetches `notarytool log` into the
retained submit log before failing.

Creating the DMG requires an already valid app seal and explicit `--execute`:

```bash
bash packaging-sage/dmg.sh --app packaging-sage/staging/Sage.app --execute
```

After the DMG exists, notarize and staple it, then rewrite its manifest against the stapled bytes:

```bash
bash packaging-sage/notarize.sh --dmg packaging-sage/release/Sage-0.2.1-arm64.dmg \
  --app packaging-sage/staging/Sage.app --plan
bash packaging-sage/notarize.sh --dmg packaging-sage/release/Sage-0.2.1-arm64.dmg \
  --app packaging-sage/staging/Sage.app --execute
```

The DMG leg re-verifies the installed-copy app notarization receipt, submits the DMG itself,
staples it, regenerates the source app manifest from the already-stapled staged app, re-issues
`<dmg>.manifest.json` with `write-dmg-receipt.mjs` (7th arg: the app notarization receipt), and
writes `<dmg>.notarization-receipt.json`.

### DMG window layout

The volume root holds exactly five entries: `.DS_Store`, `.background/` (one file,
`background.png`), the `打开 Sage 前请阅读.txt` Gatekeeper guide, the `/Applications` symlink,
and `Sage.app` (ADR-0492 D6). The first two make Finder open the image as a 640 × 580 window
with the guide file on its own icon row below the two install icons.

- `scripts/dmg-window-layout.mjs` computes `.DS_Store` from the volume name and the layout
  constants. It reads nothing from a mounted volume, so the image is still made by one read-only
  `hdiutil create`. The verifier recomputes the same bytes and refuses any difference.
- `dmg-window/background.png` is committed. Regenerate it on macOS after changing the layout
  numbers or the copy, then update the two digests in `tests/dmg-window-layout-test.mjs`:

  ```bash
  node packaging-sage/scripts/render-dmg-window-background.mjs
  ```

- A changed store digest means the bytes Finder was shown to accept are no longer the bytes that
  ship. Open a freshly built image in Finder before updating the digest.
- New images carry `sage.dmg-volume-inventory.v3` and `sage.dmg-receipt.v3`. `accept-dmg.mjs` and
  `verify-candidate.mjs` still accept the pre-guide layout (`v2`, four root entries) and the
  pre-layout root (`v1`, two entries).

Run real DMG-06 acceptance into a brand-new evidence directory:

```bash
node packaging-sage/scripts/accept-dmg.mjs \
  --dmg packaging-sage/release/Sage-0.2.1-arm64.dmg \
  --evidence packaging-sage/staging/dmg-06-acceptance-<unique-run> \
  --expect-source-commit <full-40-character-frozen-commit>
```

For `signing.notarized: true` batches the harness additionally requires the DMG notarization
receipt next to the DMG, runs `stapler validate` on the installed app and the DMG,
asserts `spctl -a -vv` reports `accepted` with source `Notarized Developer ID`, and performs a
Gatekeeper-path launch through `open` (LaunchServices — the same assessment a double-click
triggers) into a fresh user state, screenshotting the product page before cleaning up by the
unique debug-port pid.

Omitting `--expect-source-commit` binds acceptance to repository HEAD at invocation.
The installed `sage-build.json` must name that exact commit after its tree matches the
DMG receipt, before signing checks or app launch. A mismatch exits nonzero and writes
`passed=false`; `expectedSourceCommit` records the target and successful artifact
validation records `artifact.sourceCommit`. This equality is not public-release approval.

Only `acceptance-result.json` with `kind=sage.packaged-acceptance.v1` and `passed=true`, together
with the DMG/receipt hash, fresh-root launch, same-root restart, six viewport screenshots, and
cleanup/detach evidence, proves DMG-06. The presence of this harness, a fixture pass, an assembled
app, or a mounted DMG is not that acceptance result. No real accepted DMG is recorded by this README.

Promote a completed acceptance only after selecting its exact DMG:

```bash
node packaging-sage/scripts/promote-evidence.mjs \
  --dmg packaging-sage/release/Sage-0.2.1-arm64.dmg \
  --acceptance packaging-sage/staging/dmg-06-acceptance-<unique-run>/acceptance-result.json
```

Promotion rechecks the three DMG hashes, installed tree, source ancestry, four phase
results, twelve screenshot files and cleanup. For notarized batches it additionally validates
the DMG notarization receipt against the stapled bytes and promotes it as
`dmg-notarization-receipt.json` plus the `gatekeeper/first-launch.png` screenshot; the manifest
then carries `notarizationRef`. It copies allowlisted JSON summaries and
unchanged screenshots into a content-addressed evidence directory, then atomically writes
`docs/notes/implemented/packaging/evidence/current-release-manifest.json`.
The previous evidence directory remains. An existing pointer requires explicit
`--replace`. Missing or failed evidence writes no current pointer. Distribution and
signing declarations remain unchanged; an internal manifest is not public-release approval.
`artifact.path` locates the local DMG; the binary is not committed to Git. Its hash is
recomputed during promotion and recorded with the receipt and acceptance hashes. A clean
checkout can verify that recorded chain, not unseen DMG bytes. The artifact-head release
check must have the actual DMG and fail if it is absent. Screenshots are unredacted: review
all twelve images for sensitive content before committing or sharing real evidence.

The `sage-release-evidence` gate runs in the default Sage scope. It requires the current
manifest and every referenced evidence file to be tracked and equal to the Git index,
verifies file digests, checks
receipt/acceptance/manifest hashes and commit ancestry, and rejects symlinked evidence
paths. The DMG locator must match the configured release filename. Staged evidence can
pass this pre-commit check; that does not prove the branch HEAD contains it. Missing
inputs are failures, not skips. Until promotion and evidence staging are
complete, the default gate stays red. This check does not claim a fresh DMG byte check.

Run the generated-fixture contract test:

```bash
bash packaging-sage/tests/fixture-test.sh
```

The fixture test never creates a certificate, signs an app, or creates a DMG.

For notarized `distribution: release` batches (`signing.notarized: true`), generate the Squirrel.Mac `.zip` archive and static `latest-mac.json` update feed from the stapled `Sage.app`:

```bash
bash packaging-sage/release-update-feed.sh \
  --app packaging-sage/staging/Sage.app \
  --url https://downloads.example.com/releases/Sage-0.2.10-mac.zip \
  --plan
```

Passing `--execute` verifies `Sage.app.notarization-receipt.json` (`Accepted`), packages `packaging-sage/release/Sage-<version>-mac.zip` via `ditto -c -k --keepParent`, and atomically emits `packaging-sage/release/latest-mac.json` via `packaging-sage/scripts/write-update-manifest.mjs`. Unnotarized or non-HTTPS feeds are refused fail-closed.
