import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DMG_VOLUME_ROOT_ENTRIES,
  DMG_VOLUME_ROOT_ENTRIES_V2,
  DMG_WINDOW_BACKGROUND_SOURCE,
  DMG_WINDOW_BACKGROUND_SOURCE_V2,
  DMG_WINDOW_GUIDE_FILE,
  DMG_WINDOW_GUIDE_SOURCE,
  DMG_WINDOW_LAYOUT,
  DMG_WINDOW_LAYOUT_V2,
  buildDmgWindowStore,
  classifyDmgVolumeRoot,
  encodeBackgroundAlias,
  encodeBinaryPlist,
  inspectDmgWindowLayout,
  sha256,
  writeDmgWindowLayout,
} from '../scripts/dmg-window-layout.mjs'
import { DMG_WINDOW_BACKGROUND_FILL, backgroundSvg } from '../scripts/render-dmg-window-background.mjs'
import { FIRST_RUN_COPY_SOURCE, adjustDmgGuideChannel, renderDmgGuideText } from '../scripts/render-dmg-guide.mjs'

const productConfig = JSON.parse(readFileSync(fileURLToPath(new URL('../product.json', import.meta.url)), 'utf8'))

/**
 * ADR-0492: the DMG window layout is a pure function of the volume name and the layout numbers.
 *
 * The two golden digests are the contract. The store digest was produced by `ds-store 1.3.1` +
 * `mac-alias 2.2.2` for this exact record set and reproduced byte-for-byte by the Node port on
 * 2026-11-15; an image built from these bytes was opened in Finder on macOS 26.5.2 and showed
 * the picture and both icons in place. A changed digest therefore means "what Finder was shown
 * to accept" is no longer what ships: re-run the Finder check before updating it.
 */
const GOLDEN_VOLUME = 'Sage 0.1.16 Internal'
const GOLDEN_STORE_SHA256 = '31016e654e36680a2a66ad4e2345ff7ae7b39b11a360efb434ec2351ed9ef0e3'
const GOLDEN_PICTURE_SHA256 = '950b4ec105c83cb76d818654ce0b567c87795298e602a746638607c438e798b5'
// v2 (ADR-0492, pre-guide) stays pinned so already-built images still verify byte-exact.
// The shipped 0.1.7 image used this volume name, so the v2 regression keeps it.
const GOLDEN_VOLUME_V2 = 'Sage 0.1.7 Internal'
const GOLDEN_STORE_V2_SHA256 = 'b74fff9eb32ea91d2855aeef748407eb8e336d0ee710ecf20e67ea74c2c5299f'
const GOLDEN_PICTURE_V2_SHA256 = '1a7d59a3cb4ccddcb7a5079bf0fe77d6dbda3dad5f2edcd36ff8629e59d64506'

const packagingRoot = fileURLToPath(new URL('../', import.meta.url))
const stagingRoot = join(packagingRoot, 'staging')
mkdirSync(stagingRoot, { recursive: true })
const temporaryRoot = mkdtempSync(join(stagingRoot, '.dmg-window-layout-test.'))

