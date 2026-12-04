import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { ROUTING_POLICY_SCHEMA, readRoutingPolicy, resolveRouteChain, routingPolicyPath } from '../src/main/settings/model-routing.js'

/** A17 ①: task kinds are presets; a miss keeps the deployment default instead of inventing one. */

const write = (dir: string, payload: unknown): void => {
  mkdirSync(join(dir, 'model-routing'), { recursive: true })
  writeFileSync(routingPolicyPath(dir), typeof payload === 'string' ? payload : JSON.stringify(payload), 'utf8')
}

const rule = (preset: string, model: string) => ({ preset, primary: { provider: 'deepseek', model }, fallbacks: [{ provider: 'deepseek', model: 'deepseek-chat' }] })

describe('per-preset routing policy (A17)', () => {
  it('reads an absent file as an honest empty policy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-routing-'))
    try {
      expect(readRoutingPolicy(dir)).toEqual({ state: 'read', rules: [] })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('resolves the primary then the fallbacks for a named preset', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-routing-'))
    try {
      write(dir, { schemaVersion: ROUTING_POLICY_SCHEMA, rules: [rule('agt-001', 'deepseek-reasoner')] })
      const policy = readRoutingPolicy(dir)
      if (policy.state !== 'read') throw new Error('expected read')
      expect(resolveRouteChain(policy.rules, 'agt-001')).toEqual([
        { provider: 'deepseek', model: 'deepseek-reasoner' },
        { provider: 'deepseek', model: 'deepseek-chat' },
      ])
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('answers no chain for an unlisted preset rather than guessing a default', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-routing-'))
    try {
      write(dir, { schemaVersion: ROUTING_POLICY_SCHEMA, rules: [rule('agt-001', 'deepseek-reasoner')] })
      const policy = readRoutingPolicy(dir)
      if (policy.state !== 'read') throw new Error('expected read')
      expect(resolveRouteChain(policy.rules, 'standard')).toEqual([])
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('treats malformed content, duplicate presets and too many fallbacks as unavailable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-routing-'))
    try {
      write(dir, '{broken')
      expect(readRoutingPolicy(dir)).toEqual({ state: 'unavailable' })
      write(dir, { schemaVersion: ROUTING_POLICY_SCHEMA, rules: [rule('agt-001', 'a'), rule('agt-001', 'b')] })
      expect(readRoutingPolicy(dir)).toEqual({ state: 'unavailable' })
      write(dir, { schemaVersion: ROUTING_POLICY_SCHEMA, rules: [{ preset: 'agt-001', primary: { provider: 'p', model: 'm' }, fallbacks: Array(4).fill({ provider: 'p', model: 'm' }) }] })
      expect(readRoutingPolicy(dir)).toEqual({ state: 'unavailable' })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('writing the routing policy (A17)', () => {
  it('round-trips a valid set and rejects the invalid ones without touching the file', async () => {
    const { writeRoutingPolicy } = await import('../src/main/settings/model-routing.js')
    const dir = mkdtempSync(join(tmpdir(), 'sage-routing-w-'))
    try {
      expect(writeRoutingPolicy(dir, [rule('agt-001', 'deepseek-reasoner')])).toEqual({ ok: true })
      const read = readRoutingPolicy(dir)
      if (read.state !== 'read') throw new Error('expected read')
      expect(read.rules.map((entry) => entry.preset)).toEqual(['agt-001'])

      expect(writeRoutingPolicy(dir, [rule('agt-001', 'a'), rule('agt-001', 'b')])).toEqual({ ok: false, code: 'routing-rule-duplicate' })
      expect(writeRoutingPolicy(dir, [{ preset: 'BAD PRESET', primary: { provider: 'p', model: 'm' }, fallbacks: [] }])).toEqual({ ok: false, code: 'routing-rule-invalid' })
      const after = readRoutingPolicy(dir)
      if (after.state !== 'read') throw new Error('expected read')
      expect(after.rules.map((entry) => entry.primary.model)).toEqual(['deepseek-reasoner'])
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
