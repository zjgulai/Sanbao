/**
 * Exact fixed-point decimal arithmetic backed exclusively by `BigInt` (`W2-2a`).
 *
 * ZERO JS `number` binary floating-point multiplication or division is permitted for currency,
 * weights, dimensions, or fee rates (`sage-deterministic-calculators-v1.schema.json`).
 *
 * Internal representation: signed `bigint` scaled by `10^18` (`INTERNAL_SCALE = 18`), supporting
 * exact representation of every schema decimal string (`up to 6 fractional digits`) and exact
 * `ROUND_HALF_UP` quantization matching Python `decimal.Decimal(..., rounding=ROUND_HALF_UP)`.
 */

export const INTERNAL_DECIMAL_SCALE = 18
const INTERNAL_FACTOR = 10n ** 18n

/** Matches `DecimalString` (`^-?(?:0|[1-9][0-9]*)(?:\.[0-9]{1,6})?$`). */
const DECIMAL_STRING_RE = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]{1,6}))?$/u

export interface ParsedExactDecimal {
  /** Signed integer value scaled by `10^18`. */
  readonly scaled: bigint
  /** Fractional digit count present in the source string (`0..6`). */
  readonly inputScale: number
  /** Canonical normalized source string. */
  readonly raw: string
}

export interface ParseDecimalOptions {
  readonly allowNegative?: boolean
  readonly requirePositive?: boolean
}

/**
 * Parses an exact decimal string into a `10^18`-scaled `BigInt`.
 * Rejects JS `number` floats, scientific notation, whitespace, >6 decimal places, or `-0`.
 */
export function parseExactDecimal(
  value: unknown,
  options: ParseDecimalOptions = {},
): ParsedExactDecimal | null {
  if (typeof value !== 'string') return null
  const match = DECIMAL_STRING_RE.exec(value)
  if (match === null) return null

  const negative = match[1] === '-'
  const intPart = match[2]!
  const fracPart = match[3] ?? ''
  const paddedFrac = fracPart.padEnd(INTERNAL_DECIMAL_SCALE, '0')
  const magnitude = BigInt(intPart) * INTERNAL_FACTOR + BigInt(paddedFrac)

  // Reject `-0`, `-0.00` to match schema `NonNegativeDecimalString` / canonical forms cleanly.
  if (negative && magnitude === 0n) return null

  const signed = negative ? -magnitude : magnitude
  if (options.allowNegative !== true && signed < 0n) return null
  if (options.requirePositive === true && signed <= 0n) return null

  return {
    scaled: signed,
    inputScale: fracPart.length,
    raw: value,
  }
}

export function decimalFromBigInt(integerValue: bigint): bigint {
  return integerValue * INTERNAL_FACTOR
}

/**
 * Exact integer division `numerator / denominator` with `ROUND_HALF_UP`
 * (ties round away from zero, matching Python `decimal.ROUND_HALF_UP`).
 */
export function divBigIntRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError('Exact decimal division by zero')
  const negativeResult = (numerator < 0n) !== (denominator < 0n)
  const absNum = numerator < 0n ? -numerator : numerator
  const absDen = denominator < 0n ? -denominator : denominator
  const quotient = absNum / absDen
  const remainder = absNum % absDen
  const rounded = remainder * 2n >= absDen ? quotient + 1n : quotient
  return negativeResult ? -rounded : rounded
}

/**
 * Quantizes a `10^18`-scaled decimal to `targetScale` fractional digits (`0..12`) using `ROUND_HALF_UP`,
 * returning the unscaled integer at `10^targetScale` (e.g. `targetScale = 2` yields minor units / cents).
 */
export function quantizeToUnscaled(scaled: bigint, targetScale: number): bigint {
  if (!Number.isInteger(targetScale) || targetScale < 0 || targetScale > INTERNAL_DECIMAL_SCALE) {
    throw new RangeError(`Unsupported targetScale: ${String(targetScale)}`)
  }
  const divisor = 10n ** BigInt(INTERNAL_DECIMAL_SCALE - targetScale)
  return divBigIntRoundHalfUp(scaled, divisor)
}

/** Quantizes a `10^18`-scaled decimal to `targetScale` and returns a `10^18`-scaled decimal. */
export function quantizeScaled(scaled: bigint, targetScale: number): bigint {
  const step = 10n ** BigInt(INTERNAL_DECIMAL_SCALE - targetScale)
  return divBigIntRoundHalfUp(scaled, step) * step
}

/** Formats a `10^18`-scaled decimal to a fixed-scale decimal string with `ROUND_HALF_UP`. */
export function formatScaledDecimal(scaled: bigint, targetScale: number): string {
  const unscaled = quantizeToUnscaled(scaled, targetScale)
  const negative = unscaled < 0n
  const absVal = negative ? -unscaled : unscaled
  if (targetScale === 0) {
    return `${negative ? '-' : ''}${absVal.toString(10)}`
  }
  const base = 10n ** BigInt(targetScale)
  const intDigits = (absVal / base).toString(10)
  const fracDigits = (absVal % base).toString(10).padStart(targetScale, '0')
  return `${negative ? '-' : ''}${intDigits}.${fracDigits}`
}

/** Multiplies two `10^18`-scaled values and returns a `10^18`-scaled result (`ROUND_HALF_UP`). */
export function mulScaled(left: bigint, right: bigint): bigint {
  return divBigIntRoundHalfUp(left * right, INTERNAL_FACTOR)
}

/**
 * Multiplies two `10^18`-scaled values and quantizes directly to `targetScale` (`ROUND_HALF_UP`)
 * in a single division step (zero intermediate double-rounding).
 */
export function mulAndQuantizeScaled(left: bigint, right: bigint, targetScale: number): bigint {
  const divisor = 10n ** BigInt(2 * INTERNAL_DECIMAL_SCALE - targetScale)
  const unscaled = divBigIntRoundHalfUp(left * right, divisor)
  return unscaled * (10n ** BigInt(INTERNAL_DECIMAL_SCALE - targetScale))
}

/**
 * Divides two `10^18`-scaled values (`numerator / denominator`) and quantizes directly to
 * `targetScale` (`ROUND_HALF_UP`) in a single division step.
 */
export function divAndQuantizeScaled(numerator: bigint, denominator: bigint, targetScale: number): bigint {
  const scaleFactor = 10n ** BigInt(targetScale)
  const unscaled = divBigIntRoundHalfUp(numerator * scaleFactor, denominator)
  return unscaled * (10n ** BigInt(INTERNAL_DECIMAL_SCALE - targetScale))
}
