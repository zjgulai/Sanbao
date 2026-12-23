import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

import type { RgReplayBundle, RgReplayEvent } from '../../src/domain/matter-replay-gate.js'

const GENESIS_DIGEST = '0'.repeat(64)

function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export interface RgSqliteIntegrity {
  readonly bundleId: string
  readonly eventCount: number
  readonly streamVersionContiguous: boolean
  readonly payloadHashesValid: boolean
  readonly digestChainValid: boolean
  readonly rowsCanonical: boolean
  readonly headDigestHex: string
}

export function openRgSqliteSchema(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS rg_gate_streams (
      bundle_id TEXT PRIMARY KEY,
      gate_id TEXT NOT NULL,
      matter_ref TEXT NOT NULL,
      case_ref TEXT,
      schema_version TEXT NOT NULL,
      runtime_gate_7d_json TEXT,
      stream_digest_json TEXT,
      event_count INTEGER NOT NULL DEFAULT 0,
      head_digest_hex TEXT NOT NULL DEFAULT '${GENESIS_DIGEST}',
      chain_valid INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS rg_gate_events (
      bundle_id TEXT NOT NULL,
      stream_version INTEGER NOT NULL,
      event_id TEXT NOT NULL,
      event_layer TEXT NOT NULL,
      event_type TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      payload_bytes BLOB NOT NULL,
      payload_sha256_hex TEXT NOT NULL,
      row_digest_hex TEXT NOT NULL,
      matter_state_after TEXT,
      case_ref TEXT,
      case_stage_after TEXT,
      PRIMARY KEY (bundle_id, stream_version),
      UNIQUE (bundle_id, event_id),
      FOREIGN KEY (bundle_id) REFERENCES rg_gate_streams(bundle_id) ON DELETE CASCADE
    );
  `)
  return db
}

export function writeRgBundleToSqlite(dbPath: string, bundle: RgReplayBundle): void {
  const db = openRgSqliteSchema(dbPath)
  try {
    db.exec('BEGIN IMMEDIATE')
    db.prepare(`
      INSERT OR REPLACE INTO rg_gate_streams
        (bundle_id, gate_id, matter_ref, case_ref, schema_version, runtime_gate_7d_json, stream_digest_json, event_count, head_digest_hex, chain_valid)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 1)
    `).run(
      bundle.bundle_id,
      bundle.gate_id,
      bundle.matter_ref,
      bundle.case_ref ?? null,
      bundle.schema_version ?? '1.0',
      bundle.runtime_gate_7d === undefined ? null : JSON.stringify(bundle.runtime_gate_7d),
      bundle.stream_digest === undefined ? null : JSON.stringify(bundle.stream_digest),
      GENESIS_DIGEST,
    )
    db.prepare('DELETE FROM rg_gate_events WHERE bundle_id = ?').run(bundle.bundle_id)

    const insertEvent = db.prepare(`
      INSERT INTO rg_gate_events
        (bundle_id, stream_version, event_id, event_layer, event_type, occurred_at, payload_bytes, payload_sha256_hex, row_digest_hex, matter_state_after, case_ref, case_stage_after)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    let prevDigest = GENESIS_DIGEST
    let lastDigest = GENESIS_DIGEST
    for (const ev of bundle.events) {
      const payloadJson = JSON.stringify(ev.payload ?? {})
      const payloadBytes = Buffer.from(payloadJson, 'utf8')
      const payloadSha = sha256Hex(payloadBytes)
      const rowDigest = sha256Hex(Buffer.concat([
        Buffer.from(`${prevDigest}|${payloadSha}|${ev.stream_version}|${ev.event_id}|${ev.event_type}`, 'utf8'),
      ]))
      insertEvent.run(
        bundle.bundle_id,
        ev.stream_version,
        ev.event_id,
        ev.event_layer,
        ev.event_type,
        ev.occurred_at ?? '1970-01-01T00:00:00Z',
        payloadBytes,
        payloadSha,
        rowDigest,
        ev.matter_state_after ?? null,
        ev.case_ref ?? bundle.case_ref ?? null,
        ev.case_stage_after ?? null,
      )
      prevDigest = rowDigest
      lastDigest = rowDigest
    }
    db.prepare(`
      UPDATE rg_gate_streams
      SET event_count = ?, head_digest_hex = ?, chain_valid = 1
      WHERE bundle_id = ?
    `).run(bundle.events.length, lastDigest, bundle.bundle_id)
    db.exec('COMMIT')
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* ignore rollback error */ }
    throw error
  } finally {
    db.close()
  }
}

type SqlRow = Record<string, unknown>

function rowString(row: SqlRow, column: string): string {
  const value = row[column]
  if (typeof value !== 'string') throw new Error(`rg SQLite column ${column} is not text`)
  return value
}

function rowNullableString(row: SqlRow, column: string): string | undefined {
  const value = row[column]
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'string') throw new Error(`rg SQLite column ${column} is not nullable text`)
  return value
}

function rowNumber(row: SqlRow, column: string): number {
  const value = row[column]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error(`rg SQLite column ${column} is not integer`)
  return value
}

function rowBytes(row: SqlRow, column: string): Uint8Array {
  const value = row[column]
  if (!(value instanceof Uint8Array)) throw new Error(`rg SQLite column ${column} is not blob`)
  return new Uint8Array(value)
}

