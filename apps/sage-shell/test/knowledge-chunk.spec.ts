import { describe, expect, it } from 'vitest'

import { chunkKnowledgeText } from '../src/main/knowledge/knowledge-chunk.js'

/**
 * A06: the chunker is the only place that decides where one imported document is cut. Its bounds
 * are what keeps recall honest: a chunk must be big enough to carry meaning, small enough to inject,
 * and must never silently drop text.
 */

describe('chunkKnowledgeText (A06)', () => {
  it('answers nothing for empty or whitespace-only text', () => {
    expect(chunkKnowledgeText('')).toEqual([])
    expect(chunkKnowledgeText('  \n\n \t ')).toEqual([])
  })

  it('keeps a short document as one chunk', () => {
    expect(chunkKnowledgeText('退货必须先质检。\n\n超时升级主管。')).toEqual(['退货必须先质检。\n\n超时升级主管。'])
  })

  it('splits on paragraph boundaries and never exceeds the cap', () => {
    const paragraph = '跨境退货流程说明。'.repeat(30) // 270 chars
    const text = Array.from({ length: 6 }, () => paragraph).join('\n\n')
    const chunks = chunkKnowledgeText(text)
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(1200)
    // Nothing is lost: every paragraph's first 8 chars appear somewhere in the output.
    expect(chunks.join('\n\n')).toContain(paragraph.slice(0, 8))
  })

  it('carries the previous tail into the next chunk so a cut sentence stays findable', () => {
    const head = '甲'.repeat(100)
    const tail = '乙'.repeat(700)
    const chunks = chunkKnowledgeText(`${head}\n\n${tail}`, { target: 600, max: 1200, overlap: 100 })
    expect(chunks).toHaveLength(2)
    expect(chunks[1]?.startsWith(head)).toBe(true)
  })

  it('cuts a single oversized block at a sentence boundary when one exists', () => {
    const text = '你好。'.repeat(500) // 1500 chars, no blank lines
    const chunks = chunkKnowledgeText(text, { target: 600, max: 1200 })
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(1200)
      expect(chunk.endsWith('。')).toBe(true)
    }
  })

  it('normalizes CRLF and drops blank-only pieces', () => {
    expect(chunkKnowledgeText('第一段\r\n\r\n第二段')).toEqual(['第一段\n\n第二段'])
  })
})
