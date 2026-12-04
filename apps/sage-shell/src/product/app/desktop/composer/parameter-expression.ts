/**
 * ADR-0444 / BUI-II-1: the expression evaluator behind the parameter field.
 *
 * Blender's number fields accept arithmetic (`2*pi`, `90/4`, `min(4, 3)`) because retyping a value
 * you already know how to compute is friction. This module is Sage's own implementation of that
 * idea — a recursive-descent parser over a small, closed grammar.
 *
 * Three decisions worth stating:
 *
 *  1. **No `eval`, no `Function`.** The input comes from a keystroke; handing it to the JS engine
 *     would make every parameter field an arbitrary-code surface. A closed grammar means a
 *     malicious string is simply a parse error. `parameter-expression.spec.ts` asserts this
 *     source contains neither identifier, so the rule survives a future edit.
 *  2. **Caret over error messages.** A parse failure returns the offset, not prose: the field
 *     renders the caret position, and the reason is derived at the UI. Keeping prose out of here
 *     keeps this module testable without a DOM.
 *  3. **`null` means "not an expression", not "zero".** An empty string or a lone sign is an
 *     in-progress keystroke, and the field must be able to tell that from a computed 0.
 */

export interface ExpressionFailure {
  readonly ok: false
  /** 1-based offset of the first character that broke the parse. */
  readonly at: number
  readonly reason: 'unexpected-token' | 'unterminated' | 'unknown-name' | 'arity' | 'domain' | 'empty'
}

export interface ExpressionSuccess {
  readonly ok: true
  readonly value: number
}

export type ExpressionResult = ExpressionSuccess | ExpressionFailure

/** Constants Blender exposes; kept deliberately small so a typo is a parse error, not a surprise. */
const CONSTANTS: Readonly<Record<string, number>> = Object.freeze({
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
})

const FUNCTIONS: Readonly<Record<string, { readonly arity: number, readonly apply: (args: readonly number[]) => number }>> = Object.freeze({
  abs: { arity: 1, apply: (a) => Math.abs(a[0]!) },
  ceil: { arity: 1, apply: (a) => Math.ceil(a[0]!) },
  floor: { arity: 1, apply: (a) => Math.floor(a[0]!) },
  round: { arity: 1, apply: (a) => Math.round(a[0]!) },
  sqrt: { arity: 1, apply: (a) => Math.sqrt(a[0]!) },
  ln: { arity: 1, apply: (a) => Math.log(a[0]!) },
  log: { arity: 1, apply: (a) => Math.log10(a[0]!) },
  exp: { arity: 1, apply: (a) => Math.exp(a[0]!) },
  sin: { arity: 1, apply: (a) => Math.sin(a[0]!) },
  cos: { arity: 1, apply: (a) => Math.cos(a[0]!) },
  tan: { arity: 1, apply: (a) => Math.tan(a[0]!) },
  min: { arity: 2, apply: (a) => Math.min(a[0]!, a[1]!) },
  max: { arity: 2, apply: (a) => Math.max(a[0]!, a[1]!) },
  pow: { arity: 2, apply: (a) => Math.pow(a[0]!, a[1]!) },
})

interface Token {
  readonly kind: 'number' | 'name' | 'operator' | 'left' | 'right' | 'comma' | 'question' | 'colon'
  readonly at: number
  readonly text: string
  readonly value?: number
}

/** Operators, longest first so `**` wins over `*`. `^` is accepted as power, as Blender does. */
const OPERATORS: readonly string[] = ['**', '==', '!=', '<=', '>=', '<', '>', '+', '-', '*', '/', '%', '^']

function lex(source: string): { readonly tokens: readonly Token[], readonly failure: ExpressionFailure | null } {
  const tokens: Token[] = []
  let index = 0
  while (index < source.length) {
    const char = source[index]!
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r') { index += 1; continue }
    const at = index + 1
    if (char === '(') { tokens.push({ kind: 'left', at, text: char }); index += 1; continue }
    if (char === ')') { tokens.push({ kind: 'right', at, text: char }); index += 1; continue }
    if (char === ',') { tokens.push({ kind: 'comma', at, text: char }); index += 1; continue }
    if (char === '?') { tokens.push({ kind: 'question', at, text: char }); index += 1; continue }
    if (char === ':') { tokens.push({ kind: 'colon', at, text: char }); index += 1; continue }
    if (char >= '0' && char <= '9' || char === '.') {
      const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/u.exec(source.slice(index))
      if (match === null) return { tokens, failure: { ok: false, at, reason: 'unexpected-token' } }
      const value = Number(match[0])
      if (!Number.isFinite(value)) return { tokens, failure: { ok: false, at, reason: 'domain' } }
      tokens.push({ kind: 'number', at, text: match[0], value })
      index += match[0].length
      continue
    }
    if (/[A-Za-z_]/u.test(char)) {
      const match = /^[A-Za-z_][A-Za-z_0-9]*/u.exec(source.slice(index))!
      tokens.push({ kind: 'name', at, text: match[0] })
      index += match[0].length
      continue
    }
    const operator = OPERATORS.find(candidate => source.startsWith(candidate, index))
    if (operator !== undefined) {
      tokens.push({ kind: 'operator', at, text: operator })
      index += operator.length
      continue
    }
    return { tokens, failure: { ok: false, at, reason: 'unexpected-token' } }
  }
  return { tokens, failure: null }
}