try {
  const store = buildDmgWindowStore({ volumeName: GOLDEN_VOLUME })
  assert.equal(store.length, 16388)
  assert.equal(sha256(store), GOLDEN_STORE_SHA256, 'window layout store bytes changed')
  assert.ok(store.equals(buildDmgWindowStore({ volumeName: GOLDEN_VOLUME })), 'store must be deterministic')
  // Fact 1 (macOS 26.2+): a background bookmark record blanks the picture.
  assert.equal(store.includes(Buffer.from('pBBk', 'ascii')), false, 'the store must not carry a pBBk bookmark record')
  assert.equal(store.includes(Buffer.from('pBB0', 'ascii')), false)
  for (const code of ['bwsp', 'icvl', 'icvp', 'vSrn', 'Iloc']) assert.ok(store.includes(Buffer.from(code, 'ascii')), `record ${code}`)

  // Fact 2: the alias names the volume, so each volume name has its own store.
  const other = buildDmgWindowStore({ volumeName: 'Sage 0.1.8 Internal' })
  assert.equal(other.length, store.length)
  assert.equal(other.equals(store), false)
  const alias = encodeBackgroundAlias(GOLDEN_VOLUME, '.background', DMG_WINDOW_LAYOUT.background)
  assert.equal(alias.readInt16BE(4), alias.length, 'alias record length field')
  assert.equal(alias.readInt16BE(6), 2, 'alias record version')
  assert.ok(alias.includes(Buffer.from(`/Volumes/${GOLDEN_VOLUME}`, 'utf8')))
  assert.ok(alias.includes(Buffer.from(`${GOLDEN_VOLUME}:.background:${DMG_WINDOW_LAYOUT.background}`, 'utf8')))
  assert.ok(store.includes(alias), 'the icon-view settings embed the alias')
  // The fixed-size alias fields bound the names; a name that cannot fit is refused, not truncated.
  assert.throws(() => encodeBackgroundAlias('V'.repeat(28)), /does not fit/u)
  assert.throws(() => encodeBackgroundAlias('Sage: Internal'), /free of/u)
  assert.throws(() => buildDmgWindowStore({ volumeName: '' }), /non-empty/u)

  // The v2 layout (pre-guide) reproduces its own golden bytes — the verifier still accepts
  // images built before the guide file existed.
  const storeV2 = buildDmgWindowStore({ volumeName: GOLDEN_VOLUME_V2, layout: DMG_WINDOW_LAYOUT_V2 })
  assert.equal(sha256(storeV2), GOLDEN_STORE_V2_SHA256, 'v2 window layout store bytes changed')
  assert.equal(readFileSync(DMG_WINDOW_BACKGROUND_SOURCE_V2) && sha256(readFileSync(DMG_WINDOW_BACKGROUND_SOURCE_V2)), GOLDEN_PICTURE_V2_SHA256, 'v2 background picture bytes changed')

  // The plist encoder writes keys in sorted order and shares equal scalars, like the reference.
  const plist = encodeBinaryPlist({ b: { kind: 'bool', value: false }, a: { kind: 'bool', value: false } })
  assert.equal(plist.subarray(0, 8).toString('ascii'), 'bplist00')
  assert.equal(plist.readBigUInt64BE(plist.length - 24), 4n, 'dict, two keys, one shared false')

  // Icon positions are stored as big-endian centre coordinates.
  for (const [name, [x, y]] of Object.entries(DMG_WINDOW_LAYOUT.icons)) {
    const key = Buffer.concat([Buffer.from(name, 'utf16le').swap16(), Buffer.from('Ilocblob', 'ascii')])
    const at = store.indexOf(key)
    assert.ok(at > 0, `Iloc record for ${name}`)
    assert.equal(store.readUInt32BE(at + key.length + 4), x)
    assert.equal(store.readUInt32BE(at + key.length + 8), y)
  }

  // The picture: committed bytes are pinned, and it is the 2x / 144 dpi PNG the layout expects.
  const picture = readFileSync(DMG_WINDOW_BACKGROUND_SOURCE)
  assert.equal(sha256(picture), GOLDEN_PICTURE_SHA256, 'background picture bytes changed')
  assert.equal(picture.subarray(1, 4).toString('ascii'), 'PNG')
  assert.equal(picture.readUInt32BE(16), DMG_WINDOW_LAYOUT.window.width * 2, 'picture width is 2x the window width')
  const phys = picture.indexOf(Buffer.from('pHYs', 'ascii'))
  assert.ok(phys > 0, 'picture carries a pHYs chunk')
  assert.equal(picture.readUInt32BE(phys + 4), 5669, '144 dpi in pixels per metre')
  // The picture is drawn from the same numbers the store records: the arrow sits between the icons.
  const svg = backgroundSvg()
  const [fromX, iconY] = DMG_WINDOW_LAYOUT.icons['Sage.app']
  const [toX] = DMG_WINDOW_LAYOUT.icons.Applications
  assert.ok(svg.includes(`M${String((fromX + toX) / 2 - 5)} ${String(iconY - 10)}l10 10-10 10`), 'middle chevron is centred between the icons')
  assert.ok(svg.includes(`viewBox="0 0 ${String(DMG_WINDOW_LAYOUT.window.width)} `))

  // Finder draws the icon labels black in light mode and white in dark mode, and the picture
  // cannot follow the mode — so the fill must carry both at the WCAG body-text floor.
  const channel = (index) => {
    const value = Number.parseInt(DMG_WINDOW_BACKGROUND_FILL.slice(1 + index * 2, 3 + index * 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
  assert.ok(1.05 / (luminance + 0.05) >= 4.5, 'white labels and copy on the fill')
  assert.ok((luminance + 0.05) / 0.05 >= 4.5, 'black labels on the fill')
  assert.ok(svg.includes(`fill="${DMG_WINDOW_BACKGROUND_FILL}"`))

  // Writing into a payload, then inspecting it, closes the loop the DMG build and verifier use.
  const payload = join(temporaryRoot, 'payload')
  mkdirSync(payload)
  writeDmgWindowLayout({ payload, volumeName: GOLDEN_VOLUME })
  assert.deepEqual(readdirSync(payload).sort(), ['.DS_Store', '.background', DMG_WINDOW_GUIDE_FILE])
  const entries = inspectDmgWindowLayout(payload, GOLDEN_VOLUME)
  assert.deepEqual(entries.map((entry) => [entry.path, entry.type, entry.mode]), [['.DS_Store', 'file', '644'], ['.background', 'directory', '755'], [DMG_WINDOW_GUIDE_FILE, 'file', '644']])
  assert.equal(entries[0].sha256, GOLDEN_STORE_SHA256)
  // The v2 inspection path reproduces the pre-guide shape for already-built images.
  const payloadV2 = join(temporaryRoot, 'payload-v2')
  mkdirSync(payloadV2)
  writeDmgWindowLayout({ payload: payloadV2, volumeName: GOLDEN_VOLUME_V2, layout: DMG_WINDOW_LAYOUT_V2, guide: false })
  assert.deepEqual(readdirSync(payloadV2).sort(), ['.DS_Store', '.background'])
  const entriesV2 = inspectDmgWindowLayout(payloadV2, GOLDEN_VOLUME_V2, { layout: DMG_WINDOW_LAYOUT_V2, guide: false })
  assert.deepEqual(entriesV2.map((entry) => entry.path), ['.DS_Store', '.background'])
  assert.equal(entriesV2[0].sha256, GOLDEN_STORE_V2_SHA256)
  assert.throws(() => writeDmgWindowLayout({ payload, volumeName: GOLDEN_VOLUME }), /EEXIST/u, 'never overwrites an existing layout')
  assert.throws(() => inspectDmgWindowLayout(payload, 'Sage 0.1.8 Internal'), /computed for this volume name/u)
  writeFileSync(join(payload, '.background', 'second.png'), 'x')
  assert.throws(() => inspectDmgWindowLayout(payload, GOLDEN_VOLUME), /must contain exactly/u)

  // Root classification: the v3 layout root, the v2 pre-guide root, the pre-layout root,
  // and nothing else.
  assert.equal(classifyDmgVolumeRoot([...DMG_VOLUME_ROOT_ENTRIES].reverse()), 'window-layout')
  assert.equal(classifyDmgVolumeRoot([...DMG_VOLUME_ROOT_ENTRIES_V2].reverse()), 'window-layout-v2')
  assert.equal(classifyDmgVolumeRoot(['Sage.app', 'Applications']), 'legacy')
  assert.throws(() => classifyDmgVolumeRoot(['.DS_Store', 'Applications', 'Sage.app']), /must contain exactly/u)
  assert.throws(() => classifyDmgVolumeRoot([...DMG_VOLUME_ROOT_ENTRIES, '.fseventsd']), /must contain exactly/u)

  // W6 (ADR-0507): the guide text is rendered from the shared first-run copy source —
  // committed bytes must equal the render, and the shipped file must carry the claims the
  // in-app first-run surfaces share (the channel claim matching this batch's notarization
  // state, data locality, diagnostics entry).
  const firstRunCopy = JSON.parse(readFileSync(FIRST_RUN_COPY_SOURCE, 'utf8'))
  const renderedGuide = renderDmgGuideText(adjustDmgGuideChannel(firstRunCopy, productConfig.signing.notarized))
  assert.equal(
    readFileSync(DMG_WINDOW_GUIDE_SOURCE, 'utf8'),
    renderedGuide,
    'guide txt differs from the assets/sage/first-run-copy.json render — run render-dmg-guide.mjs',
  )
  if (productConfig.signing.notarized === true) {
    assert.ok(renderedGuide.startsWith(`Sage ${firstRunCopy.claims.releaseChannel}`), 'guide title lost the release-channel claim')
    assert.ok(!renderedGuide.includes(firstRunCopy.claims.gatekeeperWarning), 'notarized guide must not carry the Gatekeeper warning')
  } else {
    assert.ok(renderedGuide.startsWith(`Sage ${firstRunCopy.claims.internalChannel}`), 'guide title lost the internal-channel claim')
    assert.ok(renderedGuide.includes(firstRunCopy.claims.gatekeeperWarning), 'non-notarized guide must carry the Gatekeeper warning')
  }
  assert.ok(renderedGuide.includes(firstRunCopy.claims.dataLocality), 'guide lost the data-locality claim')
  assert.ok(renderedGuide.includes(firstRunCopy.claims.diagnosticsEntry), 'guide lost the diagnostics-entry claim')

  process.stdout.write('dmg window layout: PASS\n')
} finally {
  rmSync(temporaryRoot, { recursive: true, force: true })
}
