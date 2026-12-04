#!/usr/bin/env node
/**
 * Render `packaging-sage/dmg-window/打开 Sage 前请阅读.txt` from the shared first-run copy
 * source `apps/sage-shell/config/first-run-copy.json` (W6, ADR-0507). The JSON is the one home for the
 * claims the DMG window and the in-app first-run surfaces must agree on; the committed .txt
 * is the artifact the DMG ships, regenerated here and kept honest by
 * tests/dmg-window-layout-test.mjs (committed bytes must equal the render).
 *
 *   node packaging-sage/scripts/render-dmg-guide.mjs
 *
 * Placeholders `{{claims.<key>}}` inside guide text resolve against `claims`; an unknown key
 * fails the render instead of silently emitting braces into the shipped file.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DMG_WINDOW_GUIDE_SOURCE } from './dmg-window-layout.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const FIRST_RUN_COPY_SOURCE = resolve(here, '..', '..', 'apps', 'sage-shell', 'config', 'first-run-copy.json')

// The title's channel claim follows the build's own signing posture.
export function adjustDmgGuideChannel(copy, notarized) {
  const next = structuredClone(copy)
  if (notarized === true) {
    next.dmgGuide.title = next.dmgGuide.title.replace('{{claims.internalChannel}}', '{{claims.releaseChannel}}')
    next.dmgGuide.blocks[0].text = '{{claims.notarizedDisclosure}}。按以下步骤打开：'
    // 方法二 只存在于未公证的拦截说明；公证构建不要保留它。
    const keep = []
    for (let index = 0; index < next.dmgGuide.blocks.length; index += 1) {
      const block = next.dmgGuide.blocks[index]
      if (block.type === 'heading' && block.text === '方法二') { index += 1; continue }
      keep.push(block)
    }
    next.dmgGuide.blocks = keep
  }
  return next
}

export function renderDmgGuideText(copy) {
  const claims = copy.claims
  const fill = (text) => text.replace(/\{\{claims\.([A-Za-z]+)\}\}/gu, (_match, key) => {
    const value = claims[key]
    if (typeof value !== 'string') throw new Error(`first-run-copy: unknown claim placeholder "${key}"`)
    return value
  })
  const lines = [fill(copy.dmgGuide.title), '']
  for (const block of copy.dmgGuide.blocks) {
    if (block.type === 'paragraph') {
      lines.push(fill(block.text), '')
      continue
    }
    if (block.type === 'heading') {
      if (lines[lines.length - 1] !== '') lines.push('')
      lines.push(fill(block.text))
      continue
    }
    if (block.type === 'steps') {
      block.items.forEach((item, index) => lines.push(`${String(index + 1)}. ${fill(item)}`))
      lines.push('')
      continue
    }
    if (block.type === 'bullets') {
      block.items.forEach((item) => lines.push(`- ${fill(item)}`))
      lines.push('')
      continue
    }
    throw new Error(`first-run-copy: unknown dmgGuide block type "${block.type}"`)
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return `${lines.join('\n')}\n`
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const copy = JSON.parse(readFileSync(FIRST_RUN_COPY_SOURCE, 'utf8'))
  const product = JSON.parse(readFileSync(new URL('../product.json', import.meta.url), 'utf8'))
  writeFileSync(DMG_WINDOW_GUIDE_SOURCE, renderDmgGuideText(adjustDmgGuideChannel(copy, product.signing.notarized)))
  process.stdout.write(`[sage-packaging] rendered ${DMG_WINDOW_GUIDE_SOURCE}\n`)
}