/** A small hand-written parser: precedence climbing over a closed grammar. */
class Parser {
  private index = 0
  constructor(private readonly tokens: readonly Token[]) {}

  private peek(): Token | undefined { return this.tokens[this.index] }
  private next(): Token | undefined { const token = this.tokens[this.index]; this.index += 1; return token }

  parse(): ExpressionResult {
    if (this.tokens.length === 0) return { ok: false, at: 1, reason: 'empty' }
    const value = this.ternary()
    if (!value.ok) return value
    const leftover = this.peek()
    if (leftover !== undefined) return { ok: false, at: leftover.at, reason: 'unexpected-token' }
    return value
  }

  /** `a if cond else b` — the same shape Blender's evaluator accepts, right-associative. */
  private ternary(): ExpressionResult {
    const conditionOrValue: ExpressionResult = this.logicalOr()
    if (!conditionOrValue.ok) return conditionOrValue
    const token = this.peek()
    if (token === undefined) return conditionOrValue
    // `if` form: <then> if <cond> else <else>
    if (token.kind === 'name' && token.text === 'if') {
      this.next()
      const condition = this.logicalOr()
      if (!condition.ok) return condition
      const elseToken = this.peek()
      if (elseToken === undefined || elseToken.kind !== 'name' || elseToken.text !== 'else') {
        return { ok: false, at: elseToken?.at ?? conditionOrValue.value.toString().length, reason: 'unexpected-token' }
      }
      this.next()
      const otherwise = this.ternary()
      if (!otherwise.ok) return otherwise
      return { ok: true, value: condition.value !== 0 ? conditionOrValue.value : otherwise.value }
    }
    if (token.kind === 'question') {
      this.next()
      const whenTrue = this.logicalOr()
      if (!whenTrue.ok) return whenTrue
      const colon = this.peek()
      if (colon === undefined || colon.kind !== 'colon') return { ok: false, at: colon?.at ?? 1, reason: 'unexpected-token' }
      this.next()
      const whenFalse = this.logicalOr()
      if (!whenFalse.ok) return whenFalse
      return { ok: true, value: conditionOrValue.value !== 0 ? whenTrue.value : whenFalse.value }
    }
    return conditionOrValue
  }

  /**
   * `or` / `and` / `not`. Blender's evaluator is Python-like, so these are words, not `||`/`&&`.
   * They sit above comparison so `a > 1 and b < 2` groups the way a reader expects.
   */
  private logicalOr(): ExpressionResult {
    let left: ExpressionResult = this.logicalAnd()
    if (!left.ok) return left
    for (;;) {
      const token = this.peek()
      if (token === undefined || token.kind !== 'name' || token.text !== 'or') return left
      this.next()
      const right = this.logicalAnd()
      if (!right.ok) return right
      left = { ok: true, value: left.value !== 0 || right.value !== 0 ? 1 : 0 }
    }
  }

  private logicalAnd(): ExpressionResult {
    let left: ExpressionResult = this.logicalNot()
    if (!left.ok) return left
    for (;;) {
      const token = this.peek()
      if (token === undefined || token.kind !== 'name' || token.text !== 'and') return left
      this.next()
      const right = this.logicalNot()
      if (!right.ok) return right
      left = { ok: true, value: left.value !== 0 && right.value !== 0 ? 1 : 0 }
    }
  }

  private logicalNot(): ExpressionResult {
    const token = this.peek()
    if (token !== undefined && token.kind === 'name' && token.text === 'not') {
      this.next()
      const operand = this.logicalNot()
      if (!operand.ok) return operand
      return { ok: true, value: operand.value === 0 ? 1 : 0 }
    }
    return this.comparison()
  }

  /** Comparisons yield 1 / 0 so they compose with the arithmetic without a second value type. */
  private comparison(): ExpressionResult {
    let left: ExpressionResult = this.additive()
    if (!left.ok) return left
    for (;;) {
      const token = this.peek()
      if (token === undefined || token.kind !== 'operator') return left
      const isComparison = token.text === '==' || token.text === '!=' || token.text === '<='
        || token.text === '>=' || token.text === '<' || token.text === '>'
      if (!isComparison) return left
      this.next()
      const right = this.additive()
      if (!right.ok) return right
      let result: boolean
      if (token.text === '==') result = left.value === right.value
      else if (token.text === '!=') result = left.value !== right.value
      else if (token.text === '<=') result = left.value <= right.value
      else if (token.text === '>=') result = left.value >= right.value
      else if (token.text === '<') result = left.value < right.value
      else result = left.value > right.value
      left = { ok: true, value: result ? 1 : 0 }
    }
  }

