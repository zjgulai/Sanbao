/** ADR-0444 / BUI-II-1: the parameter field's expression evaluator.
 *
 *  Two things are being pinned here, and the second matters more than the first:
 *   1. the arithmetic a user expects (`2*pi`, `90/4`, `min(4,3)`) resolves to the right number;
 *   2. the implementation cannot become an arbitrary-code surface. The source is read and asserted
 *      to contain no `eval` / `Function` — a future edit that reaches for them fails here rather
 *      than shipping. That assertion is why this file imports `readFileSync`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  evaluateParameterExpression as evaluate,
  evaluateParameterExpressionOrNull as evaluateOrNull,
} from '../src/product/app/desktop/composer/parameter-expression.js'

describe('the parameter expression evaluator', () => {
  it('resolves the arithmetic a user actually types', () => {
    const cases: ReadonlyArray<readonly [string, number]> = [
      ['1', 1],
      ['0', 0],
      ['-5', -5],
      ['+5', 5],
      ['1 + 2', 3],
      ['10 - 4', 6],
      ['6 * 7', 42],
      ['90/4', 22.5],
      ['7 % 3', 1],
      ['2 ** 10', 1024],
      ['2^10', 1024],
      ['2 ** 3 ** 2', 512],
      ['(1 + 2) * 3', 9],
      ['2 * pi', Math.PI * 2],
      ['tau / 2', Math.PI],
      ['min(4, 3)', 3],
      ['max(4, 3)', 4],
      ['abs(-7)', 7],
      ['round(2.6)', 3],
      ['floor(2.9)', 2],
      ['ceil(2.1)', 3],
      ['pow(2, 8)', 256],
      ['sqrt(16)', 4],
      ['1e3', 1000],
      ['.5 + .5', 1],
      ['1 + 2 * 3', 7],
      ['-2 ** 2', -4],
    ]
    for (const [source, expected] of cases) {
      const result = evaluate(source)
      expect(result.ok, source).toBe(true)
      if (!result.ok) continue
      expect(result.value, source).toBeCloseTo(expected, 10)
    }
  })

  it('evaluates the conditional forms Blender accepts', () => {
    // Comparisons and Python-style logical words are part of the grammar because a conditional
    // without them is decorative: `10 if x > 5 else 20` is the only useful shape.
    expect(evaluateOrNull('1 if 2 > 1 else 0')).toBe(1)
    expect(evaluateOrNull('1 if 2 < 1 else 0')).toBe(0)
    expect(evaluateOrNull('10 if 1 else 20')).toBe(10)
    expect(evaluateOrNull('10 if 0 else 20')).toBe(20)
    expect(evaluateOrNull('1 ? 2 : 3')).toBe(2)
    expect(evaluateOrNull('0 ? 2 : 3')).toBe(3)
  })

  it('supports comparison and logical operators', () => {
    const cases: ReadonlyArray<readonly [string, number]> = [
      ['2 > 1', 1],
      ['1 > 2', 0],
      ['2 >= 2', 1],
      ['2 <= 1', 0],
      ['2 == 2', 1],
      ['2 != 2', 0],
      ['1 < 2', 1],
      ['1 and 1', 1],
      ['1 and 0', 0],
      ['0 or 1', 1],
      ['0 or 0', 0],
      ['not 0', 1],
      ['not 1', 0],
      ['1 > 0 and 2 > 1', 1],
      ['1 > 2 or 2 > 1', 1],
      ['10 if 6 > 5 else 20', 10],
      ['10 if 4 > 5 else 20', 20],
      ['min(3, 5) if 2 > 1 else 0', 3],
    ]
    for (const [source, expected] of cases) {
      expect(evaluateOrNull(source), source).toBe(expected)
    }
  })

  it('reports where it failed instead of throwing', () => {
    const failures = [
      ['1 +', 'unterminated'],
      ['(1 + 2', 'unterminated'],
      ['1 + * 2', 'unexpected-token'],
      ['nope', 'unknown-name'],
      ['nope(1)', 'unknown-name'],
      ['min(1)', 'arity'],
      ['min(1, 2, 3)', 'arity'],
      ['1 / 0', 'domain'],
      ['1 % 0', 'domain'],
      ['', 'empty'],
      ['   ', 'empty'],
      ['-', 'empty'],
      ['1 2', 'unexpected-token'],
    ] as const
    for (const [source, reason] of failures) {
      const result = evaluate(source)
      expect(result.ok, source).toBe(false)
      if (result.ok) continue
      expect(result.reason, source).toBe(reason)
      // A caret we can place: never zero, never past the input.
      expect(result.at, source).toBeGreaterThanOrEqual(1)
      expect(result.at, source).toBeLessThanOrEqual(Math.max(1, source.length))
    }
  })

  it('keeps "not an expression yet" distinct from "zero"', () => {
    // An empty field and a field holding 0 are different states; the UI renders them differently.
    expect(evaluateOrNull('')).toBeNull()
    expect(evaluateOrNull('0')).toBe(0)
    expect(evaluateOrNull('0 ')).toBe(0)
  })

  it('cannot reach the JavaScript engine', () => {
    // The rule that keeps a keystroke from becoming code execution, held by a reading.
    const source = readFileSync(join(import.meta.dirname, '../src/product/app/desktop/composer/parameter-expression.ts'), 'utf8')
    expect(source).not.toMatch(/\beval\s*\(/u)
    expect(source).not.toMatch(/\bnew\s+Function\b/u)
    expect(source).not.toMatch(/\bFunction\s*\(/u)
    expect(source).not.toMatch(/\bimport\s*\(/u)
  })

  it('treats hostile input as a parse error, not as something to run', () => {
    for (const hostile of [
      'process.exit(1)',
      'this.constructor.constructor("return 1")()',
      'globalThis.process',
      'require("fs")',
      '(() => 1)()',
      'alert(1)',
      '1; process.exit(1)',
    ]) {
      const result = evaluate(hostile)
      expect(result.ok, hostile).toBe(false)
    }
  })
})
