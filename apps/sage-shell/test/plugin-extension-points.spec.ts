/** WP10 (T-W2-01 / 验收 A10): the five extension points are the only declared seams.
 *  An undeclared declaration or call is refused before it reaches the host. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  EXTENSION_POINT_UNDECLARED,
  describeExtensionPointContributions,
  extensionPointCallRefusal,
  validateExtensionPointDeclarations,
} from '../src/main/extensions/plugin-extension-points.js'
import { readExtensionsUserLayer } from '../src/main/extensions/extensions.js'
import { LOCAL_PATCH_FILE, ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('WP10 extension-point declarations', () => {
  it('accepts all five registered points and keeps registry order in the contribution list', () => {
    const verdict = validateExtensionPointDeclarations(['system_tools', 'theme', 'file_format'])
    expect(verdict).toEqual({ ok: true, points: ['system_tools', 'theme', 'file_format'] })
    expect(describeExtensionPointContributions(['system_tools', 'theme', 'file_format']))
      .toEqual(['theme', 'file_format', 'system_tools'])
  })

  it('treats an absent declaration as legal with zero contributions', () => {
    expect(validateExtensionPointDeclarations(undefined)).toEqual({ ok: true, points: [] })
    expect(validateExtensionPointDeclarations(null)).toEqual({ ok: true, points: [] })
    expect(describeExtensionPointContributions(undefined)).toEqual([])
  })

  it('refuses an undeclared point and names it — one bad member refuses the whole declaration', () => {
    const verdict = validateExtensionPointDeclarations(['theme', 'telemetry'])
    expect(verdict).toEqual({ ok: false, code: EXTENSION_POINT_UNDECLARED, undeclared: ['telemetry'] })
    expect(describeExtensionPointContributions(['theme', 'telemetry'])).toEqual([])
  })

  it('refuses non-array and non-string declarations instead of guessing', () => {
    expect(validateExtensionPointDeclarations('theme')).toEqual({
      ok: false, code: EXTENSION_POINT_UNDECLARED, undeclared: ['string'],
    })
    expect(validateExtensionPointDeclarations([42])).toEqual({
      ok: false, code: EXTENSION_POINT_UNDECLARED, undeclared: ['42'],
    })
  })

  it('refuses a call into an undeclared point and passes the five declared ones', () => {
    expect(extensionPointCallRefusal('theme')).toBeNull()
    expect(extensionPointCallRefusal('visualization')).toBeNull()
    expect(extensionPointCallRefusal('context_management')).toBeNull()
    expect(extensionPointCallRefusal('file_format')).toBeNull()
    expect(extensionPointCallRefusal('system_tools')).toBeNull()
    expect(extensionPointCallRefusal('telemetry')).toBe(EXTENSION_POINT_UNDECLARED)
    expect(extensionPointCallRefusal(42)).toBe(EXTENSION_POINT_UNDECLARED)
  })

  it('makes the patch layer unavailable when a stored declaration names an undeclared point', () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-wp10-'))
    tempDirs.push(base)
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
    ensureSageDirectoriesSync(paths)

    // Positive control: a declared point reads normally.
    writeFileSync(join(paths.root, LOCAL_PATCH_FILE), JSON.stringify([
      { id: 'plugin:declared', name: 'Declared', extensionPoints: ['theme', 'system_tools'] },
    ]))
    const declared = readExtensionsUserLayer(paths)
    const plugins = declared.entries.plugins
    expect(plugins.state).toBe('read')
    if (plugins.state !== 'read') throw new Error('expected a readable plugin layer')
    expect(plugins.items.map((item) => item.id)).toEqual(['plugin:declared'])

    // Negative control: one undeclared member refuses the whole layer, name preserved.
    writeFileSync(join(paths.root, LOCAL_PATCH_FILE), JSON.stringify([
      { id: 'plugin:rogue', name: 'Rogue', extensionPoints: ['theme', 'telemetry'] },
    ]))
    const refused = readExtensionsUserLayer(paths)
    expect(refused.entries.plugins).toEqual({ state: 'unavailable', code: EXTENSION_POINT_UNDECLARED })
  })
})