  private additive(): ExpressionResult {
    let left: ExpressionResult = this.multiplicative()
    if (!left.ok) return left
    for (;;) {
      const token = this.peek()
      if (token === undefined || token.kind !== 'operator' || (token.text !== '+' && token.text !== '-')) return left
      this.next()
      const right = this.multiplicative()
      if (!right.ok) return right
      left = { ok: true, value: token.text === '+' ? left.value + right.value : left.value - right.value }
    }
  }

  private multiplicative(): ExpressionResult {
    let left: ExpressionResult = this.unary()
    if (!left.ok) return left
    for (;;) {
      const token = this.peek()
      if (token === undefined || token.kind !== 'operator') return left
      if (token.text !== '*' && token.text !== '/' && token.text !== '%') return left
      this.next()
      const right = this.unary()
      if (!right.ok) return right
      if ((token.text === '/' || token.text === '%') && right.value === 0) {
        return { ok: false, at: token.at, reason: 'domain' }
      }
      // Explicit branches rather than a nested ternary: the ternary chain made TypeScript infer
      // `value` from an expression that reads `left`, which it was about to reassign (TS7022).
      let computed: number
      if (token.text === '*') computed = left.value * right.value
      else if (token.text === '/') computed = left.value / right.value
      else computed = left.value % right.value
      left = { ok: true, value: computed }
    }
  }

  private unary(): ExpressionResult {
    const token = this.peek()
    if (token !== undefined && token.kind === 'operator' && (token.text === '-' || token.text === '+')) {
      this.next()
      const operand = this.unary()
      if (!operand.ok) return operand
      return { ok: true, value: token.text === '-' ? -operand.value : operand.value }
    }
    return this.power()
  }

  private power(): ExpressionResult {
    const base = this.primary()
    if (!base.ok) return base
    const token = this.peek()
    if (token === undefined || token.kind !== 'operator' || (token.text !== '**' && token.text !== '^')) return base
    this.next()
    // Right-associative: 2**3**2 is 2**(3**2).
    const exponent = this.unary()
    if (!exponent.ok) return exponent
    const value = Math.pow(base.value, exponent.value)
    if (!Number.isFinite(value)) return { ok: false, at: token.at, reason: 'domain' }
    return { ok: true, value }
  }

  private primary(): ExpressionResult {
    const token = this.next()
    if (token === undefined) return { ok: false, at: 1, reason: 'unterminated' }
    if (token.kind === 'number') return { ok: true, value: token.value! }
    if (token.kind === 'left') {
      const inner = this.logicalOr()
      if (!inner.ok) return inner
      const close = this.next()
      if (close === undefined || close.kind !== 'right') return { ok: false, at: close?.at ?? token.at, reason: 'unterminated' }
      return inner
    }
    if (token.kind === 'name') {
      const lookahead = this.peek()
      if (lookahead !== undefined && lookahead.kind === 'left') {
        const fn = FUNCTIONS[token.text]
        if (fn === undefined) return { ok: false, at: token.at, reason: 'unknown-name' }
        this.next()
        const args: number[] = []
        const first = this.peek()
        if (first !== undefined && first.kind === 'right') {
          this.next()
        } else {
          for (;;) {
            const argument = this.logicalOr()
            if (!argument.ok) return argument
            args.push(argument.value)
            const separator = this.next()
            if (separator === undefined) return { ok: false, at: token.at, reason: 'unterminated' }
            if (separator.kind === 'right') break
            if (separator.kind !== 'comma') return { ok: false, at: separator.at, reason: 'unexpected-token' }
          }
        }
        if (args.length !== fn.arity) return { ok: false, at: token.at, reason: 'arity' }
        const value = fn.apply(args)
        if (!Number.isFinite(value)) return { ok: false, at: token.at, reason: 'domain' }
        return { ok: true, value }
      }
      const constant = CONSTANTS[token.text]
      if (constant === undefined) return { ok: false, at: token.at, reason: 'unknown-name' }
      return { ok: true, value: constant }
    }
    return { ok: false, at: token.at, reason: 'unexpected-token' }
  }
}

/** Evaluate one expression. Never throws: every failure is a value. */
export function evaluateParameterExpression(source: string): ExpressionResult {
  const trimmed = source.trim()
  if (trimmed === '') return { ok: false, at: 1, reason: 'empty' }
  // A lone sign is a keystroke in progress, not an error the user should see as "invalid".
  if (trimmed === '-' || trimmed === '+') return { ok: false, at: 1, reason: 'empty' }
  const { tokens, failure } = lex(trimmed)
  if (failure !== null) return failure
  return new Parser(tokens).parse()
}

/** Convenience for callers that only need the number. */
export function evaluateParameterExpressionOrNull(source: string): number | null {
  const result = evaluateParameterExpression(source)
  return result.ok ? result.value : null
}