/** Close-write then reopen read-only, verify digest chain and decode canonical payloads. */
export function replayRgBundleFromSqlite(
  dbPath: string,
  bundleId: string,
): { readonly bundle: RgReplayBundle; readonly integrity: RgSqliteIntegrity } {
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const streamRow = db.prepare('SELECT * FROM rg_gate_streams WHERE bundle_id = ?').get(bundleId) as SqlRow | undefined
    if (streamRow === undefined) throw new Error(`rg SQLite bundle missing: ${bundleId}`)
    const rawEvents = db.prepare(
      'SELECT * FROM rg_gate_events WHERE bundle_id = ? ORDER BY stream_version ASC',
    ).all(bundleId) as SqlRow[]

    const expectedCount = rowNumber(streamRow, 'event_count')
    let prevDigest = GENESIS_DIGEST
    let streamVersionContiguous = rawEvents.length === expectedCount
    let payloadHashesValid = true
    let digestChainValid = true
    let rowsCanonical = true
    const events: RgReplayEvent[] = []

    for (let idx = 0; idx < rawEvents.length; idx += 1) {
      const row = rawEvents[idx]!
      const streamVersion = rowNumber(row, 'stream_version')
      if (streamVersion !== idx + 1) streamVersionContiguous = false
      const eventId = rowString(row, 'event_id')
      const eventLayer = rowString(row, 'event_layer')
      const eventType = rowString(row, 'event_type')
      const occurredAt = rowString(row, 'occurred_at')
      const payloadBytes = rowBytes(row, 'payload_bytes')
      const storedPayloadSha = rowString(row, 'payload_sha256_hex')
      const storedRowDigest = rowString(row, 'row_digest_hex')
      const computedPayloadSha = sha256Hex(payloadBytes)
      if (computedPayloadSha !== storedPayloadSha) payloadHashesValid = false
      const expectedRowDigest = sha256Hex(`${prevDigest}|${computedPayloadSha}|${streamVersion}|${eventId}|${eventType}`)
      if (expectedRowDigest !== storedRowDigest) digestChainValid = false
      const payloadText = Buffer.from(payloadBytes).toString('utf8')
      let payload: Record<string, unknown>
      try {
        const parsed: unknown = JSON.parse(payloadText)
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('payload not object')
        payload = parsed as Record<string, unknown>
        if (JSON.stringify(payload) !== payloadText) rowsCanonical = false
      } catch {
        rowsCanonical = false
        payload = {}
      }
      events.push({
        stream_version: streamVersion,
        event_id: eventId,
        event_layer: eventLayer,
        event_type: eventType,
        occurred_at: occurredAt,
        payload,
        ...(storedPayloadSha === '' ? {} : { payload_sha256: storedPayloadSha }),
        ...(rowNullableString(row, 'matter_state_after') === undefined ? {} : { matter_state_after: rowNullableString(row, 'matter_state_after') }),
        ...(rowNullableString(row, 'case_ref') === undefined ? {} : { case_ref: rowNullableString(row, 'case_ref') }),
        ...(rowNullableString(row, 'case_stage_after') === undefined ? {} : { case_stage_after: rowNullableString(row, 'case_stage_after') }),
      })
      prevDigest = storedRowDigest
    }

    const headDigestHex = rowString(streamRow, 'head_digest_hex')
    const chainValid = digestChainValid && payloadHashesValid && prevDigest === headDigestHex
    if (rowNumber(streamRow, 'chain_valid') !== 1) digestChainValid = false

    const runtimeGateJson = rowNullableString(streamRow, 'runtime_gate_7d_json')
    const streamDigestJson = rowNullableString(streamRow, 'stream_digest_json')
    const bundle: RgReplayBundle = {
      schema_version: rowString(streamRow, 'schema_version'),
      gate_id: rowString(streamRow, 'gate_id'),
      bundle_id: bundleId,
      matter_ref: rowString(streamRow, 'matter_ref'),
      ...(rowNullableString(streamRow, 'case_ref') === undefined ? {} : { case_ref: rowNullableString(streamRow, 'case_ref') }),
      ...(runtimeGateJson === undefined ? {} : { runtime_gate_7d: JSON.parse(runtimeGateJson) as Record<string, boolean> }),
      ...(streamDigestJson === undefined ? {} : { stream_digest: JSON.parse(streamDigestJson) as { algorithm: string; value: string } }),
      events,
    }
    return {
      bundle,
      integrity: {
        bundleId,
        eventCount: events.length,
        streamVersionContiguous,
        payloadHashesValid,
        digestChainValid: chainValid,
        rowsCanonical,
        headDigestHex,
      },
    }
  } finally {
    db.close()
  }
}

export function tamperRgEventPayload(dbPath: string, bundleId: string, streamVersion: number): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare(
      'SELECT payload_bytes FROM rg_gate_events WHERE bundle_id = ? AND stream_version = ?',
    ).get(bundleId, streamVersion) as SqlRow | undefined
    if (row === undefined) throw new Error('event row missing for tamper check')
    const original = Buffer.from(rowBytes(row, 'payload_bytes')).toString('utf8')
    const tampered = Buffer.from(`${original} `, 'utf8')
    db.prepare(
      'UPDATE rg_gate_events SET payload_bytes = ? WHERE bundle_id = ? AND stream_version = ?',
    ).run(tampered, bundleId, streamVersion)
  } finally {
    db.close()
  }
}
