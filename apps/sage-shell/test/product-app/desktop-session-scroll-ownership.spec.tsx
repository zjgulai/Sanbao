/** @vitest-environment jsdom */
/** Wave 141 (session page layout): the scroll-ownership and card-gutter contract.
 *
 *  Why this file exists: no existing spec observes the scroll chain or the tail-card
 *  geometry. `max-width: 700` had zero occurrences under test/, and no assertion read a
 *  computed margin on the five cards, so `pnpm run gate` could stay green through a
 *  regression of either. These assertions are the acceptance instrument for that batch.
 *
 *  jsdom resolves literal `border-radius: 10px` to `10px`, while rules that depend on
 *  unmounted `var(--sage-*)` shorthands collapse in cssstyle unless tokens are mounted;
 *  below we assert both the computed `10px` radius on the five tail cards and the source
 *  placement of the rules.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'

const desktopRoot = join(import.meta.dirname, '..', '..', 'src', 'product', 'app', 'desktop')
const readDesktop = (name: string): string => readFileSync(join(desktopRoot, name), 'utf8')

/** The five tail cards. `.tool-results-section` belongs here: it carries its own rule in
 *  styles-overhaul.ts and was the one card a naive "delete the override" edit would have left
 *  at a different gutter. */
const TAIL_CARDS = [
  'side-chats-section',
  'session-archive-section',
  'terminal-section',
  'tool-results-section',
  'control-list',
] as const

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()) })

function mountStyles(): HTMLElement {
  const style = document.createElement('style')
  style.textContent = SAGE_DESKTOP_CSS
  document.head.append(style)
  const root = document.createElement('div')
  root.className = 'sage-desktop'
  const conversation = document.createElement('div')
  conversation.className = 'conversation'
  const transcript = document.createElement('div')
  transcript.className = 'message-scroll'
  conversation.append(transcript)
  for (const card of TAIL_CARDS) {
    const section = document.createElement('section')
    section.className = `conversation-card ${card}`
    conversation.append(section)
  }
  root.append(conversation)
  document.body.append(root)
  mounted.push(() => { style.remove(); root.remove() })
  return root
}

describe('session page scroll ownership (one scroller, no dead white)', () => {
  it('leaves .conversation as the only scroller', () => {
    const root = mountStyles()
    const conversation = getComputedStyle(root.querySelector('.conversation') as HTMLElement)
    const messageScroll = getComputedStyle(root.querySelector('.message-scroll') as HTMLElement)

    expect(conversation.overflowY).toBe('auto')
    // The transcript is a plain content block now; a second scroller here is what produced
    // the 100px blank band and pushed the cards past the viewport edge.
    expect(messageScroll.overflowY).not.toBe('auto')
    expect(messageScroll.overflowX).not.toBe('auto')
  })

  it('lets the transcript size itself instead of eating the free height', () => {
    const root = mountStyles()
    const messageScroll = getComputedStyle(root.querySelector('.message-scroll') as HTMLElement)
    const minHeight = messageScroll.minHeight === '' ? 'auto' : messageScroll.minHeight

    // flex-grow was the actual cause of the dead white: `flex: 1` expands to grow:1, so the
    // transcript claimed every pixel `.conversation` had left and stranded the cards below.
    expect(messageScroll.flexGrow).toBe('0')
    expect(minHeight).not.toBe('200px')
  })
})

describe('tail card gutter and radius agree across all five cards', () => {
  it('gives every tail card the same left gutter', () => {
    const root = mountStyles()
    const gutters = TAIL_CARDS.map(card => {
      const style = getComputedStyle(root.querySelector(`.${card}`) as HTMLElement)
      return { card, marginLeft: style.marginLeft }
    })
    const distinct = [...new Set(gutters.map(row => row.marginLeft))]
    expect(distinct, JSON.stringify(gutters)).toHaveLength(1)
    expect(distinct[0]).toBe('32px')
  })

  it('keeps the archive card reachable by its real class name', () => {
    // The rule that used to set the archive card's gutter named `.session-archive`, a class no
    // element carries, so it silently never matched. This pins the selector to the real name.
    const overhaul = readDesktop('styles-overhaul.ts')
    expect(overhaul).not.toMatch(/\.sage-desktop \.session-archive\s*\{/)
    expect(overhaul).toMatch(/\.sage-desktop \.session-archive-section\s*\{/)
  })

  it('keeps the five tail cards on one literal radius', () => {
    // 10px is a deliberate Wave 101-106 screenshot decision, not drift; it stays a literal
    // because both token allowlists (desktop-page.spec.tsx:422-425 and theme-tokens.spec.ts:190)
    // reject any new custom property. Recorded as a known deviation in the change note.
    const overhaul = readDesktop('styles-overhaul.ts')
    const fourCardBlock = overhaul.slice(
      overhaul.indexOf('.sage-desktop .side-chats-section, .sage-desktop .control-list'),
      overhaul.indexOf('/* Wave 107-109'),
    )
    expect(fourCardBlock).toContain('border-radius: 10px;')
    const toolResultsStart = overhaul.indexOf('.sage-desktop .tool-results-section {')
    const toolResultsBlock = overhaul.slice(toolResultsStart, overhaul.indexOf('display: flex;', toolResultsStart))
    expect(toolResultsBlock).toContain('border-radius: 10px;')
    const root = mountStyles()
    for (const card of TAIL_CARDS) {
      expect(getComputedStyle(root.querySelector(`.${card}`) as HTMLElement).borderRadius).toBe('10px')
    }
  })

  it('applies the mobile gutter from a rule placed after every unconditional card margin', () => {
    // styles-overhaul.ts is concatenated after styles.ts, but rules inside it still cascade by
    // source order. A <=700px block placed before the unconditional .tool-results-section rule
    // loses to it; this pins the block to the file tail.
    const overhaul = readDesktop('styles-overhaul.ts')
    // lastIndexOf: this file already carries an earlier <=700px block, so only the LAST one can
    // be the gutter override that wins.
    const mediaIndex = overhaul.lastIndexOf('@media (max-width: 700px)')
    const lastCardRuleIndex = overhaul.lastIndexOf('.sage-desktop .tool-results-section {')
    expect(mediaIndex, 'the mobile gutter block is missing').toBeGreaterThan(0)
    expect(mediaIndex).toBeGreaterThan(lastCardRuleIndex)
    expect(overhaul.slice(mediaIndex)).toContain('margin: 0 12px 12px;')
  })
})
